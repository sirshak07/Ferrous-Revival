import { useCallback, useEffect, useRef, useState } from 'react';
import { RestorationCanvas } from './components/RestorationCanvas';
import { TitleOverlay } from './components/TitleOverlay';
import { WorkbenchHud } from './components/WorkbenchHud';
import { PauseModal, VictoryModal } from './components/WorkshopModals';
import { SoundtrackPlayer } from './game/audioEngine';
import { easeProgressValue } from './game/restorationLogic';
import {
  RELICS,
  TOOLS,
  type GamePhase,
  type ObjectId,
  type RestorationProgress,
  type RunSummary,
  type ToolId,
} from './game/types';

export interface WrongToolHintState {
  message: string;
  recommendedTool: ToolId;
  x: number;
  y: number;
}

export type OnboardingStep = 0 | 1 | 2 | 'done';

const ONBOARDING_STORAGE_KEY = 'ferrous_onboarding_done';

const INITIAL_PROGRESS: RestorationProgress = {
  percent: 0,
  rawPercent: 0,
  side1Percent: 0,
  side2Percent: 0,
  dominantLayer: 'crust',
  crustClearedPercent: 0,
  rustBrushedPercent: 0,
  tarnishWipedPercent: 0,
  blackDotsClearedPercent: 0,
  polishPercent: 0,
  soakedPercent: 0,
  isComplete: false,
};

function checkAutostartParam(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
}

function readInitialOnboardingStep(): OnboardingStep {
  if (typeof window === 'undefined') return 'done';
  try {
    return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1'
      ? 'done'
      : 0;
  } catch {
    return 0;
  }
}

export default function App() {
  const [phase, setPhase] = useState<GamePhase>(() =>
    checkAutostartParam() ? 'playing' : 'title',
  );
  const [objectId, setObjectId] = useState<ObjectId>('wrench');
  const [activeTool, setActiveTool] = useState<ToolId>('lemon');
  const [muted, setMuted] = useState(false);
  const [resetNonce, setResetNonce] = useState(0);
  const [flipNonce, setFlipNonce] = useState(0);
  const [activeSide, setActiveSide] = useState<1 | 2>(1);
  const [progress, setProgress] = useState<RestorationProgress>(INITIAL_PROGRESS);
  const [displayPercent, setDisplayPercent] = useState(0);
  const [usedTools, setUsedTools] = useState<Partial<Record<ToolId, boolean>>>({});
  const [wrongToolHint, setWrongToolHint] = useState<WrongToolHintState | null>(null);
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep>(
    readInitialOnboardingStep,
  );
  const [summary, setSummary] = useState<RunSummary | null>(null);

  const strokesRef = useRef(0);
  const elapsedRef = useRef(0);
  const lastTickRef = useRef<number | null>(null);
  const soundtrackRef = useRef<SoundtrackPlayer | null>(null);
  const wrongHintTimerRef = useRef<number | null>(null);
  const displayPercentRef = useRef(0);
  const targetRawRef = useRef(0);

  if (!soundtrackRef.current) {
    soundtrackRef.current = new SoundtrackPlayer();
  }

  useEffect(() => {
    return () => {
      soundtrackRef.current?.dispose();
      if (wrongHintTimerRef.current !== null) {
        window.clearTimeout(wrongHintTimerRef.current);
      }
    };
  }, []);

  // Eased percentage counter so the number visibly ticks up while player works
  useEffect(() => {
    targetRawRef.current = progress.isComplete ? 100 : progress.rawPercent;
    if (progress.rawPercent === 0 && !progress.isComplete) {
      displayPercentRef.current = 0;
      setDisplayPercent(0);
      return;
    }
    if (progress.isComplete) {
      displayPercentRef.current = 100;
      setDisplayPercent(100);
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.1, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const nextVal = easeProgressValue(
        displayPercentRef.current,
        targetRawRef.current,
        dt,
      );
      displayPercentRef.current = nextVal;
      const rounded = nextVal >= 99.6 ? 99 : Math.round(nextVal);
      setDisplayPercent((prev) => (prev === rounded ? prev : rounded));
      if (Math.abs(targetRawRef.current - nextVal) > 0.08) {
        rafId = requestAnimationFrame(step);
      }
    };

    if (Math.abs(targetRawRef.current - displayPercentRef.current) > 0.08) {
      rafId = requestAnimationFrame(step);
    }
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [progress.rawPercent, progress.isComplete]);

  // Clear wrong-tool toast when player switches to another tool
  useEffect(() => {
    setWrongToolHint(null);
    if (wrongHintTimerRef.current !== null) {
      window.clearTimeout(wrongHintTimerRef.current);
      wrongHintTimerRef.current = null;
    }
  }, [activeTool]);

  // Unlock background soundtrack smoothly on the first user interaction
  useEffect(() => {
    const unlockSoundtrack = (e: Event) => {
      if (
        e.target instanceof Element &&
        e.target.closest('[aria-label*="audio"]')
      ) {
        return;
      }
      soundtrackRef.current?.ensureStarted();
    };
    window.addEventListener('pointerdown', unlockSoundtrack, { passive: true });
    window.addEventListener('keydown', unlockSoundtrack, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockSoundtrack);
      window.removeEventListener('keydown', unlockSoundtrack);
    };
  }, []);

  // Sync soundtrack phase volume & mute state
  useEffect(() => {
    soundtrackRef.current?.setPhase(phase);
  }, [phase]);

  useEffect(() => {
    soundtrackRef.current?.setMuted(muted);
  }, [muted]);

  // Sync document.body.dataset.state cleanly with the game state machine
  useEffect(() => {
    const mappedState = phase === 'victory' ? 'gameover' : phase;
    document.body.dataset.state = mappedState;
  }, [phase]);

  // Track active play elapsed time without causing 60Hz React renders
  useEffect(() => {
    if (phase !== 'playing') {
      lastTickRef.current = null;
      return;
    }
    lastTickRef.current = performance.now();
    const interval = window.setInterval(() => {
      const now = performance.now();
      if (lastTickRef.current !== null) {
        elapsedRef.current += (now - lastTickRef.current) / 1000;
      }
      lastTickRef.current = now;
    }, 250);
    return () => window.clearInterval(interval);
  }, [phase]);

  const startRestoration = useCallback((targetObject?: ObjectId) => {
    soundtrackRef.current?.ensureStarted();
    if (targetObject) {
      setObjectId(targetObject);
    }
    strokesRef.current = 0;
    elapsedRef.current = 0;
    displayPercentRef.current = 0;
    targetRawRef.current = 0;
    setDisplayPercent(0);
    setActiveSide(1);
    setUsedTools({});
    setWrongToolHint(null);
    setSummary(null);
    setActiveTool('lemon');
    setResetNonce((n) => n + 1);
    setPhase('playing');
  }, []);

  const handleRestartCurrent = useCallback(() => {
    strokesRef.current = 0;
    elapsedRef.current = 0;
    displayPercentRef.current = 0;
    targetRawRef.current = 0;
    setDisplayPercent(0);
    setActiveSide(1);
    setUsedTools({});
    setWrongToolHint(null);
    setSummary(null);
    setResetNonce((n) => n + 1);
    setPhase('playing');
  }, []);

  const handleFlipObject = useCallback(() => {
    setFlipNonce((n) => n + 1);
  }, []);

  const handleToolSuccess = useCallback((tool: ToolId) => {
    setUsedTools((prev) => (prev[tool] ? prev : { ...prev, [tool]: true }));
    setOnboardingStep((prev) => {
      if (prev === 0 && tool === 'lemon') return 1;
      if (prev === 1 && tool === 'razor') return 2;
      if (prev === 2 && tool === 'brush') {
        try {
          window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
        } catch {
          // ignore storage unavailability
        }
        return 'done';
      }
      return prev;
    });
  }, []);

  const handleWrongToolFeedback = useCallback((event: WrongToolHintState) => {
    setWrongToolHint(event);
    if (wrongHintTimerRef.current !== null) {
      window.clearTimeout(wrongHintTimerRef.current);
    }
    wrongHintTimerRef.current = window.setTimeout(() => {
      setWrongToolHint(null);
      wrongHintTimerRef.current = null;
    }, 1900);
  }, []);

  const handleStrokeIncrement = useCallback(() => {
    strokesRef.current += 1;
  }, []);

  const handleCelebrationComplete = useCallback(() => {
    const relic = RELICS.find((r) => r.id === objectId) ?? RELICS[0];
    setSummary({
      objectId,
      objectName: relic.name,
      percent: 100,
      elapsedSeconds: elapsedRef.current,
      strokesCount: strokesRef.current,
    });
    setPhase('victory');
  }, [objectId]);

  const handleNextRelic = useCallback(() => {
    const next: ObjectId = objectId === 'wrench' ? 'bell' : 'wrench';
    startRestoration(next);
  }, [objectId, startRestoration]);

  // Global keyboard shortcuts (Enter/Space on Title, 1-5 Tools, F Flip, M Mute, R Reset, Esc/P Pause)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;

      if (phase === 'title') {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          startRestoration();
        }
        return;
      }

      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        if (phase === 'playing') {
          e.preventDefault();
          setPhase('paused');
        } else if (phase === 'paused') {
          e.preventDefault();
          setPhase('playing');
        }
        return;
      }

      if (e.key === 'm' || e.key === 'M') {
        setMuted((m) => !m);
        return;
      }

      if (phase === 'playing') {
        const matchedTool = TOOLS.find((t) => t.shortcut === e.key);
        if (matchedTool) {
          setActiveTool(matchedTool.id);
          return;
        }
        if (e.key === 'f' || e.key === 'F') {
          e.preventDefault();
          handleFlipObject();
          return;
        }
        if (e.key === 'r' || e.key === 'R') {
          handleRestartCurrent();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, startRestoration, handleRestartCurrent, handleFlipObject]);

  return (
    <main
      className="relative w-screen h-screen overflow-hidden select-none"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <RestorationCanvas
        phase={phase}
        objectId={objectId}
        activeTool={activeTool}
        muted={muted}
        resetNonce={resetNonce}
        flipNonce={flipNonce}
        onProgressChange={setProgress}
        onActiveSideChange={setActiveSide}
        onToolSuccess={handleToolSuccess}
        onWrongToolFeedback={handleWrongToolFeedback}
        onStrokeIncrement={handleStrokeIncrement}
        onCelebrationComplete={handleCelebrationComplete}
      />

      {phase === 'title' && (
        <TitleOverlay onStart={() => startRestoration()} />
      )}

      {(phase === 'playing' || phase === 'paused' || phase === 'victory') && (
        <WorkbenchHud
          phase={phase}
          objectId={objectId}
          activeTool={activeTool}
          progress={progress}
          displayPercent={displayPercent}
          activeSide={activeSide}
          usedTools={usedTools}
          wrongToolHint={wrongToolHint}
          onboardingStep={onboardingStep}
          muted={muted}
          onSelectTool={setActiveTool}
          onFlip={handleFlipObject}
          onToggleMute={() => setMuted((m) => !m)}
          onPause={() => setPhase('paused')}
          onReset={handleRestartCurrent}
        />
      )}

      {phase === 'paused' && (
        <PauseModal
          objectId={objectId}
          percent={progress.percent}
          onResume={() => setPhase('playing')}
          onRestart={handleRestartCurrent}
          onTitle={() => {
            setResetNonce((n) => n + 1);
            setPhase('title');
          }}
        />
      )}

      {phase === 'victory' && summary && (
        <VictoryModal
          summary={summary}
          onPlayAgain={handleRestartCurrent}
          onNextRelic={handleNextRelic}
        />
      )}
    </main>
  );
}

