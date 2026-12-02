// src/engine/midi.ts
//
// Reads a MIDI controller through the Web MIDI API and turns its messages into trainer actions.
// Any controller works: "MIDI learn" maps each action to whatever control you move.

export type MidiAction = "pitch" | "jog" | "nudgeBack" | "nudgeForward" | "lock" | "start";
type ButtonAction = "nudgeBack" | "nudgeForward" | "lock" | "start";

export interface MidiBinding {
    kind: "cc" | "note" | "pitchbend";
    channel: number;    // 0-15 (shown to people as 1-16)
    number: number;     // CC or note number (unused for pitch bend)
    jogMode?: "twos" | "offset";     // how this jog wheel encodes direction
}

export interface MidiSettings {
    bindings: Partial<Record<MidiAction, MidiBinding>>;
    invertPitch: boolean;
}

export interface MidiHandlers {
    onPitch: (value01: number) => void;     // fader position from 0 to 1
    onJog: (ticks: number) => void;         // positive = clockwise
    onButton: (action: ButtonAction, pressed: boolean) => void;
}

const STORAGE_KEY = "beatmatch-trainer.midi.v1";
const DEFAULT_SETTINGS: MidiSettings = { bindings: {}, invertPitch: false };
const BUTTON_ACTIONS: ButtonAction[] = ["nudgeBack", "nudgeForward", "lock", "start"];

export function loadMidiSettings(): MidiSettings {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as MidiSettings) } : DEFAULT_SETTINGS;
    } catch {
        return DEFAULT_SETTINGS;
    }
}

export function saveMidiSettings(settings: MidiSettings): void {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // Storage blocked: the mapping works until you reload.
    }
}

/** A readable label for a binding, like "CC 33 ・ ch 1". */
export function describeBinding(b?: MidiBinding): string {
    if (!b) return "Not set";
    const ch = `ch ${b.channel + 1}`;
    if (b.kind === "pitchbend") return `Pitch bend ・ ${ch}`;
    return `${b.kind === "cc" ? "CC" : "Note"} ${b.number} ・ ${ch}`;
}

interface ParsedMessage {
    kind: "cc" | "note" | "pitchbend";
    channel: number;
    number: number;
    value: number;  // 0-127, or 0-16383 for pitch bend
}

/**
 *  A MIDI message is 1-3 bytes. The first (status) byte holds the message type
 *  in its top 4 bits and the channel in its bottom 4 bits.
 */
function parse(data: Uint8Array): ParsedMessage | null {
    const [status = 0, d1 = 0, d2 = 0] = data;
    const type = status & 0xf0;     // top 4 bits
    const channel = status & 0x0f;  // bottom 4 bits

    if (type === 0xb0) return { kind: "cc", channel, number: d1, value: d2 };   // control change
    if (type === 0x90) return { kind: "note", channel, number: d1, value: d2 }; // note on (velocity 0 = release)
    if (type === 0x80) return { kind: "note", channel, number: d1, value: 0 };   // note off
    if (type === 0xe0) return { kind: "pitchbend", channel, number: 0, value: (d2 << 7) | d1 };    // 14-bit
    return null;
}

export class MidiController {
    private access: MIDIAccess | null = null;
    private handlers: MidiHandlers;
    private settings: MidiSettings;
    private learning: MidiAction | null = null;
    private onLearned: ((next: MidiSettings) => void) | null = null;
    private pitchMsb = 0;   // last coarse value from a 14-bit pitch fader

    constructor(handlers: MidiHandlers, settings: MidiSettings) {
        this.handlers = handlers;
        this.settings = settings;
    }

    static get supported(): boolean {
        return "requestMIDIAccess" in navigator;
    }

    /** Asks the browser for MIDI access and listens to every connected input. */
    async connect(onDevicesChanged: (names: string[]) => void): Promise<string[]> {
        const access = await navigator.requestMIDIAccess();
        this.access = access;

        const attach = () => {
            for (const input of access.inputs.values()) {
                input.onmidimessage = (e) => this.handle(e);
            }
            onDevicesChanged(this.inputNames());
        };
        attach();
        access.onstatechange = attach;  // a controller was plugged in or unplugged

        return this.inputNames();
    }

    disconnect(): void {
        if (!this.access) return;
        for (const input of this.access.inputs.values()) input.onmidimessage = null;
        this.access.onstatechange = null;
        this.access = null;
    }

    inputNames(): string[] {
        if (!this.access) return [];
        return [...this.access.inputs.values()].map((input) => input.name ?? "Unknown device");
    }

    setSettings(settings: MidiSettings): void {
        this.settings = settings;
    }

    /** The next matching message from the controller becomes the binding for this action. */
    learn(action: MidiAction, onLearned: (next: MidiSettings) => void): void {
        this.learning = action;
        this.onLearned = onLearned;
    }

    cancelLearn(): void {
        this.learning = null;
        this.onLearned = null;
    }

    private handle(e: MIDIMessageEvent): void {
        if (!e.data) return;
        const msg = parse(e.data);
        if (!msg) return;

        if (this.learning) this.tryLearn(this.learning, msg);
        else this.dispatch(msg);
    }

    private tryLearn(action: MidiAction, msg: ParsedMessage): void {
        // Only accept the kind of message that fits the action.
        if (action === "pitch" && msg.kind === "note") return;
        if (action === "jog" && msg.kind !== "cc") return;
        if ((BUTTON_ACTIONS as MidiAction[]).includes(action) && (msg.kind === "pitchbend" || msg.value === 0)) return;

        const binding: MidiBinding = { kind: msg.kind, channel: msg.channel, number: msg.number };
        if (action === "jog") {
            // You turned it clockwise, so a small value means "two's complement" (1 = +1, 127 = -1)
            // and a value above 64 means "offset" (65 = +1, 63 = -1).
            binding.jogMode = msg.value < 64 ? "twos" : "offset";
        }

        this.settings = { ...this.settings, bindings: { ...this.settings.bindings, [action]: binding } };
        this.learning = null;
        this.onLearned?.(this.settings);
        this.onLearned = null;
    }

    private matches(b: MidiBinding | undefined, msg: ParsedMessage): boolean {
        return (
            b !== undefined &&
            b.kind === msg.kind &&
            b.channel === msg.channel &&
            (b.kind === "pitchbend" || b.number === msg.number)
        );
    }

    private sendPitch(value01: number): void {
        this.handlers.onPitch(this.settings.invertPitch ? 1 - value01 : value01);
    }

    private dispatch(msg: ParsedMessage): void {
        const { bindings } = this.settings;

        // Pitch fader: pitch bend, 7-bit CC, or 14-bit CC (coarse CC n + fine CC n+32).
        const pitch = bindings.pitch;
        if (pitch) {
            if (pitch.kind === "pitchbend" && this.matches(pitch, msg)) {
                this.sendPitch(msg.value / 16383);
                return;
            }
            if (pitch.kind === "cc" && msg.kind === "cc" && msg.channel === pitch.channel) {
                if (msg.number === pitch.number) {
                    this.pitchMsb = msg.value;
                    this.sendPitch((msg.value << 7) / 16383);
                    return;
                }
                if (msg.number === pitch.number + 32) {
                    this.sendPitch(((this.pitchMsb << 7) | msg.value) / 16383);
                    return;
                }
            }
        }

        // Jog wheel: turn the raw value into signed "ticks".
        const jog = bindings.jog;
        if (jog && this.matches(jog, msg)) {
            const v = msg.value;
            const ticks = jog.jogMode === "offset" ? v - 64 : v < 64 ? v : v - 128;
            if (ticks !== 0) this.handlers.onJog(ticks);
            return;
        }

        // Buttons: pressed when the value is above 0, released at 0.
        for (const action of BUTTON_ACTIONS) {
            if (this.matches(bindings[action], msg)) {
                this.handlers.onButton(action, msg.value > 0);
                return
            }
        }
    }
}