import { useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Layers,
  Loader2,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { FormattedProse } from "./FormattedProse";

interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  tag: string;
  difficulty: string;
}

interface RevisionNotesData {
  title: string;
  summary: string;
  keyEquations: Array<{
    label: string;
    expression: string;
    meaning: string;
  }>;
  examTraps: string[];
  quickPoints: string[];
}

interface AiStudyKitProps {
  bookTitle: string;
  chapterTitle: string;
  chapterText: string;
  language: string;
}

export function AiStudyKit({
  bookTitle,
  chapterTitle,
  chapterText,
  language,
}: AiStudyKitProps) {
  const [kitView, setKitView] = useState<"flashcards" | "notes">("flashcards");

  const [cardsTitle, setCardsTitle] = useState("");
  const [cards, setCards] = useState<FlashcardItem[]>([]);
  const [cardIndex, setCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [masteredIds, setMasteredIds] = useState<Set<string>>(new Set());

  const [notesData, setNotesData] = useState<RevisionNotesData | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generateKit = async (mode: "flashcards" | "notes") => {
    setIsLoading(true);
    setError(null);
    setKitView(mode);

    try {
      const res = await fetch("/api/ncert/study-kit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          bookTitle,
          chapterTitle,
          chapterText,
          language,
        }),
      });

      const raw = await res.text();
      let payload: {
        ok?: boolean;
        error?: string;
        data?: {
          title?: string;
          cards?: FlashcardItem[];
        } & Partial<RevisionNotesData>;
      } | null = null;
      try {
        payload = JSON.parse(raw);
      } catch {
        payload = null;
      }

      if (!res.ok || !payload || payload.error || !payload.data) {
        const snippet = raw.replace(/<[^>]+>/g, " ").trim().slice(0, 120);
        setError(
          payload?.error ||
            `Could not generate study kit (HTTP ${res.status})${snippet ? `: ${snippet}` : "."}`
        );
        return;
      }

      if (mode === "flashcards") {
        const nextCards = Array.isArray(payload.data.cards)
          ? payload.data.cards
          : [];
        setCardsTitle(payload.data.title || `${chapterTitle} Flashcards`);
        setCards(nextCards);
        setCardIndex(0);
        setIsFlipped(false);
        setMasteredIds(new Set());
      } else {
        setNotesData({
          title: payload.data.title || `${chapterTitle} Revision Sheet`,
          summary: payload.data.summary || "",
          keyEquations: Array.isArray(payload.data.keyEquations)
            ? payload.data.keyEquations
            : [],
          examTraps: Array.isArray(payload.data.examTraps)
            ? payload.data.examTraps
            : [],
          quickPoints: Array.isArray(payload.data.quickPoints)
            ? payload.data.quickPoints
            : [],
        });
      }
    } catch {
      setError("Network error while generating AI study material.");
    } finally {
      setIsLoading(false);
    }
  };

  const activeCard = cards[cardIndex];
  const toggleMastered = (id: string) => {
    setMasteredIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="flex flex-1 flex-col overflow-y-auto p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setKitView("flashcards")}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              kitView === "flashcards"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-50"
                : "text-slate-600 dark:text-slate-400"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Flashcards</span>
          </button>
          <button
            type="button"
            onClick={() => setKitView("notes")}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              kitView === "notes"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-50"
                : "text-slate-600 dark:text-slate-400"
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Revision Sheet</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void generateKit(kitView)}
          disabled={isLoading}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
        >
          {isLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span>
            {isLoading
              ? "Generating..."
              : kitView === "flashcards"
              ? cards.length > 0
                ? "New Deck"
                : "Generate Flashcards"
              : notesData
              ? "Refresh Sheet"
              : "Generate Revision Sheet"}
          </span>
        </button>
      </div>

      {error ? (
        <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </p>
      ) : null}

      {isLoading ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 py-14 text-slate-500 dark:text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin text-sky-600" />
          <p className="text-xs font-medium">
            Building {kitView === "flashcards" ? "active-recall flashcards" : "one-page exam sheet"} in {language}...
          </p>
        </div>
      ) : kitView === "flashcards" ? (
        cards.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-3 py-12 text-center">
            <Layers className="h-8 w-8 text-sky-600 dark:text-sky-400" />
            <h3 className="font-display mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              AI Active-Recall Flashcards
            </h3>
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Turn <strong>{chapterTitle}</strong> into 8 interactive flip-cards
              covering definitions, balanced equations, and board-exam questions
              in {language}.
            </p>
            <button
              type="button"
              onClick={() => void generateKit("flashcards")}
              className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Create 8 Flashcards</span>
            </button>
          </div>
        ) : activeCard ? (
          <div className="mt-4 flex flex-1 flex-col justify-between gap-4">
            <div>
              <div className="mb-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="truncate font-medium">{cardsTitle}</span>
                <span className="tabular-nums shrink-0 font-semibold text-emerald-700 dark:text-emerald-400">
                  {masteredIds.size} / {cards.length} Mastered
                </span>
              </div>

              <button
                type="button"
                onClick={() => setIsFlipped((f) => !f)}
                className="flex min-h-[240px] w-full cursor-pointer flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/80 p-5 text-left transition-colors hover:border-sky-400 dark:border-slate-700 dark:bg-slate-950/70 dark:hover:border-sky-600"
              >
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <span>
                    {isFlipped ? "ANSWER & EXPLANATION" : "QUESTION PROMPT"} ·{" "}
                    {activeCard.tag}
                  </span>
                  <span>{activeCard.difficulty}</span>
                </div>

                <div className="my-4">
                  <FormattedProse
                    text={isFlipped ? activeCard.back : activeCard.front}
                    className={
                      isFlipped
                        ? "text-sm text-slate-800 dark:text-slate-100"
                        : "text-[15px] font-medium text-slate-900 dark:text-white"
                    }
                  />
                </div>

                <p className="text-[11px] font-medium text-sky-700 dark:text-sky-400">
                  {isFlipped
                    ? "Tap card to see prompt again"
                    : "Tap card to reveal answer"}
                </p>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCardIndex((i) => Math.max(0, i - 1));
                    setIsFlipped(false);
                  }}
                  disabled={cardIndex === 0}
                  className="cursor-pointer rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
                  aria-label="Previous flashcard"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="tabular-nums text-xs font-medium text-slate-600 dark:text-slate-300">
                  {cardIndex + 1} / {cards.length}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCardIndex((i) => Math.min(cards.length - 1, i + 1));
                    setIsFlipped(false);
                  }}
                  disabled={cardIndex >= cards.length - 1}
                  className="cursor-pointer rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
                  aria-label="Next flashcard"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsFlipped((f) => !f)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Flip</span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleMastered(activeCard.id)}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    masteredIds.has(activeCard.id)
                      ? "bg-emerald-600 text-white"
                      : "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>
                    {masteredIds.has(activeCard.id) ? "Mastered" : "Mark Known"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        ) : null
      ) : !notesData ? (
        <div className="flex flex-1 flex-col items-center justify-center px-3 py-12 text-center">
          <FileSpreadsheet className="h-8 w-8 text-sky-600 dark:text-sky-400" />
          <h3 className="font-display mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
            AI One-Page Revision Sheet
          </h3>
          <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Generate a crisp exam cheat sheet for <strong>{chapterTitle}</strong>{" "}
            with key formulas/equations, common exam traps, and rapid-fire
            takeaways in {language}.
          </p>
          <button
            type="button"
            onClick={() => void generateKit("notes")}
            className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Generate Cheat Sheet</span>
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {notesData.title}
            </h3>
            <div className="mt-2">
              <FormattedProse text={notesData.summary} className="text-xs" />
            </div>
          </div>

          {notesData.keyEquations.length > 0 ? (
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Key Equations &amp; Formulas
              </h4>
              <div className="space-y-2">
                {notesData.keyEquations.map((eq, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/40"
                  >
                    <p className="text-xs font-semibold text-sky-800 dark:text-sky-300">
                      {eq.label}
                    </p>
                    <div className="mt-1">
                      <FormattedProse text={eq.expression} className="text-sm" />
                    </div>
                    <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                      <FormattedProse text={eq.meaning} inline />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {notesData.examTraps.length > 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5 dark:border-amber-900/60 dark:bg-amber-950/30">
              <h4 className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                Common Exam Traps to Avoid
              </h4>
              <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs text-amber-950 dark:text-amber-100">
                {notesData.examTraps.map((trap, i) => (
                  <li key={i}>
                    <FormattedProse text={trap} inline />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {notesData.quickPoints.length > 0 ? (
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Rapid-Fire Revision Points
              </h4>
              <ul className="list-disc space-y-1.5 pl-5 text-xs text-slate-700 marker:text-sky-600 dark:text-slate-200">
                {notesData.quickPoints.map((pt, i) => (
                  <li key={i}>
                    <FormattedProse text={pt} inline />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
