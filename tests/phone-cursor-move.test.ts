import { describe, expect, test } from "bun:test";
import { type DrawnCell, type Drawn, type Known, type Prompt, type CellPlace, arrowsTo, nowKnown, tapTo, typedText, typingIn } from "../src/phone/cursor-move";

/*
 * Issue 1161: which arrow keys take a program's cursor to a tap. The prompts are drawn as Claude Code 2.1.355 and Codex
 * 0.179.0 drew them on Linux, where the same keys were tried (docs/verification/1161-phone-terminal-width-and-cursor.md).
 */

const COLS = 30;
const RULE = "─".repeat(COLS);
/** Text in braces is a suggestion: the same letters in another color. A pipe is the cursor. */
function drawn(lines: readonly string[], wrapped: readonly number[] = []): Drawn {
	let cursor: CellPlace = { row: 0, col: 0 };
	const rows = lines.map((line, row) => {
		const cells: DrawnCell[] = [];
		let look = "typed";
		for (const text of line) {
			if (text === "|") cursor = { row, col: cells.length };
			else if (text === "{") look = "suggested";
			else if (text === "}") look = "typed";
			else {
				const width = Bun.stringWidth(text);
				cells.push({ text, width, look });
				if (width === 2) cells.push({ text: "", width: 0, look });
			}
		}
		while (cells.length < COLS) cells.push({ text: "", width: 1, look: "" });
		return cells;
	});
	return { rows, wrapped: lines.map((_, row) => wrapped.includes(row)), cursor };
}

const SHELL: Prompt = { agent: false, bracketed: true, alternate: false, cursorShown: true };
const AGENT: Prompt = { agent: true, bracketed: true, alternate: false, cursorShown: false };

/** What a tap sends after the program drew each of these in turn. */
function tapped(prompt: Prompt, screens: readonly Drawn[], tap: CellPlace) {
	let known: Known | null = null;
	for (const screen of screens) {
		const typing = typingIn(screen, prompt);
		if (typing === null) return "not in text";
		known = nowKnown(known, screen, typing);
	}
	const last = screens.at(-1)!;
	return arrowsTo(last, typingIn(last, prompt)!, known!, tap);
}

test("a tap moves the cursor only when the text stayed the same under the finger", () => {
	const told: unknown[] = [];
	const aims = [[["left", 2]], [["left", 2]], [["left", 2]], [["left", 3]], null, null] as never[];
	for (let tap = 0; tap < 3; tap += 1) tapTo(arrows => void told.push(arrows), () => aims.shift()!)();
	expect(told).toEqual([[["left", 2]], null, null]);
});

describe("in a shell", () => {
	test("a tap before the cursor goes left by characters, over the rows the terminal wrapped", () => {
		expect(tapped(SHELL, [drawn(["$ echo hello|"])], { row: 0, col: 7 })).toEqual([["left", 5]]);
		expect(tapped(SHELL, [drawn(["$ echo 日本 hi|"])], { row: 0, col: 7 })).toEqual([["left", 5]]);
		expect(tapped(SHELL, [drawn(["$ echo 日本 hi|"])], { row: 0, col: 8 })).toEqual([["left", 5]]);
		const two = drawn([`$ echo ${"a".repeat(COLS - 7)}`, "bbbb|"], [1]);
		expect(tapped(SHELL, [two], { row: 0, col: 20 })).toEqual([["left", 14]]);
	});

	test("a tap behind the cursor goes right as far as the cursor was seen to be, never into a suggestion", () => {
		const back = [drawn(["$ echo hello|"]), drawn(["$ ec|ho hello"])];
		expect(tapped(SHELL, back, { row: 0, col: 9 })).toEqual([["right", 5]]);
		expect(tapped(SHELL, back, { row: 0, col: 29 })).toEqual([["right", 8]]);
		expect(tapped(SHELL, [drawn(["$ ec|{ho hello}"])], { row: 0, col: 9 })).toBeNull();
		expect(tapped(SHELL, [...back, drawn(["$ echo hello|{ world}"])], { row: 0, col: 18 })).toBeNull();
		// Text that was there before the phone looked may be a suggestion too.
		expect(tapped(SHELL, [drawn(["$ ec|ho hello"])], { row: 0, col: 9 })).toBeNull();
	});

	test("an erased letter that comes back as a suggestion is not typed text any more", () => {
		expect(tapped(SHELL, [drawn(["$ echo|"]), drawn(["$ ech|{o}"])], { row: 0, col: 9 })).toBeNull();
	});

	test("what stands behind the cursor stays known as letters are typed or erased before it", () => {
		const middle = [drawn(["$ echo hello|"]), drawn(["$ echo| hello"])];
		expect(tapped(SHELL, [...middle, drawn(["$ echoes| hello"])], { row: 0, col: 20 })).toEqual([["right", 6]]);
		expect(tapped(SHELL, [...middle, drawn(["$ ec| hello"])], { row: 0, col: 20 })).toEqual([["right", 6]]);
		expect(tapped(SHELL, [...middle, drawn(["$ echo|ello"])], { row: 0, col: 20 })).toBeNull();
	});

	test("nothing is sent while something shows below the line: an arrow there picks another completion", () => {
		const menu = drawn(["$ ls alpha/|", "alpha/  alpine/  altar/"]);
		expect(tapped(SHELL, [menu], { row: 0, col: 9 })).toBe("not in text");
		expect(tapped(SHELL, [drawn(["$ ls alpha/|", ""])], { row: 0, col: 9 })).toEqual([["left", 2]]);
	});

	test("nothing is sent over blanks that may be one tab, or an empty cell where a wide character did not fit", () => {
		const tab = drawn(["$ echo a       b end|"]);
		expect(tapped(SHELL, [tab], { row: 0, col: 4 })).toBeNull();
		expect(tapped(SHELL, [tab], { row: 0, col: 17 })).toEqual([["left", 3]]);
		expect(tapped(SHELL, [tab, drawn(["$ e|cho a       b end"])], { row: 0, col: 17 })).toBeNull();
		const wide = drawn([`$ ${"a".repeat(COLS - 3)}`, "日本|"], [1]);
		expect(tapped(SHELL, [wide], { row: 0, col: 20 })).toBeNull();
		expect(tapped(SHELL, [wide], { row: 1, col: 2 })).toEqual([["left", 1]]);
	});

	test("nothing is sent for a tap on another line or on the cursor, or where no line editor reads", () => {
		const screen = drawn(["done", "$ echo|", ""]);
		expect(tapped(SHELL, [screen], { row: 0, col: 1 })).toBeNull();
		expect(tapped(SHELL, [screen], { row: 2, col: 1 })).toBeNull();
		expect(tapped(SHELL, [screen], { row: 1, col: 6 })).toBeNull();
		for (const other of [{ bracketed: false }, { alternate: true }, { cursorShown: false }, { agent: true }]) {
			expect(tapped({ ...SHELL, ...other }, [screen], { row: 1, col: 3 })).toBe("not in text");
		}
	});
});

describe("in the prompt of Claude Code or Codex", () => {
	const prompt = (...rows: string[]) => drawn(["talk", RULE, ...rows, RULE, "  status"]);

	test("a tap on the cursor's row goes along it, and never before the text or past the row's end", () => {
		const typed = prompt("❯ hello world|");
		expect(tapped(AGENT, [typed], { row: 2, col: 4 })).toEqual([["left", 9]]);
		expect(tapped(AGENT, [typed], { row: 2, col: 0 })).toEqual([["left", 11]]);
		expect(tapped(AGENT, [typed], { row: 2, col: 28 })).toBeNull();
		expect(tapped(AGENT, [typed, prompt("❯ |hello world")], { row: 2, col: 28 })).toEqual([["right", 11]]);
		// Left on an empty prompt opens another screen of the agent.
		expect(tapped(AGENT, [prompt("› |{Ask anything}")], { row: 2, col: 0 })).toBeNull();
		expect(tapped(AGENT, [prompt("› |{Ask anything}")], { row: 2, col: 9 })).toBeNull();
	});

	test("a tap on another row goes to the first column, over the rows, and along", () => {
		const typed = prompt("› a rather long first line", "  x", "", "  wide 👍 日本 end|");
		expect(tapped(AGENT, [typed], { row: 2, col: 9 })).toEqual([["left", 13], ["up", 3], ["right", 7]]);
		expect(tapped(AGENT, [typed], { row: 3, col: 20 })).toEqual([["left", 13], ["up", 2], ["right", 1]]);
		expect(tapped(AGENT, [typed], { row: 4, col: 20 })).toEqual([["left", 13], ["up", 1]]);
	});

	test("from the first column one key there and back makes the program forget an older column", () => {
		const end = prompt("❯ one", "  two|");
		expect(tapped(AGENT, [prompt("❯ one", "  |two")], { row: 2, col: 4 })).toEqual([["left", 1], ["right", 1], ["up", 1], ["right", 2]]);
		expect(tapped(AGENT, [end, prompt("❯ |one", "  two")], { row: 3, col: 4 })).toEqual([["right", 1], ["left", 1], ["down", 1], ["right", 2]]);
	});

	test("rows that wrapped anew are the same text", () => {
		const wide = prompt("❯ one two three|");
		const narrow = prompt("❯ one |two", "  three");
		expect(tapped(AGENT, [wide, narrow], { row: 3, col: 7 })).toEqual([["left", 4], ["down", 1], ["right", 5]]);
	});

	test("no key goes up or down while the word at the cursor may have a list open", () => {
		const typed = prompt("❯ read this", "  then /com|");
		expect(tapped(AGENT, [typed], { row: 2, col: 4 })).toBeNull();
		expect(tapped(AGENT, [prompt("❯ read this", "  then @com|")], { row: 2, col: 4 })).toBeNull();
		expect(tapped(AGENT, [prompt("❯ read this", "  then @com|")], { row: 3, col: 4 })).toEqual([["left", 7]]);
		expect(tapped(AGENT, [prompt("❯ read this", "  then src/com|")], { row: 2, col: 2 })).toEqual([["left", 12], ["up", 1]]);
	});

	test("nothing is sent across a command or a skill, which may be one piece", () => {
		const command = prompt("› /review look here|");
		expect(tapped(AGENT, [command], { row: 2, col: 4 })).toBeNull();
		expect(tapped(AGENT, [command], { row: 2, col: 2 })).toBeNull();
		expect(tapped(AGENT, [command], { row: 2, col: 10 })).toEqual([["left", 9]]);
		const two = prompt("› use $demo look", "  second|");
		expect(tapped(AGENT, [two], { row: 2, col: 14 })).toBeNull();
		expect(tapped(AGENT, [two], { row: 2, col: 5 })).toEqual([["left", 6], ["up", 1], ["right", 3]]);
		expect(tapped(AGENT, [prompt("› first", "  /review now|")], { row: 2, col: 4 })).toBeNull();
		expect(tapped(AGENT, [prompt("› see src/phone now|")], { row: 2, col: 4 })).toEqual([["left", 15]]);
	});

	test("nothing is sent in a prompt with a picture or a pasted text, which one key steps over", () => {
		for (const chip of ["[Image #1]", "[Pasted text #1 +29 lines]", "[Pasted Content 1579 chars]"]) {
			expect(tapped(AGENT, [prompt("❯ fix this", `  ${chip}|`)], { row: 2, col: 4 })).toBeNull();
			expect(tapped(AGENT, [prompt(`❯ ${chip}|`)], { row: 2, col: 4 })).toBeNull();
		}
		// Wrapped by the agent.
		expect(tapped(AGENT, [prompt("❯ please look at this [Pasted", "  text #1 +29 lines] ok|")], { row: 3, col: 23 })).toBeNull();
		expect(tapped(AGENT, [prompt("❯ see [1] ok|")], { row: 2, col: 4 })).toEqual([["left", 8]]);
	});

	test("a menu, a prompt cut off at its top, and a tap outside send nothing", () => {
		expect(tapped(AGENT, [drawn([RULE, "  Use this key?", "    Yes", "❯ |No", "", "  enter to confirm"])], { row: 3, col: 5 })).toBe("not in text");
		expect(tapped(AGENT, [drawn(["  two", "  three|", RULE])], { row: 0, col: 3 })).toBe("not in text");
		expect(tapped(AGENT, [prompt("❯ hello|")], { row: 0, col: 2 })).toBeNull();
		expect(tapped({ ...AGENT, bracketed: false }, [prompt("❯ hello|")], { row: 2, col: 3 })).toBe("not in text");
	});
});

describe("the text shown while what is typed is out of view (issue 1491)", () => {
	test("is the prompt's rows up to the cursor, without the rule above that fills its row", () => {
		expect(typedText(drawn(["talk", RULE, "❯ hel|lo", RULE], [2]))).toBe("❯ hel");
		expect(typedText(drawn([RULE, "❯ a first row  ", "  and the se|cond", RULE]))).toBe("❯ a first row and the se");
		expect(typedText(drawn([RULE, "› |{Ask anything}", RULE]))).toBe("› ");
	});

	test("is elsewhere the line up to the cursor, over the rows the terminal wrapped, wide characters once", () => {
		const long = `$ echo ${"a".repeat(COLS - 7)}`;
		expect(typedText(drawn(["before", long, "bb|b"], [2]))).toBe(`${long}bb`);
		expect(typedText(drawn(["$ echo 日本 hi|"]))).toBe("$ echo 日本 hi");
		expect(typedText(drawn(["$ ls", "|"]))).toBe("");
	});
});
