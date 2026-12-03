// src/ui/ControllerView.tsx
//
// The on-screen controller: two decks with jog wheels and pitch faders, and a mixer in the middle.

import type { CSSProperties, PointerEvent } from "react";

export type RoundPhase = "idle" | "playing" | "drift" | "results";

export interface Stats {
    bpmA: number;
    bpmB: number;
    tempoErr: number;
    phaseMs: number;
    angleA: number;     // jog wheel rotation, degrees
    angleB: number;
}

interface ControllerViewProps {
    roundPhase: RoundPhase;
    showLive: boolean;
    stats: Stats | null;
    pitchPct: number;
    driftProgress: number;
    driftBars: number;
    splitCue: boolean;
    onPitch: (pct: number) => void;
    onNudge: (direction: number) => void;   // -1 / 1 while held, 0 on release
    onJog: (direction: number) => void;     // short nudge bursts from dragging the jog
    onLock: () => void;
    onStart: () => void;
    onGiveUp: () => void;
    onToggleSplit: () => void;
}

const C = {
    body: "#1c1f24",
    panel: "#262a31",
    edge: "#3a404a",
    text: "#e8eaed",
    dim: "#8b929c",
    accent: "#3b82f6",
    warm: "#f59e0b",
    good: "#22c55e"
};

const bodyStyle: CSSProperties = {
    display: "grid",
    // Deck A | mixer | Deck B. The decks share the leftover space equally,
    // and the mixer stays between 170 and 210 px wide.
    gridTemplateColumns: "minmax(0, 1fr) minmax(170px, 210px) minmax(0, 1fr)",
    gap: 12,
    background: C.body,
    color: C.text,
    borderRadius: 16,
    padding: 16,
    marginTop: 16,
    boxShadow: "0 6px 20px rgba(0,0,0,0.25)",
};
const deckStyle: CSSProperties = {
    minWidth: 0,    // lets the deck shrink instead of push the grid wider
    background: C.panel,
    borderRadius: 12,
    padding: 12,
    display: "flex",
    flexDirection: "column",
    gap: 12,
};
const mixerStyle: CSSProperties = { ...deckStyle, justifyContent: "space-between" };
const rowStyle: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "center", gap: 12 };
const screenStyle: CSSProperties = {
    background: "#0b0d10",
    border: `1px solid ${C.edge}`,
    borderRadius: 8,
    padding: "8px 10px",
    fontFamily: "ui-monospace, monospace",
    fontSize: 13,
};
const labelStyle: CSSProperties = { fontSize: 11, letterSpacing: 1.5, color: C.dim, fontWeight: 700 };

/** Style for a hardware-looking pad button. "lit" fills it with color. */
function pad(color: string, enabled: boolean, lit = false): CSSProperties {
    return {
        flex: 1,
        padding: "12px 8px",
        borderRadius: 8,
        border: `2px solid ${lit ? color : C.edge}`,
        background: lit ? color : "#15181c",
        color: lit ? "#0b0d10" : enabled ? C.text : C.dim,
        fontWeight: 700,
        letterSpacing: 1,
        cursor: enabled ? "pointer" : "default",
        userSelect: "none",
        touchAction: "none",
    };
}

function DeckScreen({ name, role, bpm }: { name: string, role: string, bpm: number | null }) {
    return (
        <div style={screenStyle}>
            <div style={labelStyle}>
                {name} ・ {role}
            </div>
            <div style={{ fontSize: 24, marginTop: 4 }}>
                {bpm !== null ? bpm.toFixed(2) : "---.---"} <span style={{ fontSize: 12, color: C.dim }}>BPM</span>
            </div>
        </div>
    );
}

function JogWheel({
    angle,
    label,
    active,
    onDrag,
}: {
    angle: number;
    label: string;
    active: boolean;
    onDrag?: (direction: number) => void;
}) {
    // Dragging left or right while holding the mouse button nudges the deck.
    const handleMove = (e: PointerEvent<SVGSVGElement>) => {
        if (!onDrag || e.buttons === 0 || e.movementX === 0) return;
        onDrag(Math.sign(e.movementX));
    };

    return (
        <svg
            viewBox="0 0 200 200"
            width="100%"
            role="img"
            aria-label={`Deck ${label} jog wheel`}
            style={{ flex: "1 1 auto", minWidth: 0, maxWidth: 210, touchAction: "none", cursor: onDrag ? "grab" : "default" }}
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={handleMove}
        >
            <circle cx="100" cy="100" r="96" fill={C.edge} />
            <circle cx="100" cy="100" r="88" fill="#111317" stroke={active ? C.accent : "#2f343c"} strokeWidth="4" />
            {/* Everything in this group spins with the platter */}
            <g transform={`rotate(${angle} 100 100)`}>
                <circle cx="100" cy="100" r="70" fill="#20242a" />
                {[60, 120, 180, 240, 300].map((a) => (
                    <line
                        key={a}
                        x1="100"
                        y1="36"
                        x2="100"
                        y2="46"
                        stroke="#3a404a"
                        strokeWidth="3"
                        transform={`rotate(${a} 100 100)`}
                    />
                ))}
                <line x1="100" y1="32" x2="100" y2="58" stroke={C.warm} strokeWidth="5" strokeLinecap="round" />
            </g>
            <circle cx="100" cy="100" r="22" fill={C.panel} stroke={C.edge} />
            <text x="100" y="105" textAnchor="middle" fontSize="13" fontWeight="600" fill={C.dim}>
                {label}
            </text>
        </svg>
    );
}

function PitchFader({
    value,
    onChange,
    disabled,
}: {
    value: number;
    onChange: (pct: number) => void;
    disabled: boolean;
}) {
    return (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
            <span style={labelStyle}>-</span>
            {/* writing-mode turns the slider vertical: down = faster, like real decks. */}
            <input
                type="range"
                min={-8}
                max={8}
                step={0.02}
                value={value}
                disabled={disabled}
                aria-label="Pitch"
                onChange={(e) => onChange(Number(e.target.value))}
                style={{ writingMode: "vertical-lr", height: 170, accentColor: C.warm }}
            />
            <span style={labelStyle}>+</span>
            <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 12 }}>
                {value >= 0 ? "+" : ""}
                {value.toFixed(2)}%
            </span>
        </div>
    );
}

function PhaseMeter({ phaseMs, bpm }: { phaseMs: number; bpm: number }) {
    const halfBeatMs = 30000 / bpm;
    const dotPct = Math.min(100, Math.max(0, 50 + (phaseMs / halfBeatMs) * 50));
    const locked = Math.abs(phaseMs) < 20;
    return (
        <div style={{ position: "relative", height: 12, background: "#1f2329", borderRadius: 6, marginTop: 8 }}>
            <div style={{ position: "absolute", left: "50%", top: 0, bottom: 0, width: 2, background: C.dim }} />
            <div
                style={{
                    position: "absolute",
                    left: `${dotPct}%`,
                    top: 1,
                    width: 10,
                    height: 10,
                    marginLeft: -5,
                    borderRadius: 5,
                    background: locked ? C.good : C.accent,
                }}
            />
        </div>
    );
}

export function ControllerView(p: ControllerViewProps) {
    const playing = p.roundPhase === "playing";
    const live = p.showLive ? p.stats : null;   // readings you're allowed to see right now

    const holdProps = (direction: number) => ({
        onPointerDown: () => p.onNudge(direction),
        onPointerUp: () => p.onNudge(0),
        onPointerLeave: () => p.onNudge(0),
    });

    const status =
        p.roundPhase === "idle"
            ? "PRESS START"
            : p.roundPhase === "results"
                ? "ROUND COMPLETE"
                : p.roundPhase === "drift"
                    ? `HANDS OFF ・ ${p.driftBars} BARS`
                    : live
                        ? "MATCH IT"
                        : "EARS ONLY";

    return (
        <div style={bodyStyle}>
            {/* deck A: the track "already playing". You don't touch it. */}
            <section style={deckStyle}>
                <DeckScreen name="DECK A" role="PLAYING" bpm={live ? live.bpmA : null} />
                <div style={rowStyle}>
                    <PitchFader value={0} disabled onChange={() => { }} />
                    <JogWheel angle={p.stats?.angleA ?? 0} label="A" active={false} />
                </div>
            </section>

            {/* Mixer */}
            <section style={mixerStyle}>
                <div style={{ ...screenStyle, minHeight: 96 }}>
                    <div style={labelStyle}>{status}</div>
                    {live && (
                        <>
                            <div style={{ fontSize: 20, marginTop: 6 }}>
                                {live.phaseMs > 0 ? "+" : ""}
                                {live.phaseMs.toFixed(0)} ms
                            </div>
                            <div style={{ color: C.dim }}>
                                tempo {live.tempoErr >= 0 ? "+" : ""}
                                {live.tempoErr.toFixed(2)}%
                            </div>
                            <PhaseMeter phaseMs={live.phaseMs} bpm={live.bpmA} />
                        </>
                    )}
                    {p.roundPhase === "drift" && (
                        <div style={{ height: 6, background: "#1f2329", borderRadius: 3, marginTop: 10 }}>
                            <div
                                style={{
                                    width: `${p.driftProgress * 100}%`,
                                    height: "100%",
                                    background: C.warm,
                                    borderRadius: 3,
                                }}
                            />
                        </div>
                    )}
                </div>

                <button style={pad(C.warm, true, p.splitCue)} onClick={p.onToggleSplit}>
                    🎧 SPLIT CUE
                </button>

                {playing && (
                    <>
                        <button style={{ ...pad(C.accent, true, true), padding: "18px 8px", fontSize: 18 }} onClick={p.onLock}>
                            LOCK
                        </button>
                        <button style={pad(C.edge, true)} onClick={p.onGiveUp}>
                            GIVE UP
                        </button>
                    </>
                )}
                {p.roundPhase === "drift" && (
                    <button style={{ ...pad(C.accent, false), padding: "18px 8px", fontSize: 18 }} disabled>
                        LISTENING...
                    </button>
                )}
                {(p.roundPhase === "idle" || p.roundPhase === "results") && (
                    <button style={{ ...pad(C.good, true, true), padding: "18px 8px", fontSize: 18 }} onClick={p.onStart}>
                        {p.roundPhase === "idle" ? "START" : "NEXT ROUND"}
                    </button>
                )}
            </section>

            {/* Deck B: your deck */}
            <section style={deckStyle}>
                <DeckScreen name="DECK B" role="YOUR DECK" bpm={live ? live.bpmB : null} />
                <div style={rowStyle}>
                    <JogWheel
                        angle={p.stats?.angleB ?? 0}
                        label="B"
                        active={playing}
                        onDrag={playing ? p.onJog : undefined}
                    />
                    <PitchFader value={p.pitchPct} disabled={!playing} onChange={p.onPitch} />
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                    <button style={pad(C.edge, playing)} disabled={!playing} {...holdProps(-1)}>
                        ◀︎ BEND
                    </button>
                    <button style={pad(C.edge, playing)} disabled={!playing} {...holdProps(1)}>
                        BEND ▶︎
                    </button>
                </div>
            </section>
        </div>
    );

}