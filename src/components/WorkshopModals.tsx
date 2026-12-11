import { RELICS, type ObjectId, type RunSummary } from '../game/types';

interface PauseModalProps {
  objectId: ObjectId;
  percent: number;
  onResume: () => void;
  onRestart: () => void;
}

export function PauseModal({
  objectId,
  percent,
  onResume,
  onRestart,
}: PauseModalProps) {
  const relic = RELICS.find((r) => r.id === objectId) ?? RELICS[0];

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(26, 17, 10, 0.56)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-modal-title"
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-[#4E3622]/35 p-6 shadow-[0_24px_56px_rgba(16,9,4,0.45)]"
        style={{ backgroundColor: '#FAF5EC' }}
      >
        <h2
          id="pause-modal-title"
          className="font-display text-2xl font-semibold text-[#241A13]"
        >
          Level Paused
        </h2>
        <p className="mt-1 text-sm text-[#635041]">
          {relic.name} · <span className="tabular-nums font-semibold">{percent}%</span> cleaned
        </p>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-2.5 px-4 rounded-xl bg-[#2A1E15] text-[#FAF5EC] text-sm font-semibold hover:bg-[#3E2D20] transition-colors cursor-pointer"
          >
            Resume Level
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="w-full py-2.5 px-4 rounded-xl border border-[#4E3622]/30 bg-[#F2E8D8] text-[#2A1E15] text-sm font-semibold hover:bg-[#E7DAC6] transition-colors cursor-pointer"
          >
            Restart Level
          </button>
        </div>
      </div>
    </div>
  );
}

interface VictoryModalProps {
  summary: RunSummary;
  onPlayAgain: () => void;
  onNextRelic: () => void;
}

export function VictoryModal({
  summary,
  onPlayAgain,
  onNextRelic,
}: VictoryModalProps) {
  const currentRelic =
    RELICS.find((r) => r.id === summary.objectId) ?? RELICS[0];
  const isFinalLevel = currentRelic.level >= RELICS.length;

  return (
    <div
      className="fixed inset-0 z-30 flex items-end sm:items-center justify-center p-4 pb-8"
      style={{ backgroundColor: 'rgba(26, 17, 10, 0.36)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="victory-modal-title"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#4E3622]/35 p-6 shadow-[0_24px_60px_rgba(16,9,4,0.45)]"
        style={{ backgroundColor: '#FAF5EC' }}
      >
        <div className="text-xs font-semibold uppercase tracking-wider text-[#3E7B4F]">
          Level {currentRelic.level} Completed
        </div>
        <h2
          id="victory-modal-title"
          className="mt-1 font-display text-2xl font-semibold text-[#241A13]"
        >
          Nice job!
        </h2>
        <p className="mt-1 text-sm text-[#635041]">
          {isFinalLevel
            ? `Level ${currentRelic.level} is gleaming! You restored all ${RELICS.length} workshop items.`
            : `Level ${currentRelic.level} is cleaned and shining. Ready for the next one?`}
        </p>

        <div className="mt-5 flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onNextRelic}
            className="flex-1 py-2.5 px-4 rounded-xl bg-[#2A1E15] text-[#FAF5EC] text-sm font-semibold hover:bg-[#3E2D20] transition-colors cursor-pointer whitespace-nowrap"
          >
            {isFinalLevel ? 'Replay from Level 1' : 'Go to Next Level'}
          </button>
          <button
            type="button"
            onClick={onPlayAgain}
            className="py-2.5 px-4 rounded-xl border border-[#4E3622]/30 bg-[#F2E8D8] text-[#2A1E15] text-sm font-semibold hover:bg-[#E7DAC6] transition-colors cursor-pointer whitespace-nowrap"
          >
            Restart
          </button>
        </div>
      </div>
    </div>
  );
}
