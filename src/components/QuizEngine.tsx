import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Loader2,
  Moon,
  RotateCcw,
  Sun,
  XCircle,
} from "lucide-react";
import { GEOAI_TOPICS } from "../data/geoaiCatalog";
import { SUPPORTED_LANGUAGES } from "../data/ncertCatalog";
import { FormattedProse } from "./FormattedProse";
import type { LoadedChapter } from "./NcertWorkspace";

export interface QuizQuestion {
  id: string;
  type: "MCQ" | "True/False" | "Assertion-Reason" | "Short Answer";
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  conceptTag: string;
}

interface ShortGradeResult {
  isCorrect: boolean;
  scoreOutOf10: number;
  feedback: string;
}

interface QuizEngineProps {
  language: string;
  onLanguageChange: (lang: string) => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  loadedChapter: LoadedChapter | null;
  defaultSource?: "ncert" | "geoai";
  defaultGeoTopicId?: string;
}

const QUESTION_TYPES = [
  "MCQ",
  "True/False",
  "Assertion-Reason",
  "Short Answer",
] as const;

export function QuizEngine({
  language,
  onLanguageChange,
  theme,
  onToggleTheme,
  loadedChapter,
  defaultSource = "ncert",
  defaultGeoTopicId,
}: QuizEngineProps) {
  const [sourceMode, setSourceMode] = useState<"ncert" | "geoai">(defaultSource);
  const [selectedGeoTopicId, setSelectedGeoTopicId] = useState<string>(
    defaultGeoTopicId || GEOAI_TOPICS[0].id
  );
  const [customNcertTopic, setCustomNcertTopic] = useState(
    "Class 10 Science — Light: Reflection and Refraction"
  );
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [difficulty, setDifficulty] = useState<string>("Board Exam");
  const [selectedTypes, setSelectedTypes] = useState<string[]>([
    "MCQ",
    "True/False",
    "Assertion-Reason",
  ]);
  const [timerMinutes, setTimerMinutes] = useState<number>(10);

  const [quizTitle, setQuizTitle] = useState<string>("");
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [shortGrades, setShortGrades] = useState<
    Record<string, ShortGradeResult>
  >({});
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isGradingShort, setIsGradingShort] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  useEffect(() => {
    setSourceMode(defaultSource);
  }, [defaultSource]);

  useEffect(() => {
    if (defaultGeoTopicId) {
      setSelectedGeoTopicId(defaultGeoTopicId);
    }
  }, [defaultGeoTopicId]);

  useEffect(() => {
    if (questions.length === 0 || isSubmitted || timerMinutes === 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [questions.length, isSubmitted, timerMinutes]);

  useEffect(() => {
    if (
      questions.length > 0 &&
      !isSubmitted &&
      timerMinutes > 0 &&
      secondsLeft === 0
    ) {
      void handleSubmitQuiz();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft]);

  const toggleType = (type: string) => {
    setSelectedTypes((prev) => {
      if (prev.includes(type)) {
        return prev.length > 1 ? prev.filter((t) => t !== type) : prev;
      }
      return [...prev, type];
    });
  };

  const handleGenerateQuiz = async () => {
    setIsGenerating(true);
    setError(null);
    setIsSubmitted(false);
    setAnswers({});
    setShortGrades({});

    const geoTopic =
      GEOAI_TOPICS.find((t) => t.id === selectedGeoTopicId) || GEOAI_TOPICS[0];
    const topicLabel =
      sourceMode === "geoai"
        ? `${geoTopic.track}: ${geoTopic.title}`
        : loadedChapter
        ? `Class ${loadedChapter.classNum} ${loadedChapter.subject} — ${loadedChapter.chapterTitle}`
        : customNcertTopic;

    try {
      const res = await fetch("/api/ncert/quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspace: sourceMode,
          topicLabel,
          chapterText: sourceMode === "ncert" ? loadedChapter?.rawText || "" : "",
          language,
          questionCount,
          difficulty,
          questionTypes: selectedTypes,
        }),
      });
      const rawText = await res.text();
      let data: {
        quizTitle?: string;
        questions?: QuizQuestion[];
        error?: string;
      } | null = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }

      if (!res.ok || !data || data.error || !Array.isArray(data.questions)) {
        const snippet = rawText.replace(/<[^>]+>/g, " ").trim().slice(0, 120);
        setError(
          data?.error ||
            `Could not generate mock quiz (HTTP ${res.status})${snippet ? `: ${snippet}` : "."}`
        );
        return;
      }

      setQuizTitle(data.quizTitle || topicLabel);
      setQuestions(data.questions);
      setSecondsLeft(timerMinutes * 60);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Network error while generating quiz. Please retry."
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSubmitQuiz = async () => {
    setIsSubmitted(true);
    const shortQs = questions.filter(
      (q) => q.type === "Short Answer" && (answers[q.id] || "").trim().length > 0
    );
    if (shortQs.length === 0) return;

    setIsGradingShort(true);
    try {
      const graded = await Promise.all(
        shortQs.map(async (q) => {
          const res = await fetch("/api/ncert/grade-short", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              question: q.question,
              expectedAnswer: q.correctAnswer,
              studentAnswer: answers[q.id],
              language,
            }),
          });
          const data = (await res.json()) as ShortGradeResult;
          return [q.id, data] as const;
        })
      );
      const map: Record<string, ShortGradeResult> = {};
      for (const [id, result] of graded) {
        map[id] = result;
      }
      setShortGrades(map);
    } catch {
      // keep manual self-review available if grading call fails
    } finally {
      setIsGradingShort(false);
    }
  };

  const isQuestionCorrect = (q: QuizQuestion): boolean => {
    const userAns = (answers[q.id] || "").trim();
    if (!userAns) return false;
    if (q.type === "Short Answer") {
      return Boolean(shortGrades[q.id]?.isCorrect);
    }
    return userAns.toLowerCase() === q.correctAnswer.trim().toLowerCase();
  };

  const scoreCount = isSubmitted
    ? questions.filter((q) => isQuestionCorrect(q)).length
    : 0;

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 lg:px-8">
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-50">
              Mock Test &amp; Random Quiz Engine
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Structured randomized assessments grounded in your NCERT chapter
              or GeoAI Lab topic.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Quiz language"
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
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-3">
            <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Assessment Source
            </label>
            <div className="flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setSourceMode("ncert")}
                className={`flex-1 cursor-pointer rounded-md py-1.5 text-xs font-medium transition-colors ${
                  sourceMode === "ncert"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-50"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                NCERT Chapter
              </button>
              <button
                type="button"
                onClick={() => setSourceMode("geoai")}
                className={`flex-1 cursor-pointer rounded-md py-1.5 text-xs font-medium transition-colors ${
                  sourceMode === "geoai"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-50"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                GeoAI Topic
              </button>
            </div>
          </div>

          <div className="md:col-span-5">
            {sourceMode === "geoai" ? (
              <>
                <label
                  htmlFor="quiz-geo-topic"
                  className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  GIS / RS / GeoAI Topic
                </label>
                <select
                  id="quiz-geo-topic"
                  value={selectedGeoTopicId}
                  onChange={(e) => setSelectedGeoTopicId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {GEOAI_TOPICS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.track}: {t.title}
                    </option>
                  ))}
                </select>
              </>
            ) : loadedChapter ? (
              <div>
                <span className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Loaded Chapter Context
                </span>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100">
                  Class {loadedChapter.classNum} {loadedChapter.subject} ·{" "}
                  {loadedChapter.chapterTitle}
                </div>
              </div>
            ) : (
              <>
                <label
                  htmlFor="quiz-custom-topic"
                  className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  NCERT Chapter or Syllabus Topic
                </label>
                <input
                  id="quiz-custom-topic"
                  type="text"
                  value={customNcertTopic}
                  onChange={(e) => setCustomNcertTopic(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </>
            )}
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="quiz-difficulty"
              className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Difficulty
            </label>
            <select
              id="quiz-difficulty"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="Foundation">Foundation</option>
              <option value="Board Exam">Board Exam</option>
              <option value="Competitive">Competitive (JEE / NEET / GATE)</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="quiz-count"
              className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Questions &amp; Timer
            </label>
            <div className="flex gap-2">
              <select
                id="quiz-count"
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="w-1/2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value={3}>3 Qs</option>
                <option value={5}>5 Qs</option>
                <option value={8}>8 Qs</option>
                <option value={10}>10 Qs</option>
              </select>
              <select
                aria-label="Timer minutes"
                value={timerMinutes}
                onChange={(e) => setTimerMinutes(Number(e.target.value))}
                className="w-1/2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value={5}>5m</option>
                <option value={10}>10m</option>
                <option value={15}>15m</option>
                <option value={0}>Untimed</option>
              </select>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Formats:
            </span>
            {QUESTION_TYPES.map((type) => {
              const active = selectedTypes.includes(type);
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => toggleType(type)}
                  className={`cursor-pointer whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "border-sky-600 bg-sky-50 text-sky-900 dark:border-sky-500 dark:bg-sky-950/60 dark:text-sky-200"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
                  }`}
                >
                  {type}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleGenerateQuiz}
            disabled={isGenerating}
            className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg bg-sky-700 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-sky-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
          >
            {isGenerating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RotateCcw className="h-4 w-4" />
            )}
            <span>
              {isGenerating
                ? "Generating Quiz..."
                : questions.length > 0
                ? "Generate New Random Set"
                : "Generate Mock Test"}
            </span>
          </button>
        </div>

        {error ? (
          <p className="mt-3 text-xs font-medium text-rose-600 dark:text-rose-400">
            {error}
          </p>
        ) : null}
      </section>

      {questions.length > 0 ? (
        <section className="mt-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {difficulty} · {questions.length} Questions · {language}
              </p>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50">
                {quizTitle}
              </h2>
            </div>

            <div className="flex items-center gap-4">
              {timerMinutes > 0 && !isSubmitted ? (
                <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-200">
                  <Clock className="h-4 w-4 text-sky-600" />
                  <span className="tabular-nums">{formatTimer(secondsLeft)}</span>
                </div>
              ) : null}

              {isSubmitted ? (
                <div className="text-right">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Final Score
                  </p>
                  <p className="tabular-nums text-xl font-bold text-slate-900 dark:text-slate-50">
                    {scoreCount} / {questions.length} (
                    {Math.round((scoreCount / questions.length) * 100)}%)
                  </p>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSubmitQuiz()}
                  className="cursor-pointer rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
                >
                  Submit Test
                </button>
              )}
            </div>
          </div>

          {isGradingShort ? (
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
              <span>Evaluating short-answer responses...</span>
            </div>
          ) : null}

          <div className="space-y-4">
            {questions.map((q, idx) => {
              const userVal = answers[q.id] || "";
              const correct = isSubmitted ? isQuestionCorrect(q) : false;

              return (
                <article
                  key={q.id || idx}
                  className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      Question {idx + 1} · {q.type} · {q.conceptTag}
                    </span>

                    {isSubmitted ? (
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          correct
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-rose-700 dark:text-rose-400"
                        }`}
                      >
                        {correct ? (
                          <>
                            <CheckCircle2 className="h-4 w-4" />
                            <span>Correct</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="h-4 w-4" />
                            <span>Needs Review</span>
                          </>
                        )}
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-2.5 text-[15px] font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                    <FormattedProse text={q.question} className="text-[15px] font-medium text-slate-900 dark:text-slate-100" />
                  </div>

                  {q.type === "Short Answer" ? (
                    <div className="mt-3">
                      <textarea
                        rows={3}
                        disabled={isSubmitted}
                        value={userVal}
                        onChange={(e) =>
                          setAnswers((prev) => ({
                            ...prev,
                            [q.id]: e.target.value,
                          }))
                        }
                        placeholder="Write your concise answer here..."
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900 focus:border-sky-600 focus:outline-none disabled:opacity-75 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      {isSubmitted && shortGrades[q.id] ? (
                        <div className="mt-2 text-xs text-slate-700 dark:text-slate-300">
                          <strong>
                            AI Score ({shortGrades[q.id].scoreOutOf10}/10):
                          </strong>{" "}
                          <FormattedProse text={shortGrades[q.id].feedback} inline />
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {q.options.map((opt) => {
                        const isSelected = userVal === opt;
                        const isRightOpt =
                          opt.trim().toLowerCase() ===
                          q.correctAnswer.trim().toLowerCase();

                        let stateClasses =
                          "border-slate-200 bg-slate-50/70 text-slate-800 hover:border-sky-400 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200";
                        if (isSubmitted) {
                          if (isRightOpt) {
                            stateClasses =
                              "border-emerald-500 bg-emerald-50 text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200";
                          } else if (isSelected && !isRightOpt) {
                            stateClasses =
                              "border-rose-400 bg-rose-50 text-rose-950 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200";
                          }
                        } else if (isSelected) {
                          stateClasses =
                            "border-sky-600 bg-sky-50 text-sky-950 dark:border-sky-500 dark:bg-sky-950/60 dark:text-sky-100";
                        }

                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={isSubmitted}
                            onClick={() =>
                              setAnswers((prev) => ({ ...prev, [q.id]: opt }))
                            }
                            className={`cursor-pointer rounded-lg border px-3.5 py-2.5 text-left text-sm transition-colors disabled:cursor-default ${stateClasses}`}
                          >
                            <FormattedProse text={opt} inline />
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {isSubmitted ? (
                    <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                      <p>
                        <strong className="text-slate-900 dark:text-slate-100">
                          Answer:
                        </strong>{" "}
                        <FormattedProse text={q.correctAnswer} inline />
                      </p>
                      <div className="mt-1">
                        <FormattedProse text={q.explanation} className="text-xs" />
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}
