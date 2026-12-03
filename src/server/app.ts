import express from "express";
import { ThinkingLevel, Type } from "@google/genai";
import {
  formatGeminiError,
  getAi,
  getOrCreateChapterCache,
  getTtsAi,
  invalidateChapterCache,
  TEXT_MODEL,
  TTS_MODEL,
  withGeminiRetry,
} from "./gemini.ts";
import {
  extractTextFromPdfBuffer,
  fetchNcertChapter,
  splitIntoParagraphs,
} from "./ncert.ts";

function sanitizeUploadFileName(raw?: string): string {
  if (!raw || typeof raw !== "string") return "Uploaded NCERT Chapter";
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  const base = decoded
    .replace(/[/\\]/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\.pdf$/i, "")
    .trim()
    .slice(0, 120);
  return base || "Uploaded NCERT Chapter";
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  router.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  router.get("/ncert/chapter", async (req, res) => {
    const code =
      typeof req.query.bookCode === "string"
        ? req.query.bookCode
        : typeof req.query.code === "string"
        ? req.query.code
        : "";
    const ch =
      typeof req.query.chapter === "string"
        ? req.query.chapter
        : typeof req.query.ch === "string"
        ? req.query.ch
        : "";
    const title =
      typeof req.query.title === "string" ? req.query.title : undefined;

    if (!code || !ch) {
      res.status(400).json({
        ok: false,
        error: "Missing bookCode or chapter query parameter.",
      });
      return;
    }

    const cleanCode = code.trim().toLowerCase();
    const cleanCh = ch.trim().toLowerCase();
    const fallbackPdfUrl = `https://ncert.nic.in/textbook/pdf/${cleanCode}${cleanCh}.pdf`;

    try {
      const chapter = await fetchNcertChapter(cleanCode, cleanCh, title);
      res.json({
        ok: true,
        pdfUrl: chapter.pdfUrl,
        pageCount: chapter.pageCount,
        paragraphs: chapter.paragraphs,
        rawText: chapter.text,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to fetch NCERT chapter.";
      res.status(502).json({
        ok: false,
        error: message,
        pdfUrl: fallbackPdfUrl,
      });
    }
  });

  router.post(
    "/ncert/upload-pdf",
    express.raw({ type: "application/pdf", limit: "15mb" }),
    async (req, res) => {
      try {
        let buffer: Buffer;
        let fileName: string | undefined;

        if (Buffer.isBuffer(req.body)) {
          buffer = req.body;
          const headerName = req.headers["x-file-name"];
          fileName = Array.isArray(headerName) ? headerName[0] : headerName;
        } else {
          const {
            fileName: bodyFileName,
            base64,
            base64Pdf,
          } = (req.body || {}) as {
            fileName?: string;
            base64?: string;
            base64Pdf?: string;
          };

          const rawPayload = base64 || base64Pdf;
          if (!rawPayload || typeof rawPayload !== "string") {
            res
              .status(400)
              .json({ ok: false, error: "Missing PDF file payload." });
            return;
          }

          const cleanBase64 = rawPayload.replace(/^data:[^;]+;base64,/, "");
          buffer = Buffer.from(cleanBase64, "base64");
          fileName = bodyFileName;
        }

        if (buffer.byteLength === 0 || buffer.byteLength > 15 * 1024 * 1024) {
          res.status(400).json({
            ok: false,
            error: "PDF must be non-empty and under 15 MB.",
          });
          return;
        }

        const { text, pageCount } = await extractTextFromPdfBuffer(buffer);
        if (!text || text.length < 30) {
          res.status(422).json({
            ok: false,
            error:
              "Could not extract readable text from the uploaded PDF. Please try another file or paste text.",
          });
          return;
        }

        const paragraphs = splitIntoParagraphs(text);
        res.json({
          ok: true,
          chapterTitle: sanitizeUploadFileName(fileName),
          pageCount,
          paragraphs,
          rawText: text,
        });
      } catch (err) {
        const { status, message } = formatGeminiError(err);
        res.status(status).json({ ok: false, error: message });
      }
    }
  );

  router.post("/ncert/segment-text", (req, res) => {
    const { text } = (req.body || {}) as { text?: string; title?: string };
    if (!text || typeof text !== "string" || text.trim().length < 20) {
      res.status(400).json({
        ok: false,
        error: "Please paste at least 20 characters of chapter text.",
      });
      return;
    }

    const paragraphs = splitIntoParagraphs(text);
    res.json({
      ok: true,
      paragraphs: paragraphs.length > 0 ? paragraphs : [text.trim()],
      rawText: text.trim(),
    });
  });

  router.post("/ncert/ask", async (req, res) => {
    try {
      const {
        bookTitle,
        chapterTitle,
        chapterText,
        highlightedParagraph,
        mode,
        question,
        language,
        history,
      } = (req.body || {}) as {
        bookTitle?: string;
        chapterTitle?: string;
        chapterText?: string;
        highlightedParagraph?: string;
        mode?: "explain" | "exercise" | "line_explain" | "qa";
        question?: string;
        language?: string;
        history?: Array<{ role: "user" | "model"; text: string }>;
      };

      if (!question || typeof question !== "string" || !question.trim()) {
        res.status(400).json({ error: "Please enter a question." });
        return;
      }

      const ai = getAi();
      const targetLang = language || "English";
      const modeInstruction =
        mode === "exercise"
          ? "Solve the textbook question or numerical step-by-step: state the given values/concepts from the chapter, show formulas or reasoning clearly, and highlight the final NCERT-aligned answer."
          : mode === "line_explain"
          ? "Break down the highlighted paragraph line-by-line in simple terms with one relatable everyday analogy and key exam takeaway."
          : "Answer clearly and concisely grounded strictly in the loaded NCERT chapter, breaking down definitions, diagrams/activities, and formulas in student-friendly steps.";

      const systemText = [
        `You are an NCERT Smart Tutor helping a student study "${bookTitle || "NCERT Textbook"} — ${chapterTitle || "Chapter"}".`,
        `Respond in ${targetLang} (using standard scientific terms in English/brackets where helpful).`,
        modeInstruction,
      ].join("\n");

      const recentHistory = (Array.isArray(history) ? history : [])
        .slice(-6)
        .map((m) => `${m.role === "user" ? "Student" : "Tutor"}: ${m.text}`)
        .join("\n\n");

      const cacheKey = `ncert-${bookTitle || "book"}-${chapterTitle || "ch"}-${(chapterText || "").length}`;
      const cacheName = chapterText
        ? await getOrCreateChapterCache(
            cacheKey,
            bookTitle || "NCERT Book",
            chapterTitle || "Chapter",
            chapterText
          )
        : null;

      const buildPrompt = (includeExcerpt: boolean) =>
        [
          includeExcerpt ? "" : `Tutor Instructions:\n${systemText}`,
          highlightedParagraph
            ? `Currently highlighted paragraph:\n"""\n${highlightedParagraph}\n"""`
            : "",
          includeExcerpt && chapterText
            ? `Chapter Reference Excerpt:\n${chapterText.slice(0, 60000)}`
            : "",
          recentHistory ? `Recent conversation:\n${recentHistory}` : "",
          `Student Question: ${question.trim()}`,
        ]
          .filter(Boolean)
          .join("\n\n");

      let answerText = "";
      let usedContextCache = false;

      if (cacheName) {
        try {
          // Do not pass systemInstruction alongside cachedContent (baked into cache)
          const response = await withGeminiRetry(() =>
            ai.models.generateContent({
              model: TEXT_MODEL,
              contents: buildPrompt(false),
              config: {
                cachedContent: cacheName,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            })
          );
          answerText = (response.text ?? "").trim();
          usedContextCache = Boolean(answerText);
        } catch (cacheErr) {
          console.warn(
            "Cached ask fallback to direct prompt:",
            cacheErr instanceof Error ? cacheErr.message : String(cacheErr)
          );
          invalidateChapterCache(cacheKey);
        }
      }

      if (!answerText) {
        const response = await withGeminiRetry(() =>
          ai.models.generateContent({
            model: TEXT_MODEL,
            contents: buildPrompt(true),
            config: {
              systemInstruction: systemText,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          })
        );
        answerText = (response.text ?? "").trim();
      }

      res.json({
        answer:
          answerText || "I could not generate an answer. Please try rephrasing.",
        usedContextCache,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  router.post("/ncert/quiz", async (req, res) => {
    try {
      const {
        workspace,
        topicLabel,
        chapterText,
        language,
        questionCount,
        difficulty,
        questionTypes,
      } = (req.body || {}) as {
        workspace?: "ncert" | "geoai";
        topicLabel?: string;
        chapterText?: string;
        language?: string;
        questionCount?: number;
        difficulty?: string;
        questionTypes?: string[];
      };

      const count = Math.min(Math.max(Number(questionCount) || 5, 3), 12);
      const selectedTypes =
        Array.isArray(questionTypes) && questionTypes.length > 0
          ? questionTypes
          : ["MCQ", "True/False", "Assertion-Reason"];
      const targetLang = language || "English";
      const diff = difficulty || "Board Exam";
      const topic = (topicLabel || "NCERT Chapter").trim();
      const isGeo = workspace === "geoai";

      const ai = getAi();
      const cacheKey =
        !isGeo && chapterText
          ? `ncert-quiz-${topic}-${chapterText.length}`
          : "";
      const cacheName =
        !isGeo && chapterText
          ? await getOrCreateChapterCache(cacheKey, topic, topic, chapterText)
          : null;

      const formatGuide = [
        `Generate a randomized ${count}-question mock test in ${targetLang} on "${topic}".`,
        `Difficulty level: ${diff}.`,
        `Mix across these exact question types: ${selectedTypes.join(", ")}.`,
        `Strict rules:`,
        `- Set each item's "type" strictly to one of: "MCQ", "True/False", "Assertion-Reason", or "Short Answer".`,
        `- For "MCQ": provide 4 distinct options in "options" and set "correctAnswer" to the exact matching option text.`,
        `- For "True/False": set "options" to ["True", "False"] (or localized equivalent matching "correctAnswer" exactly).`,
        `- For "Assertion-Reason": include both Assertion (A) and Reason (R) in "question", set "options" to ["Both A and R are true, and R is the correct explanation of A", "Both A and R are true, but R is not the correct explanation of A", "A is true, but R is false", "A is false, but R is true"], and match "correctAnswer" to one of them.`,
        `- For "Short Answer": set "options" to [] and provide the concise model answer + key rubric points in "correctAnswer".`,
        `- Provide a clear 1-3 sentence "explanation" grounded in the study material and a short "conceptTag".`,
      ].join("\n");

      const schema = {
        type: Type.OBJECT,
        properties: {
          quizTitle: { type: Type.STRING },
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                type: { type: Type.STRING },
                question: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                correctAnswer: { type: Type.STRING },
                explanation: { type: Type.STRING },
                conceptTag: { type: Type.STRING },
              },
              required: [
                "id",
                "type",
                "question",
                "options",
                "correctAnswer",
                "explanation",
                "conceptTag",
              ],
            },
          },
        },
        required: ["quizTitle", "questions"],
      };

      const contextSection =
        !isGeo && chapterText && chapterText.trim().length > 50
          ? `Topic: ${topic}\n\nChapter Text Reference:\n${chapterText.slice(0, 50000)}`
          : `Topic: ${topic}\nCreate accurate, curriculum-aligned questions covering core theory, equations, and practical reasoning for this topic.`;

      let rawJson = "";

      if (cacheName) {
        try {
          const response = await withGeminiRetry(() =>
            ai.models.generateContent({
              model: TEXT_MODEL,
              contents: `Use the cached NCERT chapter to author this mock test.\n\n${formatGuide}`,
              config: {
                cachedContent: cacheName,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: "application/json",
                responseSchema: schema,
              },
            })
          );
          rawJson = (response.text ?? "").trim();
        } catch (cacheErr) {
          console.warn(
            "Cached quiz generation fell back to direct prompt:",
            cacheErr instanceof Error ? cacheErr.message : String(cacheErr)
          );
          if (cacheKey) invalidateChapterCache(cacheKey);
        }
      }

      if (!rawJson) {
        const response = await withGeminiRetry(() =>
          ai.models.generateContent({
            model: TEXT_MODEL,
            contents: `${formatGuide}\n\n${contextSection}`,
            config: {
              systemInstruction:
                "You are an expert curriculum assessment author. Generate accurate, unambiguous, randomized test questions strictly grounded in the provided study material.",
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: "application/json",
              responseSchema: schema,
            },
          })
        );
        rawJson = (response.text ?? "").trim();
      }

      const parsed = JSON.parse(rawJson || "{}");
      if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
        res.status(502).json({
          error: "Quiz engine returned an empty question set. Please retry.",
        });
        return;
      }

      res.json(parsed);
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  router.post("/ncert/grade-short", async (req, res) => {
    try {
      const { question, expectedAnswer, studentAnswer, language } = (req.body ||
        {}) as {
        question?: string;
        expectedAnswer?: string;
        studentAnswer?: string;
        language?: string;
      };

      if (!question || !studentAnswer) {
        res.status(400).json({ error: "Missing question or student answer." });
        return;
      }

      const ai = getAi();
      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: TEXT_MODEL,
          contents: [
            `Question: ${question}`,
            `Expected Key Points: ${expectedAnswer || ""}`,
            `Student Answer: ${studentAnswer}`,
            `Grade fairly on a 0-10 scale (isCorrect = true if scoreOutOf10 >= 6) and provide concise constructive feedback in ${language || "English"}.`,
          ].join("\n\n"),
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                isCorrect: { type: Type.BOOLEAN },
                scoreOutOf10: { type: Type.INTEGER },
                feedback: { type: Type.STRING },
              },
              required: ["isCorrect", "scoreOutOf10", "feedback"],
            },
          },
        })
      );

      const graded = JSON.parse((response.text ?? "{}").trim());
      res.json(graded);
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  router.post("/geoai/mentor", async (req, res) => {
    try {
      const { prompt, topicTitle, toolMode, language } = (req.body || {}) as {
        prompt?: string;
        topicTitle?: string;
        toolMode?: "code_execution" | "web_search";
        language?: string;
      };

      if (!prompt || !prompt.trim()) {
        res.status(400).json({ error: "Please enter a GeoAI prompt." });
        return;
      }

      const ai = getAi();
      const tools =
        toolMode === "web_search"
          ? [{ googleSearch: {} }]
          : [{ codeExecution: {} }];

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: TEXT_MODEL,
          contents: [
            `Active GeoAI Module: ${topicTitle || "GIS, Remote Sensing & GeoAI"}`,
            `Preferred explanation language: ${language || "English"}`,
            `Learner Request: ${prompt.trim()}`,
          ].join("\n\n"),
          config: {
            systemInstruction:
              "You are a senior Geospatial AI, Remote Sensing, and GIS engineer mentoring a student. Explain physical principles, spectral/SAR equations, Google Earth Engine (JavaScript/Python), and GeoPandas/Rasterio/Shapely workflows clearly. When code execution is enabled, write clean Python verification scripts and run them.",
            tools,
          },
        })
      );

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const textChunks: string[] = [];
      const executedBlocks: Array<{
        kind: "code" | "output";
        language?: string;
        content: string;
        outcome?: string;
      }> = [];

      for (const part of parts) {
        if (part.text) textChunks.push(part.text);
        if (part.executableCode?.code) {
          executedBlocks.push({
            kind: "code",
            language: part.executableCode.language || "PYTHON",
            content: part.executableCode.code,
          });
        }
        if (part.codeExecutionResult?.output) {
          executedBlocks.push({
            kind: "output",
            outcome: part.codeExecutionResult.outcome || "OUTCOME_OK",
            content: part.codeExecutionResult.output,
          });
        }
      }

      const groundingChunks =
        response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const sources = groundingChunks
        .map((chunk) => chunk.web)
        .filter((w): w is { uri?: string; title?: string } => {
          if (!w?.uri) return false;
          try {
            const parsed = new URL(w.uri);
            return parsed.protocol === "https:" || parsed.protocol === "http:";
          } catch {
            return false;
          }
        })
        .map((w) => ({
          uri: w.uri as string,
          title: w.title || w.uri || "Reference",
        }));

      res.json({
        answer: (textChunks.join("\n\n") || response.text || "").trim(),
        executedBlocks,
        sources,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  const ALLOWED_TTS_VOICES = new Set([
    "Zephyr",
    "Puck",
    "Charon",
    "Kore",
    "Fenrir",
  ]);

  router.post("/ncert/speak", async (req, res) => {
    try {
      const { text, language, voiceName } = (req.body || {}) as {
        text?: string;
        language?: string;
        voiceName?: string;
      };

      if (!text || typeof text !== "string" || !text.trim()) {
        res.status(400).json({ error: "Missing text to narrate." });
        return;
      }

      const targetLang = (language || "English").trim().slice(0, 40);
      const selectedVoice =
        voiceName && ALLOWED_TTS_VOICES.has(voiceName) ? voiceName : "Zephyr";

      const speakable = text
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/\\text\{([^}]+)\}/g, "$1")
        .replace(/\\rightarrow|\\to/g, " gives ")
        .replace(/\\times/g, " times ")
        .replace(/[$#*`_~>]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 2200);

      if (!speakable) {
        res.status(400).json({ error: "Text is empty after formatting." });
        return;
      }

      const ttsAi = getTtsAi();
      const response = await withGeminiRetry(() =>
        ttsAi.models.generateContent({
          model: TTS_MODEL,
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: speakable,
                  speechMetadata: {
                    style: `Warm, clear NCERT school teacher narrating naturally in ${targetLang}`,
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: selectedVoice },
              },
            },
          },
        })
      );

      const audioBase64 =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!audioBase64) {
        res
          .status(502)
          .json({ error: "Gemini TTS did not return audio data. Please retry." });
        return;
      }

      res.json({
        audioBase64,
        mimeType: "audio/wav",
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  router.post("/ncert/study-kit", async (req, res) => {
    try {
      const { mode, bookTitle, chapterTitle, chapterText, language } = (req.body ||
        {}) as {
        mode?: "flashcards" | "notes";
        bookTitle?: string;
        chapterTitle?: string;
        chapterText?: string;
        language?: string;
      };

      const targetLang = (language || "English").trim().slice(0, 40);
      const safeBook = (bookTitle || "NCERT Textbook").trim().slice(0, 120);
      const safeChapter = (chapterTitle || "NCERT Chapter").trim().slice(0, 120);
      const excerpt =
        typeof chapterText === "string" && chapterText.trim().length > 40
          ? `Chapter Reference Content:\n${chapterText.slice(0, 45000)}`
          : `Use standard NCERT curriculum knowledge for ${safeBook} — ${safeChapter}.`;

      const ai = getAi();

      if (mode === "notes") {
        const response = await withGeminiRetry(() =>
          ai.models.generateContent({
            model: TEXT_MODEL,
            contents: [
              `Create a crisp, high-yield NCERT exam revision cheat sheet in ${targetLang} for "${safeBook} — ${safeChapter}".`,
              `Use clean LaTeX ($...$) for any chemical equations or math formulas.`,
              excerpt,
            ].join("\n\n"),
            config: {
              systemInstruction:
                "You are an expert NCERT curriculum educator creating concise, exam-ready one-page revision sheets.",
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  keyEquations: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        label: { type: Type.STRING },
                        expression: { type: Type.STRING },
                        meaning: { type: Type.STRING },
                      },
                      required: ["label", "expression", "meaning"],
                    },
                  },
                  examTraps: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  quickPoints: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: [
                  "title",
                  "summary",
                  "keyEquations",
                  "examTraps",
                  "quickPoints",
                ],
              },
            },
          })
        );

        const parsed = JSON.parse((response.text ?? "{}").trim());
        res.json({ ok: true, mode: "notes", data: parsed });
        return;
      }

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: TEXT_MODEL,
          contents: [
            `Generate 8 active-recall study flashcards in ${targetLang} for "${safeBook} — ${safeChapter}".`,
            `Cover core definitions, formulas/equations (in clean LaTeX $...$), everyday observations, and high-frequency board exam concepts.`,
            excerpt,
          ].join("\n\n"),
          config: {
            systemInstruction:
              "You are an expert NCERT study coach creating concise, high-retention active-recall flashcards.",
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                cards: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      front: { type: Type.STRING },
                      back: { type: Type.STRING },
                      tag: { type: Type.STRING },
                      difficulty: { type: Type.STRING },
                    },
                    required: ["id", "front", "back", "tag", "difficulty"],
                  },
                },
              },
              required: ["title", "cards"],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? "{}").trim());
      res.json({ ok: true, mode: "flashcards", data: parsed });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  const ALLOWED_IMAGE_MIME = new Set([
    "image/png",
    "image/jpeg",
    "image/webp",
  ]);

  router.post("/ncert/solve-image", async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType,
        question,
        bookTitle,
        chapterTitle,
        language,
      } = (req.body || {}) as {
        imageBase64?: string;
        mimeType?: string;
        question?: string;
        bookTitle?: string;
        chapterTitle?: string;
        language?: string;
      };

      if (!imageBase64 || typeof imageBase64 !== "string") {
        res.status(400).json({ error: "Missing image data." });
        return;
      }

      const safeMime =
        typeof mimeType === "string" && ALLOWED_IMAGE_MIME.has(mimeType)
          ? mimeType
          : "image/jpeg";
      const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, "");
      const decodedBytes = Buffer.from(cleanBase64, "base64").byteLength;
      if (decodedBytes === 0 || decodedBytes > 8 * 1024 * 1024) {
        res.status(400).json({
          error: "Image must be non-empty and under 8 MB.",
        });
        return;
      }

      const targetLang = (language || "English").trim().slice(0, 40);
      const userPrompt =
        question && question.trim()
          ? question.trim()
          : "Read this textbook question, equation, or diagram carefully and explain or solve it step-by-step according to the NCERT curriculum.";

      const ai = getAi();
      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: TEXT_MODEL,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: safeMime,
                  data: cleanBase64,
                },
              },
              {
                text: [
                  `Context: ${bookTitle || "NCERT Textbook"} — ${chapterTitle || "Chapter"}.`,
                  `Respond in ${targetLang} using clean Markdown and LaTeX ($...$) for formulas and chemical equations.`,
                  `Student Request: ${userPrompt}`,
                ].join("\n"),
              },
            ],
          },
          config: {
            systemInstruction:
              "You are an NCERT Smart Tutor analyzing a student's uploaded textbook photo, diagram, or handwritten question. Transcribe the visible problem briefly, then provide a clear step-by-step NCERT-aligned solution and final answer.",
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      res.json({
        answer: (
          response.text || "I could not analyze that image. Please try a clearer photo."
        ).trim(),
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  return router;
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: "22mb" }));

  const router = createApiRouter();
  app.use("/api", router);
  // Fallback mount at root in case a serverless proxy strips the /api prefix.
  app.use("/", router);

  app.use((_req, res) => {
    res.status(404).json({ ok: false, error: "API endpoint not found." });
  });

  return app;
}
