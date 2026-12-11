import { useEffect, useRef, useState } from 'react';
import type { OnboardingStep } from '../App';
import {
  RELICS,
  TOOLS,
  type GamePhase,
  type ObjectId,
  type RestorationProgress,
  type ToolId,
} from '../game/types';

interface WorkbenchHudProps {
  phase: GamePhase;
  objectId: ObjectId;
  activeTool: ToolId;
  progress?: RestorationProgress;
  displayPercent: number;
  activeSide?: 1 | 2;
  usedTools?: Partial<Record<ToolId, boolean>>;
  recommendedTool?: ToolId | null;
  onboardingStep: OnboardingStep;
  muted: boolean;
  onSelectTool: (tool: ToolId) => void;
  onFlip?: () => void;
  onToggleMute: () => void;
  onPause: () => void;
  onReset: () => void;
  onSelectLevel?: (id: ObjectId) => void;
}

function ToolIconSvg({ tool }: { tool: ToolId }) {
  if (tool === 'lemon') {
    return (
      <svg viewBox="0 0 28 28" className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" aria-hidden="true">
        <circle cx="14" cy="14" r="11" fill="#E3AD17" stroke="#6E4E07" strokeWidth="1.5" />
        <circle cx="14" cy="14" r="8.5" fill="#FAF2D8" />
        <circle cx="14" cy="14" r="6.8" fill="#F7CE44" />
        <path
          d="M14 7.5V20.5M7.5 14H20.5M9.4 9.4L18.6 18.6M18.6 9.4L9.4 18.6"
          stroke="#FAF2D8"
          strokeWidth="1.1"
        />
      </svg>
    );
  }
  if (tool === 'razor') {
    return (
      <svg viewBox="0 0 28 28" className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" aria-hidden="true">
        <g transform="rotate(-35 14 14)">
          <rect
            x="4"
            y="8"
            width="8"
            height="12"
            rx="1"
            fill="#CBD4DC"
            stroke="#3A424A"
            strokeWidth="1.4"
          />
          <line x1="5" y1="8.5" x2="5" y2="19.5" stroke="#FFFFFF" strokeWidth="1.5" />
          <rect x="11.5" y="7.5" width="3.5" height="13" rx="1" fill="#C4953B" />
          <rect
            x="15"
            y="9.5"
            width="10"
            height="9"
            rx="3"
            fill="#7D4927"
            stroke="#361E0D"
            strokeWidth="1.2"
          />
        </g>
      </svg>
    );
  }
  if (tool === 'brush') {
    return (
      <svg viewBox="0 0 28 28" className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" aria-hidden="true">
        <g transform="rotate(-25 14 14)">
          <path
            d="M6 16V21M9 16V21.5M12 16V21.5M15 16V21"
            stroke="#C7923E"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <rect
            x="4.5"
            y="11"
            width="12"
            height="5.5"
            rx="2"
            fill="#8D562E"
            stroke="#3A200E"
            strokeWidth="1.3"
          />
          <rect
            x="15"
            y="12"
            width="10"
            height="3.8"
            rx="1.8"
            fill="#7B4925"
            stroke="#3A200E"
            strokeWidth="1.2"
          />
        </g>
      </svg>
    );
  }
  if (tool === 'cloth') {
    return (
      <svg viewBox="0 0 28 28" className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" aria-hidden="true">
        <path
          d="M5 10C9 6 19 6 23 11C25 15 23 20 18 21C12 22 6 20 5 15C4.5 13 4.5 11.5 5 10Z"
          fill="#F4ECE0"
          stroke="#8B7963"
          strokeWidth="1.5"
        />
        <path
          d="M8 12.5C11.5 14.5 16 14 20 12.5M8.5 16.5C12 18 15.5 17.8 18.5 16.5"
          stroke="#9D8B73"
          strokeWidth="1.2"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 28 28" className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" aria-hidden="true">
      <g transform="rotate(-38 14 14)">
        <line x1="2" y1="14" x2="7.5" y2="14" stroke="#F05A36" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="3" cy="14" r="1.6" fill="#FFD699" />
        <path d="M7.5 11.5L11 10.5V17.5L7.5 16.5Z" fill="#C46C3B" stroke="#3B1F10" strokeWidth="1" />
        <rect x="11" y="10" width="4" height="8" rx="0.8" fill="#D5A84E" stroke="#4D3710" strokeWidth="1" />
        <rect x="15" y="10.5" width="10" height="7" rx="2.5" fill="#3B4148" stroke="#181C20" strokeWidth="1.2" />
        <circle cx="18" cy="13" r="1" fill="#FF6E42" />
      </g>
    </svg>
  );
}

const ONBOARDING_META: Record<
  0 | 1 | 2,
  { targetTool: ToolId; label: string; promptActive: string; promptSwitch: string }
> = {
  0: {
    targetTool: 'lemon',
    label: 'Step 1 of 3 · Lemon',
    promptActive: 'Drag Lemon across dark rust crust to soak it',
    promptSwitch: 'Select Lemon on the left and drag across dark crust',
  },
  1: {
    targetTool: 'razor',
    label: 'Step 2 of 3 · Scraper',
    promptActive: 'Drag Scraper across soaked patches to peel curls',
    promptSwitch: 'Select Scraper on the left to peel the soaked crust',
  },
  2: {
    targetTool: 'brush',
    label: 'Step 3 of 3 · Brush',
    promptActive: 'Scrub with the Brush to clear orange rust',
    promptSwitch: 'Select Brush on the left to scrub the orange rust',
  },
};

export function WorkbenchHud({
  phase,
  objectId,
  activeTool,
  displayPercent,
  recommendedTool,
  onboardingStep,
  muted,
  onSelectTool,
  onToggleMute,
  onPause,
  onReset,
  onSelectLevel,
}: WorkbenchHudProps) {
  const relic = RELICS.find((r) => r.id === objectId) ?? RELICS[0];

  // Trigger a crisp milestone bump whenever displayPercent crosses a 5% boundary
  const [milestoneBumpKey, setMilestoneBumpKey] = useState(0);
  const lastMilestoneRef = useRef(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (phase !== 'playing') {
      setSettingsOpen(false);
    }
  }, [phase]);

  useEffect(() => {
    if (!settingsOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (settingsRef.current && e.target instanceof Node && !settingsRef.current.contains(e.target)) {
        setSettingsOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => window.removeEventListener('pointerdown', handleOutside);
  }, [settingsOpen]);

  useEffect(() => {
    const milestone = Math.floor(displayPercent / 5);
    if (displayPercent === 0) {
      lastMilestoneRef.current = 0;
      return;
    }
    if (milestone > lastMilestoneRef.current && milestone > 0) {
      lastMilestoneRef.current = milestone;
      setMilestoneBumpKey((k) => k + 1);
    }
  }, [displayPercent]);

  // 1.5x larger progress ring geometry
  const ringRadius = 31;
  const ringCirc = 2 * Math.PI * ringRadius;
  const dashOffset = ringCirc * (1 - displayPercent / 100);

  const onboardingInfo =
    phase === 'playing' && relic.level === 1 && onboardingStep !== 'done'
      ? ONBOARDING_META[onboardingStep]
      : null;

  return (
    <div
      className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-2.5 sm:p-4 md:p-6 select-none"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      {/* Top Perimeter Row */}
      <div className="flex items-start justify-between gap-2 sm:gap-4">
        {/* Top-Left Object Identification + Side 1 / Side 2 Flip Strip */}
        <div className="flex flex-col items-start gap-1.5 sm:gap-2 min-w-0">
          <div
            className="px-2.5 py-1.5 sm:px-4 sm:py-2.5 rounded-xl border border-[#4E3622]/25 shadow-[0_6px_18px_rgba(24,14,7,0.18)] max-w-[164px] sm:max-w-none"
            style={{ backgroundColor: 'rgba(250, 245, 236, 0.92)' }}
          >
            <div className="font-display text-xs sm:text-base md:text-lg font-semibold text-[#241A13] leading-tight truncate">
              {relic.name}
            </div>
            {relic.difficulty !== 'Standard' && (
              <div className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-[#9A4D24] mt-0.5">
                {relic.difficulty} · Tough Rust
              </div>
            )}
          </div>
        </div>

        {/* Top-Right Enlarged Progress Ring + Settings Menu */}
        <div ref={settingsRef} className="relative flex items-start gap-1 sm:gap-2.5 pointer-events-auto shrink-0">
          <div
            key={milestoneBumpKey}
            className={`flex items-center gap-2 sm:gap-3.5 px-1.5 py-1 sm:px-4 sm:py-2.5 rounded-2xl border border-[#4E3622]/25 shadow-[0_6px_18px_rgba(24,14,7,0.18)] ${
              milestoneBumpKey > 0 ? 'animate-milestone-bump' : ''
            }`}
            style={{ backgroundColor: 'rgba(250, 245, 236, 0.94)' }}
            aria-label={`Cleaned progress ${displayPercent}%`}
          >
            <div className="relative w-14 h-14 sm:w-[74px] sm:h-[74px] flex items-center justify-center shrink-0">
              <svg
                viewBox="0 0 76 76"
                className="w-14 h-14 sm:w-[74px] sm:h-[74px] -rotate-90"
                aria-hidden="true"
              >
                <circle
                  cx="38"
                  cy="38"
                  r={ringRadius}
                  fill="none"
                  stroke="#E3D7C5"
                  strokeWidth="5.5"
                />
                <circle
                  cx="38"
                  cy="38"
                  r={ringRadius}
                  fill="none"
                  stroke={displayPercent >= 100 ? '#3E7B4F' : '#B8762C'}
                  strokeWidth="5.5"
                  strokeLinecap="round"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={dashOffset}
                  className="transition-[stroke-dashoffset] duration-150 ease-out"
                />
              </svg>
              <span
                data-testid="progress-percent"
                className="absolute font-mono-tabular text-base sm:text-xl font-bold text-[#241A13] tracking-tight"
              >
                {displayPercent}%
              </span>
            </div>
            <div className="hidden sm:block pr-1">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#5A4535]">
                Cleaned
              </div>
            </div>
          </div>

          <div className="pt-0.5 sm:pt-1">
            <button
              type="button"
              data-testid="settings-button"
              onClick={(e) => {
                e.currentTarget.blur();
                setSettingsOpen((open) => !open);
              }}
              aria-label="Settings"
              aria-expanded={settingsOpen}
              aria-haspopup="menu"
              title="Settings"
              tabIndex={-1}
              className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg border border-[#4E3622]/30 flex items-center justify-center text-[#2A1E15] hover:bg-[#EFE5D5] transition-colors shadow-sm cursor-pointer"
              style={{ backgroundColor: 'rgba(250, 245, 236, 0.94)' }}
            >
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4 sm:w-5 sm:h-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="3.2" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 .92-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51.92H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
              </svg>
            </button>
          </div>

          {settingsOpen && (
            <div
              data-testid="settings-menu"
              role="menu"
              aria-label="Settings menu"
              className="absolute right-0 top-full mt-2 w-48 p-1.5 rounded-xl border border-[#4E3622]/30 shadow-[0_14px_32px_rgba(22,12,5,0.28)] z-30 flex flex-col gap-0.5"
              style={{ backgroundColor: 'rgba(250, 245, 236, 0.98)' }}
            >
              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#6F5B4B] border-b border-[#4E3622]/15 mb-0.5">
                Settings
              </div>

              <button
                type="button"
                role="menuitem"
                data-testid="settings-mute"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleMute();
                }}
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                aria-pressed={muted}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#2A1E15] hover:bg-[#EAE0CF] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  {muted ? (
                    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9">
                      <path d="M11 5L6 9H2v6h4l5 4V5z" strokeLinejoin="round" />
                      <line x1="22" y1="9" x2="16" y2="15" strokeLinecap="round" />
                      <line x1="16" y1="9" x2="22" y2="15" strokeLinecap="round" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9">
                      <path d="M11 5L6 9H2v6h4l5 4V5z" strokeLinejoin="round" />
                      <path d="M15.5 8.5a5 5 0 0 1 0 7" strokeLinecap="round" />
                      <path d="M18.5 6a8.5 8.5 0 0 1 0 12" strokeLinecap="round" />
                    </svg>
                  )}
                  <span>{muted ? 'Sound: Off' : 'Sound: On'}</span>
                </span>
                <span className="text-[10px] text-[#7A6351] font-mono">M</span>
              </button>

              <button
                type="button"
                role="menuitem"
                data-testid="settings-restart"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setSettingsOpen(false);
                  onReset();
                }}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#2A1E15] hover:bg-[#EAE0CF] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9">
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M3 3v5h5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span>Restart</span>
                </span>
                <span className="text-[10px] text-[#7A6351] font-mono">R</span>
              </button>

              <button
                type="button"
                role="menuitem"
                data-testid="settings-pause"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setSettingsOpen(false);
                  onPause();
                }}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#2A1E15] hover:bg-[#EAE0CF] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="currentColor">
                    <rect x="6.5" y="5" width="4" height="14" rx="1" />
                    <rect x="13.5" y="5" width="4" height="14" rx="1" />
                  </svg>
                  <span>Pause</span>
                </span>
                <span className="text-[10px] text-[#7A6351] font-mono">Esc</span>
              </button>

              {onSelectLevel && (
                <div className="mt-1 pt-1.5 px-1.5 pb-1 border-t border-[#4E3622]/15">
                  <div className="px-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#6F5B4B]">
                    Level
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {RELICS.map((item) => {
                      const active = item.id === objectId;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="menuitem"
                          data-testid={`settings-level-${item.level}`}
                          title={item.name}
                          aria-label={item.name}
                          aria-current={active ? 'true' : undefined}
                          onClick={(e) => {
                            e.currentTarget.blur();
                            setSettingsOpen(false);
                            onSelectLevel(item.id);
                          }}
                          className={`py-1.5 rounded-md text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#2A1E15] text-[#FAF5EC] shadow-xs'
                              : 'bg-[#F0E6D6] text-[#2A1E15] hover:bg-[#E2D4BE]'
                          }`}
                        >
                          {item.level}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 3-Step First-Run Pointer Tutorial Overlay (never blocks pointer input on item) */}
      {onboardingInfo && (
        <div
          data-testid="onboarding-guide"
          className="fixed left-1/2 top-[7.5%] sm:top-6 -translate-x-1/2 z-15 pointer-events-none flex items-center gap-2 sm:gap-2.5 px-2.5 py-1 sm:px-3.5 sm:py-2 rounded-xl border border-[#4E3622]/25 shadow-[0_8px_22px_rgba(24,14,7,0.2)] max-w-[92vw]"
          style={{ backgroundColor: 'rgba(250, 245, 236, 0.94)' }}
        >
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[#EFE2CC] flex items-center justify-center shrink-0 overflow-hidden">
            <svg
              viewBox="0 0 24 24"
              className="w-4 h-4 sm:w-5 sm:h-5 text-[#9C5C1A] animate-pointer-sweep"
              fill="currentColor"
              stroke="#FAF5EC"
              strokeWidth="1.2"
              aria-hidden="true"
            >
              <path d="M6.5 3L18 12.2L12.8 13.3L15.4 19.2L13 20.3L10.3 14.3L6.6 17.5V3Z" />
            </svg>
          </div>
          <div className="leading-tight sm:leading-snug">
            <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wide text-[#9C5C1A]">
              {onboardingInfo.label}
            </div>
            <div className="text-[11px] sm:text-sm font-medium text-[#241A13]">
              {activeTool === onboardingInfo.targetTool
                ? onboardingInfo.promptActive
                : onboardingInfo.promptSwitch}
            </div>
          </div>
        </div>
      )}

      {/* Middle / Bottom Row: Horizontal Bottom Tool Bar on Mobile, Left Vertical Tool Bar & Opposite Right Controls Menu on Desktop */}
      <div className="flex-1 flex items-end justify-center pb-[max(0.25rem,env(safe-area-inset-bottom))] sm:pb-0 sm:items-center sm:justify-between py-2 gap-3">
        <nav
          aria-label="Restoration tools"
          className="pointer-events-auto flex flex-row sm:flex-col items-center sm:items-stretch justify-center gap-1 sm:gap-1.5 p-1.5 rounded-2xl border border-[#4E3622]/30 shadow-[0_12px_30px_rgba(22,12,5,0.28)] max-w-full"
          style={{ backgroundColor: 'rgba(248, 241, 230, 0.95)' }}
        >
          {TOOLS.map((tool) => {
            const isSelected = activeTool === tool.id;
            const activeRecommended =
              recommendedTool ?? onboardingInfo?.targetTool ?? null;
            const isRecommendedPulse =
              phase === 'playing' &&
              relic.level === 1 &&
              !isSelected &&
              activeRecommended === tool.id;

            return (
              <button
                key={tool.id}
                type="button"
                data-tool={tool.id}
                data-pulsing={isRecommendedPulse ? 'true' : 'false'}
                aria-pressed={isSelected}
                aria-label={`${tool.name}: ${tool.roleClue}`}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSelectTool(tool.id);
                }}
                className={`group relative flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-0.5 sm:gap-2.5 px-2.5 py-1.5 sm:px-3 sm:py-2 min-w-[58px] sm:min-w-0 rounded-xl transition-transform duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#2A1E15] ${
                  isSelected
                    ? 'bg-[#2A1E15] text-[#FAF5EC] -translate-y-0.5 sm:translate-y-0 sm:translate-x-0.5 shadow-md'
                    : isRecommendedPulse
                      ? 'text-[#241A13] animate-tool-pulse'
                      : 'bg-transparent text-[#2E2219] hover:bg-[#EAE0CF]'
                }`}
              >
                <ToolIconSvg tool={tool.id} />
                <div className="text-center sm:text-left leading-tight">
                  <div className="text-[10px] sm:text-sm font-semibold">
                    {tool.shortLabel}
                  </div>
                  <div
                    className={`hidden md:block text-[11px] ${
                      isSelected ? 'text-[#D6C7B5]' : 'text-[#6F5B4B]'
                    }`}
                  >
                    {tool.roleClue}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>

        {/* Right-Side Controls Menu (opposite tool bar) */}
        <aside
          data-testid="controls-menu"
          aria-label="Controls guide"
          className="hidden md:block pointer-events-auto w-[228px] p-3 rounded-2xl border border-[#4E3622]/30 shadow-[0_12px_30px_rgba(22,12,5,0.28)] text-[#241A13]"
          style={{ backgroundColor: 'rgba(248, 241, 230, 0.95)' }}
        >
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#6F5B4B] pb-1.5 mb-2 border-b border-[#4E3622]/15">
            Controls
          </div>
          <ul className="space-y-1.5 text-[11.5px] leading-snug">
            <li className="flex items-start gap-1.5">
              <span className="text-[#B8762C] font-bold leading-none mt-0.5" aria-hidden="true">•</span>
              <div>
                <span className="font-semibold text-[#241A13]">Drag outside:</span>{' '}
                <span className="text-[#5E4B3C]">Rotate view</span>
              </div>
            </li>
            <li className="flex items-start gap-1.5">
              <span className="text-[#B8762C] font-bold leading-none mt-0.5" aria-hidden="true">•</span>
              <div>
                <span className="font-semibold text-[#241A13]">← / → or A / D:</span>{' '}
                <span className="text-[#5E4B3C]">Spin object</span>
              </div>
            </li>
            <li className="flex items-start gap-1.5">
              <span className="text-[#B8762C] font-bold leading-none mt-0.5" aria-hidden="true">•</span>
              <div>
                <span className="font-semibold text-[#241A13]">F key:</span>{' '}
                <span className="text-[#5E4B3C]">Flip to other side</span>
              </div>
            </li>
            <li className="flex items-start gap-1.5">
              <span className="text-[#B8762C] font-bold leading-none mt-0.5" aria-hidden="true">•</span>
              <div>
                <span className="font-semibold text-[#241A13]">1 – 5 keys:</span>{' '}
                <span className="text-[#5E4B3C]">Pick a tool</span>
              </div>
            </li>
            <li className="flex items-start gap-1.5">
              <span className="text-[#B8762C] font-bold leading-none mt-0.5" aria-hidden="true">•</span>
              <div>
                <span className="font-semibold text-[#241A13]">R / M / Esc:</span>{' '}
                <span className="text-[#5E4B3C]">Reset / Mute / Pause</span>
              </div>
            </li>
          </ul>
        </aside>
      </div>
    </div>
  );
}

