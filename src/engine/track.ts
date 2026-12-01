// src/engine/track.ts
//
// A song loaded from your computer, plus helpers for its beat grid and saved settings

export interface LoadedTrack {
    name: string;
    buffer: AudioBuffer;
    bpm: number;
    downbeatSec: number;    // where a downbeat ("the one") falls in he file, in seconds
}

export interface TrackSettings {
    bpm: number;
    downbeatSec: number;
}

const SETTINGS_KEY = "beatmatch-trainer.tracks.v1";
export const PRACTICE_BARS = 16;

/**
 *  The practice loop: a whole number of bars starting at the marked downbeat.
 * Looping whole bars measn the beat grid never breaks when the loop wraps around.
 */
export function loopRegion(track: LoadedTrack, bars = PRACTICE_BARS): [number, number] {
    const barSec = (4 * 60) / track.bpm;
    const available = Math.floor((track.buffer.duration - track.downbeatSec) / barSec);
    const useBars = Math.max(1, Math.min(bars, available));
    return [track.downbeatSec, track.downbeatSec + useBars * barSec];
}

/** Identifies a file well enough to remember its settings next time. */
export function trackKey(file: File): string {
    return `${file.name}:${file.size}`;
}

function readAll(): Record<string, TrackSettings> {
    try {
        return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") as Record<string, TrackSettings>;
    } catch {
        return {};
    }
}

export function loadTrackSettings(key: string): TrackSettings | null {
    return readAll()[key] ?? null;
}

export function saveTrackSettings(key: string, settings: TrackSettings): void {
    const all = readAll();
    all[key] = settings;
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(all));
    } catch {
        // Storage blocked or full: settings just won't be remembered.
    }
}