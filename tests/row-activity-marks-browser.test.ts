import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The subagents, review, and editing marks on a worktree's row (issue 559),
 * in a real browser over the mock engine: an agent that reports subagents
 * and whose worktree gains changed files shows each mark beside its own,
 * drawn and in view, in its state's color; a reviewer that needs the person
 * turns the marks to Needs you; and the marks go when the turn ends. Skipped
 * where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REPOSITORY = "/work/timber";
const WORKTREE = "/work/timber-worktrees/feat-github-issue-lookup";
const ITEM = `[...document.querySelectorAll(".row-item")].find(item => item.querySelector(".row-name")?.textContent === "feat/github-issue-lookup")`;
const b64 = (text: string) => Buffer.from(text).toString("base64");

/** A mark on the row: where it is drawn, its color and border, its tooltip, and its text. */
const box = (selector: string) => `(() => {
	const mark = ${ITEM}?.querySelector(${JSON.stringify(selector)});
	if (!mark) return null;
	const { left, top, width, height } = mark.getBoundingClientRect();
	const style = getComputedStyle(mark);
	return { left, top, width, height, color: style.color, border: style.borderTopStyle, title: mark.getAttribute("title"), text: mark.textContent };
})()`;
interface Box { left: number; top: number; width: number; height: number; color: string; border: string; title: string; text: string }

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("an agent's activity marks on its row in a real browser", () => {
	let page: BrowserPage;
	let session: string;

	beforeAll(async () => {
		page = await openSidebarPage("browser-sample-page.tsx");
		// The theme gives the states their colors. The test page has none until a theme other than the default one is saved.
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "timber-light" } })`);
		await page.until(`getComputedStyle(document.documentElement).getPropertyValue("--ahead") !== ""`, "the theme showed");
		await page.until(ITEM, "the worktree's row showed");
		await page.evaluate(`${STORE}.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: ${JSON.stringify(WORKTREE)}, cols: 80, rows: 24, agent: "Codex" })`);
		await page.until(`${ITEM}?.querySelector(".row-agent")`, "the agent's mark showed");
		session = await page.evaluate<string>(`${STORE}.getState().terminals.find(found => found.path === ${JSON.stringify(WORKTREE)}).id`);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const report = (pairs: string) => page.evaluate(`${ENGINE}.agentStatus(${JSON.stringify(session)}, ${JSON.stringify(pairs)})`);

	test("subagents, a reviewer, and files changed this turn each show beside the agent's mark, in view and in order", async () => {
		await report("state=working");
		await report(`state=working:id=review:title=${b64("review")}:msg=${b64("Reading the diff")}`);
		await report(`state=working:id=tests:title=${b64("tests")}`);
		await page.until(`${ITEM}?.querySelector(".row-subagents") && ${ITEM}?.querySelector(".row-review")`, "the subagents and review marks showed");
		await page.evaluate(`(() => {
			const listed = ${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === ${JSON.stringify(WORKTREE)});
			const changes = listed.changes.kind === "known" ? listed.changes : { modified: [], untracked: [] };
			${ENGINE}.setChanges(${JSON.stringify(WORKTREE)}, { modified: [...changes.modified, "src/one.ts", "src/two.ts"], untracked: changes.untracked });
			${ENGINE}.announceChange(${JSON.stringify(REPOSITORY)});
		})()`);
		await page.until(`${ITEM}?.querySelector(".row-editing")`, "the editing mark showed");
		const agent = (await page.evaluate<Box | null>(box(".row-agent")))!;
		const subagents = (await page.evaluate<Box | null>(box(".row-subagents")))!;
		const review = (await page.evaluate<Box | null>(box(".row-review")))!;
		const editing = (await page.evaluate<Box | null>(box(".row-editing")))!;
		const counts = (await page.evaluate<Box | null>(box(".count.modified")))!;
		for (const mark of [subagents, review, editing]) {
			expect(mark.width).toBeGreaterThan(0);
			expect(mark.height).toBeGreaterThan(0);
		}
		expect(subagents.text).toBe("2");
		expect(subagents.title).toBe("Codex: 2 subagents running.\nreview: working\ntests: working");
		expect(review.text).toBe("review");
		expect(review.border).toBe("solid");
		expect(editing.text).toBe("2");
		expect(editing.title.startsWith("Editing: 2 files changed this turn.")).toBe(true);
		// Working marks take the agent's Working color; the editing mark takes the color of changed files.
		expect(subagents.color).toBe(agent.color);
		expect(review.color).toBe(agent.color);
		expect(editing.color).toBe(counts.color);
		// In the order drawn: the agent, its subagents, its review, then the files, before the changed-file counts.
		const order = [agent, subagents, review, editing, counts];
		// On one line, each mark to the right of the one before.
		for (const mark of order) expect(Math.abs(mark.top + mark.height / 2 - (agent.top + agent.height / 2))).toBeLessThan(4);
		for (const [index, mark] of order.slice(1).entries()) expect(mark.left).toBeGreaterThanOrEqual(order[index]!.left + order[index]!.width);
	}, 60_000);

	test("a reviewer that needs you turns the subagents and review marks to Needs you", async () => {
		const working = (await page.evaluate<Box | null>(box(".row-subagents")))!;
		await report(`state=blocked:kind=permission:id=review:title=${b64("review")}:msg=${b64("approve Bash: bun run test")}`);
		await page.until(`${ITEM}?.querySelector(".row-subagents.status-needs-you .status-glyph.status-needs-you") && ${ITEM}?.querySelector(".row-review.status-needs-you")`, "the marks turned to Needs you");
		const waiting = (await page.evaluate<Box | null>(box(".row-subagents")))!;
		const review = (await page.evaluate<Box | null>(box(".row-review")))!;
		expect(waiting.color).not.toBe(working.color);
		expect(review.color).toBe(waiting.color);
		expect(review.title).toBe("Codex: the review needs you.\nreview: needs you: approval, approve Bash: bun run test");
	}, 60_000);

	test("the marks go when the turn ends and no subagent runs", async () => {
		await report("state=clear");
		await report("state=done");
		await page.until(`!${ITEM}?.querySelector(".row-subagents, .row-review, .row-editing")`, "the marks went");
		expect(await page.evaluate<boolean>(`${ITEM}?.querySelector(".row-agent.status-done") !== null`)).toBe(true);
	}, 60_000);
});
