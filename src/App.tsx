// src/App.tsx
//
// Beatmatch Trainer: training rounds on an on-screen controller, with MIDI, real tracks, and progress.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { renderLoop } from "./engine/loops";
import { Deck } from "./engine/Deck";
import { beatOffset, phaseErrorMs, tempoErrorPct } from "./engine/phase";
import { generateExercise, type Exercise } from "./engine/exercises";
import { scoreRound, type RoundResult } from "./engine/scoring";
import { HistoryStore } from "./engine/HistoryStore";
import { loopRegion, type LoadedTrack } from "./engine/track";
import type { MidiHandlers } from "./engine/midi";
import { Progress } from "./ui/Progress";
import { TrackSetup } from "./ui/TrackSetup";
import { MidiPanel } from "./ui/MidiPanel";
import { ControllerView, type RoundPhase, type Stats } from "./ui/ControllerView";
import { Instructions } from "./ui/Instructions";

const PITCH_STEP = 0.02;
const PITCH_RANGE = 8;
const DRIFT_BARS = 16;    // hands-off test length; lower to 8 for quicker rounds
const JOG_RELEASE_MS = 80;  // stop nudging this long after the jog stops turning
const DEG_PER_SEC = 200;    // platter spin: 33⅓ RPM is about 200° per second

const historyStore = new HistoryStore();

const LEVEL_LABELS: Record<number, string> = {
  1: "Level 1 · 1-2% apart · meter on",
  2: "Level 2 · 2-4% apart · meter on",
  3: "Level 3 · 3-6% apart · meter after Lock",
  4: "Level 4 · 4-7.5% apart · ears only",
};

/** Timing info for the current round, kept in a ref because the animation loop reads it. */
interface RoundTiming {
  startTime: number;
  lockTime: number;
  lockOffsetBeats: number;
  lockPhaseMs: number;
  lockTempoErr: number;
  driftEnd: number;
  done: boolean;
}

/** Keeps the pitch inside ±8% and snapped to 0.02% steps. */
const clampPitch = (pct: number) =>
  Math.min(PITCH_RANGE, Math.max(-PITCH_RANGE, Math.round(pct / PITCH_STEP) * PITCH_STEP));

const phaseLabel = (ms: number) =>
  Math.abs(ms) < 20 ? "locked" : ms > 0 ? "B early" : "B late";

export default function App() {
  const ctxRef = useRef<AudioContext | null>(null);
  const decksRef = useRef<{ a: Deck; b: Deck } | null>(null);
  const pitchRef = useRef(0); // mirror of pitchPct that the keyboard handler can read
  const phaseRef = useRef<RoundPhase>("idle");
  const splitRef = useRef(false);
  const timingRef = useRef<RoundTiming | null>(null);
  const exerciseRef = useRef<Exercise | null>(null);
  const jogTimerRef = useRef<number | undefined>(undefined);
  // The latest lock/start function, so MIDI buttons always call the current version.
  const actionsRef = useRef<{ lock: () => void; start: () => void }>({ lock: () => { }, start: () => { } });

  const [roundPhase, setRoundPhaseState] = useState<RoundPhase>("idle");
  const [level, setLevel] = useState(1);
  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [pitchPct, setPitchPct] = useState(0);
  const [splitCue, setSplitCue] = useState(false);
  const [hideMeter, setHideMeter] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [driftProgress, setDriftProgress] = useState(0);
  const [result, setResult] = useState<RoundResult | null>(null);
  const [history, setHistory] = useState<RoundResult[]>([]);
  // Load saved results once, when the app first opens.
  const [allResults, setAllResults] = useState<RoundResult[]>(() => historyStore.load());
  const [track, setTrack] = useState<LoadedTrack | null>(null);
  const [useMyTrack, setUseMyTrack] = useState(false);
  // First-time visitors see the guide; returning visitors go straight to training.
  const [page, setPage] = useState<"train" | "guide">(() => {
    try {
      return localStorage.getItem("beatmatch-trainer.seenGuide") ? "train" : "guide";
    } catch {
      return "train";
    }
  });

  // Keep the ref and the state in step: the ref is for event handlers and the
  // animation loop, the state iis for redrawing the screen.
  const setRoundPhase = useCallback((p: RoundPhase) => {
    phaseRef.current = p;
    setRoundPhaseState(p);
  }, []);

  // useCallback keeps the same function between renders, so the keyboard
  // effect below doesn't need to re-subscribe every time.
  const changePitch = useCallback((pct: number) => {
    const next = clampPitch(pct);
    pitchRef.current = next;
    setPitchPct(next);
    decksRef.current?.b.setRate(1 + next / 100);
  }, []);

  const getContext = useCallback(async () => {
    const ctx = (ctxRef.current ??= new AudioContext());
    await ctx.resume();
    return ctx;
  }, []);

  /** Hold-style nudge: -1 or 1 while pressed, 0 on release. */
  const nudgeB = useCallback((direction: number) => {
    if (direction !== 0 && phaseRef.current !== "playing") return;
    decksRef.current?.b.nudge(direction);
  }, []);

  /** Jog-style nudge: a short burst that ends soon after the job stops moving. */
  const jogNudge = useCallback((direction: number) => {
    if (phaseRef.current !== "playing") return;
    decksRef.current?.b.nudge(direction);
    window.clearTimeout(jogTimerRef.current);
    jogTimerRef.current = window.setTimeout(() => decksRef.current?.b.nudge(0), JOG_RELEASE_MS);
  }, []);

  const startRound = async () => {
    const ctx = await getContext();

    decksRef.current?.a.dispose();
    decksRef.current?.b.dispose();

    const myTrack = useMyTrack ? track : null;
    const ex = generateExercise(level, myTrack?.bpm);

    const bufA = await renderLoop({ bpm: ex.bpmA, sampleRate: ctx.sampleRate });
    const a = new Deck(ctx, bufA, ex.bpmA, ctx.destination);

    let b: Deck;
    let offsetSec: number;
    if (myTrack) {
      // Deck B is your song: beat 0 is the marked downbeat, and it loops whole bars from there.
      b = new Deck(ctx, myTrack.buffer, myTrack.bpm, ctx.destination, myTrack.downbeatSec);
      const [loopStart, loopEnd] = loopRegion(myTrack);
      b.setLoopRegion(loopStart, loopEnd);
      offsetSec = myTrack.downbeatSec + (ex.phaseOffsetBeats * 60) / myTrack.bpm;
    } else {
      const bufB = await renderLoop({ bpm: ex.bpmB, sampleRate: ctx.sampleRate });
      b = new Deck(ctx, bufB, ex.bpmB, ctx.destination);
      offsetSec = (ex.phaseOffsetBeats * 60) / ex.bpmB;
    }

    a.setPan(splitRef.current ? -1 : 0);
    b.setPan(splitRef.current ? 1 : 0);
    decksRef.current = { a, b };
    changePitch(0);   // every round starts with the fader at zero

    const when = ctx.currentTime + 0.1;
    a.play(when);
    b.play(when, offsetSec);

    exerciseRef.current = ex;
    timingRef.current = {
      startTime: when,
      lockTime: 0,
      lockOffsetBeats: 0,
      lockPhaseMs: 0,
      lockTempoErr: 0,
      driftEnd: 0,
      done: false,
    };

    setExercise(ex);
    setResult(null);
    setStats(null);
    setDriftProgress(0);
    setRoundPhase("playing");
  };

  const lock = () => {
    const ctx = ctxRef.current;
    const decks = decksRef.current;
    const timing = timingRef.current;
    if (!ctx || !decks || !timing || phaseRef.current !== "playing") return;

    window.clearTimeout(jogTimerRef.current);
    decks.b.nudge(0);
    const t = ctx.currentTime;

    timing.lockTime = t;
    timing.lockOffsetBeats = beatOffset(decks.a, decks.b, t);
    timing.lockPhaseMs = phaseErrorMs(decks.a, decks.b, t);
    timing.lockTempoErr = tempoErrorPct(decks.a, decks.b);
    timing.driftEnd = t + (DRIFT_BARS * 4 * 60) / decks.a.effectiveBpm;

    setRoundPhase("drift");
  };

  const giveUp = () => {
    decksRef.current?.a.stop();
    decksRef.current?.b.stop();
    setRoundPhase("idle");
  };

  const toggleSplitCue = () => {
    const next = !splitCue;
    splitRef.current = next;
    setSplitCue(next);
    decksRef.current?.a.setPan(next ? -1 : 0);
    decksRef.current?.b.setPan(next ? 1 : 0);
  };

  // After every render, point MIDI buttons at the newest lock/start functions.
  useEffect(() => {
    actionsRef.current = {
      lock,
      start: () => {
        if (phaseRef.current === "idle" || phaseRef.current === "results") void startRound();
      },
    };
  });

  // What MIDI messages do. useMemo keeps this object the same between renders.
  const midiHandlers = useMemo<MidiHandlers>(
    () => ({
      onPitch: (value01) => {
        if (phaseRef.current === "playing") changePitch(value01 * 2 * PITCH_RANGE - PITCH_RANGE);
      },
      onJog: (ticks) => jogNudge(Math.sign(ticks)),
      onButton: (action, pressed) => {
        if (action === "nudgeBack") nudgeB(pressed ? -1 : 0);
        else if (action === "nudgeForward") actionsRef.current.lock();
        else if (pressed && action === "lock") actionsRef.current.lock();
        else if (pressed && action === "start") actionsRef.current.start();
      },
    }),
    [changePitch, jogNudge, nudgeB],
  );

  // Keyboard: 
  // ↑ / ↓        pitch up / down 0.02% (hold Shift for 0.2%)
  // . (comma)    hold to budge B back (slower)
  // . (period)   hold to budge B forward (faster) 
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== "playing") return;
      // If the slide has focus, it already handles arrow keys itself.
      const onSlider = e.target instanceof HTMLInputElement;

      if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !onSlider) {
        e.preventDefault(); // stop the page from scrolling
        const step = (e.shiftKey ? 10 : 1) * PITCH_STEP;
        changePitch(pitchRef.current + (e.key === "ArrowUp" ? step : -step));
      } else if (e.key === "," && !e.repeat) {
        nudgeB(-1);
      } else if (e.key === "." && !e.repeat) {
        nudgeB(1);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "," || e.key === ".") nudgeB(0);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [changePitch, nudgeB]);

  // Animation loop: live readings while playing, and the drift test after Lock.
  useEffect(() => {
    if (roundPhase !== "playing" && roundPhase !== "drift") return;
    let frame = 0;
    let last = 0;

    const tick = (ms: number) => {
      const ctx = ctxRef.current;
      const decks = decksRef.current;
      const timing = timingRef.current;
      const ex = exerciseRef.current;

      if (ctx && decks && timing && ex && ms - last > 33) {
        last = ms;
        const t = ctx.currentTime;

        setStats({
          bpmA: decks.a.effectiveBpm,
          bpmB: decks.b.effectiveBpm,
          tempoErr: tempoErrorPct(decks.a, decks.b),
          phaseMs: phaseErrorMs(decks.a, decks.b, t),
          angleA: (decks.a.clock.positionAt(t) * DEG_PER_SEC) % 360,
          angleB: (decks.b.clock.positionAt(t) * DEG_PER_SEC) % 360,
        });

        if (phaseRef.current === "drift" && !timing.done) {
          const total = timing.driftEnd - timing.lockTime;
          setDriftProgress(Math.min(1, (t - timing.lockTime) / total));

          if (t >= timing.driftEnd) {
            timing.done = true;
            // How far the beats slid apart between Lock and the end of the test.
            const driftBeats = beatOffset(decks.a, decks.b, timing.driftEnd) - timing.lockOffsetBeats;

            const r = scoreRound({
              level: ex.level,
              timeToLockSec: timing.lockTime - timing.startTime,
              phaseErrorMs: timing.lockPhaseMs,
              tempoErrorPct: timing.lockTempoErr,
              driftMs: (driftBeats * 60000) / decks.a.effectiveBpm,
            });

            decks.a.stop();
            decks.b.stop();
            setResult(r);
            setHistory((h) => [r, ...h].slice(0, 10));  // newest first, keep 10
            setAllResults(historyStore.save(r));
            setRoundPhase("results");
            return; // stop the loop
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [roundPhase, setRoundPhase]);

  const inRound = roundPhase === "playing" || roundPhase === "drift";

  // Whether this level lets you see live readings right now.
  const showLive =
    !hideMeter &&
    exercise !== null &&
    ((roundPhase === "playing" && exercise.meter === "live") ||
      (roundPhase === "drift" && exercise.meter !== "hidden"));

  const average =
    history.length > 0 ? Math.round(history.reduce((sum, r) => sum + r.score, 0) / history.length) : null;

  const goTo = (next: "train" | "guide") => {
    if (next === "guide" && inRound) giveUp();  // don't keep audio playing behind the guide
    if (next === "train") {
      try {
        localStorage.setItem("beatmatch-trainer.seenGuide", "1");
      } catch {
        // Storage blocked: the guide just shows again next visit.
      }
    }
    setPage(next);
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true" />
          <div>
            <div className="brand-name">Beatmatch Trainer</div>
            <div className="brand-sub">Learn to lock two beats by ear</div>
          </div>
        </div>
        <nav className="tabs">
          <button className={page === "train" ? "tab action" : "tab"} onClick={() => goTo("train")}>
            Train
          </button>
          <button className={page === "guide" ? "tab active" : "tab"} onClick={() => goTo("guide")}>
            How to play
          </button>
        </nav>
      </header>

      {page === "guide" && <Instructions onStart={() => goTo("train")} />}

      {/* Hidden instead of removed, so MIDI and your loaded track survive switching pages. */}
      <main hidden={page !== "train"}>
        <div className="toolbar">
          <select value={level} onChange={(e) => setLevel(Number(e.target.value))} disabled={inRound}>
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {LEVEL_LABELS[n]}
              </option>
            ))}
          </select>
          <label>
            <input type="checkbox" checked={hideMeter} onChange={(e) => setHideMeter(e.target.checked)} /> Ears
            only
          </label>
          <label>
            <input
              type="checkbox"
              checked={useMyTrack && track !== null}
              onChange={(e) => setUseMyTrack(e.target.checked)}
              disabled={track === null || inRound}
            />{" "}
            Deck B: {track ? track.name : "load a track below"}
          </label>
        </div>

        <ControllerView
          roundPhase={roundPhase}
          showLive={showLive}
          stats={stats}
          pitchPct={pitchPct}
          driftProgress={driftProgress}
          driftBars={DRIFT_BARS}
          splitCue={splitCue}
          onPitch={changePitch}
          onNudge={nudgeB}
          onJog={jogNudge}
          onLock={lock}
          onStart={() => void startRound()}
          onGiveUp={giveUp}
          onToggleSplit={toggleSplitCue}
        />

        {roundPhase === "results" && result && (
          <section className="card result">
            <div>
              <div className="score">
                {result.score}
                <small> / 100</small>
              </div>
              <span className={result.locked ? "badge good" : "badge close"}>
                {result.locked ? "Locked!" : "Not quite locked"}
              </span>
            </div>
            <div className="result-details">
              <div>Time to lock: {result.timeToLockSec.toFixed(1)} s</div>
              <div>
                Phase at Lock: {Math.abs(result.phaseErrorMs).toFixed(0)} ms ({phaseLabel(result.phaseErrorMs)})
              </div>
              <div>Tempo error at Lock: {result.tempoErrorPct.toFixed(3)}%</div>
              <div>
                Drift over {DRIFT_BARS} bars: {Math.abs(result.driftMs).toFixed(0)} ms
                {Math.abs(result.driftMs) >= 10 &&
                  (result.driftMs > 0
                    ? " (B pulled ahead: slightly too fast)"
                    : " (B fell behind: slightly too slow")}
              </div>
            </div>
          </section>
        )}

        {history.length > 0 && (
          <section className="card">
            <h2>
              This session ・ {history.length} rounds ・ average {average}
            </h2>
            <table>
              <thead>
                <tr>
                  <th>Level</th>
                  <th>Score</th>
                  <th>Time</th>
                  <th>Phase</th>
                  <th>Drift</th>
                </tr>
              </thead>
              <tbody>
                {history.map((r) => (
                  <tr key={r.playedAt}>
                    <td>{r.level}</td>
                    <td>{r.score}</td>
                    <td>{r.timeToLockSec.toFixed(1)} s</td>
                    <td>{Math.abs(r.phaseErrorMs).toFixed(0)} ms</td>
                    <td>{Math.abs(r.driftMs).toFixed(0)} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <MidiPanel handlers={midiHandlers} />
        <TrackSetup getContext={getContext} disabled={inRound} onReady={setTrack} />
        <Progress
          results={allResults}
          onClear={() => {
            historyStore.clear();
            setAllResults([]);
          }}
        />
      </main>
    </div>
  );
}