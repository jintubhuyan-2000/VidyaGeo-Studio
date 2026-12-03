import { GoogleGenAI } from "@google/genai";

export const TEXT_MODEL = "gemini-4-hydrogen";
export const LIVE_MODEL = "gemini-3.8-live";
export const TTS_MODEL = "gemini-3.8-flash-lite-tts";

let cachedClient: GoogleGenAI | null = null;
let cachedTtsClient: GoogleGenAI | null = null;
let cachedKeyFingerprint = "";

export function getGeminiApiKey(): string {
  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GOOGLE_GEMINI_API_KEY ||
    ""
  ).trim();

  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    if (process.env.VERCEL === "1") {
      throw new Error(
        "GEMINI_API_KEY is not configured in Vercel. Add GEMINI_API_KEY under Vercel Dashboard > Project Settings > Environment Variables (Production & Preview), then redeploy."
      );
    }
    throw new Error(
      "GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets."
    );
  }
  return apiKey;
}

export function getAi(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!cachedClient || cachedKeyFingerprint !== apiKey) {
    cachedKeyFingerprint = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    cachedTtsClient = null;
  }
  return cachedClient;
}

export function getTtsAi(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!cachedTtsClient || cachedKeyFingerprint !== apiKey) {
    cachedKeyFingerprint = apiKey;
    cachedTtsClient = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedTtsClient;
}

interface CacheEntry {
  name: string;
  expiresAt: number;
}

const chapterCacheMap = new Map<string, CacheEntry>();

export async function getOrCreateChapterCache(
  cacheKey: string,
  bookTitle: string,
  chapterTitle: string,
  chapterText: string
): Promise<string | null> {
  // Context caching requires substantial token count (~2048-4096+ tokens).
  // Skip caching for shorter excerpts so direct prompting stays fast and reliable.
  if (!chapterText || chapterText.trim().length < 18000) {
    return null;
  }

  const existing = chapterCacheMap.get(cacheKey);
  if (existing && existing.expiresAt > Date.now() + 60_000) {
    return existing.name;
  }

  try {
    const ai = getAi();
    const trimmed = chapterText.slice(0, 180_000);
    const cache = await ai.caches.create({
      model: TEXT_MODEL,
      config: {
        displayName: cacheKey.slice(0, 64),
        ttl: "1800s",
        systemInstruction:
          "You are an expert NCERT textbook tutor and curriculum assessment specialist. Use the provided NCERT chapter thoroughly and accurately.",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Book: ${bookTitle}\nChapter: ${chapterTitle}\n\nFull Chapter Content:\n${trimmed}`,
              },
            ],
          },
        ],
      },
    });

    if (cache.name) {
      chapterCacheMap.set(cacheKey, {
        name: cache.name,
        expiresAt: Date.now() + 25 * 60_000,
      });
      return cache.name;
    }
  } catch (err) {
    console.warn(
      "Context caching skipped:",
      err instanceof Error ? err.message : String(err)
    );
  }

  return null;
}

export function invalidateChapterCache(cacheKey: string): void {
  chapterCacheMap.delete(cacheKey);
}

export async function withGeminiRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 2
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      const isTransient =
        msg.includes("503") ||
        msg.includes("unavailable") ||
        msg.includes("high demand") ||
        msg.includes("overloaded") ||
        msg.includes("econnreset");
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      const delayMs = 900 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

export function formatGeminiError(err: unknown): {
  status: number;
  message: string;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes("gemini_api_key")) {
    return { status: 500, message: raw };
  }
  if (
    lower.includes("503") ||
    lower.includes("unavailable") ||
    lower.includes("high demand") ||
    lower.includes("overloaded")
  ) {
    return {
      status: 503,
      message:
        "Gemini is temporarily experiencing high demand. Please click retry in a few seconds.",
    };
  }
  if (lower.includes("permission_denied") || lower.includes("403")) {
    return {
      status: 403,
      message:
        process.env.VERCEL === "1"
          ? "Gemini API permission denied. Please check GEMINI_API_KEY in Vercel Environment Variables."
          : "Gemini API permission denied. Please verify your API key in Settings > Secrets.",
    };
  }
  if (lower.includes("api_key_invalid") || lower.includes("api key not valid")) {
    return {
      status: 400,
      message:
        process.env.VERCEL === "1"
          ? "Invalid Gemini API key. Please check GEMINI_API_KEY in Vercel Environment Variables and redeploy."
          : "Invalid Gemini API key. Please check your key in Settings > Secrets.",
    };
  }
  if (lower.includes("resource_exhausted") || lower.includes("429")) {
    return {
      status: 429,
      message:
        "Gemini API rate limit reached. Please wait a moment and try again.",
    };
  }
  if (lower.includes("not_found") || lower.includes("404")) {
    return {
      status: 404,
      message: `Requested Gemini model or resource was not found: ${raw}`,
    };
  }

  return {
    status: 500,
    message: raw || "Unexpected error while calling Gemini.",
  };
}
