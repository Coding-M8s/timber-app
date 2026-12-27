import { describe, expect, test } from "bun:test";
import { browserPath } from "./support/browser";
import { sizesBesideRedraws } from "./support/phone";
import { repository, terminals, type StandIn, standIns, bridge, phone, stopBridge, closePhone, startBridge, pairToWorkspace, onScreen, showing, showKeyboard, setUpPhoneTerminal } from "./support/phone-terminal";

/*
 * Issue 1220: the desktop keeps its size whatever is done on the phone, and the phone wraps the lines for itself.
 * What it runs on: ./support/phone-terminal.ts.
 */

setUpPhoneTerminal();

const OWN = { cols: 100, rows: 30 };
/** 95 characters: one row on the desktop, several on a phone held upright. */
const LINE = Array.from({ length: 12 }, (_, at) => `word${String(at).padStart(2, "0")}x`).join(" ");
const RULE = "\u2500".repeat(OWN.cols);

/** An agent's session of its own, at the desktop's size. */
async function openOwn(): Promise<{ id: string; standIn: StandIn }> {
	const opened = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, ...OWN, agent: "Prober" });
	if (opened.outcome !== "opened") throw new Error(`The agent did not open: ${opened.outcome}`);
	return { id: opened.session.id, standIn: standIns.at(-1)! };
}

async function openOnPhone(link: string, id: string, stored: Record<string, string> = {}): Promise<void> {
	await pairToWorkspace(link);
	await phone!.evaluate(`Object.entries(${JSON.stringify(stored)}).forEach(([key, value]) => localStorage.setItem(key, value))`);
	await openSession(id);
}

async function openSession(id: string): Promise<void> {
	const row = `button[data-path="${repository.worktrees[1]!.path}"]`;
	await phone!.until(`document.querySelector(${JSON.stringify(row)})`, "the worktrees showed");
	await phone!.tap(row);
	await onScreen("worktree");
	await phone!.until(`document.querySelector("[data-session='${id}']")`, "the sessions showed");
	await phone!.tap(`[data-session="${id}"]`);
	await onScreen("terminal");
	await phone!.until(`document.querySelector(".stop") && !document.querySelector(".stop").disabled`, "the session was followed");
}

const rows = `[...document.querySelectorAll(".xterm-rows > div")].map(row => row.textContent.replaceAll("\u00a0", " "))`;
const inOneRow = (text: string) => phone!.evaluate<boolean>(`${rows}.some(row => row.includes(${JSON.stringify(text)}))`);
const untilInOneRow = (text: string, wanted: boolean) => phone!.until(`${rows}.some(row => row.includes(${JSON.stringify(text)})) === ${wanted}`, wanted ? "the line showed on one row" : "the line was wrapped");

/** The first character of `word` on the screen, a little to its left side, in the page's pixels. */
async function charAt(word: string): Promise<{ x: number; y: number }> {
	await showing(word);
	const point = await phone!.evaluate<{ x: number; y: number } | null>(`(() => {
		const row = [...document.querySelectorAll(".xterm-rows > div")].find(row => row.textContent.includes(${JSON.stringify(word)}));
		let index = row.textContent.indexOf(${JSON.stringify(word)});
		const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (index < node.textContent.length) {
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const box = range.getBoundingClientRect();
				return { x: box.left + box.width / 4, y: box.top + box.height / 2 };
			}
			index -= node.textContent.length;
		}
		return null;
	})()`);
	if (point === null) throw new Error(`${word} is not on the screen`);
	return point;
}

/** The desktop's size is as it was: no column changed, and rows only for the redraw as a phone opens, given back since. */
async function unchanged(id: string, standIn: StandIn): Promise<void> {
	for (let round = 0; round < 400 && (standIn.sizes.at(-1)?.rows ?? OWN.rows) !== OWN.rows; round += 1) await Bun.sleep(20);
	expect(sizesBesideRedraws(standIn.sizes, OWN)).toEqual([]);
	expect(standIn.sizes.at(-1) ?? OWN).toEqual(OWN);
	expect(terminals.size(id)).toEqual(OWN);
}

/** Tap a cell of the screen on the page, a little to its left side. */
async function tapCell(col: number, row: number): Promise<void> {
	const at = await phone!.evaluate<{ x: number; y: number }>(`(() => {
		const box = document.querySelector(".xterm-screen").getBoundingClientRect();
		const height = document.querySelector(".xterm-rows > div").getBoundingClientRect().height;
		return { x: box.left + (${col} + 0.2) * box.width / ${OWN.cols}, y: box.top + (${row} + 0.5) * height };
	})()`);
	await phone!.finger.down(at);
	await phone!.finger.up();
}

const SWITCHED_ON = { "timber-phone-terminal-tap-cursor": "on" };
const hasKeyboard = () => phone!.until(`document.activeElement?.id === "terminal-typing"`, "the field had the keyboard");
const typed = async (standIn: StandIn) => {
	for (let round = 0; round < 200 && standIn.typed.length === 0; round += 1) await Bun.sleep(10);
	return standIn.typed;
};
const SHELL_PROMPT = "\x1b[2J\x1b[Hready\r\n\x1b[?2004h$ echo hello";

describe.skipIf(browserPath === null)("the desktop's size, with a phone on the session", () => {
	test("stays as it is through opening, typing on both, turning, the keyboard, a reconnect, and leaving, while the phone wraps", async () => {
		const { id, standIn } = await openOwn();
		standIn.print(`${LINE}\r\n`);
		const first = startBridge();
		await openOnPhone(first.link, id);
		await showing("word11x");
		// Wrapped: no row holds the whole line, and nothing is off to the side.
		await untilInOneRow(LINE, false);
		expect(await phone!.evaluate(`(() => { const pane = document.querySelector(".terminal-pane"); return pane.scrollWidth <= pane.clientWidth + 1; })()`)).toBe(true);
		await unchanged(id, standIn);

		// Both type, one after the other, with no step to take over.
		terminals.write(id, "desk-1");
		await showKeyboard();
		await phone!.type("phone");
		for (let round = 0; round < 200 && standIn.typed.length < 2; round += 1) await Bun.sleep(10);
		terminals.write(id, "desk-2");
		expect(standIn.typed).toEqual(["desk-1", "phone", "desk-2"]);
		await unchanged(id, standIn);

		await phone!.keyboard(300);
		await phone!.keyboard(0);
		await unchanged(id, standIn);

		await phone!.turn("sideways");
		await untilInOneRow(LINE, true);
		await unchanged(id, standIn);
		await phone!.turn("upright");
		await untilInOneRow(LINE, false);
		await unchanged(id, standIn);

		stopBridge();
		await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the screen said it lost the desktop");
		standIn.print("printed-while-away\r\n");
		startBridge({ port: first.port, pairing: first.pairing });
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await showing("printed-while-away");
		await unchanged(id, standIn);

		await phone!.tap(`button[aria-label^="Back to"]`);
		await onScreen("worktree");
		await phone!.tap(`[data-session="${id}"]`);
		await onScreen("terminal");
		await showing("printed-while-away");
		await unchanged(id, standIn);
		// Nothing that could ask for a size crossed the wire.
		expect(await phone!.evaluate<string[]>(`window.sentFrames.filter(frame => frame.includes("resizeTerminal") || frame.includes("widenTerminal"))`)).toEqual([]);
		expect(bridge).not.toBeNull();
		await terminals.close(id);
	});

	test("selecting copies a wrapped line as one, and a marked link on a wrapped line opens", async () => {
		const { id, standIn } = await openOwn();
		standIn.print(`${LINE} \x1b]8;;https://example.com/x\x1b\\https://example.com/x\x1b]8;;\x1b\\\r\n`);
		await openOnPhone(startBridge().link, id);
		await showing("word11x");
		await untilInOneRow(LINE, false);
		await phone!.evaluate(`window.copied = [], window.opened = [], window.open = url => void window.opened.push(url), Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async text => { window.copied.push(text); } } })`);

		const link = await charAt("example.com");
		await phone!.finger.down(link);
		await phone!.finger.up();
		await phone!.until(`window.opened.length === 1`, "the address opened");
		expect(await phone!.evaluate<string[]>(`window.opened`)).toEqual(["https://example.com/x"]);

		// From the first row to a word that stands on a later one.
		await phone!.finger.down(await charAt("word00x"));
		await phone!.until(`document.querySelectorAll(".select-handle:not([hidden])").length === 2`, "the two handles showed");
		await phone!.finger.move(await charAt("word09x"));
		await phone!.finger.up();
		await phone!.tap(`.selection-bar [data-action="copy"]`);
		await phone!.until(`window.copied.length === 1`, "the text was copied");
		// Up to the character under the finger, with no break where the phone wrapped.
		expect(await phone!.evaluate<string[]>(`window.copied`)).toEqual([LINE.slice(0, LINE.indexOf("word09x") + 1)]);
		await unchanged(id, standIn);
		await terminals.close(id);
	});

	test("a tap on a wrapped line of the prompt moves the program's cursor there, counted in the program's own text", async () => {
		const { id, standIn } = await openOwn();
		// A prompt between two rules, as Claude Code draws it, with the cursor after what was typed.
		standIn.print(`\x1b[?2004h\x1b[2J\x1b[H${RULE}\r\n\u276f ${LINE}\r\n${RULE}\x1b[2;${3 + LINE.length}H`);
		await openOnPhone(startBridge().link, id, { "timber-phone-terminal-tap-cursor": "on" });
		await showing("word11x");
		await untilInOneRow(LINE, false);
		expect(await inOneRow("word00x")).toBe(true);
		const before = standIn.typed.length;
		const target = await charAt("word10x");
		await phone!.finger.down(target);
		await phone!.finger.up();
		for (let round = 0; round < 200 && standIn.typed.length === before; round += 1) await Bun.sleep(10);
		expect(standIn.typed.slice(before).join("")).toBe("\x1b[D".repeat(LINE.length - LINE.indexOf("word10x")));
		await unchanged(id, standIn);
		await terminals.close(id);
	});

	test("a tap in a shell's line goes left to it and opens the keyboard, and the ring is around the cursor (issue 1161)", async () => {
		const opened = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, ...OWN });
		if (opened.outcome !== "opened") throw new Error(`The shell did not open: ${opened.outcome}`);
		const standIn = standIns.at(-1)!;
		standIn.print(SHELL_PROMPT);
		await openOnPhone(startBridge().link, opened.session.id, SWITCHED_ON);
		await showing("echo hello");
		await phone!.until(`document.querySelector(".cursor-ring")?.hidden === false`, "the ring showed");
		const off = await phone!.evaluate<number[]>(`(() => {
			const [ring, box] = [".cursor-ring", ".xterm-screen"].map(each => document.querySelector(each).getBoundingClientRect());
			const [width, height] = [box.width / ${OWN.cols}, document.querySelector(".xterm-rows > div").getBoundingClientRect().height];
			return [ring.left - box.left - 12 * width, ring.top - box.top - height, ring.width - width, ring.height - height].map(Math.abs);
		})()`);
		expect(Math.max(...off)).toBeLessThan(1);
		await tapCell(7, 1);
		expect(await typed(standIn)).toEqual(["\x1b[D".repeat(5)]);
		await hasKeyboard();
		await terminals.close(opened.session.id);
	});

	test("with the switch off, or where a command runs, the same tap only opens the keyboard (issue 1161)", async () => {
		for (const [stored, printed] of [[{ "timber-phone-terminal-tap-cursor": "off" }, SHELL_PROMPT], [SWITCHED_ON, `${SHELL_PROMPT}\x1b[?2004l`]] as const) {
			const opened = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, ...OWN });
			if (opened.outcome !== "opened") throw new Error(`The shell did not open: ${opened.outcome}`);
			const standIn = standIns.at(-1)!;
			standIn.print(printed);
			await openOnPhone(startBridge().link, opened.session.id, stored);
			await showing("echo hello");
			await tapCell(7, 1);
			await hasKeyboard();
			// A key typed after it is the first thing the program hears.
			await phone!.tap("[data-key=space]");
			expect(await typed(standIn)).toEqual([" "]);
			await terminals.close(opened.session.id);
			await closePhone();
			stopBridge();
		}
	});
});
