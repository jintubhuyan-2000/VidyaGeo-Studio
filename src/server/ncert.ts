import { X509Certificate } from "node:crypto";
import https from "node:https";
import tls from "node:tls";
import { ThinkingLevel } from "@google/genai";
import { extractText } from "unpdf";
import { getAi, TEXT_MODEL } from "./gemini.ts";

export interface ExtractedChapter {
  code: string;
  chapter: string;
  pdfUrl: string;
  title: string;
  pageCount: number;
  text: string;
  paragraphs: string[];
  source: "ncert-live" | "upload" | "pasted";
}

const CODE_REGEX = /^[a-z]{4}\d{1,2}$/;
const CHAPTER_REGEX = /^(?:\d{1,2}|ps|an|a1|a2)$/;

const ALLOWED_AIA_HOST_SUFFIXES = [
  ".lencr.org",
  ".digicert.com",
  ".sectigo.com",
  ".globalsign.com",
  ".pki.goog",
  ".entrust.net",
  ".amazontrust.com",
];

let cachedNcertCaBundle: { certs: string[]; expiresAt: number } | null = null;

function derToPem(buffer: Buffer): string {
  const asUtf8 = buffer.toString("utf8");
  if (asUtf8.includes("-----BEGIN CERTIFICATE-----")) {
    return asUtf8;
  }
  const b64 = buffer.toString("base64");
  const lines = b64.match(/.{1,64}/g) || [];
  return `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----\n`;
}

function isAllowedAiaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_AIA_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}

function extractAiaIssuerUrl(infoAccess?: string): string | null {
  if (!infoAccess) return null;
  const match = infoAccess.match(/CA Issuers - URI:(https?:\/\/[^\s\r\n]+)/i);
  if (!match) return null;
  const candidate = match[1].trim();
  return isAllowedAiaUrl(candidate) ? candidate : null;
}

/**
 * Reads the leaf certificate from ncert.nic.in:443 to discover missing
 * intermediate CA certificates via X.509 Authority Information Access (AIA),
 * matching browser behavior while keeping strict TLS chain validation enabled.
 */
async function readNcertLeafAiaUrl(): Promise<string | null> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: "ncert.nic.in",
        port: 443,
        servername: "ncert.nic.in",
        rejectUnauthorized: false,
      },
      () => {
        try {
          const peer = socket.getPeerCertificate(false);
          const raw = peer?.raw;
          socket.end();
          if (!raw || !Buffer.isBuffer(raw)) {
            resolve(null);
            return;
          }
          const leaf = new X509Certificate(raw);
          resolve(extractAiaIssuerUrl(leaf.infoAccess));
        } catch {
          socket.destroy();
          resolve(null);
        }
      }
    );

    socket.setTimeout(8_000, () => {
      socket.destroy();
      resolve(null);
    });
    socket.on("error", () => {
      socket.destroy();
      resolve(null);
    });
  });
}

async function resolveNcertIntermediateCerts(): Promise<string[]> {
  if (cachedNcertCaBundle && cachedNcertCaBundle.expiresAt > Date.now()) {
    return cachedNcertCaBundle.certs;
  }

  const intermediates: string[] = [];
  const visited = new Set<string>();
  let nextUrl = await readNcertLeafAiaUrl();

  for (let hop = 0; hop < 4 && nextUrl; hop++) {
    if (visited.has(nextUrl) || !isAllowedAiaUrl(nextUrl)) break;
    visited.add(nextUrl);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const resp = await fetch(nextUrl, { signal: controller.signal });
      if (!resp.ok) break;
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > 64 * 1024) break;
      const pem = derToPem(buf);
      const cert = new X509Certificate(pem);
      intermediates.push(pem);
      nextUrl = extractAiaIssuerUrl(cert.infoAccess);
    } catch {
      break;
    } finally {
      clearTimeout(timer);
    }
  }

  if (intermediates.length > 0) {
    cachedNcertCaBundle = {
      certs: intermediates,
      expiresAt: Date.now() + 6 * 60 * 60 * 1000,
    };
  }
  return intermediates;
}

async function downloadVerifiedNcertPdf(
  pdfUrl: string,
  extraCaCerts: string[],
  timeoutMs: number,
  redirectDepth = 0
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(pdfUrl);
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname.toLowerCase() !== "ncert.nic.in"
    ) {
      reject(new Error("Disallowed NCERT PDF host."));
      return;
    }

    const req = https.get(
      {
        hostname: parsed.hostname,
        port: 443,
        path: `${parsed.pathname}${parsed.search}`,
        servername: parsed.hostname,
        rejectUnauthorized: true,
        ca:
          extraCaCerts.length > 0
            ? [...tls.rootCertificates, ...extraCaCerts]
            : undefined,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          Accept: "application/pdf,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          Referer: "https://ncert.nic.in/textbook.php",
        },
      },
      (res) => {
        const status = res.statusCode || 0;
        if (
          status >= 300 &&
          status < 400 &&
          res.headers.location &&
          redirectDepth < 2
        ) {
          res.resume();
          try {
            const nextUrl = new URL(res.headers.location, pdfUrl).toString();
            downloadVerifiedNcertPdf(
              nextUrl,
              extraCaCerts,
              timeoutMs,
              redirectDepth + 1
            )
              .then(resolve)
              .catch(reject);
          } catch (e) {
            reject(e);
          }
          return;
        }

        if (status < 200 || status >= 300) {
          res.resume();
          reject(new Error(`NCERT server returned HTTP ${status}`));
          return;
        }

        const contentType = String(res.headers["content-type"] || "");
        if (
          contentType.includes("text/html") &&
          !contentType.includes("application/pdf")
        ) {
          res.resume();
          reject(new Error("NCERT returned an HTML page instead of PDF"));
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        const maxBytes = 25 * 1024 * 1024;

        res.on("data", (chunk: Buffer) => {
          totalBytes += chunk.byteLength;
          if (totalBytes > maxBytes) {
            res.destroy();
            reject(new Error("NCERT PDF exceeded maximum size limit."));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => resolve(Buffer.concat(chunks)));
        res.on("error", reject);
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error("NCERT_TIMEOUT"));
    });
    req.on("error", reject);
  });
}

function isMissingIntermediateTlsError(err: unknown): boolean {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code || "")
      : "";
  const msg = err instanceof Error ? err.message : String(err || "");
  return (
    code === "UNABLE_TO_GET_ISSUER_CERT_LOCALLY" ||
    code === "UNABLE_TO_GET_ISSUER_CERT" ||
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    /unable to get (?:local )?issuer certificate/i.test(msg)
  );
}

function chunkLongBlock(block: string, maxChars = 480): string[] {
  if (block.length <= maxChars) return [block];

  // Insert breaks before numbered NCERT headings/activities/exercises
  const segmented = block.replace(
    /\s+(?=(?:Activity\s+\d+\.\d+|QUESTIONS|EXERCISES|What you have learnt|Fig\.\s*\d+\.\d+|\d+\.\d+(?:\.\d+)?\s+[A-Z]))/g,
    "\n\n"
  );

  const subBlocks = segmented
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 18);

  const chunks: string[] = [];
  for (const sub of subBlocks) {
    if (sub.length <= maxChars) {
      chunks.push(sub);
      continue;
    }
    const sentences = sub.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [sub];
    let current = "";
    for (const sentence of sentences) {
      const s = sentence.trim();
      if (!s) continue;
      if (current && current.length + s.length + 1 > maxChars) {
        chunks.push(current.trim());
        current = s;
      } else {
        current = current ? `${current} ${s}` : s;
      }
    }
    if (current.trim().length >= 18) {
      chunks.push(current.trim());
    }
  }
  return chunks;
}

export function splitIntoParagraphs(rawText: string): string[] {
  const normalized = rawText
    .replace(/\r\n/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!normalized) return [];

  const rawBlocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.replace(/\s*\n\s*/g, " ").replace(/\s{2,}/g, " ").trim())
    .filter((b) => {
      if (b.length < 18) return false;
      if (/^(?:reprint|rationalised|\d{4}-\d{2}|page\s*\d+)$/i.test(b)) {
        return false;
      }
      return true;
    });

  const blocks: string[] = [];
  for (const block of rawBlocks) {
    blocks.push(...chunkLongBlock(block));
  }

  if (blocks.length > 0) {
    return blocks.slice(0, 220);
  }

  return normalized
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length >= 18)
    .slice(0, 220);
}

async function extractPdfWithGemini(buffer: Buffer): Promise<string> {
  const ai = getAi();
  const base64 = buffer.toString("base64");
  const response = await ai.models.generateContent({
    model: TEXT_MODEL,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: "application/pdf",
            data: base64,
          },
        },
        {
          text: "Extract the readable textbook content from this NCERT chapter PDF cleanly, preserving headings, paragraphs, numbered exercises, and key definitions. Omit page numbers and reprint stamps.",
        },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  return (response.text ?? "").trim();
}

export async function extractTextFromPdfBuffer(
  buffer: Buffer
): Promise<{ text: string; pageCount: number }> {
  let extracted = "";
  let pageCount = 1;

  try {
    const result = await extractText(new Uint8Array(buffer), {
      mergePages: false,
    });
    if (typeof result.totalPages === "number" && result.totalPages > 0) {
      pageCount = result.totalPages;
    }
    const rawPages: string[] = Array.isArray(result.text)
      ? result.text
      : [String(result.text ?? "")];
    extracted = rawPages
      .map((p) => p.trim())
      .filter(Boolean)
      .join("\n\n")
      .trim();
  } catch (err) {
    console.warn(
      "unpdf extraction warning:",
      err instanceof Error ? err.message : String(err)
    );
  }

  if (extracted.length < 300 && buffer.byteLength <= 15 * 1024 * 1024) {
    try {
      const geminiText = await extractPdfWithGemini(buffer);
      if (geminiText.length > extracted.length) {
        extracted = geminiText;
      }
    } catch (err) {
      console.warn(
        "Gemini PDF fallback warning:",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return { text: extracted, pageCount };
}

export async function fetchNcertChapter(
  code: string,
  ch: string,
  chapterTitleHint?: string
): Promise<ExtractedChapter> {
  const cleanCode = code.trim().toLowerCase();
  const cleanCh = ch.trim().toLowerCase();

  if (!CODE_REGEX.test(cleanCode) || !CHAPTER_REGEX.test(cleanCh)) {
    throw new Error("Invalid NCERT book code or chapter identifier.");
  }

  const pdfUrl = `https://ncert.nic.in/textbook/pdf/${cleanCode}${cleanCh}.pdf`;

  let buffer: Buffer;
  try {
    const preCached =
      cachedNcertCaBundle && cachedNcertCaBundle.expiresAt > Date.now()
        ? cachedNcertCaBundle.certs
        : [];
    buffer = await downloadVerifiedNcertPdf(pdfUrl, preCached, 25_000);
  } catch (firstErr) {
    if (isMissingIntermediateTlsError(firstErr)) {
      cachedNcertCaBundle = null;
      const intermediates = await resolveNcertIntermediateCerts();
      if (intermediates.length === 0) {
        throw new Error(
          "Could not verify the TLS certificate chain for ncert.nic.in. Please upload the downloaded PDF or paste chapter text."
        );
      }
      buffer = await downloadVerifiedNcertPdf(pdfUrl, intermediates, 25_000);
    } else if (
      firstErr instanceof Error &&
      firstErr.message === "NCERT_TIMEOUT"
    ) {
      throw new Error(
        "Timed out fetching PDF from ncert.nic.in. You can upload a downloaded NCERT PDF or paste chapter text below."
      );
    } else {
      throw firstErr;
    }
  }

  if (buffer.byteLength < 1024) {
    throw new Error("Downloaded PDF appears empty or invalid.");
  }

  const { text, pageCount } = await extractTextFromPdfBuffer(buffer);
  if (!text || text.length < 40) {
    throw new Error(
      "Could not extract readable text from this PDF. Please upload a clearer PDF or paste chapter text."
    );
  }

  const paragraphs = splitIntoParagraphs(text);
  return {
    code: cleanCode,
    chapter: cleanCh,
    pdfUrl,
    title: chapterTitleHint || `Chapter ${cleanCh}`,
    pageCount,
    text,
    paragraphs,
    source: "ncert-live",
  };
}
