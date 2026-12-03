import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Highlighter,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Moon,
  Send,
  Sun,
  Upload,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  LIVE_VOICES,
  NCERT_CATALOG,
  SUPPORTED_LANGUAGES,
} from "../data/ncertCatalog";
import type {
  StartVoiceOptions,
  VoiceStatus,
  VoiceTranscriptEntry,
} from "../hooks/useGeminiLive";
import { FormattedProse } from "./FormattedProse";

export interface LoadedChapter {
  bookCode: string;
  bookTitle: string;
  classNum: number;
  subject: string;
  chapterNumber: string;
  chapterTitle: string;
  pdfUrl: string;
  pageCount: number;
  paragraphs: string[];
  rawText: string;
  source: "ncert_pdf" | "uploaded_pdf" | "pasted_text";
}

interface ChatMessage {
  id: string;
  role: "user" | "model";
  text: string;
  usedCache?: boolean;
}

interface NcertWorkspaceProps {
  language: string;
  onLanguageChange: (lang: string) => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  loadedChapter: LoadedChapter | null;
  onChapterLoaded: (chapter: LoadedChapter) => void;
  activeLineIndex: number;
  onActiveLineIndexChange: (index: number) => void;
  rightTab: "qa" | "exercise" | "voice";
  onRightTabChange: (tab: "qa" | "exercise" | "voice") => void;
  selectedVoice: string;
  onSelectedVoiceChange: (voiceName: string) => void;
  onNavigateToQuiz: () => void;
  voice: {
    status: VoiceStatus;
    isMuted: boolean;
    hasMicrophone: boolean;
    micNotice: string | null;
    playbackRate: number;
    setPlaybackRate: (rate: number) => void;
    isTutorSpeaking: boolean;
    errorMessage: string | null;
    transcripts: VoiceTranscriptEntry[];
    startSession: (opts: StartVoiceOptions) => Promise<void>;
    stopSession: () => void;
    toggleMute: () => void;
    retryMicrophone: () => Promise<void>;
    sendLineContext: (idx: number, text: string, language: string) => void;
    sendTextMessage: (text: string) => void;
    clearTranscripts: () => void;
  };
}

export function NcertWorkspace({
  language,
  onLanguageChange,
  theme,
  onToggleTheme,
  loadedChapter,
  onChapterLoaded,
  activeLineIndex,
  onActiveLineIndexChange,
  rightTab,
  onRightTabChange,
  selectedVoice,
  onSelectedVoiceChange,
  onNavigateToQuiz,
  voice,
}: NcertWorkspaceProps) {
  const [selectedClass, setSelectedClass] = useState<number>(10);
  const classData = useMemo(
    () =>
      NCERT_CATALOG.find((c) => c.classNum === selectedClass) ||
      NCERT_CATALOG[0],
    [selectedClass]
  );

  const subjects = useMemo(
    () => Array.from(new Set(classData.books.map((b) => b.subject))),
    [classData]
  );
  const [selectedSubject, setSelectedSubject] = useState<string>(
    classData.books[0].subject
  );

  const booksForSubject = useMemo(
    () => classData.books.filter((b) => b.subject === selectedSubject),
    [classData, selectedSubject]
  );
  const [selectedBookCode, setSelectedBookCode] = useState<string>(
    booksForSubject[0]?.code || classData.books[0].code
  );

  const activeBook = useMemo(
    () =>
      booksForSubject.find((b) => b.code === selectedBookCode) ||
      booksForSubject[0] ||
      classData.books[0],
    [booksForSubject, selectedBookCode, classData]
  );

  const [selectedChapterNum, setSelectedChapterNum] = useState<string>(
    activeBook.chapters[0]?.number || "01"
  );

  const activeChapterMeta = useMemo(
    () =>
      activeBook.chapters.find((ch) => ch.number === selectedChapterNum) ||
      activeBook.chapters[0],
    [activeBook, selectedChapterNum]
  );

  useEffect(() => {
    if (!subjects.includes(selectedSubject)) {
      setSelectedSubject(subjects[0]);
    }
  }, [subjects, selectedSubject]);

  useEffect(() => {
    const firstBook = booksForSubject[0];
    if (firstBook && !booksForSubject.some((b) => b.code === selectedBookCode)) {
      setSelectedBookCode(firstBook.code);
    }
  }, [booksForSubject, selectedBookCode]);

  useEffect(() => {
    const firstCh = activeBook.chapters[0];
    if (
      firstCh &&
      !activeBook.chapters.some((ch) => ch.number === selectedChapterNum)
    ) {
      setSelectedChapterNum(firstCh.number);
    }
  }, [activeBook, selectedChapterNum]);

  const [isLoadingChapter, setIsLoadingChapter] = useState(false);
  const [chapterError, setChapterError] = useState<{
    message: string;
    pdfUrl: string;
  } | null>(null);
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pastedInput, setPastedInput] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [questionInput, setQuestionInput] = useState("");
  const [isAskingAi, setIsAskingAi] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  const [lineByLineVoice, setLineByLineVoice] = useState(true);
  const [voiceTextDoubt, setVoiceTextDoubt] = useState("");

  const currentParagraph =
    loadedChapter?.paragraphs[activeLineIndex] || "";

  const handleLoadNcertChapter = async () => {
    if (!activeBook || !activeChapterMeta) return;
    setIsLoadingChapter(true);
    setChapterError(null);
    const defaultPdfUrl = `https://ncert.nic.in/textbook/pdf/${activeBook.code}${activeChapterMeta.number}.pdf`;

    try {
      const params = new URLSearchParams({
        bookCode: activeBook.code,
        chapter: activeChapterMeta.number,
        title: activeChapterMeta.title,
      });
      const res = await fetch(`/api/ncert/chapter?${params.toString()}`);
      const rawBody = await res.text();
      let data: {
        ok?: boolean;
        error?: string;
        pdfUrl?: string;
        pageCount?: number;
        paragraphs?: string[];
        rawText?: string;
      } | null = null;
      try {
        data = JSON.parse(rawBody);
      } catch {
        data = null;
      }

      if (!res.ok || !data || !data.ok || !data.paragraphs) {
        const snippet = rawBody.replace(/<[^>]+>/g, " ").trim().slice(0, 120);
        setChapterError({
          message:
            data?.error ||
            `Server returned HTTP ${res.status} while loading the chapter${snippet ? ` (${snippet})` : ""}.`,
          pdfUrl: data?.pdfUrl || defaultPdfUrl,
        });
        return;
      }

      onChapterLoaded({
        bookCode: activeBook.code,
        bookTitle: activeBook.title,
        classNum: selectedClass,
        subject: activeBook.subject,
        chapterNumber: activeChapterMeta.number,
        chapterTitle: activeChapterMeta.title,
        pdfUrl: data.pdfUrl || defaultPdfUrl,
        pageCount: data.pageCount || 1,
        paragraphs: data.paragraphs,
        rawText: data.rawText || data.paragraphs.join("\n\n"),
        source: "ncert_pdf",
      });
      onActiveLineIndexChange(0);
    } catch {
      setChapterError({
        message: "Network error while requesting the NCERT chapter PDF.",
        pdfUrl: defaultPdfUrl,
      });
    } finally {
      setIsLoadingChapter(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsLoadingChapter(true);
    setChapterError(null);
    const defaultPdfUrl = `https://ncert.nic.in/textbook/pdf/${activeBook.code}${activeChapterMeta.number}.pdf`;

    try {
      const arrayBuffer = await file.arrayBuffer();
      const res = await fetch("/api/ncert/upload-pdf", {
        method: "POST",
        headers: {
          "Content-Type": "application/pdf",
          "X-File-Name": encodeURIComponent(file.name),
        },
        body: arrayBuffer,
      });
      const rawBody = await res.text();
      let data: {
        ok?: boolean;
        error?: string;
        chapterTitle?: string;
        pageCount?: number;
        paragraphs?: string[];
        rawText?: string;
      } | null = null;
      try {
        data = JSON.parse(rawBody);
      } catch {
        data = null;
      }

      if (!res.ok || !data || !data.ok || !data.paragraphs) {
        const snippet = rawBody.replace(/<[^>]+>/g, " ").trim().slice(0, 120);
        const fallbackMsg =
          res.status === 413
            ? "This PDF exceeds the 4.5 MB serverless upload limit. Please use a smaller chapter PDF or Paste Chapter Text."
            : `Could not extract text from uploaded PDF (HTTP ${res.status})${snippet ? `: ${snippet}` : "."}`;
        setChapterError({
          message: data?.error || fallbackMsg,
          pdfUrl: defaultPdfUrl,
        });
        return;
      }

      onChapterLoaded({
        bookCode: activeBook.code,
        bookTitle: activeBook.title,
        classNum: selectedClass,
        subject: activeBook.subject,
        chapterNumber: activeChapterMeta.number,
        chapterTitle: data.chapterTitle || activeChapterMeta.title,
        pdfUrl: defaultPdfUrl,
        pageCount: data.pageCount || 1,
        paragraphs: data.paragraphs,
        rawText: data.rawText || data.paragraphs.join("\n\n"),
        source: "uploaded_pdf",
      });
      onActiveLineIndexChange(0);
    } catch (err) {
      setChapterError({
        message:
          err instanceof Error ? err.message : "Failed to upload chapter PDF.",
        pdfUrl: defaultPdfUrl,
      });
    } finally {
      setIsLoadingChapter(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pastedInput.trim().length < 20) return;
    setIsLoadingChapter(true);
    setChapterError(null);
    const defaultPdfUrl = `https://ncert.nic.in/textbook/pdf/${activeBook.code}${activeChapterMeta.number}.pdf`;

    try {
      const res = await fetch("/api/ncert/segment-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: pastedInput,
          title: activeChapterMeta?.title || "Custom Chapter Text",
        }),
      });
      const rawBody = await res.text();
      let data: {
        ok?: boolean;
        error?: string;
        paragraphs?: string[];
        rawText?: string;
      } | null = null;
      try {
        data = JSON.parse(rawBody);
      } catch {
        data = null;
      }

      if (!res.ok || !data || !data.ok || !data.paragraphs) {
        const snippet = rawBody.replace(/<[^>]+>/g, " ").trim().slice(0, 120);
        setChapterError({
          message:
            data?.error ||
            `Could not process pasted text (HTTP ${res.status})${snippet ? `: ${snippet}` : "."}`,
          pdfUrl: defaultPdfUrl,
        });
        return;
      }

      onChapterLoaded({
        bookCode: activeBook.code,
        bookTitle: activeBook.title,
        classNum: selectedClass,
        subject: activeBook.subject,
        chapterNumber: activeChapterMeta.number,
        chapterTitle: activeChapterMeta.title,
        pdfUrl: defaultPdfUrl,
        pageCount: 1,
        paragraphs: data.paragraphs,
        rawText: data.rawText || data.paragraphs.join("\n\n"),
        source: "pasted_text",
      });
      onActiveLineIndexChange(0);
      setShowPasteModal(false);
      setPastedInput("");
    } catch {
      setChapterError({
        message: "Network error while processing pasted chapter text.",
        pdfUrl: defaultPdfUrl,
      });
    } finally {
      setIsLoadingChapter(false);
    }
  };

  const askTutor = async (
    promptText: string,
    overrideMode?: "explain" | "exercise" | "line_explain"
  ) => {
    const cleanPrompt = promptText.trim();
    if (!cleanPrompt || isAskingAi) return;

    const mode =
      overrideMode || (rightTab === "exercise" ? "exercise" : "explain");

    const userMsg: ChatMessage = {
      id: `${Date.now()}-u`,
      role: "user",
      text: cleanPrompt,
    };
    setMessages((prev) => [...prev, userMsg]);
    setQuestionInput("");
    setAskError(null);
    setIsAskingAi(true);

    try {
      const res = await fetch("/api/ncert/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: cleanPrompt,
          mode,
          language,
          bookTitle: loadedChapter
            ? `Class ${loadedChapter.classNum} ${loadedChapter.bookTitle}`
            : `Class ${selectedClass} ${activeBook.title}`,
          chapterTitle:
            loadedChapter?.chapterTitle || activeChapterMeta?.title || "",
          chapterText: loadedChapter?.rawText || "",
          highlightedParagraph: currentParagraph,
          history: messages.slice(-6).map((m) => ({
            role: m.role,
            text: m.text,
          })),
        }),
      });
      const rawText = await res.text();
      let data: {
        answer?: string;
        error?: string;
        usedContextCache?: boolean;
      } | null = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }

      if (!res.ok || !data || data.error) {
        const snippet = rawText.replace(/<[^>]+>/g, " ").trim().slice(0, 120);
        setAskError(
          data?.error ||
            `Failed to get response from Gemini Tutor (HTTP ${res.status})${snippet ? `: ${snippet}` : "."}`
        );
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-m`,
          role: "model",
          text: data.answer || "",
          usedCache: data.usedContextCache,
        },
      ]);
    } catch (err) {
      setAskError(
        err instanceof Error
          ? err.message
          : "Network error while contacting Gemini Tutor."
      );
    } finally {
      setIsAskingAi(false);
    }
  };

  const selectParagraph = (idx: number) => {
    onActiveLineIndexChange(idx);
    if (
      voice.status === "live" &&
      lineByLineVoice &&
      loadedChapter?.paragraphs[idx]
    ) {
      voice.sendLineContext(idx, loadedChapter.paragraphs[idx], language);
    }
  };

  const handleStartVoice = async () => {
    onRightTabChange("voice");
    await voice.startSession({
      workspace: "ncert",
      language,
      voiceName: selectedVoice,
      lineByLine: lineByLineVoice,
      bookTitle: `Class ${selectedClass} ${activeBook.title}`,
      chapterTitle:
        loadedChapter?.chapterTitle || activeChapterMeta?.title || "",
      chapterText: loadedChapter?.rawText || "",
      currentLineIndex: activeLineIndex,
      currentLineText: currentParagraph,
    });
  };

  const officialPdfHref = `https://ncert.nic.in/textbook/pdf/${activeBook.code}${activeChapterMeta?.number || "01"}.pdf`;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
      {/* Workspace Selection & Utility Bar */}
      <section
        aria-label="Textbook selector and language settings"
        className="mb-6 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-1">
            <label
              htmlFor="ncert-class"
              className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Class
            </label>
            <select
              id="ncert-class"
              value={selectedClass}
              onChange={(e) => setSelectedClass(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {NCERT_CATALOG.map((c) => (
                <option key={c.classNum} value={c.classNum}>
                  Class {c.classNum}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor="ncert-subject"
              className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Subject
            </label>
            <select
              id="ncert-subject"
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {subjects.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3">
            <label
              htmlFor="ncert-book"
              className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              NCERT Textbook
            </label>
            <select
              id="ncert-book"
              value={activeBook.code}
              onChange={(e) => setSelectedBookCode(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {booksForSubject.map((book) => (
                <option key={book.code} value={book.code}>
                  {book.title} ({book.code})
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3">
            <label
              htmlFor="ncert-chapter"
              className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Chapter
            </label>
            <select
              id="ncert-chapter"
              value={activeChapterMeta?.number || "01"}
              onChange={(e) => setSelectedChapterNum(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {activeBook.chapters.map((ch) => (
                <option key={ch.number} value={ch.number}>
                  Ch {ch.number}: {ch.title}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor="tutor-language"
              className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Tutor Language
            </label>
            <select
              id="tutor-language"
              value={language}
              onChange={(e) => onLanguageChange(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end lg:col-span-1">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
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

        {/* Action Row */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleLoadNcertChapter}
              disabled={isLoadingChapter}
              className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              {isLoadingChapter ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <BookOpen className="h-3.5 w-3.5" />
              )}
              <span>
                {isLoadingChapter ? "Fetching NCERT PDF..." : "Load Official Chapter"}
              </span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isLoadingChapter}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload Chapter PDF</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPasteModal((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Paste Chapter Text</span>
            </button>

            <a
              href={officialPdfHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
            >
              <span>Official PDF ({activeBook.code}{activeChapterMeta?.number})</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <button
            type="button"
            onClick={onNavigateToQuiz}
            className="cursor-pointer whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            Generate Chapter Mock Test
          </button>
        </div>

        {showPasteModal ? (
          <form
            onSubmit={handlePasteSubmit}
            className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950"
          >
            <label
              htmlFor="paste-chapter-area"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Paste NCERT chapter text or notes to load into the split-screen reader:
            </label>
            <textarea
              id="paste-chapter-area"
              rows={5}
              value={pastedInput}
              onChange={(e) => setPastedInput(e.target.value)}
              placeholder="Paste textbook paragraphs, definitions, and back-of-chapter exercise questions here..."
              className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <div className="mt-2.5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={pastedInput.trim().length < 20}
                className="cursor-pointer rounded-lg bg-sky-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50 dark:bg-sky-600"
              >
                Load Text into Reader
              </button>
            </div>
          </form>
        ) : null}
      </section>

      {/* Main Split-Screen Layout */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        {/* Left Pane: Chapter Text Reader with Paragraph Highlighting */}
        <section
          aria-label="Chapter reader"
          className="flex min-h-[620px] flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Class {loadedChapter?.classNum ?? selectedClass}
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
                {loadedChapter?.subject ?? activeBook.subject}
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
                {loadedChapter
                  ? `${loadedChapter.paragraphs.length} paragraphs · ${loadedChapter.pageCount} pages`
                  : `${activeBook.code}${activeChapterMeta?.number}`}
              </p>
              <h1 className="font-display mt-0.5 text-xl font-semibold text-slate-900 dark:text-slate-50">
                {loadedChapter?.chapterTitle || activeChapterMeta?.title}
              </h1>
            </div>

            {loadedChapter ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    selectParagraph(Math.max(0, activeLineIndex - 1))
                  }
                  disabled={activeLineIndex === 0}
                  aria-label="Previous paragraph"
                  className="cursor-pointer rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="tabular-nums text-xs font-medium text-slate-600 dark:text-slate-300">
                  {activeLineIndex + 1} / {loadedChapter.paragraphs.length}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    selectParagraph(
                      Math.min(
                        loadedChapter.paragraphs.length - 1,
                        activeLineIndex + 1
                      )
                    )
                  }
                  disabled={
                    activeLineIndex >= loadedChapter.paragraphs.length - 1
                  }
                  aria-label="Next paragraph"
                  className="cursor-pointer rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onRightTabChange("qa");
                    void askTutor(
                      `Explain Paragraph #${activeLineIndex + 1} line-by-line in simple terms in ${language}:\n\n"${currentParagraph}"`,
                      "line_explain"
                    );
                  }}
                  className="ml-1 inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
                >
                  <Highlighter className="h-3.5 w-3.5" />
                  <span>Explain Line</span>
                </button>
              </div>
            ) : null}
          </div>

          <div className="flex-1 overflow-y-auto p-5 sm:p-6">
            {chapterError ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                <p className="font-semibold">
                  Direct download from ncert.nic.in did not complete
                </p>
                <p className="mt-1 text-xs leading-relaxed opacity-90">
                  {chapterError.message} You can open the official NCERT PDF in
                  your browser, upload the downloaded PDF directly here, or
                  paste chapter text.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2.5">
                  <a
                    href={chapterError.pdfUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 dark:bg-amber-700"
                  >
                    <span>Download Official PDF</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="cursor-pointer rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-100"
                  >
                    Upload Downloaded PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPasteModal(true)}
                    className="cursor-pointer rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-100"
                  >
                    Paste Chapter Text
                  </button>
                </div>
              </div>
            ) : null}

            {!loadedChapter && !isLoadingChapter ? (
              <div className="flex h-full min-h-[420px] flex-col items-center justify-center px-4 text-center">
                <BookOpen className="h-10 w-10 text-slate-400 dark:text-slate-500" />
                <h2 className="font-display mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Select an NCERT Chapter to Begin
                </h2>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Choose your Class, Subject, Book, and Chapter above, then
                  click <strong>Load Official Chapter</strong> to fetch and
                  extract the textbook into this line-by-line reader, or upload
                  your own NCERT PDF.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleLoadNcertChapter}
                    className="cursor-pointer rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 dark:bg-sky-600"
                  >
                    Load Ch {activeChapterMeta?.number}: {activeChapterMeta?.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="cursor-pointer rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Upload PDF File
                  </button>
                </div>
              </div>
            ) : null}

            {isLoadingChapter ? (
              <div className="flex min-h-[360px] flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
                <Loader2 className="h-7 w-7 animate-spin text-sky-600" />
                <p className="text-sm font-medium">
                  Extracting textbook paragraphs and preparing Gemini context...
                </p>
              </div>
            ) : null}

            {loadedChapter && !isLoadingChapter ? (
              <div className="space-y-2.5">
                {loadedChapter.paragraphs.map((para, idx) => {
                  const isActive = idx === activeLineIndex;
                  return (
                    <button
                      key={`para-${idx}`}
                      type="button"
                      onClick={() => selectParagraph(idx)}
                      className={`block w-full cursor-pointer rounded-lg border px-4 py-3 text-left transition-colors ${
                        isActive
                          ? "border-sky-300 bg-sky-50/80 text-slate-950 dark:border-sky-700 dark:bg-sky-950/50 dark:text-slate-50"
                          : "border-transparent bg-transparent text-slate-700 hover:border-slate-200 hover:bg-slate-50 dark:text-slate-300 dark:hover:border-slate-800 dark:hover:bg-slate-800/50"
                      }`}
                    >
                      <span className="tabular-nums mr-2.5 inline-block text-xs font-semibold text-slate-400 dark:text-slate-500">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="text-[15px] leading-7">{para}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </section>

        {/* Right Pane: AI Tutor Chat + Exercise Helper + Gemini Live Voice */}
        <aside
          aria-label="AI Tutor and Voice Assistant"
          className="flex min-h-[620px] flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-5"
        >
          {/* Mode Tabs */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => onRightTabChange("qa")}
                className={`cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  rightTab === "qa"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-50"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                Concept Q&amp;A
              </button>
              <button
                type="button"
                onClick={() => onRightTabChange("exercise")}
                className={`cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  rightTab === "exercise"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-50"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                Exercise Helper
              </button>
              <button
                type="button"
                onClick={() => onRightTabChange("voice")}
                className={`cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  rightTab === "voice"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-50"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                Live Voice Tutor
              </button>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {language}
            </span>
          </div>

          {rightTab === "voice" ? (
            <div className="flex flex-1 flex-col justify-between p-5">
              <div className="space-y-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Gemini Live Multilingual Voice Tutor
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                        Speak naturally to interrupt anytime (barge-in supported).
                      </p>
                    </div>
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      {voice.status === "live"
                        ? voice.isTutorSpeaking
                          ? "Tutor Speaking"
                          : voice.hasMicrophone
                          ? "Listening"
                          : "Listen & Type"
                        : voice.status === "connecting"
                        ? "Connecting"
                        : "Voice Idle"}
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="live-voice-select"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
                      >
                        Tutor Voice
                      </label>
                      <select
                        id="live-voice-select"
                        value={selectedVoice}
                        onChange={(e) => onSelectedVoiceChange(e.target.value)}
                        disabled={voice.status === "live"}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        {LIVE_VOICES.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="voice-speed-select"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
                      >
                        Playback Speed
                      </label>
                      <select
                        id="voice-speed-select"
                        value={voice.playbackRate}
                        onChange={(e) =>
                          voice.setPlaybackRate(Number(e.target.value))
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <option value={0.85}>0.85x (Slower)</option>
                        <option value={1}>1.0x (Normal)</option>
                        <option value={1.15}>1.15x (Brisk)</option>
                        <option value={1.3}>1.3x (Fast)</option>
                      </select>
                    </div>
                  </div>

                  <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={lineByLineVoice}
                      onChange={(e) => setLineByLineVoice(e.target.checked)}
                      className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                    />
                    <span>
                      Line-by-Line Mode (reads highlighted paragraph, explains,
                      checks understanding)
                    </span>
                  </label>

                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    {voice.status === "live" || voice.status === "connecting" ? (
                      <>
                        <button
                          type="button"
                          onClick={voice.stopSession}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                        >
                          <VolumeX className="h-3.5 w-3.5" />
                          <span>End Session</span>
                        </button>
                        {voice.hasMicrophone ? (
                          <button
                            type="button"
                            onClick={voice.toggleMute}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {voice.isMuted ? (
                              <>
                                <MicOff className="h-3.5 w-3.5 text-rose-600" />
                                <span>Unmute Mic</span>
                              </>
                            ) : (
                              <>
                                <Mic className="h-3.5 w-3.5 text-emerald-600" />
                                <span>Mute Mic</span>
                              </>
                            )}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void voice.retryMicrophone()}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            <Mic className="h-3.5 w-3.5 text-sky-600" />
                            <span>Enable Mic</span>
                          </button>
                        )}
                        {loadedChapter &&
                        activeLineIndex < loadedChapter.paragraphs.length - 1 ? (
                          <button
                            type="button"
                            onClick={() => selectParagraph(activeLineIndex + 1)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            <span>Teach Next Paragraph</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStartVoice}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 dark:bg-sky-600"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>Start Voice Tutor in {language}</span>
                      </button>
                    )}
                  </div>

                  {voice.micNotice ? (
                    <p className="mt-3 text-xs leading-relaxed text-amber-800 dark:text-amber-300">
                      {voice.micNotice}
                    </p>
                  ) : null}

                  {voice.errorMessage ? (
                    <p className="mt-3 text-xs font-medium text-rose-600 dark:text-rose-400">
                      {voice.errorMessage}
                    </p>
                  ) : null}
                </div>

                {/* Live Transcripts */}
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Live Voice Transcript
                  </h3>
                  {voice.transcripts.length > 0 ? (
                    <button
                      type="button"
                      onClick={voice.clearTranscripts}
                      className="cursor-pointer text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                    >
                      Clear
                    </button>
                  ) : null}
                </div>

                <div className="h-[240px] space-y-2.5 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  {voice.transcripts.length === 0 ? (
                    <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      Start the Voice Tutor to hear spoken explanations and see
                      live bidirectional {language} transcripts here.
                    </p>
                  ) : (
                    voice.transcripts.map((t) => (
                      <div
                        key={t.id}
                        className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${
                          t.speaker === "student"
                            ? "ml-6 bg-sky-100/80 text-slate-900 dark:bg-sky-900/40 dark:text-slate-100"
                            : "mr-6 border border-slate-200 bg-white text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                        }`}
                      >
                        <div className="mb-0.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-semibold">
                            {t.speaker === "student" ? "You" : "NCERT Voice Tutor"}
                          </span>
                          <span className="tabular-nums">{t.timestamp}</span>
                        </div>
                        <p>{t.text}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="mt-4 space-y-2.5">
                {voice.status === "live" ? (
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      "Explain this more simply",
                      "Give an everyday example",
                      "Next paragraph please",
                    ].map((quick) => (
                      <button
                        key={quick}
                        type="button"
                        onClick={() => voice.sendTextMessage(quick)}
                        className="cursor-pointer rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                      >
                        {quick}
                      </button>
                    ))}
                  </div>
                ) : null}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!voiceTextDoubt.trim()) return;
                    voice.sendTextMessage(voiceTextDoubt);
                    setVoiceTextDoubt("");
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={voiceTextDoubt}
                    onChange={(e) => setVoiceTextDoubt(e.target.value)}
                    disabled={voice.status !== "live"}
                    placeholder={
                      voice.status === "live"
                        ? voice.hasMicrophone
                          ? "Speak or type a question anytime..."
                          : "Type your reply or doubt here (tutor responds by voice)..."
                        : "Start voice session to chat live..."
                    }
                    className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={voice.status !== "live" || !voiceTextDoubt.trim()}
                    className="cursor-pointer rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900"
                  >
                    Send
                  </button>
                </form>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col justify-between">
              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                {messages.length === 0 ? (
                  <div className="space-y-4 py-6">
                    <div className="flex items-start gap-3">
                      <MessageSquare className="mt-0.5 h-5 w-5 shrink-0 text-sky-600 dark:text-sky-400" />
                      <div>
                        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {rightTab === "exercise"
                            ? "Step-by-Step NCERT Exercise Helper"
                            : "Grounded Chapter Q&A"}
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          {rightTab === "exercise"
                            ? "Paste any back-of-chapter NCERT question or numerical. Gemini walks you through hints, formulas, and reasoning step by step."
                            : "Ask about definitions, diagrams, or any highlighted paragraph in your selected language."}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2 pt-2">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Try a quick prompt:
                      </p>
                      {(rightTab === "exercise"
                        ? [
                            "Help me solve the first NCERT back-of-chapter exercise question step by step.",
                            "Show me how to approach numerical or reasoning questions from this chapter.",
                          ]
                        : [
                            "Summarize the core concepts and key definitions from this chapter.",
                            currentParagraph
                              ? "Explain the currently highlighted paragraph with an everyday example."
                              : "What are the most important exam concepts in this chapter?",
                          ]
                      ).map((sample) => (
                        <button
                          key={sample}
                          type="button"
                          onClick={() => void askTutor(sample)}
                          className="block w-full cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-xs text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50/60 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:border-sky-800"
                        >
                          {sample}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`rounded-xl p-4 ${
                        msg.role === "user"
                          ? "ml-6 bg-sky-50 text-slate-900 dark:bg-sky-950/50 dark:text-slate-100"
                          : "border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60"
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-semibold">
                          {msg.role === "user" ? "Student" : "NCERT Tutor"}
                        </span>
                        {msg.usedCache ? (
                          <span>Chapter Context Cached</span>
                        ) : null}
                      </div>
                      {msg.role === "user" ? (
                        <p className="text-sm leading-relaxed">{msg.text}</p>
                      ) : (
                        <FormattedProse text={msg.text} />
                      )}
                    </div>
                  ))
                )}

                {isAskingAi ? (
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
                    <span>Thinking in {language}...</span>
                  </div>
                ) : null}

                {askError ? (
                  <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                    {askError}
                  </p>
                ) : null}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void askTutor(questionInput);
                }}
                className="border-t border-slate-200 p-4 dark:border-slate-800"
              >
                <div className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    value={questionInput}
                    onChange={(e) => setQuestionInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void askTutor(questionInput);
                      }
                    }}
                    placeholder={
                      rightTab === "exercise"
                        ? `Paste an NCERT textbook exercise question to solve in ${language}...`
                        : `Ask any concept doubt about this chapter in ${language}...`
                    }
                    className="flex-1 resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={isAskingAi || !questionInput.trim()}
                    aria-label="Send question"
                    className="inline-flex h-10 cursor-pointer items-center justify-center rounded-lg bg-sky-700 px-3.5 text-white hover:bg-sky-800 disabled:opacity-40 dark:bg-sky-600"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </div>
              </form>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
