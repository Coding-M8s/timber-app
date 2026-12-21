import { afterEach, describe, expect, test } from "bun:test";
import { Terminal } from "@xterm/xterm";
import { type Draw, createShownDraws } from "../src/mainview/terminal-feed";
import { programCopy, watchProgramCopies } from "../src/mainview/terminal-program-copy";
import { createDrawWriter } from "../src/mainview/terminal-replies";

/**
 * A program's own copy, OSC 52 (issue 1125): what it asks to copy, and, on a
 * real xterm drawn as the window draws a session, that old text copies
 * nothing and a request to read is never answered. The same through the
 * whole window is in ./copy-on-select-browser.test.ts.
 */

const base64 = (text: string) => Buffer.from(text).toString("base64");
const copyOf = (text: string, where = "c") => `\x1b]52;${where};${base64(text)}\x07`;

describe("what a program asks to copy", () => {
	test("text for the clipboard, named as Neovim does or not at all as tmux does", () => {
		for (const where of ["c", "s", "", "pc", "s0"]) expect(programCopy(`${where};${base64("héllo\n😀")}`)).toBe("héllo\n😀");
	});

	test("nothing for the primary selection, as Neovim's \"* register asks, or a cut buffer alone", () => {
		for (const where of ["p", "q", "0", "7"]) expect(programCopy(`${where};${base64("text")}`)).toBeNull();
	});

	test("nothing for a read, for no text, and for data that is not text", () => {
		for (const data of ["c;?", ";?", "c;", "c", "", "c;not base64!", `c;${Buffer.from([0xff, 0xfe]).toString("base64")}`, `c;${base64("a\0b")}`]) expect(programCopy(data)).toBeNull();
	});
});

describe("copies in what a terminal draws", () => {
	const terminals: Terminal[] = [];
	afterEach(() => {
		for (const terminal of terminals.splice(0)) terminal.dispose();
	});

	/** A session drawn on a real xterm as ./terminal-view.ts draws it. */
	const session = () => {
		const terminal = new Terminal({ allowProposedApi: true });
		terminals.push(terminal);
		const copied: string[] = [];
		const answers: string[] = [];
		const setting = { on: true };
		terminal.onData(data => answers.push(data));
		const writer = createDrawWriter(terminal);
		watchProgramCopies(terminal.parser, () => setting.on && !writer.drawingOld(), text => copied.push(text));
		let hear: ((draw: Draw, done: () => void) => void) | null = null;
		const draws = createShownDraws({
			watch(draw) {
				hear = draw;
				return () => {
					hear = null;
				};
			},
			write: writer.write,
			limit: 1000,
		});
		const print = (data: string, reset = false) => hear?.({ data, seq: 0, reset }, () => {});
		/** Resolves once everything written so far is drawn. */
		const drawn = () => new Promise<void>(resolve => terminal.write("", resolve));
		return { draws, print, drawn, copied, answers, setting };
	};

	test("a copy printed while the terminal shows is copied, also one cut between two parts", async () => {
		const { draws, print, drawn, copied } = session();
		draws.show(() => {});
		print("", true);
		print(copyOf("one"));
		const cut = copyOf("two");
		print(cut.slice(0, 9));
		print(cut.slice(9));
		await drawn();
		expect(copied).toEqual(["one", "two"]);
	});

	test("the setting is read at each copy, and off copies nothing", async () => {
		const { draws, print, drawn, copied, setting } = session();
		draws.show(() => {});
		setting.on = false;
		print(copyOf("off"));
		await drawn();
		expect(copied).toEqual([]);
		setting.on = true;
		print(copyOf("on"));
		await drawn();
		expect(copied).toEqual(["on"]);
	});

	test("a read is never answered, with the setting on or off", async () => {
		const { draws, print, drawn, copied, answers, setting } = session();
		draws.show(() => {});
		print("\x1b]52;c;?\x07\x1b]52;;?\x1b\\");
		await drawn();
		setting.on = false;
		print("\x1b]52;c;?\x07");
		await drawn();
		expect([copied, answers]).toEqual([[], []]);
	});

	test("the first read of a session copies nothing but is still answered, and the parts queued after it copy", async () => {
		const { draws, print, drawn, copied, answers } = session();
		draws.show(() => {});
		print(`${copyOf("old")}\x1b[6n`, true);
		print(copyOf("new"));
		await drawn();
		expect(copied).toEqual(["new"]);
		expect(answers).toEqual(["\x1b[1;1R"]);
	});

	test("the engine's catch-up, which starts the screen afresh, copies nothing again", async () => {
		const { draws, print, drawn, copied } = session();
		draws.show(() => {});
		print(copyOf("one"));
		print(`${copyOf("one")}more`, true);
		await drawn();
		expect(copied).toEqual(["one"]);
	});

	test("a hidden session copies nothing, then or when it shows again", async () => {
		const { draws, print, drawn, copied } = session();
		draws.show(() => {});
		print("start", true);
		draws.hide();
		print(copyOf("hidden"));
		await drawn();
		expect(copied).toEqual([]);
		draws.show(() => {});
		print(copyOf("shown"));
		await drawn();
		expect(copied).toEqual(["shown"]);
	});

	test("a session hidden before its first read came copies nothing when it shows again", async () => {
		const { draws, print, drawn, copied } = session();
		draws.show(() => {});
		draws.hide();
		print(copyOf("read"), true);
		print(copyOf("hidden"));
		draws.show(() => {});
		await drawn();
		expect(copied).toEqual([]);
	});
});
