import { useCallback, useEffect, useRef, useState } from "react";
import { GeoAiLab } from "./components/GeoAiLab";
import { NcertWorkspace, type LoadedChapter } from "./components/NcertWorkspace";
import { QuizEngine } from "./components/QuizEngine";
import { SpectralSimulator } from "./components/SpectralSimulator";
import { TopBar, type AppSection } from "./components/TopBar";
import { useGeminiLive } from "./hooks/useGeminiLive";

export default function App() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [activeSection, setActiveSection] = useState<AppSection>("ncert");
  const [language, setLanguage] = useState<string>("English");
  const [selectedVoice, setSelectedVoice] = useState<string>("Zephyr");
  const [loadedChapter, setLoadedChapter] = useState<LoadedChapter | null>(
    null
  );
  const [activeLineIndex, setActiveLineIndex] = useState<number>(0);
  const [ncertRightTab, setNcertRightTab] = useState<
    "qa" | "exercise" | "study_kit" | "voice"
  >("qa");
  const [quizDefaultSource, setQuizDefaultSource] = useState<"ncert" | "geoai">(
    "ncert"
  );
  const [quizGeoTopicId, setQuizGeoTopicId] = useState<string | undefined>(
    undefined
  );
  const pendingVoiceAdvanceRef = useRef(false);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [theme]);

  const handleAdvanceLine = useCallback(() => {
    pendingVoiceAdvanceRef.current = true;
    setActiveLineIndex((prev) => {
      const maxIdx = Math.max(0, (loadedChapter?.paragraphs.length || 1) - 1);
      return Math.min(maxIdx, prev + 1);
    });
  }, [loadedChapter]);

  const voice = useGeminiLive(handleAdvanceLine);

  useEffect(() => {
    if (!pendingVoiceAdvanceRef.current) return;
    pendingVoiceAdvanceRef.current = false;
    const nextPara = loadedChapter?.paragraphs[activeLineIndex];
    if (voice.status === "live" && nextPara) {
      voice.sendLineContext(activeLineIndex, nextPara, language);
    }
  }, [activeLineIndex, loadedChapter, language, voice]);

  const handleTopVoiceAction = () => {
    if (voice.status === "live" || voice.status === "connecting") {
      voice.stopSession();
      return;
    }

    if (activeSection === "geoai" || activeSection === "simulator") {
      void voice.startSession({
        workspace: "geoai",
        language,
        voiceName: selectedVoice,
        geoTopic: "GIS, Remote Sensing & GeoAI Lab",
      });
      return;
    }

    setActiveSection("ncert");
    setNcertRightTab("voice");
    void voice.startSession({
      workspace: "ncert",
      language,
      voiceName: selectedVoice,
      lineByLine: true,
      bookTitle: loadedChapter
        ? `Class ${loadedChapter.classNum} ${loadedChapter.bookTitle}`
        : "NCERT Textbook",
      chapterTitle: loadedChapter?.chapterTitle || "",
      chapterText: loadedChapter?.rawText || "",
      currentLineIndex: activeLineIndex,
      currentLineText: loadedChapter?.paragraphs[activeLineIndex] || "",
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <TopBar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        voiceStatus={voice.status}
        onVoiceAction={handleTopVoiceAction}
      />

      <main>
        {activeSection === "ncert" ? (
          <NcertWorkspace
            language={language}
            onLanguageChange={setLanguage}
            theme={theme}
            onToggleTheme={() =>
              setTheme((t) => (t === "dark" ? "light" : "dark"))
            }
            loadedChapter={loadedChapter}
            onChapterLoaded={setLoadedChapter}
            activeLineIndex={activeLineIndex}
            onActiveLineIndexChange={setActiveLineIndex}
            rightTab={ncertRightTab}
            onRightTabChange={setNcertRightTab}
            selectedVoice={selectedVoice}
            onSelectedVoiceChange={setSelectedVoice}
            onNavigateToQuiz={() => {
              setQuizDefaultSource("ncert");
              setActiveSection("quiz");
            }}
            voice={voice}
          />
        ) : null}

        {activeSection === "quiz" ? (
          <QuizEngine
            language={language}
            onLanguageChange={setLanguage}
            theme={theme}
            onToggleTheme={() =>
              setTheme((t) => (t === "dark" ? "light" : "dark"))
            }
            loadedChapter={loadedChapter}
            defaultSource={quizDefaultSource}
            defaultGeoTopicId={quizGeoTopicId}
          />
        ) : null}

        {activeSection === "geoai" ? (
          <GeoAiLab
            language={language}
            onLanguageChange={setLanguage}
            theme={theme}
            onToggleTheme={() =>
              setTheme((t) => (t === "dark" ? "light" : "dark"))
            }
            onTakeTopicQuiz={(topicId) => {
              setQuizDefaultSource("geoai");
              setQuizGeoTopicId(topicId);
              setActiveSection("quiz");
            }}
            selectedVoice={selectedVoice}
            voiceStatus={voice.status}
            onStartGeoVoice={voice.startSession}
            onStopVoice={voice.stopSession}
          />
        ) : null}

        {activeSection === "simulator" ? (
          <SpectralSimulator
            theme={theme}
            onToggleTheme={() =>
              setTheme((t) => (t === "dark" ? "light" : "dark"))
            }
          />
        ) : null}
      </main>
    </div>
  );
}
