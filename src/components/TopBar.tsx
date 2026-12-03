import { Mic, MicOff } from "lucide-react";
import type { VoiceStatus } from "../hooks/useGeminiLive";

export type AppSection = "ncert" | "quiz" | "geoai" | "simulator";

interface TopBarProps {
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  voiceStatus: VoiceStatus;
  onVoiceAction: () => void;
}

const NAV_ITEMS: Array<{ id: AppSection; label: string }> = [
  { id: "ncert", label: "NCERT Tutor" },
  { id: "quiz", label: "Mock Tests" },
  { id: "geoai", label: "GeoAI Lab" },
  { id: "simulator", label: "RS Simulator" },
];

export function TopBar({
  activeSection,
  onSelectSection,
  voiceStatus,
  onVoiceAction,
}: TopBarProps) {
  const isVoiceActive = voiceStatus === "live" || voiceStatus === "connecting";

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/95">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onSelectSection("ncert")}
          className="font-display shrink-0 cursor-pointer whitespace-nowrap text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50"
        >
          VidyaGeo Studio
        </button>

        <nav
          aria-label="Primary workspaces"
          className="flex items-center gap-6 overflow-x-auto"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                className={`shrink-0 cursor-pointer whitespace-nowrap border-b-2 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "border-sky-600 text-slate-900 dark:border-sky-400 dark:text-slate-50"
                    : "border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={onVoiceAction}
            className={`inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-xs font-semibold text-white transition-colors ${
              isVoiceActive
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-sky-700 hover:bg-sky-800 dark:bg-sky-600 dark:hover:bg-sky-500"
            }`}
          >
            {isVoiceActive ? (
              <>
                <MicOff className="h-3.5 w-3.5" />
                <span>Stop Voice Tutor</span>
              </>
            ) : (
              <>
                <Mic className="h-3.5 w-3.5" />
                <span>Start Voice Tutor</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
