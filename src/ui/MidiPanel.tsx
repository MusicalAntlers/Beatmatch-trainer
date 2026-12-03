// src/ui/MidiPanel.tsx
//
// Connect a MIDI controller and maps its controls with "MIDI learn".

import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import {
    MidiController,
    describeBinding,
    loadMidiSettings,
    saveMidiSettings,
    type MidiAction,
    type MidiHandlers,
    type MidiSettings,
} from "../engine/midi";

const ACTIONS: { action: MidiAction; label: string; hint: string }[] = [
    { action: "pitch", label: "Pitch fader", hint: "Move the pitch fader of the deck you'll use" },
    { action: "jog", label: "Jog wheel", hint: "Turn the jog's outer edge clockwise" },
    { action: "lock", label: "Lock", hint: "Press the button you want for Lock (Cue works well)" },
    { action: "start", label: "Start / next round", hint: "Press a button (Play works well" },
    { action: "nudgeBack", label: "Nudge back (optional)", hint: "Press a button" },
    { action: "nudgeForward", label: "Nudge forward (optional)", hint: "Press a button" },
];

const sectionStyle: CSSProperties = { marginTop: 24, padding: 20, background: "var(==card)", border: "1px solid var(--card-edge)", borderRadius: 14 };
const hintStyle: CSSProperties = { fontSize: 13, color: "var(--muted)", margin: "4px 0" };

export function MidiPanel({ handlers }: { handlers: MidiHandlers }) {
    const controllerRef = useRef<MidiController | null>(null);
    const [settings, setSettings] = useState<MidiSettings>(() => loadMidiSettings());
    const [devices, setDevices] = useState<string[] | null>(null);  // null = not connected
    const [learning, setLearning] = useState<MidiAction | null>(null);
    const [error, setError] = useState<string | null>(null);

    // Stop listening to the controller if this panel is removed.
    useEffect(() => () => controllerRef.current?.disconnect(), []);

    if (!MidiController.supported) {
        return (
            <section style={sectionStyle}>
                <h2 style={{ fontSize: 16, marginTop: 0 }}>MIDI Controller</h2>
                <p style={hintStyle}>This browser doesn't support Web MIDI. Open the trainer in Chrome or Edge.</p>
            </section>
        );
    }

    const updateSettings = (next: MidiSettings) => {
        setSettings(next);
        saveMidiSettings(next);
        controllerRef.current?.setSettings(next);
    };

    const connect = async () => {
        setError(null);
        try {
            const controller = new MidiController(handlers, settings);
            const names = await controller.connect(setDevices);
            controllerRef.current = controller;
            setDevices(names);
        } catch {
            setError("MIDI access was blocked. Allow MIDI from the icon in Chrome's address bar, then try again.");
        }
    };

    const learn = (action: MidiAction) => {
        const controller = controllerRef.current;
        if (!controller) return;

        if (learning === action) {
            controller.cancelLearn();   // clicking again cancels
            setLearning(null);
            return;
        }
        setLearning(action);
        controller.learn(action, (next) => {
            setLearning(null);
            setSettings(next);
            saveMidiSettings(next);
        });
    };

    return (
        <section style={sectionStyle}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}>MIDI controller</h2>

            {devices === null ? (
                <>
                    <p style={hintStyle}>Plug in your controller, then connect. Chrome will ask permission once.</p>
                    <button onClick={connect}>Connect MIDI</button>
                </>
            ) : (
                <p style={hintStyle}>
                    {devices.length > 0 ? `Connected: ${devices.join(", ")}` : "No MIDI devices found. Plug one in."}
                </p>
            )}
            {error && <p style={{ ...hintStyle, color: "#b91c1c" }}>{error}</p>}

            {devices !== null && (
                <>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, marginTop: 8 }}>
                        <tbody>
                            {ACTIONS.map(({ action, label, hint }) => (
                                <tr key={action} style={{ borderTop: "1px solid var(--card-edge)" }}>
                                    <td style={{ padding: "6px 0" }}>
                                        <div>{label}</div>
                                        {learning === action && <div style={hintStyle}>{hint}...</div>}
                                    </td>
                                    <td style={{ color: "var(--muted)" }}>{describeBinding(settings.bindings[action])}</td>
                                    <td style={{ textAlign: "right" }}>
                                        <button onClick={() => learn(action)}>{learning === action ? "Cancel" : "Learn"}</button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>

                    <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginTop: 12 }}>
                        <label>
                            <input
                                type="checkbox"
                                checked={settings.invertPitch}
                                onChange={(e) => updateSettings({ ...settings, invertPitch: e.target.checked })}
                            />{" "}
                            Invert pitch fader
                        </label>
                        <button onClick={() => updateSettings({ bindings: {}, invertPitch: false })}>Clear mapping</button>
                    </div>
                </>
            )}
        </section>
    );
}