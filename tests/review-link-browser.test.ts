import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { buildReviewLink } from "../src/shared/review-link";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Review links (issue 676) in a real browser, over the mock engine: Copy
 * link on the Review tab, and "Open review link…" from the command palette,
 * which shows where a pasted link leads before anything runs, opens it on
 * the worktree's Review tab at its round, offers New worktree filled in when
 * no worktree is on the branch, and says why a link is not one. Skipped
 * where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REVIEWED = "/work/timber-worktrees/feat-github-issue-lookup";
const DIALOG = `document.querySelector("dialog.review-link-dialog[open]")`;
const runs = `${ENGINE}.reviewRuns()`;
/** The sample timber repository's remote, written the https way: the mock lists it the ssh way. */
const linkTo = (branch: string, round: number) => buildReviewLink({ remote: "https://github.com/coding-m8s/timber", branch, round });
const button = (label: string) => `[...${DIALOG}.querySelectorAll("button")].find(button => button.textContent === ${JSON.stringify(label)})`;

describe.skipIf(browserPath === null || process.platform === "win32")("review links", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	async function mark(expression: string, name: string) {
		await page.evaluate(`(${expression}).setAttribute("data-test", ${JSON.stringify(name)})`);
		return `[data-test="${name}"]`;
	}

	/** Open "Open review link…" from the palette, by typing its name, and paste a link into its field. */
	async function openWith(text: string) {
		await page.press("P", "ctrlShift");
		await page.until(`document.activeElement?.classList.contains("palette-input") === true`, "the palette opened");
		await page.type("Open review link");
		await page.press("Enter");
		await page.until(`${DIALOG} != null && document.activeElement === ${DIALOG}.querySelector("input")`, "the dialog opened with the keyboard in its field");
		await page.type(text);
	}

	beforeEach(async () => {
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
	}, 30_000);

	test("Copy link copies the link to the round shown and says so with the link", async () => {
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === ${JSON.stringify(REVIEWED)}).id)`);
		await page.until(`document.querySelector("#tab-review") != null`, "the Review tab showed");
		await page.click("#tab-review");
		await page.until(`document.querySelector(".report-footer") != null`, "the review showed");
		await page.click(await mark(`[...document.querySelectorAll(".report-footer button")].find(button => button.textContent === "Copy link")`, "copy-link"));
		const link = "timber://review?remote=git%40github.com%3Acoding-m8s%2Ftimber.git&branch=feat%2Fgithub-issue-lookup&round=2";
		await page.until(`[...document.querySelectorAll(".toast-text")].some(toast => toast.textContent === ${JSON.stringify(`Copied the review link: ${link}`)})`, "the copy was confirmed with the link");
		expect(await page.evaluate<string | null>(`${ENGINE}.readClipboard()`)).toBe(link);
	}, 30_000);

	test("Open review link… shows where a link leads, then opens it on the Review tab at its round", async () => {
		const before = await page.evaluate<number>(`${runs}.length`);
		await openWith(linkTo("feat/github-issue-lookup", 1));
		await page.until(`${button("Open")} != null`, "where it leads showed");
		expect(await page.evaluate<string>(`${DIALOG}.querySelector(".review-link-place").textContent`)).toContain(`Shows round 1 of the review of feat/github-issue-lookup in timber, at ${REVIEWED}, and syncs it.`);
		expect(await page.evaluate<string>(`${button("Open")}.title`)).toBe(`Runs timber __app-review sync -- ${REVIEWED}`);
		// Nothing ran before Open.
		expect(await page.evaluate<number>(`${runs}.length`)).toBe(before);
		await page.click(await mark(button("Open"), "open"));
		await page.until(`${DIALOG} == null && document.querySelector("#tab-review")?.getAttribute("aria-selected") === "true"`, "the Review tab showed");
		await page.until(`document.querySelector(".report-round-select")?.value === "1" && document.querySelector(".report-older") != null`, "round 1 showed");
		expect(await page.evaluate(`${runs}.slice(${before}).some(run => run.action === "sync" && run.worktree === ${JSON.stringify(REVIEWED)})`)).toBe(true);
	}, 30_000);

	test("no worktree on the branch offers New worktree, filled in with the branch and its command", async () => {
		await openWith(linkTo("feat/not-here", 1));
		await page.until(`${button("New worktree…")} != null`, "New worktree was offered");
		expect(await page.evaluate<string>(`${DIALOG}.textContent`)).toContain("timber has no worktree on feat/not-here.");
		await page.click(await mark(button("New worktree…"), "new-worktree"));
		await page.until(`[...document.querySelectorAll("dialog[open] input")].some(input => input.value === "feat/not-here")`, "the branch was filled in");
		expect(await page.evaluate<string>(`document.querySelector("dialog[open]").textContent`)).toContain("timber open");
	}, 30_000);

	test("a link to no listed repository, and a text that is not a link, each say why", async () => {
		await openWith(buildReviewLink({ remote: "https://github.com/acme/unknown.git", branch: "main", round: 1 }));
		await page.until(`${DIALOG}.querySelector(".review-link-problem")?.textContent.startsWith("No repository in the list has the remote https://github.com/acme/unknown.git.") === true`, "the remote was named");
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.until(`${DIALOG} == null`, "the dialog closed");
		await openWith("timber://review?remote=x&branch=main&round=1&run=1");
		await page.until(`${DIALOG}.querySelector(".review-link-problem")?.textContent === 'This review link has "run", which review links never have.'`, "the link was refused");
		expect(await page.evaluate(`${button("Open")} == null`)).toBe(true);
	}, 30_000);
});
