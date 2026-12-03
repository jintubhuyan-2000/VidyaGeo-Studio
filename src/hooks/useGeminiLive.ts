import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceStatus = "idle" | "connecting" | "live" | "error";

export interface VoiceTranscriptEntry {
  id: string;
  speaker: "student" | "tutor";
  text: string;
  timestamp: string;
}

export interface StartVoiceOptions {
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

function pcmFloat32ToBase64(float32: Float32Array): string {
  const buffer = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToFloat32Pcm(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const floats = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    floats[i] = view.getInt16(i * 2, true) / 32768;
  }
  return floats;
}

async function tryAcquireMicrophone(): Promise<{
  stream: MediaStream | null;
  notice: string | null;
}> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    return {
      stream: null,
      notice:
        "Microphone capture is unavailable here. Active in Listen & Type mode — you will hear the tutor speak and can reply via text.",
    };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    return { stream, notice: null };
  } catch {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      return { stream, notice: null };
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : "No audio input device found";
      return {
        stream: null,
        notice: `No microphone detected (${reason}). Active in Listen & Type mode — you will hear the tutor speak and can reply via text.`,
      };
    }
  }
}

export function useGeminiLive(onAdvanceLine?: () => void) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [isMuted, setIsMuted] = useState(false);
  const [hasMicrophone, setHasMicrophone] = useState(false);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<VoiceTranscriptEntry[]>([]);
  const [isTutorSpeaking, setIsTutorSpeaking] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isMutedRef = useRef(false);
  const playbackRateRef = useRef(1);
  const onAdvanceLineRef = useRef(onAdvanceLine);

  useEffect(() => {
    onAdvanceLineRef.current = onAdvanceLine;
  }, [onAdvanceLine]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    playbackRateRef.current = playbackRate;
  }, [playbackRate]);

  const stopQueuedAudio = useCallback(() => {
    for (const source of activeSourcesRef.current) {
      try {
        source.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setIsTutorSpeaking(false);
  }, []);

  const appendTranscript = useCallback(
    (speaker: "student" | "tutor", delta: string) => {
      const clean = delta;
      if (!clean) return;
      const now = new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
      setTranscripts((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.speaker === speaker) {
          return [
            ...prev.slice(0, -1),
            { ...last, text: `${last.text}${clean}`, timestamp: now },
          ];
        }
        return [
          ...prev.slice(-30),
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            speaker,
            text: clean.trimStart(),
            timestamp: now,
          },
        ];
      });
    },
    []
  );

  const attachMicrophonePipeline = useCallback(async (stream: MediaStream) => {
    streamRef.current = stream;
    const inputCtx = new AudioContext({ sampleRate: 16000 });
    if (inputCtx.state === "suspended") {
      await inputCtx.resume();
    }
    inputCtxRef.current = inputCtx;

    const source = inputCtx.createMediaStreamSource(stream);
    const processor = inputCtx.createScriptProcessor(4096, 1, 1);
    processorRef.current = processor;

    source.connect(processor);
    processor.connect(inputCtx.destination);

    processor.onaudioprocess = (e) => {
      if (
        isMutedRef.current ||
        !wsRef.current ||
        wsRef.current.readyState !== WebSocket.OPEN
      ) {
        return;
      }
      const channel = e.inputBuffer.getChannelData(0);
      const b64 = pcmFloat32ToBase64(channel);
      wsRef.current.send(JSON.stringify({ type: "audio", data: b64 }));
    };
  }, []);

  const teardownResources = useCallback(() => {
    stopQueuedAudio();
    try {
      processorRef.current?.disconnect();
    } catch {
      // ignore
    }
    processorRef.current = null;

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }

    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "stop" }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    setHasMicrophone(false);
  }, [stopQueuedAudio]);

  const stopSession = useCallback(() => {
    teardownResources();
    setMicNotice(null);
    setStatus("idle");
  }, [teardownResources]);

  useEffect(() => {
    return () => {
      teardownResources();
    };
  }, [teardownResources]);

  const playPcmChunk = useCallback((base64Audio: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;

    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }

    const floats = base64ToFloat32Pcm(base64Audio);
    if (floats.length === 0) return;

    const buffer = ctx.createBuffer(1, floats.length, 24000);
    buffer.getChannelData(0).set(floats);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = playbackRateRef.current;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.02, nextStartTimeRef.current);
    nextStartTimeRef.current =
      startAt + buffer.duration / playbackRateRef.current;

    activeSourcesRef.current.add(source);
    setIsTutorSpeaking(true);

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setIsTutorSpeaking(false);
      }
    };

    source.start(startAt);
  }, []);

  const startSession = useCallback(
    async (options: StartVoiceOptions) => {
      teardownResources();
      setErrorMessage(null);
      setMicNotice(null);
      setStatus("connecting");

      try {
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        if (outputCtx.state === "suspended") {
          await outputCtx.resume();
        }
        outputCtxRef.current = outputCtx;
        nextStartTimeRef.current = 0;

        const { stream, notice } = await tryAcquireMicrophone();
        if (stream) {
          streamRef.current = stream;
          setHasMicrophone(true);
          setMicNotice(null);
        } else {
          setHasMicrophone(false);
          setMicNotice(notice);
        }

        const protocol = location.protocol === "https:" ? "wss:" : "ws:";
        const ws = new WebSocket(`${protocol}//${location.host}/ws/live`);
        wsRef.current = ws;

        ws.onopen = () => {
          ws.send(JSON.stringify({ type: "start", config: options }));
        };

        ws.onmessage = (event) => {
          const msg = JSON.parse(event.data) as {
            type: string;
            data?: string;
            text?: string;
            message?: string;
          };

          if (msg.type === "ready") {
            setStatus("live");
            if (streamRef.current) {
              void attachMicrophonePipeline(streamRef.current).catch(() => {
                setHasMicrophone(false);
                setMicNotice(
                  "Could not initialize microphone audio processor. Active in Listen & Type mode."
                );
              });
            }
          } else if (msg.type === "audio" && msg.data) {
            playPcmChunk(msg.data);
          } else if (msg.type === "input_transcript" && msg.text) {
            appendTranscript("student", msg.text);
          } else if (msg.type === "output_transcript" && msg.text) {
            appendTranscript("tutor", msg.text);
          } else if (msg.type === "interrupted") {
            stopQueuedAudio();
          } else if (msg.type === "advance_line") {
            onAdvanceLineRef.current?.();
          } else if (msg.type === "error") {
            setErrorMessage(msg.message || "Voice connection error.");
            setStatus("error");
            teardownResources();
          } else if (msg.type === "closed") {
            setStatus((prev) => (prev === "error" ? prev : "idle"));
          }
        };

        ws.onerror = () => {
          setErrorMessage("WebSocket connection to Live Voice Tutor failed.");
          setStatus("error");
          teardownResources();
        };

        ws.onclose = () => {
          setStatus((prev) => (prev === "error" ? prev : "idle"));
        };
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Could not initialize audio output for Voice Tutor.";
        setErrorMessage(msg);
        setStatus("error");
        teardownResources();
      }
    },
    [
      appendTranscript,
      attachMicrophonePipeline,
      playPcmChunk,
      stopQueuedAudio,
      teardownResources,
    ]
  );

  const retryMicrophone = useCallback(async () => {
    const { stream, notice } = await tryAcquireMicrophone();
    if (stream) {
      setHasMicrophone(true);
      setMicNotice(null);
      await attachMicrophonePipeline(stream);
    } else {
      setHasMicrophone(false);
      setMicNotice(notice);
    }
  }, [attachMicrophonePipeline]);

  const sendLineContext = useCallback(
    (lineIndex: number, lineText: string, language: string) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        stopQueuedAudio();
        wsRef.current.send(
          JSON.stringify({
            type: "line_context",
            lineIndex,
            lineText,
            language,
          })
        );
      }
    },
    [stopQueuedAudio]
  );

  const sendTextMessage = useCallback(
    (text: string) => {
      if (
        wsRef.current &&
        wsRef.current.readyState === WebSocket.OPEN &&
        text.trim()
      ) {
        stopQueuedAudio();
        appendTranscript("student", text.trim());
        wsRef.current.send(JSON.stringify({ type: "text", text: text.trim() }));
      }
    },
    [appendTranscript, stopQueuedAudio]
  );

  const toggleMute = useCallback(() => {
    setIsMuted((m) => !m);
  }, []);

  const clearTranscripts = useCallback(() => {
    setTranscripts([]);
  }, []);

  return {
    status,
    isMuted,
    hasMicrophone,
    micNotice,
    playbackRate,
    setPlaybackRate,
    isTutorSpeaking,
    errorMessage,
    transcripts,
    startSession,
    stopSession,
    toggleMute,
    retryMicrophone,
    sendLineContext,
    sendTextMessage,
    clearTranscripts,
  };
}
