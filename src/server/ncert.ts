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

export function splitIntoParagraphs(rawText: string): string[] {
  const normalized = rawText
    .replace(/\r\n/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!normalized) return [];

  const blocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.replace(/\s*\n\s*/g, " ").trim())
    .filter((b) => {
      if (b.length < 18) return false;
      if (/^(?:reprint|rationalised|\d{4}-\d{2}|page\s*\d+)$/i.test(b)) {
        return false;
      }
      return true;
    });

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
      mergePages: true,
    });
    if (typeof result.totalPages === "number" && result.totalPages > 0) {
      pageCount = result.totalPages;
    }
    if (typeof result.text === "string") {
      extracted = result.text.trim();
    } else if (Array.isArray(result.text)) {
      extracted = (result.text as string[]).join("\n\n").trim();
    }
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

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18_000);

  let arrayBuffer: ArrayBuffer;
  try {
    const response = await fetch(pdfUrl, {
      method: "GET",
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "application/pdf,*/*;q=0.8",
        Referer: "https://ncert.nic.in/textbook.php",
      },
    });

    if (!response.ok) {
      throw new Error(
        `NCERT server returned HTTP ${response.status} for ${cleanCode}${cleanCh}.pdf`
      );
    }

    const contentType = response.headers.get("content-type") || "";
    if (
      contentType.includes("text/html") &&
      !contentType.includes("application/pdf")
    ) {
      throw new Error(
        `NCERT returned an HTML page instead of PDF for ${cleanCode}${cleanCh}.pdf`
      );
    }

    arrayBuffer = await response.arrayBuffer();
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(
        "Timed out fetching PDF from ncert.nic.in. You can upload a downloaded NCERT PDF or paste chapter text below."
      );
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }

  const buffer = Buffer.from(arrayBuffer);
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
