interface TitleOverlayProps {
  onStart: () => void;
}

export function TitleOverlay({ onStart }: TitleOverlayProps) {
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between pointer-events-none px-6 py-4 md:px-10 md:py-5"
      aria-label="Ferrous Revival Title Screen"
    >
      {/* Top calm negative-space region: Bespoke SVG craft emblem & title lockup */}
      <div className="flex justify-center md:justify-start pointer-events-auto">
        <div
          className="inline-flex flex-col sm:flex-row sm:items-center gap-4 px-5 py-3.5 rounded-xl border border-[#4E3622]/30 shadow-[0_12px_28px_rgba(24,14,7,0.26)]"
          style={{ backgroundColor: 'rgba(250, 245, 236, 0.95)' }}
        >
          {/* Bespoke inline SVG Workshop Crest & Title Lockup */}
          <div className="flex items-center gap-3">
            <svg
              viewBox="0 0 48 48"
              className="w-10 h-10 shrink-0"
              aria-hidden="true"
            >
              <circle
                cx="24"
                cy="24"
                r="21"
                fill="#2E2118"
                stroke="#C2883A"
                strokeWidth="2"
              />
              <circle
                cx="24"
                cy="24"
                r="16.5"
                fill="none"
                stroke="#C2883A"
                strokeWidth="0.8"
                strokeOpacity="0.45"
              />
              {/* Stylized forged wrench silhouette */}
              <path
                d="M15.5 32.5L26.5 21.5C26 19.2 26.8 16.7 28.6 14.9C30.4 13.1 33 12.4 35.3 13.1L31.4 17L33 18.6L36.9 14.7C37.6 17 36.9 19.6 35.1 21.4C33.3 23.2 30.8 24 28.5 23.5L17.5 34.5C16.7 35.3 15.4 35.3 14.6 34.5L13.5 33.4C12.7 32.6 12.7 31.3 13.5 30.5Z"
                fill="#E8C987"
              />
            </svg>
            <div>
              <h1 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-[#241A13] leading-none">
                Ferrous Revival
              </h1>
              <p className="mt-1 text-xs md:text-sm text-[#5E4B3C] leading-snug">
                Soak, peel, scrub, and polish weathered relics back to gleaming steel.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:pl-3 sm:border-l sm:border-[#4E3622]/15">
            <button
              type="button"
              data-start="true"
              onClick={onStart}
              className="px-5 py-2.5 rounded-lg bg-[#2A1E15] text-[#FAF5EC] text-sm font-semibold tracking-wide hover:bg-[#3F2E21] active:translate-y-px transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C2883A] cursor-pointer whitespace-nowrap"
            >
              Start Restoration
            </button>
          </div>
        </div>
      </div>

      {/* Bottom single-line flat control hint */}
      <div className="flex justify-center">
        <div
          className="px-4 py-1.5 rounded-lg border border-[#4E3622]/25 text-xs font-medium text-[#2E2219] tracking-wide text-center"
          style={{ backgroundColor: 'rgba(250, 245, 236, 0.88)' }}
        >
          1–5 Select Tool · Drag Item to Restore · ← / → or Drag Outside to Rotate · M Mute · Esc Pause
        </div>
      </div>
    </div>
  );
}
