// src/ui/TrackSetup.tsx
//
// Load a song, find its BPM, mark a downbeat, and check the grid before training with it.

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, CSSProperties } from "react";
import { Deck } from "../engine/Deck";
import { renderLoop } from "../engine/loops";
import {
    loadTrackSettings,
    saveTrackSettings,
    trackKey,
    type LoadedTrack,
} from "../engine/track";

interface TrackSetupProps {
    getContext: () => Promise<AudioContext>;
    disabled: boolean;  // true while a training round is running
    onReady: (track: LoadedTrack | null) => void;
}

type Preview = "off" | "track" | "grid";

const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

const row: CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 8 };
const step: CSSProperties = { fontSize: 14, marginBottom: 0, marginTop: 20 };
const hint: CSSProperties = { fontSize: 13, color: "#555", margin: "4px 0" };

export function TrackSetup({ getContext, disabled, onReady }: TrackSetupProps) {
    const ctxRef = useRef<AudioContext | null>(null);
    const trackDeckRef = useRef<Deck | null>(null);
    const clickDeckRef = useRef<Deck | null>(null);
    const tapsRef = useRef<number[]>([]);

    const [file, setFile] = useState<{ name: string, key: string; buffer: AudioBuffer } | null>(null);
    const [bpm, setBpm] = useState(120);
    const [downbeatSec, setDownbeatSec] = useState<number | null>(null);
    const [preview, setPreview] = useState<Preview>("off");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [inUse, setInUse] = useState(false);

    const stopPreview = useCallback(() => {
        trackDeckRef.current?.dispose();
        trackDeckRef.current = null;
        clickDeckRef.current?.dispose();
        clickDeckRef.current = null;
        setPreview("off");
    }, []);

    // Any change to the grid means it has to be confirmed again before training.
    const markEdited = useCallback(() => {
        setInUse(false);
        onReady(null);
    }, [onReady]);

    // Stop previewing when a training round starts.
    useEffect(() => {
        if (disabled) stopPreview();
    }, [disabled, stopPreview]);

    const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
        const picked = e.target.files?.[0];
        if (!picked) return;
        stopPreview();
        setError(null);
        setLoading(true);
        try {
            const ctx = await getContext();
            ctxRef.current = ctx;
            // decodeAudioDate turns MP#/WAV/M4A bytes into raw audio the decks can play.
            const buffer = await ctx.decodeAudioData(await picked.arrayBuffer());
            const key = trackKey(picked);
            const saved = loadTrackSettings(key);   // remembered from last time, if any

            setFile({ name: picked.name, key, buffer });
            setBpm(saved?.bpm ?? 120);
            setDownbeatSec(saved?.downbeatSec ?? null);
            tapsRef.current = [];
            markEdited();
        } catch {
            setError("Couldn't read that file. Try an MP3, WAV, or M4A.");
        } finally {
            setLoading(false);
        }
    };

    const playTrack = async () => {
        if (!file) return;
        const ctx = await getContext();
        ctxRef.current = ctx;
        stopPreview();

        const deck = new Deck(ctx, file.buffer, bpm, ctx.destination);
        deck.setVolume(0.8);
        deck.play(ctx.currentTime + 0.05, 0);
        trackDeckRef.current = deck;
        setPreview("track");
    };

    /** Tap tempo: average the gaps between your last (up to) 16 taps. */
    const tap = useCallback(() => {
        const now = performance.now();
        const taps = tapsRef.current;
        if (taps.length > 0 && now - taps[taps.length - 1] > 2000) taps.length = 0;  // long pause: start over
        taps.push(now);
        if (taps.length > 16) taps.shift();


        if (taps.length >= 4) {
            const avgMs = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
            setBpm(round2(60000 / avgMs));
            markEdited();
        }
    }, [markEdited]);

    // Press T to tap along.
    useEffect(() => {
        if (!file || disabled) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key.toLowerCase() === "t" && !e.repeat && !(e.target instanceof HTMLInputElement)) tap();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [file, disabled, tap]);

    const markDownbeat = () => {
        const ctx = ctxRef.current;
        const deck = trackDeckRef.current;
        if (!ctx || !deck || !file || preview !== "track") return;

        // What you hear lags the audio clock slightly (speaker latency), so subtract it.
        const heardAt = ctx.currentTime - (ctx.outputLatency || 0);
        const pos = deck.clock.positionAt(heardAt) % file.buffer.duration;
        setDownbeatSec(Math.max(0, round3(pos)));
        markEdited();
    };

    /** Plays the track from the downbeat with a kick loop at the chosen BPM on top. */
    const checkGrid = async (bpmValue: number, downbeat: number | null) => {
        if (!file || downbeat === null) return;
        const ctx = await getContext();
        ctxRef.current = ctx;
        stopPreview();

        const clicks = await renderLoop({ bpm: bpmValue, bars: 4, sampleRate: ctx.sampleRate });
        const track = new Deck(ctx, file.buffer, bpmValue, ctx.destination);
        const click = new Deck(ctx, clicks, bpmValue, ctx.destination);
        track.setVolume(0.7);
        track.setVolume(0.4);

        const when = ctx.currentTime + 0.1;
        track.play(when, downbeat); // track starts at your downbeat...
        click.play(when, 0); // ...exactly as the kick loop starts its beat 1

        trackDeckRef.current = track;
        clickDeckRef.current = click;
        setPreview("grid"); 
    };

    const changeBpm = (next: number) => {
        setBpm(next);
        markEdited();
        if (preview === "grid") void checkGrid(next, downbeatSec);
    };

    const nudgeDownbeat = (deltaSec: number) => {
        if (downbeatSec === null) return;
        const next = Math.max(0, round3(downbeatSec + deltaSec));
        setDownbeatSec(next);
        markEdited();
        if (preview === "grid") void checkGrid(bpm, next);
    };

    const confirmTrack = () => {
        if (!file || downbeatSec === null) return;
        saveTrackSettings(file.key, { bpm, downbeatSec});
        stopPreview();
        setInUse(true);
        onReady({ name: file.name, buffer: file.buffer, bpm, downbeatSec });
    };

    return (
        <section style={{ marginTop: 32, padding: 16, border: "1px solid #ccc", borderRadius: 8 }}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}>Your track (Deck B)</h2>
            <input type="file" accept="audio/*" onChange={handleFile} disabled={disabled || loading} />
            {loading && <p style={hint}>Decoding...</p>}
            {error && <p style={{ ...hint, color: "#b91c1c" }}>{error}</p>}

            {file && (
                <>
                    <p style={{ marginBottom: 0 }}>
                        <strong>{file.name}</strong> ・ {Math.round(file.buffer.duration)} s
                    </p>
                    
                    <h3 style={step}>1. Find the BPM</h3>
                    <p style={hint}>Play the track and tap along with the kick (at least 8 taps).</p>
                    <div style={row}>
                        {preview === "off" ? (
                            <button onClick={playTrack} disabled={disabled}>
                                Play track
                            </button>
                        ) : (
                            <button onClick={stopPreview}>Stop</button>
                        )}
                            <button onClick={tap} disabled={disabled}>
                                Tap (or press T)
                            </button>
                        </div>
                        <div style={row}>
                            <label>
                                BPM{" "}
                                <input
                                    type="number"
                                    step={0.01}
                                    value={bpm}
                                    onChange={(e) => changeBpm(Number(e.target.value))}
                                    disabled={disabled}
                                    style={{ width: 90 }}
                                />
                            </label>
                            <button onClick={() => changeBpm(Math.round(bpm))} disabled={disabled}>
                                Round
                            </button>
                            <button onClick={() => changeBpm(round2(bpm / 2))} disabled={disabled}>
                                ÷2
                            </button>
                            <button onClick={() => changeBpm(round2(bpm * 2))} disabled={disabled}>
                                ×2
                            </button>
                        </div>

                        <h3 style={step}>2. Mark a downbeat</h3>
                        <p style={hint}>
                            While the track plays, click on a "one" (the first beat of a bar), ideally where a section starts.
                        </p>
                        <div style={row}>
                            <button onClick={markDownbeat} disabled={preview !== "track"}>
                                Mark downbeat
                            </button>
                            {downbeatSec !== null && <span>at {downbeatSec.toFixed(3)} s</span>}
                        </div>

                        <h3 style={step}>3. Check the grid </h3>
                        <p style={hint}>
                            Your track plays from the downbeat with the trainer's kick on top. Gap growing over time: fix the BPM.
                            Gap steady: fix the downbeat.
                        </p>
                        <div style={row}>
                            <button onClick={() => checkGrid(bpm, downbeatSec)} disabled={downbeatSec === null || disabled}>
                                {preview === "grid" ? "Restart check" : "check grid"}
                            </button>
                            {preview === "grid" && <button onClick={stopPreview}>Stop</button>}
                        </div>
                        <div style={row}>
                            <button onClick={() => changeBpm(round2(bpm - 0.1))} disabled={disabled}>
                                BPM -0.1
                            </button>
                            <button onClick={() => nudgeDownbeat(-0.01)} disabled={downbeatSec === null || disabled}>
                                Downbeat -10 ms
                            </button>
                            <button onClick={() => nudgeDownbeat(0.01)} disabled={downbeatSec === null || disabled}>
                                Downbeat +10 ms
                            </button>
                        </div>

                        <h3 style={step}>4. Use it</h3>
                        <div style={row}>
                            <button onClick={confirmTrack} disabled={downbeatSec === null || disabled}>
                                Use this track for training
                            </button>
                            {inUse && <span>✓ Ready</span>}
                        </div>
                    </>
            )}
        </section>
    );
}