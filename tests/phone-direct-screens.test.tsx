import { describe, expect, test } from "bun:test";
import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createDemoEngine } from "../src/phone/demo-engine";
import { DIRECT_TYPING_TEXT } from "../src/phone/direct-typing";
import { serializeDictationSettings } from "../src/phone/dictation";
import { PINCH_TEXT } from "../src/phone/pinch";
import type { BrowserDictation, TerminalDevice, TextSizeStore } from "../src/phone/platform";
import { DirectKeys, Lines } from "../src/phone/screens/DirectKeys";
import { DirectTypingRow } from "../src/phone/screens/DirectTypingRow";
import { PinchRow } from "../src/phone/screens/PinchRow";
import { TerminalScreen } from "../src/phone/screens/TerminalScreen";
import { DictationLine } from "../src/phone/screens/KeyBar";
import { ROW_KEYS } from "../src/phone/terminal-keys";
import { waitingForReturn } from "../src/phone/use-direct-input";
import type { Attachments } from "../src/phone/use-attachments";
import type { TerminalSession } from "../src/shared/terminal";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { withMatchMedia } from "./support/match-media";

/* Issue 949: typing straight into the terminal as it first draws, in Bun, so what the browser test runs in Chrome is measured too. */

const ignore = () => {};
const store = (value: string | null): TextSizeStore => ({ get: () => value, set: ignore });
const files: Attachments = {
	items: [], note: null, choosing: false, sending: false, live: true, picking: false, add: ignore, remove: ignore, retry: ignore, choose: ignore, pick: ignore,
	send: async () => ({ sent: true }), insert: async () => ({ sent: true }), now: () => ({ items: [], note: null, sending: false, live: true, picking: false }),
};
const dictation: BrowserDictation = {
	available: () => true, canRecord: () => false, start: () => ({ abort: ignore }), record: () => ({ open: ignore, stop: ignore }),
	settings: { get: () => serializeDictationSettings({ whenQuiet: "send", quietSeconds: 3 }), set: ignore },
};

const draw = async (session: Partial<TerminalSession>) => renderToStaticMarkup(
	<DirectKeys engine={await createDemoEngine()} session={{ id: "s1", kind: "terminal", ...session } as TerminalSession} disabled={false} out={{ submit: ignore, soon: ignore, send: ignore, cancel: () => false }} files={files} drawing={null}
		dictation={dictation} stopListening={{ current: ignore }} stopped={{ current: ignore }} field={createRef()} keyboardOpen={false} clipboard={undefined} focusField={undefined} />,
);

describe("the Terminal screen", () => {
	const worktree = sampleRepositories[0]!.worktrees[0]!;
	const screen = async (typing: string | null) => {
		const engine = await createDemoEngine();
		return withMatchMedia(() => renderToStaticMarkup(
			<TerminalScreen engine={engine} worktree={worktree} session={{ id: "s1", kind: "terminal", name: "Terminal", state: { kind: "running" }, status: null } as unknown as TerminalSession} status="connected" appearance="system" device={{ directTyping: store(typing) } as TerminalDevice} onBack={ignore} onBranch={ignore} />,
		));
	};

	test("keeps its field and Enter until the switch is on, and then has neither", async () => {
		const [before, after] = [await screen(null), await screen("on")];
		expect([before.includes('id="terminal-field"'), before.includes(">Enter</button>"), before.includes("terminal-typing"), before.includes('data-key="clear"')]).toEqual([true, true, false, false]);
		expect([after.includes('id="terminal-field"'), after.includes(">Enter</button>"), after.includes("terminal-typing"), after.includes('data-key="clear"')]).toEqual([false, false, true, true]);
	});
});

describe("the key row", () => {
	test("holds Ctrl, Clear, every other key and Paste, then attach, the microphone and the keyboard button, and no text box or Enter button", async () => {
		const markup = await draw({});
		const keys = Array.from(markup.matchAll(/data-key="([^"]+)"/g), found => found[1]!);
		expect(keys).toEqual(["ctrl", "clear", ...ROW_KEYS.filter(key => key !== "ctrl"), "paste"]);
		const places = ['data-key="paste"', 'data-action="attach"', 'aria-label="Dictate"', 'aria-label="Show keyboard"'].map(mark => markup.indexOf(mark));
		expect(places).toEqual([...places].sort((a, b) => a - b));
		expect(places[0]).toBeGreaterThan(0);
		expect(markup).not.toContain("terminal-field");
		expect(markup).not.toContain(">Enter</button>");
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
	const voice = { offered: true, label: "", recording: false, toggle: ignore, stop: ignore, enter: () => false, clear: ignore };
	expect(renderToStaticMarkup(<DictationLine voice={{ ...voice, line: null }} />)).toBe("");
	expect(renderToStaticMarkup(<DictationLine voice={{ ...voice, line: { text: "Blocked", problem: true } }} />)).toContain("dictation-problem");
	expect(renderToStaticMarkup(<DictationLine voice={{ ...voice, line: { text: "Listening", problem: false } }} />)).not.toContain("dictation-problem");
});

test("the Settings row is off at first, and on it says that dictated words wait", () => {
	const off = renderToStaticMarkup(<DirectTypingRow store={store(null)} />);
	expect(off).toContain('aria-checked="false"');
	expect(off).toContain(DIRECT_TYPING_TEXT.title);
	expect(off).not.toContain("wait at the terminal");
	const on = renderToStaticMarkup(<DirectTypingRow store={store("on")} />);
	expect(on).toContain('aria-checked="true"');
	expect(on).toContain("wait at the terminal");
});

test("the pinch switch (issue 954) is a row of its own, off at first", () => {
	const off = renderToStaticMarkup(<PinchRow store={store(null)} />);
	expect(off).toContain('data-pinch="off"');
	expect(off).toContain('aria-checked="false"');
	expect(off).toContain(PINCH_TEXT.note);
	expect(renderToStaticMarkup(<PinchRow store={store("on")} />)).toContain('aria-checked="true"');
});

test("dictated words are kept whatever the phone's setting says, with its own quiet time", () => {
	expect(JSON.parse(waitingForReturn(dictation)!.settings.get()!)).toEqual({ whenQuiet: "keep", quietSeconds: 3 });
	expect(waitingForReturn(undefined)).toBeUndefined();
});
