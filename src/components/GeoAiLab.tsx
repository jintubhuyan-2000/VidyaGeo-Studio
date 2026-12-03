import { useMemo, useState } from "react";
import {
  Code2,
  ExternalLink,
  Globe,
  Loader2,
  Moon,
  Play,
  Send,
  Sun,
  Terminal,
  Volume2,
} from "lucide-react";
import { GEOAI_TOPICS, GEOAI_TRACKS, type GeoTopic } from "../data/geoaiCatalog";
import { SUPPORTED_LANGUAGES } from "../data/ncertCatalog";
import type { StartVoiceOptions, VoiceStatus } from "../hooks/useGeminiLive";
import { FormattedProse } from "./FormattedProse";

interface ExecutedBlock {
  kind: "code" | "output";
  language?: string;
  content: string;
  outcome?: string;
}

interface MentorTurn {
  id: string;
  role: "user" | "model";
  text: string;
  toolMode?: "code_execution" | "web_search";
  executedBlocks?: ExecutedBlock[];
  sources?: Array<{ uri: string; title: string }>;
}

interface GeoAiLabProps {
  language: string;
  onLanguageChange: (lang: string) => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onTakeTopicQuiz: (topicId: string) => void;
  selectedVoice: string;
  voiceStatus: VoiceStatus;
  onStartGeoVoice: (opts: StartVoiceOptions) => Promise<void>;
  onStopVoice: () => void;
}

export function GeoAiLab({
  language,
  onLanguageChange,
  theme,
  onToggleTheme,
  onTakeTopicQuiz,
  selectedVoice,
  voiceStatus,
  onStartGeoVoice,
  onStopVoice,
}: GeoAiLabProps) {
  const [selectedTrack, setSelectedTrack] = useState<GeoTopic["track"]>(
    GEOAI_TRACKS[0]
  );
  const topicsInTrack = useMemo(
    () => GEOAI_TOPICS.filter((t) => t.track === selectedTrack),
    [selectedTrack]
  );
  const [selectedTopicId, setSelectedTopicId] = useState<string>(
    GEOAI_TOPICS[0].id
  );
  const activeTopic = useMemo(
    () =>
      GEOAI_TOPICS.find((t) => t.id === selectedTopicId) ||
      topicsInTrack[0] ||
      GEOAI_TOPICS[0],
    [selectedTopicId, topicsInTrack]
  );

  const [toolMode, setToolMode] = useState<"code_execution" | "web_search">(
    "code_execution"
  );
  const [promptInput, setPromptInput] = useState("");
  const [turns, setTurns] = useState<MentorTurn[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleTrackSelect = (track: GeoTopic["track"]) => {
    setSelectedTrack(track);
    const first = GEOAI_TOPICS.find((t) => t.track === track);
    if (first) setSelectedTopicId(first.id);
  };

  const askMentor = async (
    rawPrompt: string,
    overrideMode?: "code_execution" | "web_search"
  ) => {
    const clean = rawPrompt.trim();
    if (!clean || isLoading) return;

    const modeToUse = overrideMode || toolMode;
    setTurns((prev) => [
      ...prev,
      { id: `${Date.now()}-u`, role: "user", text: clean },
    ]);
    setPromptInput("");
    setError(null);
    setIsLoading(true);

    try {
      const res = await fetch("/api/geoai/mentor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: clean,
          topicTitle: `${activeTopic.track} — ${activeTopic.title}`,
          toolMode: modeToUse,
          language,
        }),
      });
      const rawText = await res.text();
      let data: {
        answer?: string;
        executedBlocks?: ExecutedBlock[];
        sources?: Array<{ uri: string; title: string }>;
        error?: string;
      } | null = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }

      if (!res.ok || !data || data.error) {
        const snippet = rawText.replace(/<[^>]+>/g, " ").trim().slice(0, 120);
        setError(
          data?.error ||
            `GeoAI Mentor request failed (HTTP ${res.status})${snippet ? `: ${snippet}` : "."}`
        );
        return;
      }

      setTurns((prev) => [
        ...prev,
        {
          id: `${Date.now()}-m`,
          role: "model",
          text: data.answer || "",
          toolMode: modeToUse,
          executedBlocks: data.executedBlocks || [],
          sources: data.sources || [],
        },
      ]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Network error while contacting GeoAI Mentor."
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-50">
              GIS, Remote Sensing &amp; GeoAI Lab
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Explore satellite physics, Python spatial workflows, Google Earth
              Engine scripts, and live Gemini Code Execution.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="GeoAI language"
              value={language}
              onChange={(e) => onLanguageChange(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              {theme === "dark" ? (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span>Dark</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                voiceStatus === "live"
                  ? onStopVoice()
                  : void onStartGeoVoice({
                      workspace: "geoai",
                      language,
                      voiceName: selectedVoice,
                      geoTopic: activeTopic.title,
                    })
              }
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition-colors ${
                voiceStatus === "live"
                  ? "bg-rose-600 hover:bg-rose-700"
                  : "bg-sky-700 hover:bg-sky-800 dark:bg-sky-600"
              }`}
            >
              <Volume2 className="h-3.5 w-3.5" />
              <span>
                {voiceStatus === "live"
                  ? "Stop Voice Mentor"
                  : "Discuss by Voice"}
              </span>
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          {GEOAI_TRACKS.map((track) => {
            const active = selectedTrack === track;
            return (
              <button
                key={track}
                type="button"
                onClick={() => handleTrackSelect(track)}
                className={`cursor-pointer whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                  active
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                }`}
              >
                {track}
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        <section className="flex flex-col gap-5 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Modules in {selectedTrack}
            </h2>
            <div className="mt-3 space-y-2">
              {topicsInTrack.map((topic) => {
                const isSelected = topic.id === activeTopic.id;
                return (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => setSelectedTopicId(topic.id)}
                    className={`w-full cursor-pointer rounded-lg border p-3.5 text-left transition-colors ${
                      isSelected
                        ? "border-sky-500 bg-sky-50/70 dark:border-sky-600 dark:bg-sky-950/50"
                        : "border-slate-200 bg-slate-50/50 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/40"
                    }`}
                  >
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {topic.title}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {topic.summary}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {activeTopic.keyFormulaOrStack}
                </p>
                <h3 className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Starter Workflow ({activeTopic.codeLanguage})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onTakeTopicQuiz(activeTopic.id)}
                className="cursor-pointer whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                Take Topic Quiz
              </button>
            </div>

            <pre className="font-mono-code mt-3 overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4 text-xs leading-6 text-slate-100">
              <code>{activeTopic.starterCode}</code>
            </pre>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  void askMentor(
                    `Run and verify the numerical calculations from this starter workflow, then explain each step:\n\n\`\`\`${activeTopic.codeLanguage}\n${activeTopic.starterCode}\n\`\`\``,
                    "code_execution"
                  )
                }
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 dark:bg-sky-600"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Execute &amp; Explain via Gemini</span>
              </button>
            </div>
          </div>
        </section>

        <section className="flex min-h-[640px] flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                GeoAI Technical Mentor
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Active module: {activeTopic.title}
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setToolMode("code_execution")}
                className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  toolMode === "code_execution"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-50"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>Python Code Execution</span>
              </button>
              <button
                type="button"
                onClick={() => setToolMode("web_search")}
                className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  toolMode === "web_search"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-50"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                <span>Search Grounding</span>
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {turns.length === 0 ? (
              <div className="space-y-4 py-4">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Ask for runnable GeoPandas, Rasterio, Google Earth Engine, or
                  PyTorch GeoAI workflows, or click a curated lab prompt below:
                </p>
                <div className="space-y-2">
                  {activeTopic.mentorPrompts.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => void askMentor(p)}
                      className="block w-full cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-left text-xs font-medium text-slate-800 transition-colors hover:border-sky-300 hover:bg-sky-50/70 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:border-sky-800"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              turns.map((turn) => (
                <div
                  key={turn.id}
                  className={`rounded-xl p-4 ${
                    turn.role === "user"
                      ? "ml-8 bg-sky-50 text-slate-900 dark:bg-sky-950/50 dark:text-slate-100"
                      : "border border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/60"
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold">
                      {turn.role === "user" ? "Researcher" : "GeoAI Mentor"}
                    </span>
                    {turn.toolMode ? (
                      <span>
                        {turn.toolMode === "code_execution"
                          ? "Code Execution"
                          : "Google Search Grounded"}
                      </span>
                    ) : null}
                  </div>

                  {turn.role === "user" ? (
                    <p className="text-sm leading-relaxed">{turn.text}</p>
                  ) : (
                    <div className="space-y-3">
                      <FormattedProse text={turn.text} />

                      {turn.executedBlocks && turn.executedBlocks.length > 0 ? (
                        <div className="space-y-2 pt-2">
                          {turn.executedBlocks.map((blk, bIdx) => (
                            <div
                              key={`${turn.id}-blk-${bIdx}`}
                              className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950"
                            >
                              <div className="flex items-center gap-2 border-b border-slate-800 px-3 py-1.5 text-[11px] font-medium text-slate-300">
                                <Terminal className="h-3.5 w-3.5 text-sky-400" />
                                <span>
                                  {blk.kind === "code"
                                    ? `Executed ${blk.language || "Python"}`
                                    : `Execution Output (${blk.outcome || "OK"})`}
                                </span>
                              </div>
                              <pre className="font-mono-code overflow-x-auto p-3 text-xs leading-5 text-slate-100">
                                <code>{blk.content}</code>
                              </pre>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {turn.sources && turn.sources.length > 0 ? (
                        <div className="border-t border-slate-200 pt-2.5 dark:border-slate-800">
                          <p className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Verified Sources
                          </p>
                          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                            {turn.sources.map((src, sIdx) => (
                              <a
                                key={`${turn.id}-src-${sIdx}`}
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs text-sky-700 hover:underline dark:text-sky-400"
                              >
                                <span className="max-w-[260px] truncate">
                                  {src.title}
                                </span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              ))
            )}

            {isLoading ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
                <span>
                  {toolMode === "code_execution"
                    ? "Running Python verification via Gemini Code Execution..."
                    : "Searching geospatial documentation..."}
                </span>
              </div>
            ) : null}

            {error ? (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                {error}
              </p>
            ) : null}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void askMentor(promptInput);
            }}
            className="border-t border-slate-200 p-4 dark:border-slate-800"
          >
            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void askMentor(promptInput);
                  }
                }}
                placeholder={`Ask about ${activeTopic.title}, request a Python/GEE script, or verify a formula...`}
                className="flex-1 resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={isLoading || !promptInput.trim()}
                aria-label="Send GeoAI prompt"
                className="inline-flex h-10 cursor-pointer items-center justify-center rounded-lg bg-sky-700 px-4 text-white hover:bg-sky-800 disabled:opacity-40 dark:bg-sky-600"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
