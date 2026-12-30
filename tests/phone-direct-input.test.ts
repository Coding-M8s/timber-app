import { describe, expect, test } from "bun:test";
import { type Attachment, BLOCKED_BY_FAILURE, newAttachment } from "../src/phone/attachments";
import { TYPING_LOST, createDirectInput } from "../src/phone/direct-input";
import type { RowKey } from "../src/phone/terminal-keys";
import { PICTURE_SETTLES_MS, RETURN_NOT_SENT, RETURN_WAITS } from "../src/phone/waiting-return";
import { FILLER } from "../src/phone/typing-field";
import { editedText } from "../src/phone/kept-typing";

/* Issue 949: everything the Terminal screen sends while the terminal is typed into directly, with a stand-in clock, files and output. */

const file = (state: Attachment["state"], key = 1): Attachment => ({ ...newAttachment(key, { name: `${key}.jpg`, size: 10 }, null), state, id: state === "ready" ? `id${key}` : null });
const settled = async () => {
	for (let round = 0; round < 10; round += 1) await Promise.resolve();
};

function made({ agent = true, applicationCursor = false } = {}) {
	const state = { items: [] as Attachment[], picking: false, sending: false, takes: true, note: null as string | null, held: null as string | null, heard: "", kept: "", value: FILLER, now: 1000, late: null as string | null, typed: [] as boolean[] };
	const sent: string[] = [];
	let timers: { at: number; run: () => void }[] = [];
	const input = createDirectInput({
		set: value => void (state.value = value),
		out: {
			soon: bytes => void sent.push(`soon:${bytes}`),
			send: bytes => void sent.push(bytes),
			flush: () => undefined,
			cancel: () => state.late !== null,
			waits: () => state.late !== null,
		},
		program: () => ({ agent, bracketed: true, applicationCursor, clear: "<clear>" }),
		files: () => ({ items: state.items, sending: state.sending, picking: state.picking }),
		async insert() {
			state.sending = true;
			sent.push(`insert:${state.items.filter(item => item.state === "ready").map(item => item.key).join()}`);
			await Promise.resolve();
			state.sending = false;
			if (state.takes) state.items = state.items.filter(item => item.state !== "ready");
			return state.takes;
		},
		returned: () => input.enter(),
		heard() {
			const { heard } = state;
			state.heard = "";
			return heard;
		},
		typed: sent => void state.typed.push(sent === true),
		held: held => void (state.held = held),
		tell: note => void (state.note = note),
		kept: () => state.kept,
		keep: edit => void (state.kept = editedText(state.kept, edit)),
		after(milliseconds, run) {
			const timer = { at: state.now + milliseconds, run };
			timers.push(timer);
			return () => void (timers = timers.filter(each => each !== timer));
		},
		now: () => state.now,
	});
	const type = (text: string, kind = "insertText", composing = false) => {
		state.value += text;
		input.changed({ value: state.value, kind, composing });
	};
	return {
		state, sent, input, type,
		wait(milliseconds: number) {
			state.now += milliseconds;
			const due = timers.filter(timer => timer.at <= state.now);
			timers = timers.filter(timer => timer.at > state.now);
			for (const timer of due) timer.run();
		},
		async files(...items: Attachment[]) {
			state.items = items;
			input.filesChanged();
			await settled();
		},
	};
}

test("only a Return that sends says so: every other key and Alt+Return leave the person where they read (issue 1491)", () => {
	const { state, input, type, wait } = made();
	type("hi");
	input.press("alt");
	input.press("enter");
	input.press("up");
	input.paste("more");
	expect(state.typed.length).toBeGreaterThan(3);
	expect(state.typed).not.toContain(true);
	state.typed.length = 0;
	wait(1000);
	input.press("enter");
	expect(state.typed).toEqual([true]);
});

describe("a tap that moves the cursor (issue 1161)", () => {
	test("sends its arrows as one write, in the form the program asked for, and what is typed after is new", () => {
		const { sent, input, type, state } = made();
		type("word");
		sent.length = 0;
		input.move([["left", 2], ["up", 1], ["right", 1]]);
		expect(sent).toEqual(["\x1b[D\x1b[D\x1b[A\x1b[C"]);
		expect(state.value).toBe(FILLER);
		const application = made({ applicationCursor: true });
		application.input.move([["left", 2]]);
		expect(application.sent).toEqual(["\x1bOD\x1bOD"]);
	});

	test("sends nothing while Ctrl or Alt is held, a word is composed, or a Return is on its way", async () => {
		const held = made();
		held.input.press("alt");
		held.input.move([["left", 2]]);
		expect(held.sent).toEqual([]);
		expect(held.state.held).toBe("alt");
		const composing = made();
		composing.type("wo", "insertCompositionText", true);
		composing.sent.length = 0;
		composing.input.move([["left", 2]]);
		expect(composing.sent).toEqual([]);
		const late = made();
		late.state.late = "\r";
		late.input.move([["left", 2]]);
		expect(late.sent).toEqual([]);
		const waiting = made();
		await waiting.files(file("uploading"));
		waiting.input.press("enter");
		waiting.input.move([["left", 2]]);
		expect(waiting.sent).toEqual([]);
		expect(waiting.state.note).toBe(RETURN_WAITS);
	});
});

describe("while not connected, with the switch on (issue 1165)", () => {
	const offline = (more = {}) => {
		const phone = made(more);
		phone.type("sent");
		phone.input.turn("keep");
		phone.sent.length = 0;
		return phone;
	};

	test("letters, a correction, and Backspace change what is kept, and nothing goes to the terminal", () => {
		const { state, sent, type, input } = offline();
		type("hello wrold");
		state.value = state.value.replace("wrold", "world");
		input.changed({ value: state.value, kind: "insertReplacementText", composing: false });
		expect(state.kept).toBe("hello world");
		state.value = state.value.slice(0, -1);
		input.changed({ value: state.value, kind: "deleteContentBackward", composing: false });
		expect(state.kept).toBe("hello worl");
		expect(sent).toEqual([]);
	});

	test("Backspace goes on into words kept before, and does nothing when none are left", () => {
		const { state, input } = offline();
		state.kept = "ab";
		for (let round = 0; round < 3; round += 1) {
			state.value = state.value.slice(0, -1);
			input.changed({ value: state.value, kind: "deleteContentBackward", composing: false });
		}
		expect(state.kept).toBe("");
	});

	test("Enter, the keys, a real keyboard's keys, Clear, and a tap that moves the cursor are neither kept nor sent", () => {
		const { state, sent, type, input } = offline();
		type("one");
		type("\n", "insertLineBreak");
		for (const key of ["enter", "ctrl", "esc", "up", "ctrl-c", "tab"] satisfies RowKey[]) input.press(key);
		input.keyDown({ key: "c", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, isComposing: false });
		input.clear();
		input.move([["left", 1]]);
		input.enter();
		expect([state.kept, sent, state.held]).toEqual(["one", [], null]);
	});

	test("pasted and dictated words are kept a space apart, with no line break", () => {
		const { state, sent, type, input } = offline();
		type("one");
		input.paste("two\r\nthree");
		input.say("four");
		type("!");
		expect([state.kept, sent]).toEqual(["one two three four!", []]);
	});

	test("connected again, letters go to the terminal, and a Backspace never counts what was kept", () => {
		const { state, sent, type, input } = offline();
		type("kept");
		input.turn("live");
		expect([sent, state.value]).toEqual([[], FILLER]);
		type("x");
		expect([sent, state.kept]).toEqual([["x"], "kept"]);
	});

	test("a word being composed as the connection comes back is kept whole, and the next one is typed", () => {
		const { state, sent, type, input } = offline();
		type("hel", "insertCompositionText", true);
		input.turn("live");
		type("lo", "insertCompositionText", true);
		input.changed({ value: state.value, kind: "", composing: false });
		expect([state.kept, sent]).toEqual(["hello", []]);
		type("x");
		expect([state.kept, sent]).toEqual(["hello", ["x"]]);
	});

	test("a word being composed as the connection is lost keeps only its rest", () => {
		const phone = made();
		phone.type("hel", "insertCompositionText", true);
		phone.input.turn("keep");
		phone.type("lo", "insertCompositionText", true);
		phone.input.changed({ value: phone.state.value, kind: "", composing: false });
		expect(phone.state.kept).toBe("lo");
	});

	test("the kept words are typed as one paste for an agent, without Enter", () => {
		const { sent, input } = offline();
		input.turn("live");
		input.sendKept("fix the test");
		// A space apart from the "sent" of before, unless they begin with one.
		expect(sent).toEqual(["\x1b[200~ fix the test\x1b[201~"]);
		input.sendKept(" and that");
		expect(sent[1]).toEqual("\x1b[200~ and that\x1b[201~");
	});

	test("long kept words go to a shell in writes the desktop takes, and long typed text goes as it always did", () => {
		const { sent, input, state } = made({ agent: false });
		input.sendKept("k".repeat(9000));
		expect(sent.map(each => each.length)).toEqual([8000, 1000]);
		state.value = FILLER;
		const typed = made({ agent: false });
		typed.type("t".repeat(9000));
		expect(typed.sent.map(each => each.length)).toEqual([9000]);
	});

	test("a file that is ready does not go in while not connected", async () => {
		const phone = made();
		phone.type("hel", "insertCompositionText", true);
		await phone.files(file("ready"));
		phone.input.turn("keep");
		phone.sent.length = 0;
		phone.type("lo", "insertCompositionText", true);
		phone.input.changed({ value: phone.state.value, kind: "", composing: false });
		await settled();
		expect([phone.state.kept, phone.sent]).toEqual(["lo", []]);
		phone.input.turn("live");
		phone.input.filesChanged();
		await settled();
		expect(phone.sent).toContain("insert:1");
	});

	test("a composed word that is cut as nothing may be kept any more is not kept, and what is typed later goes to the terminal", () => {
		const { state, sent, type, input } = offline();
		type("hel", "insertCompositionText", true);
		input.turn("off");
		type("lo", "insertCompositionText", true);
		expect(state.kept).toBe("hel");
		input.turn("live");
		type("x");
		expect([state.kept, sent.join("")]).toEqual(["hel", "x"]);
	});
});

describe("keys", () => {
	test("a letter goes as itself, and Return as Enter, a moment later when it comes on the heels of a letter to an agent", () => {
		const { sent, type, wait } = made();
		type("y");
		type("\n", "insertLineBreak");
		wait(500);
		type("\n", "insertLineBreak");
		expect(sent).toEqual(["y", "soon:\r", "\r"]);
		const shell = made({ agent: false });
		shell.type("y");
		shell.type("\n", "insertLineBreak");
		expect(shell.sent).toEqual(["y", "\r"]);
	});

	test("Ctrl and Alt are held for the next letter, which is not edited afterwards", () => {
		const { sent, input, type, state } = made();
		type("ab");
		input.press("ctrl");
		expect(state.held).toBe("ctrl");
		type("c");
		expect(state.held).toBeNull();
		expect(state.value).toBe(FILLER);
		input.press("alt");
		type("b");
		expect(sent).toEqual(["\x1b[200~ab\x1b[201~", "\x03", "\x1bb"]);
		// Dictation lets it go too.
		input.press("ctrl");
		input.release();
		expect(state.held).toBeNull();
	});

	test("Alt is held for the keyboard's Return as for the row's, also when that Return accepts a correction, and Ctrl means nothing for it", () => {
		const { sent, input, type, state, wait } = made();
		input.press("alt");
		type("\n", "insertLineBreak");
		input.press("alt");
		input.press("enter");
		expect(sent.splice(0)).toEqual(["\x1b\r", "\x1b\r"]);
		type("teh");
		sent.length = 0;
		input.press("alt");
		input.changed({ value: `${FILLER}the\n`, kind: "insertLineBreak", composing: false });
		expect(sent.splice(0)).toEqual(["\x7f\x7f", "\x1b[200~he\x1b[201~", "\x1b\r"]);
		expect(state.held).toBeNull();
		wait(500);
		input.press("ctrl");
		type("\n", "insertLineBreak");
		expect(sent).toEqual(["\r"]);
		expect(state.held).toBeNull();
	});

	test("the row's keys, a real keyboard's, a paste and Clear go to the terminal, and what was typed before them is not edited", () => {
		const { sent, input, type, state } = made({ applicationCursor: true });
		type("x");
		input.press("up");
		expect(state.value).toBe(FILLER);
		const real = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, isComposing: false };
		input.keyDown({ ...real, key: "ArrowDown" });
		input.keyDown({ ...real, key: "c", ctrlKey: true });
		input.keyDown({ ...real, key: "a" });
		input.paste("a\nb");
		input.clear();
		for (const key of ["enter", "backspace"] satisfies RowKey[]) input.press(key);
		expect(sent).toEqual(["x", "\x1bOA", "\x1bOB", "\x03", "\x1b[200~a\rb\x1b[201~", "<clear>", "soon:\r", "\x7f"]);
	});

	// Issue 1359: an iPhone's keyboard dictation, taken from documentation and not recorded on a phone (see phone-direct-typing.test.ts).
	test.each([true, false])("the keyboard's dictation, rewritten, is typed once, and again after its Return (agent: %p)", agent => {
		const { sent, input, state, type, wait } = made({ agent });
		const becomes = (words: string) => {
			state.value = FILLER + words;
			input.changed({ value: state.value, kind: "insertText", composing: false });
		};
		type("dose this");
		becomes("does this work");
		becomes("Does this work?");
		becomes("Does this work?");
		wait(500);
		type("\n", "insertLineBreak");
		type("Does this work?");
		const paste = (words: string) => (agent ? `\x1b[200~${words}\x1b[201~` : words);
		expect(sent).toEqual([paste("dose this"), "\x7f".repeat(7), paste("es this work"), "\x7f".repeat(14), paste("Does this work?"), "\r", paste("Does this work?")]);
	});

	test("dictated words go in a space apart, and wait for Return", () => {
		const { sent, input, type } = made();
		input.say("");
		input.say("fix the");
		input.say("tests");
		type("\n", "insertLineBreak");
		expect(sent).toEqual(["\x1b[200~fix the\x1b[201~", "\x1b[200~ tests\x1b[201~", "soon:\r"]);
	});
});

test("letters typed while dictation listens go in after the words heard, and later Backspaces delete only the letters (issue 1157)", () => {
	const { sent, input, type, state } = made({ agent: false });
	type("a");
	state.heard = "b c";
	type("x");
	expect(sent).toEqual(["a", " b c", "x"]);
	for (const left of [`${FILLER}a`, FILLER]) {
		state.value = left;
		input.changed({ value: left, kind: "deleteContentBackward", composing: false });
	}
	type("y");
	expect(sent.slice(3)).toEqual(["\x7f", "\x7f", "y"]);
	expect(state.heard).toBe("");
	// A correction deletes what stands at the cursor, so the words do not go in before it.
	const other = made({ agent: false });
	other.type("teh");
	other.state.heard = "words";
	other.input.changed({ value: `${FILLER}the `, kind: "insertReplacementText", composing: false });
	expect([other.sent, other.state.heard]).toEqual([["teh", "\x7f\x7f", "he "], "words"]);
});

test.each([[["\u314e", "\ud558", "\ud55c"]], [["\u00b4", "\u00e9"]]])("a letter composed while dictation listens is still changed after the words went in: %p (issue 1157)", steps => {
	const { sent, input, state } = made({ agent: false });
	state.heard = "say";
	for (const step of steps) input.changed({ value: FILLER + step, kind: "insertCompositionText", composing: true });
	input.changed({ value: FILLER + steps.at(-1)!, kind: "", composing: false });
	expect(sent).toEqual(["say", steps[0]!, ...steps.slice(1).flatMap(step => ["\x7f", step])]);
});

describe("files and Return", () => {
	test("a file goes into the prompt once it is on the desktop, a space from the words, and a Return waits until an agent has read it", async () => {
		const { sent, input, type, files, wait, state } = made();
		type("a");
		await files(file("ready"));
		input.enter();
		expect(sent).toEqual(["a", " ", "insert:1"]);
		wait(PICTURE_SETTLES_MS - 1);
		expect(sent.length).toBe(3);
		wait(1);
		expect(sent.at(-1)).toBe("\r");
		expect(state.note).toBeNull();
		wait(5000);
		expect(sent.filter(each => each === "\r").length).toBe(1);
	});

	test("a Return pressed during an upload is sent once, after the last file is in", async () => {
		const { sent, type, files, wait, state } = made();
		type("a");
		await files(file("uploading"), file("waiting", 2));
		type("\n", "insertLineBreak");
		expect(state.note).toBe(RETURN_WAITS);
		await files(file("ready"), file("uploading", 2));
		wait(5000);
		expect(sent).toEqual(["a", " ", "insert:1"]);
		await files(file("ready", 2));
		wait(PICTURE_SETTLES_MS);
		expect(sent).toEqual(["a", " ", "insert:1", "insert:2", "\r"]);
	});

	test("in a plain terminal the Return goes at once, and with the last file removed it goes too", async () => {
		const shell = made({ agent: false });
		await shell.files(file("uploading"));
		shell.input.enter();
		await shell.files(file("ready"));
		expect(shell.sent).toEqual(["insert:1", "\r"]);
		const removed = made();
		await removed.files(file("uploading"));
		removed.input.enter();
		await removed.files();
		expect(removed.sent).toEqual(["\r"]);
	});

	test("while the phone's picker has not answered a Return waits, and a second one goes", () => {
		const { sent, input, state } = made();
		state.picking = true;
		input.enter();
		expect([sent.length, state.note]).toEqual([0, RETURN_WAITS]);
		input.enter();
		expect(sent).toEqual(["\r"]);
	});

	test("typing, Clear, Stop, or a session that takes nothing drops a Return that waits, and says so", async () => {
		const drops: ((made_: ReturnType<typeof made>) => void)[] = [({ type }) => type("x"), ({ input }) => input.clear(), ({ input }) => input.stopped(), ({ input }) => input.turn("off")];
		for (const drop of drops) {
			const each = made();
			await each.files(file("uploading"));
			each.input.enter();
			drop(each);
			expect(each.state.note).toBe(RETURN_NOT_SENT);
			await each.files(file("ready"));
			each.wait(5000);
			expect(each.sent).not.toContain("\r");
		}
	});

	test("a file that failed blocks the Return, and one the desktop did not take is tried again only by a Return", async () => {
		const failed = made();
		await failed.files(file("failed"));
		failed.input.enter();
		expect([failed.state.note, failed.sent.length]).toEqual([BLOCKED_BY_FAILURE, 0]);
		const refused = made();
		refused.state.takes = false;
		await refused.files(file("ready"));
		refused.input.filesChanged();
		await settled();
		expect(refused.sent).toEqual(["insert:1"]);
		refused.state.takes = true;
		refused.input.enter();
		await settled();
		refused.wait(PICTURE_SETTLES_MS);
		expect(refused.sent).toEqual(["insert:1", "insert:1", "\r"]);
	});

	test("a file waits for the end of a word that is being composed, which could still change", async () => {
		const { sent, type, files, input, state } = made();
		type("he", "insertCompositionText", true);
		await files(file("ready"));
		expect(sent).toEqual(["\x1b[200~he\x1b[201~"]);
		input.changed({ value: state.value, kind: "", composing: false });
		await settled();
		expect(sent.slice(1)).toEqual([" ", "insert:1"]);
	});

	test("a Return of the row in the middle of a composed word sends the file too: it does not wait for the word to end", async () => {
		const { sent, input, type, files, wait } = made();
		await files(file("uploading"));
		type("he", "insertCompositionText", true);
		input.enter();
		await files(file("ready"));
		wait(PICTURE_SETTLES_MS);
		expect(sent).toEqual(["\x1b[200~he\x1b[201~", " ", "insert:1", "\r"]);
	});

	test("nothing goes once the screen is left", async () => {
		const { sent, input, files } = made();
		await files(file("uploading"));
		input.enter();
		input.leave();
		await files(file("ready"));
		expect(sent).toEqual([]);
	});
});

test("a lost key and a late Return that was dropped are told, and the next key clears the line", () => {
	const { input, state, type } = made();
	input.lost();
	expect(state.note).toBe(TYPING_LOST);
	type("a");
	expect(state.note).toBeNull();
	state.late = "\r";
	input.turn("off");
	expect(state.note).toBe(RETURN_NOT_SENT);
	input.focused();
	expect(state.value).toBe(FILLER);
});
