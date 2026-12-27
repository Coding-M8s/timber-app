import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * A sleeping chip on the desktop (issue 1221), in a real browser: what it would
 * run shows, one click starts it, a drag does not, and one that cannot start
 * offers a fresh session. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const WORKTREE = `${STORE}.getState().repositories[0].worktrees[1]`;
const CHIP = (name: string) => `[...document.querySelectorAll(".session-chip.sleeping")].find(chip => chip.querySelector(".session-name").textContent === ${JSON.stringify(name)})`;
const SESSIONS = `${STORE}.getState().terminals.filter(session => session.worktree === ${WORKTREE}.id).map(session => session.name)`;
const PANE = `document.querySelector(".sleeping-pane")`;

describe.skipIf(browserPath === null || process.platform === "win32")("a sleeping chip", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("sleeping-chips-page.tsx");
		await page.resize(1100, 640);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`${STORE}?.getState().savedChips.length === 5`, "the sleeping chips showed");
		await page.evaluate(`${STORE}.select(${WORKTREE}.id)`);
		await page.until(`${CHIP("Claude Code")} !== undefined`, "the worktree's chips showed");
	}, 30_000);

	const centerOf = (element: string) => page.evaluate<{ x: number; y: number }>(`(() => { const box = ${element}.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`);

	test("shows the command it would run, and one click on the shown chip starts it, though its worktree is snoozed", async () => {
		await page.until(`${PANE}?.querySelector(".sleeping-command")?.textContent.includes("--resume 0b6f1c1e")`, "the command showed in the pane");
		expect(await page.evaluate<string>(`${CHIP("Claude Code")}.querySelector(".session-chip-tab").title`)).toContain("Runs: ");
		expect(await page.evaluate<string[]>(SESSIONS)).toEqual([]);
		await page.clickAt(await centerOf(`${CHIP("Claude Code")}.querySelector(".session-name")`));
		await page.until(`${SESSIONS}.length === 1`, "the agent started");
		expect(await page.evaluate<string[]>(SESSIONS)).toEqual(["Claude Code"]);
		// The others sleep on.
		expect(await page.evaluate<number>(`document.querySelectorAll(".session-chip.sleeping").length`)).toBe(3);
	}, 30_000);

	test("a drag of a chip starts nothing", async () => {
		const from = await centerOf(`${CHIP("dev")}.querySelector(".session-name")`);
		await page.dragTo(from, await centerOf(PANE));
		await Bun.sleep(100);
		expect(await page.evaluate<string[]>(SESSIONS)).toEqual([]);
	}, 30_000);

	test("one that cannot start says why, and Start fresh opens the default agent beside it", async () => {
		await page.clickAt(await centerOf(`${CHIP("Gone")}.querySelector(".session-name")`));
		await page.until(`${PANE}?.textContent.includes('No agent called "Gone"')`, "why it cannot start showed");
		const fresh = `[...${PANE}.querySelectorAll("button")].find(button => button.textContent === "Start fresh")`;
		await page.until(`${fresh} !== undefined && !${fresh}.disabled`, "Start fresh showed");
		await page.clickAt(await centerOf(fresh));
		await page.until(`${SESSIONS}.length === 1`, "a fresh session started");
		expect(await page.evaluate<number>(`document.querySelectorAll(".session-chip.sleeping").length`)).toBe(4);
	}, 30_000);

	test("one whose conversation is gone is never said to come back in it", async () => {
		await page.clickAt(await centerOf(`${CHIP("dev")}.querySelector(".session-name")`));
		await page.until(`${SESSIONS}.length === 1`, "the shell started");
		await page.until(`${CHIP("Codex")}.querySelector(".session-chip-tab").title.includes("was not found")`, "the tooltip said so");
		const title = await page.evaluate<string>(`${CHIP("Codex")}.querySelector(".session-chip-tab").title`);
		expect(title).toContain("in a new conversation");
		expect(title).not.toContain("back in its conversation");
	}, 30_000);

	test("a click on the sidebar mark of an agent put to sleep wakes it", async () => {
		const third = `${STORE}.getState().repositories[0].worktrees[2]`;
		const pick = `document.querySelector('.sidebar [data-worktree-path="' + ${third}.path + '"] .row-agent-pick')`;
		await page.until(`${pick} !== null`, "the sleeping agent's mark showed");
		// The row moves as its pull request is read, so the press is the element's own.
		await page.evaluate(`${pick}.click()`);
		await page.until(`${STORE}.getState().terminals.some(session => session.worktree === ${third}.id)`, "the agent woke");
	}, 30_000);

	test("one chosen while a terminal starts there starts after it, and takes the keyboard (issue 1400)", async () => {
		// The engine holds its answer to the plain start until the chip was clicked.
		await page.evaluate(`(() => {
			const engine = window.timberTestEngine;
			const open = engine.openTerminal.bind(engine);
			const held = new Promise(resolve => { window.answerStart = resolve; });
			engine.openTerminal = async request => { if (!request.restore) await held; return open(request); };
			void ${STORE}.openTerminal({ repository: ${STORE}.getState().repositories[0].path, worktree: ${WORKTREE}.path, cols: 80, rows: 24 });
		})()`);
		// Chosen with the keyboard on a sidebar button, which stays: a terminal takes it from there only when asked to.
		await page.evaluate(`(() => { const id = ${STORE}.getState().savedChips.find(chip => chip.saved.name === "dev").id; document.querySelector(".sidebar button").focus(); ${STORE}.showSession(id); void ${STORE}.startSavedChip(id); })()`);
		await page.until(`${STORE}.getState().waitingWakes.length === 1`, "the chip waited its turn");
		await page.evaluate(`window.answerStart()`);
		await page.until(`${SESSIONS}.length === 2`, "both started");
		await page.until(`document.activeElement?.classList.contains("xterm-helper-textarea") === true`, "a terminal has the keyboard");
		expect(await page.evaluate<string>(`document.querySelector('.session-chip-tab[aria-selected="true"] .session-name')?.textContent ?? ""`)).toBe("dev");
	}, 30_000);
});
