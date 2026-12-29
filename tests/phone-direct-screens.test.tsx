import { describe, expect, test } from "bun:test";
import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createDemoEngine } from "../src/phone/demo-engine";
import { serializeDictationSettings } from "../src/phone/dictation";
import type { BrowserDictation, TerminalDevice } from "../src/phone/platform";
import { DirectKeys, Lines } from "../src/phone/screens/DirectKeys";
import { FitButton, NewestButton, TerminalScreen, keepsTyping, switchesOf } from "../src/phone/screens/TerminalScreen";
import { DictationLine, MicrophoneButton } from "../src/phone/screens/KeyBar";
import { TerminalSwitches } from "../src/phone/screens/TerminalSwitches";
import { memoryDrafts } from "../src/phone/file-drafts";
import { createKeptTyping } from "../src/phone/kept-typing";
import { KeptLine } from "../src/phone/screens/KeptLine";
import { KEEP_TYPING, TAP_CURSOR } from "../src/phone/terminal-switches";
import { FOOT_KEYS } from "../src/phone/terminal-keys";
import { heardGo } from "../src/phone/use-direct-input";
import type { Attachments } from "../src/phone/use-attachments";
import type { TerminalSession } from "../src/shared/terminal";
import { createDictationLog } from "../src/phone/dictation-log";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { withMatchMedia } from "./support/match-media";

/* Issue 949: typing straight into the terminal as it first draws, in Bun, so what the browser test runs in Chrome is measured too. */

const ignore = () => {};
const files: Attachments = {
	items: [], note: null, choosing: false, sending: false, live: true, picking: false, add: ignore, remove: ignore, retry: ignore, choose: ignore, ask: ignore, anyFile: { current: null }, pick: ignore,
	insert: async () => ({ sent: true }), now: () => ({ items: [], note: null, sending: false, live: true, picking: false }),
};
const dictation: BrowserDictation = {
	available: () => true, canRecord: () => false, start: () => ({ abort: ignore }), record: () => ({ open: ignore, stop: ignore }),
	settings: { get: () => serializeDictationSettings({ quietSeconds: 3 }), set: ignore }, log: createDictationLog(Date.now),
};

const draw = async (session: Partial<TerminalSession>) => renderToStaticMarkup(
	<DirectKeys engine={await createDemoEngine()} session={{ id: "s1", kind: "terminal", ...session } as TerminalSession} disabled={false} out={{ soon: ignore, send: ignore, flush: ignore, cancel: () => false, waits: () => false }} files={files} drawing={null}
		dictation={dictation} stopListening={{ current: ignore }} stopped={{ current: ignore }} moved={{ current: ignore }} field={createRef()} keyboardOpen={false} clipboard={undefined} focusField={undefined} />,
);

describe("the Terminal screen", () => {
	const worktree = sampleRepositories[0]!.worktrees[0]!;
	const screen = async (device?: TerminalDevice) => {
		const engine = await createDemoEngine();
		return withMatchMedia(() => renderToStaticMarkup(
			<TerminalScreen engine={engine} worktree={worktree} session={{ id: "s1", kind: "terminal", name: "Terminal", state: { kind: "running" }, status: null } as unknown as TerminalSession} status="connected" appearance="system" device={device} onBack={ignore} onBranch={ignore} />,
		));
	};

	test("has no box to type in, with nothing said about it by the phone, and fills the visible part of the page (issue 1157)", async () => {
		const markup = await screen();
		expect([markup.includes('id="terminal-field"'), markup.includes("<form"), markup.includes('id="terminal-typing"')]).toEqual([false, false, true]);
		expect(markup).toContain('style="position:fixed;left:0;right:0;top:0"');
	});

	test("shows the words kept for its session unless the switch is off, and no Send before the terminal is drawn (issue 1165)", async () => {
		const typing = createKeptTyping(memoryDrafts());
		typing.edit("s1", { gone: "", text: "fix it" });
		const device = (value: string | null) => ({ typing, keepTyping: { get: () => value, set: ignore } });
		expect(await screen(device("off"))).not.toContain("fix it");
		const on = await screen(device(null));
		expect(on).toContain("fix it");
		expect(on).not.toContain('data-kept="send"');
	});
});

describe("the key row", () => {
	test("draws the one list in its order: File, Enter, voice and the keys in the scroller, and the keyboard button after it", async () => {
		const markup = await draw({});
		const marks: Partial<Record<string, string>> = { attach: 'data-action="attach"', voice: 'aria-label="Dictate"', keyboard: 'aria-label="Show keyboard"' };
		const places = FOOT_KEYS.map(key => markup.indexOf(marks[key] ?? `data-key="${key}"`));
		expect(places).not.toContain(-1);
		expect(places).toEqual([...places].sort((a, b) => a - b));
		expect(markup.match(/data-key="/g)).toHaveLength(FOOT_KEYS.length - 3);
		expect(markup.match(/>Enter<\/button>/g)).toHaveLength(1);
	});

	test("the microphone is marked while it is busy, so it stays in sight", () => {
		const voice = { offered: true, label: "Dictate", recording: false, line: null, toggle: ignore, stop: ignore, enter: () => false, clear: ignore };
		const mic = (change: object) => renderToStaticMarkup(<MicrophoneButton voice={{ ...voice, busy: false, ...change }} disabled={false} />);
		expect(mic({})).not.toContain("data-busy");
		expect(mic({ busy: true })).toContain('data-busy="true"');
		expect(mic({ offered: false })).toBe("");
	});

	test("the keyboard corrects words for an agent and never in a plain terminal", async () => {
		expect(await draw({ kind: "agent" })).toContain('autoCorrect="on"');
		expect(await draw({})).toContain('autoCorrect="off"');
	});
});

test("what was heard and what became of a Return have a line each, and none when there is nothing to say", () => {
	expect(renderToStaticMarkup(<Lines heard="" note={null} />)).toBe("");
	const markup = renderToStaticMarkup(<Lines heard="fix it" note="Not sent." />);
	expect(markup).toContain("fix it");
	expect(markup).toContain("Not sent.");
	const voice = { offered: true, label: "", recording: false, busy: false, toggle: ignore, stop: ignore, enter: () => false, clear: ignore };
	expect(renderToStaticMarkup(<DictationLine voice={{ ...voice, line: null }} />)).toBe("");
	expect(renderToStaticMarkup(<DictationLine voice={{ ...voice, line: { text: "Blocked", problem: true } }} />)).toContain("dictation-problem");
	expect(renderToStaticMarkup(<DictationLine voice={{ ...voice, line: { text: "Listening", problem: false } }} />)).not.toContain("dictation-problem");
});

test("the terminal's switches (issues 1161, 1163, and 1165) are on at first, and off only when kept so", () => {
	const store = (value: string | null) => ({ get: () => value, set: ignore });
	const drawn = renderToStaticMarkup(<TerminalSwitches stores={{ tapCursor: store(null), answers: store("off"), keepTyping: store(null) }} dropKept={ignore} />);
	expect(drawn).toContain('data-keep-typing="on"');
	expect(drawn).toContain(KEEP_TYPING.title);
	expect(drawn).toContain('data-tap-cursor="on"');
	expect(drawn).toContain('data-answers="off"');
	expect(drawn).toContain(TAP_CURSOR.title);
});

test("what the session and the switch ask of the terminal: whether an agent runs there, and taps that move the cursor (issue 1161)", () => {
	const store = (value: string | null) => ({ get: () => value, set: ignore });
	const session = { kind: "agent" } as TerminalSession;
	expect(switchesOf(undefined, session)).toEqual({ agent: true, agentId: undefined, tapMoves: true });
	expect(switchesOf({ tapCursor: store("off") }, session)).toEqual({ agent: true, agentId: undefined, tapMoves: false });
	expect(switchesOf({ tapCursor: store(null) }, session)).toEqual({ agent: true, agentId: undefined, tapMoves: true });
	expect(switchesOf({ tapCursor: store("on") }, { kind: "terminal" } as TerminalSession)).toEqual({ agent: false, agentId: undefined, tapMoves: true });
});

test("which agent runs there, which says how far a swipe turns the wheel (issue 1492)", () => {
	const of = (session: Partial<TerminalSession>) => switchesOf(undefined, session as TerminalSession).agentId;
	expect([of({ kind: "agent", program: "claude" }), of({ kind: "agent", program: "codex" }), of({ kind: "agent", program: "opencode" })]).toEqual(["claude", "codex", "opencode"]);
	// An agent typed into a shell counts, and one that ended does not.
	expect(of({ kind: "terminal", typed: { program: "claude" } as TerminalSession["typed"] & {} })).toBe("claude");
	expect([of({ kind: "agent", program: "claude", endedAgent: {} as TerminalSession["endedAgent"] & {} }), of({ kind: "terminal" })]).toEqual([undefined, undefined]);
});

test("the buttons over the terminal (issue 1160) say what a tap does", () => {
	expect(renderToStaticMarkup(<FitButton fit={ignore} />)).toContain(">Fit to width</button>");
	expect(renderToStaticMarkup(<NewestButton go={ignore} />)).toContain('aria-label="Go to the newest line"');
});

describe("what was typed while not connected (issue 1165)", () => {
	const line = (words: string, send: (() => void) | null, room = true) => {
		const typing = createKeptTyping(room ? memoryDrafts() : { ...memoryDrafts(), set: () => false });
		typing.edit("s1", { gone: "", text: words });
		return renderToStaticMarkup(<KeptLine typing={typing} session="s1" send={send} />);
	};

	test("shows over the keys with Discard, and with Send only while the terminal can be typed into", () => {
		expect(line("", ignore)).toBe("");
		expect(line("fix it", ignore)).toMatch(/Not sent yet<.*fix it.*>Send<.*>Discard</);
		expect(line("fix it", null)).not.toContain(">Send<");
		expect(line("fix it", null)).toContain(">Discard<");
		expect(line("fix it", null, false)).toContain("could not save it");
	});

	const lost = { ready: false, live: false, running: true, follow: "following", hidden: false, before: "$ " } as const;
	test("is kept while the connection is lost and while it comes back, and else not", () => {
		expect(keepsTyping(lost)).toBe(true);
		expect(keepsTyping({ ...lost, live: true, follow: "waiting" })).toBe(true);
		for (const change of [{ ready: true, live: true }, { running: false }, { live: true, follow: "failed" }, { live: true, follow: "gone" }] as const) expect(keepsTyping({ ...lost, ...change })).toBe(false);
	});

	test("is not kept where the program hides what is typed, or may do so", () => {
		for (const change of [{ hidden: true }, { hidden: null }, { before: "[sudo] password for bob: " }]) expect(keepsTyping({ ...lost, ...change })).toBe(false);
	});
});

test("words heard as the terminal stops taking them wait with the switch off, and with it on are kept or dropped (issue 1165)", () => {
	expect([heardGo("live", false), heardGo("off", false), heardGo("keep", true), heardGo("off", true)]).toEqual(["say", "wait", "say", "drop"]);
});
