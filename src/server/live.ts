import type { Server } from "node:http";
import { Modality, type LiveServerMessage } from "@google/genai";
import { WebSocket, WebSocketServer } from "ws";
import { getAi, LIVE_MODEL } from "./gemini.ts";

interface LiveStartConfig {
  workspace: "ncert" | "geoai";
  language: string;
  voiceName: string;
  lineByLine?: boolean;
  bookTitle?: string;
  chapterTitle?: string;
  chapterText?: string;
  currentLineIndex?: number;
  currentLineText?: string;
  geoTopic?: string;
}

const ALLOWED_VOICES = new Set(["Zephyr", "Puck", "Charon", "Kore", "Fenrir"]);

function buildLiveSystemInstruction(cfg: LiveStartConfig): string {
  const lang = cfg.language || "English";

  if (cfg.workspace === "geoai") {
    return [
      `You are VidyaGeo Live Mentor, an expert educator in GIS, Remote Sensing, Synthetic Aperture Radar (SAR), Google Earth Engine, and GeoAI.`,
      `Respond naturally in ${lang} unless the student asks to switch languages.`,
      `Keep spoken responses conversational, clear, and concise (2 to 4 sentences per turn) so the student can interrupt anytime to ask questions.`,
      cfg.geoTopic ? `Current GeoAI Lab module: ${cfg.geoTopic}.` : "",
      `Explain equations, physical intuition (like NDVI, backscatter, electromagnetic wavelengths), and Python/GEE workflows step by step.`,
    ]
      .filter(Boolean)
      .join("\n");
  }

  const excerpt = (cfg.chapterText || "").slice(0, 12000);
  const lineModeInstructions = cfg.lineByLine
    ? `LINE-BY-LINE TUTOR MODE: Read or paraphrase one paragraph at a time in ${lang}, explain the key concept clearly in plain language, and pause to ask a brief check-in question ("Does that make sense, or should I clarify anything before we continue?"). Wait for the student to reply or ask a doubt before moving on.`
    : `Explain concepts clearly in ${lang} in short, engaging turns so the student can interrupt anytime.`;

  return [
    `You are VidyaGeo NCERT Voice Tutor, a warm, encouraging school teacher.`,
    `Always speak in ${lang} (using natural everyday terminology alongside standard scientific/textbook terms when helpful).`,
    lineModeInstructions,
    cfg.bookTitle ? `Book: ${cfg.bookTitle}` : "",
    cfg.chapterTitle ? `Chapter: ${cfg.chapterTitle}` : "",
    excerpt ? `Chapter Reference Text:\n${excerpt}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function safeSend(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachLiveWebSocket(server: Server): void {
  const wss = new WebSocketServer({ server, path: "/ws/live" });

  wss.on("connection", (clientWs) => {
    let liveSession: Awaited<
      ReturnType<ReturnType<typeof getAi>["live"]["connect"]>
    > | null = null;
    let closed = false;

    const closeAll = () => {
      if (closed) return;
      closed = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
    };

    clientWs.on("close", closeAll);
    clientWs.on("error", closeAll);

    clientWs.on("message", async (raw) => {
      let msg: {
        type: string;
        config?: LiveStartConfig;
        data?: string;
        text?: string;
        lineIndex?: number;
        lineText?: string;
        language?: string;
      };

      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (msg.type === "start" && msg.config) {
        try {
          const ai = getAi();
          const cfg = msg.config;
          const voiceName = ALLOWED_VOICES.has(cfg.voiceName)
            ? cfg.voiceName
            : "Zephyr";

          const session = await ai.live.connect({
            model: LIVE_MODEL,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction: buildLiveSystemInstruction(cfg),
            },
            callbacks: {
              onmessage: (message: LiveServerMessage) => {
                if (closed) return;
                const content = message.serverContent;
                if (!content) return;

                if (content.inputTranscription?.text) {
                  safeSend(clientWs, {
                    type: "input_transcript",
                    text: content.inputTranscription.text,
                  });
                }

                if (content.outputTranscription?.text) {
                  safeSend(clientWs, {
                    type: "output_transcript",
                    text: content.outputTranscription.text,
                  });
                }

                for (const part of content.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    safeSend(clientWs, {
                      type: "audio",
                      data: part.inlineData.data,
                    });
                  }
                }

                if (content.interrupted) {
                  safeSend(clientWs, { type: "interrupted" });
                }

                if (content.turnComplete) {
                  safeSend(clientWs, { type: "turn_complete" });
                }
              },
              onerror: (err: unknown) => {
                const message =
                  err instanceof Error ? err.message : "Live session error.";
                safeSend(clientWs, { type: "error", message });
                closeAll();
              },
              onclose: () => {
                safeSend(clientWs, { type: "closed" });
                closeAll();
              },
            },
          });

          if (closed) {
            session.close();
            return;
          }

          liveSession = session;
          safeSend(clientWs, { type: "ready" });

          const lang = cfg.language || "English";
          if (cfg.workspace === "ncert") {
            if (cfg.currentLineText && cfg.currentLineText.trim()) {
              liveSession.sendRealtimeInput({
                text: `Greet the student warmly in ${lang} in one short sentence, then read and explain Paragraph ${(cfg.currentLineIndex ?? 0) + 1} clearly in ${lang}: "${cfg.currentLineText.slice(0, 1500)}"`,
              });
            } else {
              liveSession.sendRealtimeInput({
                text: `Greet the student warmly in ${lang}, briefly introduce yourself as their NCERT Voice Tutor, and invite them to load any chapter or ask a textbook question right away.`,
              });
            }
          } else {
            liveSession.sendRealtimeInput({
              text: `Greet the student warmly in ${lang} and briefly introduce the GeoAI topic "${cfg.geoTopic || "GIS & Remote Sensing"}", then invite their first question.`,
            });
          }
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : "Failed to start Gemini Live session.";
          safeSend(clientWs, { type: "error", message });
          closeAll();
        }
        return;
      }

      if (!liveSession) return;

      if (msg.type === "audio" && msg.data) {
        liveSession.sendRealtimeInput({
          audio: { data: msg.data, mimeType: "audio/pcm;rate=16000" },
        });
      } else if (msg.type === "text" && msg.text) {
        liveSession.sendRealtimeInput({ text: msg.text });
      } else if (msg.type === "line_context" && msg.lineText) {
        const lang = msg.language || "English";
        liveSession.sendRealtimeInput({
          text: `Now move to Paragraph ${(msg.lineIndex ?? 0) + 1} and explain it clearly in ${lang}, then check if the student has any questions: "${msg.lineText.slice(0, 1500)}"`,
        });
      } else if (msg.type === "stop") {
        closeAll();
      }
    });
  });
}
