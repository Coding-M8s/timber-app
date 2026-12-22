import { describe, expect, test } from "bun:test";
import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createDemoEngine } from "../src/phone/demo-engine";
import { serializeDictationSettings } from "../src/phone/dictation";
import { PINCH_TEXT } from "../src/phone/pinch";
import type { BrowserDictation, TextSizeStore } from "../src/phone/platform";
import { DirectKeys, Lines } from "../src/phone/screens/DirectKeys";
import { PinchRow } from "../src/phone/screens/PinchRow";
import { TerminalScreen } from "../src/phone/screens/TerminalScreen";
import { DictationLine, MicrophoneButton } from "../src/phone/screens/KeyBar";
import { FOOT_KEYS } from "../src/phone/terminal-keys";
import type { Attachments } from "../src/phone/use-attachments";
import type { TerminalSession } from "../src/shared/terminal";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { withMatchMedia } from "./support/match-media";

/* Issue 949: typing straight into the terminal as it first draws, in Bun, so what the browser test runs in Chrome is measured too. */

const ignore = () => {};
const store = (value: string | null): TextSizeStore => ({ get: () => value, set: ignore });
const files: Attachments = {
	items: [], note: null, choosing: false, sending: false, live: true, picking: false, add: ignore, remove: ignore, retry: ignore, choose: ignore, pick: ignore,
	insert: async () => ({ sent: true }), now: () => ({ items: [], note: null, sending: false, live: true, picking: false }),
};
const dictation: BrowserDictation = {
	available: () => true, canRecord: () => false, start: () => ({ abort: ignore }), record: () => ({ open: ignore, stop: ignore }),
	settings: { get: () => serializeDictationSettings({ quietSeconds: 3 }), set: ignore },
};

const draw = async (session: Partial<TerminalSession>) => renderToStaticMarkup(
	<DirectKeys engine={await createDemoEngine()} session={{ id: "s1", kind: "terminal", ...session } as TerminalSession} disabled={false} out={{ soon: ignore, send: ignore, cancel: () => false }} files={files} drawing={null}
		dictation={dictation} stopListening={{ current: ignore }} stopped={{ current: ignore }} field={createRef()} keyboardOpen={false} clipboard={undefined} focusField={undefined} />,
);

describe("the Terminal screen", () => {
	const worktree = sampleRepositories[0]!.worktrees[0]!;
	const screen = async () => {
		const engine = await createDemoEngine();
		return withMatchMedia(() => renderToStaticMarkup(
			<TerminalScreen engine={engine} worktree={worktree} session={{ id: "s1", kind: "terminal", name: "Terminal", state: { kind: "running" }, status: null } as unknown as TerminalSession} status="connected" appearance="system" onBack={ignore} onBranch={ignore} />,
		));
	};

	test("has no box to type in, with nothing said about it by the phone, and fills the visible part of the page (issue 1157)", async () => {
		const markup = await screen();
		expect([markup.includes('id="terminal-field"'), markup.includes("<form"), markup.includes('id="terminal-typing"')]).toEqual([false, false, true]);
		expect(markup).toContain('style="position:fixed;left:0;right:0;top:0"');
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

test("the pinch switch (issue 954) is a row of its own, off at first", () => {
	const off = renderToStaticMarkup(<PinchRow store={store(null)} />);
	expect(off).toContain('data-pinch="off"');
	expect(off).toContain('aria-checked="false"');
	expect(off).toContain(PINCH_TEXT.note);
	expect(renderToStaticMarkup(<PinchRow store={store("on")} />)).toContain('aria-checked="true"');
});
