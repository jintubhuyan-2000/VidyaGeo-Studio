import { Mic, MicOff } from "lucide-react";
import type { VoiceStatus } from "../hooks/useGeminiLive";

export type AppSection = "ncert" | "quiz" | "geoai" | "simulator";

interface TopBarProps {
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  voiceStatus: VoiceStatus;
  onVoiceAction: () => void;
}

const NAV_ITEMS: Array<{ id: AppSection; label: string; shortLabel: string }> = [
  { id: "ncert", label: "NCERT Tutor", shortLabel: "NCERT" },
  { id: "quiz", label: "Mock Tests", shortLabel: "Tests" },
  { id: "geoai", label: "GeoAI Lab", shortLabel: "GeoAI" },
  { id: "simulator", label: "RS Simulator", shortLabel: "RS Sim" },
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
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-4 sm:h-16 sm:px-6 lg:gap-8 lg:px-8">
        <button
          type="button"
          onClick={() => onSelectSection("ncert")}
          className="font-display shrink-0 cursor-pointer whitespace-nowrap text-base font-bold tracking-tight text-slate-900 sm:text-lg dark:text-slate-50"
        >
          VidyaGeo Studio
        </button>

        {/* Desktop Primary Navigation */}
        <nav
          aria-label="Primary workspaces"
          className="hidden items-center gap-6 md:flex"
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
            className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-colors sm:gap-2 sm:px-4 sm:py-2 ${
              isVoiceActive
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-sky-700 hover:bg-sky-800 dark:bg-sky-600 dark:hover:bg-sky-500"
            }`}
          >
            {isVoiceActive ? (
              <>
                <MicOff className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Stop Voice Tutor</span>
                <span className="sm:hidden">Stop Voice</span>
              </>
            ) : (
              <>
                <Mic className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Start Voice Tutor</span>
                <span className="sm:hidden">Voice</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Mobile Primary Navigation Bar — always visible without clipping */}
      <nav
        aria-label="Mobile workspaces"
        className="grid grid-cols-4 border-t border-slate-100 bg-white md:hidden dark:border-slate-800/80 dark:bg-slate-950"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSection(item.id)}
              className={`cursor-pointer whitespace-nowrap border-b-2 px-1 py-2.5 text-center text-xs font-medium transition-colors ${
                active
                  ? "border-sky-600 text-sky-700 dark:border-sky-400 dark:text-sky-300"
                  : "border-transparent text-slate-600 dark:text-slate-400"
              }`}
            >
              {item.shortLabel}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
