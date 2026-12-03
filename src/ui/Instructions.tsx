// src/ui/Instructions.tsx
//
// The "How to play" page: what beatmatching is, how a round works, controls, and tips.

interface InstructionsProps {
    onStart: () => void;
}

const STEPS = [
    {
        title: "Listen",
        text: "Deck A is the track already playing. Deck B is yours, and it starts at the wrong speed and off the beat.",
    },
    {
        title: "Match the tempo",
        text: "Move Deck B's pitch fader until the gap between the two kicks stops growing or shrinking.",
    },
    {
        title: "line up the beats",
        text: "Nudge Deck B forward or back until both kicks land at the same moment and sound like one.",
    },
    {
        title: "Lock it",
        text: "Press Lock, then keep your hands off for 16 bars, Any tempo mismatch shows up as drift.",
    },
];

const CONTROLS: [string, string][] = [
    ["↑ / ↓", "Pitch fader up / down by 0.02%"],
    ["Shift + ↑ / ↓", "Bigger pitch steps (0.2%)"],
    [",", "Hold to slow Deck B (nudge back)"],
    [".", "Hold to speed deck B up (nudge forward("],
    ["T", "Tap tempo when setting up your own track"],
];

const LEVELS: [string, string, string][] = [
    ["1", "1-2% apart", "Phase meter always on"],
    ["2", "2-4% apart", "Phase meter always on"],
    ["3", "3-6% apart", "Meter shows only after Lock"],
    ["4", "4-7.5% apart", "Ears only"],
];

export function Instructions({ onStart }: InstructionsProps) {
    return (
        <div>
            <section className="card guide-hero">
                <h1>Learn to beatmatch by ear</h1>
                <p>
                    Beatmatching means getting two track to play the same tempo with their beats lined up, so you can
                    blend from one to the other. This trainer gives you a new mismatched pair every round and scores how
                    close you get.
                </p>
                <button className="primary" onClick={onStart}>
                    Start training
                </button>
            </section>

            <section className="card">
                <h2>How a round works</h2>
                <div className="steps">
                    {STEPS.map((s, i) => (
                        <div key={s.title} className="step">
                            <div className="step-num">{i + 1}</div>
                            <h3>{s.title}</h3>
                            <p>{s.text}</p>
                        </div>
                    ))}
                </div>
            </section>

            <section className="card">
                <h2>What to listen for</h2>
                <ul>
                    <li>
                        <strong>A gallop ("ba-boom") that keeps changing:</strong> the tempos are different. Fix it with the
                        pitch fader.
                    </li>
                    <li>
                        <strong>A steady gallop:</strong> the tempos match but the beats are offset. Fix it with nudge.
                    </li>
                    <li>
                        <strong>Deck B's kick comes after Deck A's:</strong> nudge forward. If it comes first, nudge back.
                    </li>
                    <li>
                        <strong>Use split cue with headphones.</strong> Deck A plays in your left ear and Deck B in your right.
                        When they're locked, the beat feels like it sits in the center of your head.
                    </li>
                    <li>
                        <strong>Short taps beat long holds.</strong> Small nudges are easier to judge than one big push.
                    </li>
                </ul>
            </section>

            <section className="card">
                <h2>Scoring</h2>
                <p className="hint">Each round is scored out of 100:</p>
                <ul>
                    <li>
                        <strong>40 points: phase at Lock.</strong> Full marks within 5ms.
                    </li>
                    <li>
                        <strong>40 points: drift.</strong> How far the beats slide apart during the 16 hands-off bars.
                    </li>
                    <li>
                        <strong>20 points: speed.</strong> Full marks for locking within 10 seconds.
                    </li>
                </ul>
                <p className="hint">Under 20 ms of phase error with matchin tempos counts as locked.</p>
            </section>

            <section className="card">
                <h2>Difficulty levels</h2>
                <table>
                    <thead>
                        <tr>
                            <th>Level</th>
                            <th>Tempo gap</th>
                            <th>Visual help</th>
                        </tr>
                    </thead>
                    <tbody>
                        {LEVELS.map(([level, gap, help]) => (
                            <tr key={level}>
                                <td>{level}</td>
                                <td>{gap}</td>
                                <td>{help}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                <p className="hint">Check "Ears only" at any level to hide the meter and train like a real booth.</p>
            </section>

            <section className="card">
                <h2>Keyboard controls</h2>
                <table>
                    <tbody>
                        {CONTROLS.map(([key, action]) => (
                            <tr key={key}>
                                <td style={{ width: 160 }}>
                                    <kbd>{key}</kbd>
                                </td>
                                <td>{action}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                <p className="hint">You can also drag Deck B's jog wheel left or right to nudge it.</p>
            </section>

            <section className="card">
                <h2>Using your own gear and music</h2>
                <ul>
                    <li>
                        <strong>MIDI controller:</strong> plug it in, open the trainer in Chrome, click Connect MIDI, then
                        click Learn next to each action and move that control.
                    </li>
                    <li>
                        <strong>Your own tracks:</strong> load a song, tap along to find its BPM, mark a downbeat, then use
                        Check grid until the trainer's kick stays locked with your song for the whole loop.
                    </li>
                    <li>
                        <strong>Your files stay on your computer.</strong> Songs are decoded in your browser and never
                        uploaded.
                    </li>
                </ul>
            </section>

            <div style={{ textAlign: "center", marginTop: 32 }}>
                <button className="primary" onClick={onStart}>
                    Start training
                </button>
            </div>
        </div>
    );
}