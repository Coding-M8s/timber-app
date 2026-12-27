import { describe, expect, test } from "bun:test";
import { clearBytes, editOf, editWrites, hardwareKey, heldBytes, interrupts, pasteWrites } from "../src/phone/direct-typing";
import { FILLER, createTypingField } from "../src/phone/typing-field";
import { NO_KEYBOARD, READ_AGAIN_MS, leftMoved, partStyle, showKeyboard, visiblePart, watchPage, watchViewport } from "../src/phone/keyboard";
import { spotOf } from "../src/phone/places";
import { leftShowing } from "../src/phone/terminal-place";
import { CURSOR_LOOK, createCursorWatch, linkAfter, tapAfter, wakeCursor } from "../src/phone/terminal-cursor";
import { tapOfLift } from "../src/phone/terminal-select";

/* Issue 949: what a phone's keyboard does to a hidden field, as what a terminal is sent. */

const shell = { agent: false, bracketed: true };
const agent = { agent: true, bracketed: true };
const family = "\u{1f469}\u200d\u{1f469}\u200d\u{1f467}";

describe("an edit", () => {
	test("takes away what no longer matches and types what is new", () => {
		expect(editOf("git", "gits")).toEqual({ gone: "", text: "s" });
		expect(editOf("teh", "the ")).toEqual({ gone: "eh", text: "he " });
		expect(editOf("a cat", "a c")).toEqual({ gone: "at", text: "" });
		expect(editOf("e", "\u00e9")).toEqual({ gone: "e", text: "\u00e9" });
		// Half of an emoji is never kept.
		expect(editOf("\u{1f469}", family)).toEqual({ gone: "\u{1f469}", text: family });
	});

	test("one character goes as a key, a word as a paste to an agent only", () => {
		expect(editWrites({ gone: "", text: "3" }, agent)).toEqual(["3"]);
		expect(editWrites({ gone: "", text: family }, agent)).toEqual([family]);
		expect(editWrites({ gone: "", text: "hello " }, agent)).toEqual(["\x1b[200~hello \x1b[201~"]);
		expect(editWrites({ gone: "", text: "hello " }, { ...agent, bracketed: false })).toEqual(["hello "]);
		expect(editWrites({ gone: "", text: ":wq" }, shell)).toEqual([":wq"]);
		expect(editWrites({ gone: "eh", text: "" }, agent)).toEqual(["\x7f\x7f"]);
	});

	test("an agent loses a family emoji with one Backspace, a plain line one code point at a time", () => {
		expect(editWrites({ gone: family, text: "" }, agent)).toEqual(["\x7f"]);
		expect(editWrites({ gone: family, text: "" }, shell)).toEqual(["\x7f".repeat(5)]);
	});

	test("text with a line break is a paste for any program, since a keyboard's own clipboard types it", () => {
		expect(editWrites({ gone: "", text: "a\nb" }, shell)).toEqual(["\x1b[200~a\rb\x1b[201~"]);
	});
});

describe("a paste", () => {
	test("is one bracketed paste where the program asked, else line breaks are Enter, as on the desktop", () => {
		expect(pasteWrites("a\r\nb", true)).toEqual(["\x1b[200~a\rb\x1b[201~"]);
		expect(pasteWrites("a\nb", false)).toEqual(["a\rb"]);
		expect(pasteWrites("", true)).toEqual([]);
	});

	test("cannot end early, nor press a key: control characters are left out", () => {
		expect(pasteWrites("a\x1b[201~rm\x03\x7f", true)).toEqual(["\x1b[200~a[201~rm\x1b[201~"]);
		expect(pasteWrites("a\x1bb", false)).toEqual(["ab"]);
	});

	test("goes in pieces the desktop takes, never cutting a character", () => {
		const text = "x".repeat(7999) + "\u{1f600}" + "y".repeat(9000);
		const writes = pasteWrites(text, false);
		expect(writes.join("")).toBe(text);
		expect(writes.every(write => write.length <= 8192 && write.isWellFormed())).toBe(true);
	});
});

test("Ctrl and Alt make one typed character a control byte or an escape, and mean nothing for a word", () => {
	expect(heldBytes({ gone: "", text: "c" }, "ctrl")).toBe("\x03");
	expect(heldBytes({ gone: "", text: "b" }, "alt")).toBe("\x1bb");
	expect(heldBytes({ gone: "x", text: "" }, "alt")).toBe("\x1b\x7f");
	expect(heldBytes({ gone: "x", text: "" }, "ctrl")).toBeNull();
	expect(heldBytes({ gone: "", text: "cat" }, "ctrl")).toBeNull();
	expect(heldBytes({ gone: "", text: "c" }, null)).toBeNull();
});

test("a real keyboard's keys are the row's, Ctrl and a letter is its byte, and text, Return and Backspace stay the field's", () => {
	const key = (name: string, more = {}) => hardwareKey({ key: name, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, isComposing: false, ...more });
	expect(key("Escape")).toEqual({ key: "esc" });
	expect(key("Tab", { shiftKey: true })).toEqual({ key: "shift-tab" });
	expect(key("ArrowUp")).toEqual({ key: "up" });
	expect(key("c", { ctrlKey: true })).toEqual({ bytes: "\x03" });
	expect([key("v", { ctrlKey: true }), key("1", { ctrlKey: true }), key("a"), key("Enter"), key("Backspace"), key("Tab", { isComposing: true }), key("ArrowLeft", { metaKey: true }), key("ArrowLeft", { altKey: true })]).toEqual(Array(8).fill(null));
});

test("Ctrl-C on a real keyboard is an interrupt, with Shift or Caps Lock too", () => {
	expect([["c", true], ["C", true], ["c", false], ["d", true]].map(([key, ctrlKey]) => interrupts({ key: key as string, ctrlKey: ctrlKey as boolean }))).toEqual([true, true, false, false]);
});

describe("Clear", () => {
	const session = { kind: "agent", program: "claude" } as const;

	test("empties every line of Claude Code's and Codex's prompt, with no byte that stops an agent or clears the screen", () => {
		for (const bytes of [clearBytes(session), clearBytes({ kind: "terminal", typed: { program: "codex", executable: "codex" } })]) {
			expect(bytes.replaceAll("\x1b[3~", "").replaceAll("\x0b", "").replaceAll("\x15", "")).toBe("");
			expect(bytes.indexOf("\x15")).toBeGreaterThan(bytes.lastIndexOf("\x0b"));
			// A run of bare control bytes is taken for pasted text by Claude Code.
			expect(bytes).not.toMatch(/[\x0b\x15]{2}/);
			expect(bytes.length).toBeLessThan(1024);
		}
	});

	test("is End and kill-to-start anywhere else, an agent that ended included", () => {
		expect(clearBytes({ kind: "terminal" })).toBe("\x05\x15");
		expect(clearBytes({ kind: "agent", program: "amp" })).toBe("\x05\x15");
		expect(clearBytes({ ...session, endedAgent: { name: "Claude" } as never })).toBe("\x05\x15");
	});
});

describe("the hidden field", () => {
	/** A field, what the terminal has after its edits, and the ways a keyboard changes it. */
	function made() {
		let value = FILLER;
		let terminal = "";
		const events: string[] = [];
		const field = createTypingField({
			set: next => void (value = next),
			edit({ gone, text }) {
				expect(terminal.endsWith(gone) || gone.trim() === "").toBe(true);
				terminal = terminal.slice(0, terminal.length - gone.length) + text;
			},
			enter: () => void events.push(`enter:${terminal}`),
		});
		const change = (next: string, kind = "insertText", composing = false) => {
			value = next;
			field.changed({ value, kind, composing });
		};
		return {
			field, events, change,
			terminal: () => terminal,
			add(text: string) {
				terminal += text;
				field.add(text);
			},
			value: () => value,
			type: (text: string, kind?: string, composing?: boolean) => change(value + text, kind, composing),
			erase: (count: number, kind = "deleteContentBackward", composing = false) => change(value.slice(0, value.length - count), kind, composing),
		};
	}

	test("letters, a correction and a double space arrive as the field shows them", () => {
		const { type, change, value, terminal } = made();
		for (const letter of "teh") type(letter);
		change(value().replace("teh", "the "), "insertReplacementText");
		type("end");
		change(value() + " ");
		change(value().slice(0, -1) + ". ");
		expect(terminal()).toBe("the end. ");
	});

	test("a word composed as Gboard does shows letter by letter, once, and its correction replaces it", () => {
		const { change, terminal, value } = made();
		const start = value();
		for (const word of ["h", "he", "hel", "helo", "hello"]) change(start + word, "insertCompositionText", true);
		expect(terminal()).toBe("hello");
		change(start + "hello", "", false);
		change(start + "hello ");
		expect(terminal()).toBe("hello ");
	});

	test("Backspace goes on past what the field knows, one at a time, and the field is filled again before it is empty", () => {
		const { type, erase, terminal, field, value } = made();
		type("abc");
		field.startOver();
		type("d");
		erase(1);
		expect(terminal()).toBe("abc");
		for (let round = 0; round < 100; round += 1) erase(1);
		expect(value().length).toBeGreaterThan(0);
		expect(terminal()).toBe("");
		// A held Backspace that takes a whole word of filler at once is one Backspace.
		type("xy");
		field.startOver();
		erase(64, "deleteWordBackward");
		expect(terminal()).toBe("x");
		expect(value()).toBe(FILLER);
	});

	test("Return is Enter after the words it corrected, whatever the keyboard calls it, and the field starts over", () => {
		for (const kind of ["insertLineBreak", "insertParagraph", "insertText"]) {
			const { type, events, value, terminal } = made();
			type("hi");
			type("\n", kind);
			expect(events).toEqual(["enter:hi"]);
			expect(terminal()).toBe("hi");
			expect(value()).toBe(FILLER);
		}
		const { change, value, events } = made();
		change(value() + "teh");
		change(value().replace("teh", "the\n"), "insertLineBreak");
		expect(events).toEqual(["enter:the"]);
	});

	test("text a keyboard's clipboard types with a line break at its end is not a Return", () => {
		const { type, events, terminal } = made();
		type("one\ntwo\n");
		expect(events).toEqual([]);
		expect(terminal()).toBe("one\ntwo\n");
	});

	test("started over in the middle of a word, the field is left alone until the word ends, and a correction of it does not reach what came between", () => {
		const { change, field, terminal, value } = made();
		const start = value();
		change(start + "teh", "insertCompositionText", true);
		field.startOver();
		expect(value()).toBe(start + "teh");
		change(start + "the", "insertCompositionText", true);
		expect(terminal()).toBe("teh");
		change(start + "the cat", "insertCompositionText", true);
		expect(terminal()).toBe("teh cat");
		change(start + "the cat", "", false);
		expect(value()).toBe(FILLER);
		expect(terminal()).toBe("teh cat");
	});

	test("a word composed on after a key of the row: its Backspaces go on, and a correction of it types nothing, whatever its length (issue 949)", () => {
		const edits: string[] = [];
		const made_ = () => createTypingField({ set: () => {}, edit: ({ gone, text }) => void edits.push(`-${gone.length}+${text}`), enter: () => void edits.push("enter") });
		const compose = (field: ReturnType<typeof made_>, ...words: string[]) => {
			for (const word of words) field.changed({ value: FILLER + word, kind: "insertCompositionText", composing: true });
		};
		const deleting = made_();
		compose(deleting, "sta");
		deleting.startOver();
		compose(deleting, "st", "s", "sx", "s");
		expect(edits.splice(0)).toEqual(["-0+sta", "-1+", "-1+", "-0+x", "-1+"]);
		const longer = made_();
		compose(longer, "dont");
		longer.startOver();
		compose(longer, "don't", "don't s");
		expect(edits.splice(0)).toEqual(["-0+dont", "-0+ s"]);
		const both = made_();
		compose(both, "dont");
		both.startOver();
		compose(both, "dont x", "don't x", "don't xy");
		expect(edits.splice(0)).toEqual(["-0+dont", "-0+ x", "-0+y"]);
		const spaced = made_();
		compose(spaced, "dont");
		spaced.startOver();
		compose(spaced, "dontx", "don'tx ");
		expect(edits.splice(0)).toEqual(["-0+dont", "-0+x", "-0+ "]);
		// The space or Return that accepted the correction is new.
		for (const [end, sent] of [[" ", "-0+ "], ["\n", "enter"]] as const) {
			const accepted = made_();
			compose(accepted, "dont");
			accepted.startOver();
			accepted.changed({ value: `${FILLER}don't${end}`, kind: "insertText", composing: false });
			expect(edits.splice(0)).toEqual(["-0+dont", sent]);
		}
	});

	test("a composed word that Safari takes out and puts back when it ends is not typed again, after a key of the row or not", () => {
		const edits: string[] = [];
		for (const key of [false, true]) {
			const field = createTypingField({ set: () => {}, edit: ({ gone, text }) => void edits.push(`-${gone.length}+${text}`), enter: () => {} });
			field.changed({ value: `${FILLER}\u306b\u307b`, kind: "insertCompositionText", composing: true });
			if (key) field.startOver();
			field.changed({ value: FILLER, kind: "deleteCompositionText", composing: true });
			field.changed({ value: `${FILLER}\u306b\u307b`, kind: "insertFromComposition", composing: true });
			field.changed({ value: `${FILLER}\u306b\u307b`, kind: "", composing: false });
			expect(edits.splice(0)).toEqual(["-0+\u306b\u307b"]);
		}
	});

	test("accents typed as two code points are sent as one", () => {
		const { type, terminal } = made();
		type("e");
		type("\u0301");
		expect(terminal()).toBe("\u00e9");
	});

	/*
	 * Issue 1359: an iPhone's dictation, taken from documentation and not recorded on a phone. It writes with input events
	 * and no composition (WebKit bug 261764). It rewrites what it wrote by selecting it and inserting the new version over
	 * it, which can take two calls: replaceDictatedText with no text, which leaves the words selected, then insertText
	 * (WebKit's WebPageIOS.mm; lem-app/lem pull request 630).
	 */
	test("a selection of what was typed stays, so that dictation's next insert replaces it; anything else goes back to the end", () => {
		const { field, type, value } = made();
		type("does this work");
		const end = value().length;
		expect(field.strayed(FILLER.length, end, end)).toBe(false);
		expect(field.strayed(FILLER.length + 5, FILLER.length + 9, end)).toBe(false);
		// A caret moved, as by the space bar, and a selection of everything, as by a real keyboard's Cmd+A.
		expect(field.strayed(FILLER.length + 3, FILLER.length + 3, end)).toBe(true);
		expect(field.strayed(0, end, end)).toBe(true);
		expect(field.strayed(end, end, end)).toBe(false);
	});

	test("after Backspaces past what was typed, the words dictated start in the filler and their selection stays", () => {
		const { field, erase, type, value } = made();
		for (let round = 0; round < 3; round += 1) erase(1);
		type("does this work?");
		expect(field.strayed(FILLER.length - 3, value().length, value().length)).toBe(false);
		expect(field.strayed(FILLER.length - 4, value().length, value().length)).toBe(true);
	});

	test("words rewritten as they are heard end up once, as the last version, after typed text and in several sentences", () => {
		const { type, change, value, terminal } = made();
		type("so ");
		const start = value();
		type("dose");
		change(`${start}does this`);
		change(`${start}does this work`);
		// The end of the phrase: the words stay selected, and the final ones are inserted over them.
		change(`${start}Does this work?`);
		change(`${start}Does this work?`);
		expect(terminal()).toBe("so Does this work?");
		type(" And that?");
		type(" And that?");
		expect(terminal()).toBe("so Does this work? And that? And that?");
	});

	test("words added another way can be corrected like typed ones", () => {
		const { field, erase, value, add } = made();
		add("two words");
		expect(field.typed()).toBe("two words");
		expect(value()).toBe(`${FILLER}two words`);
		erase(1);
		expect(field.typed()).toBe("two word");
	});
});

describe("the part the keyboard leaves", () => {
	const at = { innerWidth: 390, innerHeight: 844, height: 844, offsetTop: 0, scale: 1 };
	const whole = { top: 0, height: null, open: false };

	test("is the visible part itself while the keyboard is open, pushed up or not, and the whole screen when it is closed", () => {
		const closed = visiblePart(at, NO_KEYBOARD);
		expect(closed.part).toEqual(whole);
		expect(visiblePart(at, closed)).toBe(closed);
		const open = visiblePart({ ...at, height: 500, offsetTop: 55 }, closed);
		expect(open.part).toEqual({ top: 55, height: 500, open: true });
		expect(visiblePart({ ...at, height: 500, offsetTop: 55 }, open)).toBe(open);
		expect(visiblePart(at, open).part).toEqual(whole);
	});

	test("is also found where the page itself shrinks, and is left alone while pinch zoomed", () => {
		const closed = visiblePart(at, NO_KEYBOARD);
		expect(visiblePart({ ...at, innerHeight: 500, height: 500 }, closed).part).toEqual({ top: 0, height: 500, open: true });
		expect(visiblePart({ ...at, height: 300, scale: 2 }, closed)).toBe(closed);
		// Turned, the height of the other way counts no more.
		expect(visiblePart({ ...at, innerWidth: 844, innerHeight: 390, height: 390 }, closed).part).toEqual(whole);
	});

	test("is followed with the keyboard closed too: a page left pushed up, and a bar that covers its foot (issue 1157)", () => {
		const open = visiblePart({ ...at, height: 500, offsetTop: 55 }, visiblePart(at, NO_KEYBOARD));
		expect(visiblePart({ ...at, offsetTop: 55 }, open).part).toEqual({ top: 55, height: null, open: false });
		// A real keyboard leaves only the iPhone's bar.
		expect(visiblePart({ ...at, height: 789 }, open).part).toEqual({ top: 0, height: 789, open: false });
		// A page pulled past its top is no place to go.
		expect(visiblePart({ ...at, offsetTop: -20 }, open).part).toEqual(whole);
	});
});

test("the pane scrolls sideways only as far as shows the cursor", () => {
	const pane = { scrollLeft: 100, clientWidth: 300 };
	expect(leftShowing(pane, 200, 208)).toBe(100);
	expect(leftShowing(pane, 500, 508)).toBe(232);
	expect(leftShowing(pane, 50, 58)).toBe(26);
	expect(leftShowing(pane, 4, 12)).toBe(0);
});

test("only a quick, still lift on no link and with nothing selected is a tap", () => {
	const tap = () => {};
	const press = { dead: false, recognized: false, at: 1000, link: null, tap };
	const lift = { type: "touchend", cancelable: true };
	expect(tapOfLift(press, 1100, false, lift)).toBe(tap);
	const none = [
		tapOfLift({ ...press, dead: true }, 1100, false, lift), tapOfLift({ ...press, recognized: true }, 1100, false, lift), tapOfLift(press, 1500, false, lift), tapOfLift(press, 1100, true, lift),
		tapOfLift(press, 1100, false, { ...lift, cancelable: false }), tapOfLift(press, 1100, false, { ...lift, type: "touchcancel" }), tapOfLift({ ...press, link: { address: "a", shown: "a" } }, 1100, false, lift), tapOfLift({ ...press, tap: null }, 1100, false, lift),
	];
	expect(none).toEqual(Array(8).fill(null));
});

describe("the terminal's cursor", () => {
	test("is drawn without xterm having the keyboard", () => {
		const written: string[] = [];
		wakeCursor({ write: data => void written.push(data) });
		expect(written).toEqual(["\x1b[?1047l"]);
		expect(CURSOR_LOOK).toEqual({ cursorInactiveStyle: "block" });
	});

	test("is kept in view sideways from the first letter until the person scrolls, and never against a finger", () => {
		const scroller = { scrollLeft: 0, clientWidth: 300, getBoundingClientRect: () => ({ left: 10 }) } as unknown as HTMLElement;
		const active = { cursorX: 60 };
		let free = true;
		let hushed = 0;
		const cursor = createCursorWatch({ terminal: { cols: 100, buffer: { active } }, scroller, screen: () => ({ getBoundingClientRect: () => ({ left: 10 - scroller.scrollLeft, width: 800 }) }) as unknown as Element, mayMove: () => free, hush: () => void (hushed += 1) });
		cursor.show();
		expect(scroller.scrollLeft).toBe(0);
		cursor.on();
		free = false;
		cursor.show();
		expect(scroller.scrollLeft).toBe(0);
		free = true;
		cursor.show();
		const left = scroller.scrollLeft;
		expect(left).toBe(leftShowing({ scrollLeft: 0, clientWidth: 300 }, 480, 488));
		expect(left).toBeGreaterThan(0);
		cursor.show();
		expect(hushed).toBe(1);
		cursor.off();
		active.cursorX = 0;
		cursor.show();
		expect(scroller.scrollLeft).toBe(left);
	});

	test("a tap that stops a glide does nothing, on a link or not", () => {
		const tap = () => {};
		const link = { address: "a", shown: "a" };
		expect([linkAfter(() => link, 0), linkAfter(() => link, 5000)]).toEqual([null, link]);
		expect(tapAfter(tap, 5000)).toBe(tap);
		const taken = tapAfter(tap, 0);
		expect(taken).not.toBe(tap);
	});
});

test("the screen is laid over exactly the part the keyboard leaves", () => {
	expect(partStyle({ top: 0, height: null, open: false })).toEqual({ position: "fixed", left: 0, right: 0, top: 0 });
	expect(partStyle({ top: 55, height: 500, open: true })).toEqual({ position: "fixed", left: 0, right: 0, top: 55, height: 500 });
});

test("a terminal's place is its scrollback line, how far down the pane is, or its last lines", () => {
	expect([spotOf(true, { viewportY: 9, baseY: 9 }, 40), spotOf(false, { viewportY: 9, baseY: 9 }, 40), spotOf(true, { viewportY: 7, baseY: 9 }, 40)]).toEqual([null, { top: 40 }, { top: 40, line: 7 }]);
});

test("a closed keyboard opens again on a field that kept the focus, and an open one is left alone", () => {
	const did: string[] = [];
	const field = { blur: () => void did.push("blur"), focus: () => void did.push("focus") };
	showKeyboard(field, true);
	showKeyboard(field, false);
	showKeyboard(null, false);
	expect(did).toEqual(["focus", "blur", "focus"]);
});

test("a page is put back at its top only with the keyboard closed and no pinch zoom (issue 1157)", () => {
	const { part } = NO_KEYBOARD;
	const at = (offsetTop: number, scrollY: number, scale = 1, open = false) => leftMoved({ scrollY }, { offsetTop, scale }, { ...part, open });
	expect([at(55, 0), at(0, 55), at(0, 0), at(55, 55, 2), at(55, 55, 1, true)]).toEqual([true, true, false, false, false]);
});

test("the page is read at once and once more later when it comes back or turns, and later when a field gets or loses the focus (issue 1157)", () => {
	const page = Object.assign(new EventTarget(), { document: new EventTarget() });
	let read = 0;
	const later = new Set<() => void>();
	const stop = watchPage(page, () => void (read += 1), (milliseconds, run) => {
		expect(milliseconds).toBe(READ_AGAIN_MS);
		later.add(run);
		return () => void later.delete(run);
	});
	expect(read).toBe(0);
	for (const name of ["resize", "orientationchange", "pageshow"]) page.dispatchEvent(new Event(name));
	for (const name of ["visibilitychange", "focusin", "focusout"]) page.document.dispatchEvent(new Event(name));
	expect([read, later.size]).toEqual([4, 1]);
	for (const run of later) run();
	expect(read).toBe(5);
	stop();
	page.dispatchEvent(new Event("pageshow"));
	page.document.dispatchEvent(new Event("focusin"));
	expect([read, later.size]).toEqual([5, 0]);
});

test("the visible part is watched until told to stop", () => {
	const viewport = new EventTarget() as VisualViewport;
	let heard = 0;
	const stop = watchViewport(viewport, () => void (heard += 1));
	viewport.dispatchEvent(new Event("resize"));
	viewport.dispatchEvent(new Event("scroll"));
	expect(heard).toBe(3);
	stop();
	viewport.dispatchEvent(new Event("resize"));
	expect(heard).toBe(3);
});
