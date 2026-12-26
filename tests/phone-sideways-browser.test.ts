import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { otherReads } from "./support/phone";
import { appRule } from "./support/phone-app-rule";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";

/*
 * Issue 862: every screen of the phone page turned sideways (844 by 390, a notch's 47 pixels on each side and a home
 * bar's 21 below), in the demo on sample data and in headless Chrome. Nothing may sit under the notch or the home
 * bar, the page itself never scrolls, and turning keeps the screen, what was typed, and the place in a list. The
 * lent columns of a Terminal over the real bridge are in ./phone-terminal-size-browser.test.ts.
 */

setDefaultTimeout(90_000);

const projectRoot = resolve(import.meta.dirname, "..");
const timber = sampleRepositories[0]!;
const worktreeAt = (branch: string) => timber.worktrees.find(worktree => worktree.branch === branch)!;
const BRANCH = "feat/github-issue-lookup";
let root: string;
let pageFolder: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-sideways-")));
	pageFolder = join(root, "page");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
	mkdirSync(join(root, "store"));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
});

const handlers: PhoneHandlers = { listRepositories: async () => [], listTerminals: async () => [], ...otherReads };

function startBridge(): PhoneBridge {
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
	return bridge;
}

const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const tap = (selector: string) => phone!.tap(selector);

/** The page opened sideways, from `link` or on Welcome. */
async function open(link?: string, small = false): Promise<void> {
	const started = startBridge();
	phone = await openPhonePage(link === "offer" ? started.newOffer().link : `http://127.0.0.1:${started.port}/`);
	await phone.turn("sideways", small);
}

/** The demo, sideways, on Workspace. */
async function openDemo(small = false): Promise<void> {
	await open(undefined, small);
	await screen("welcome");
	await tap(".button-second");
	await screen("workspace");
	await phone!.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
}

async function openWorktree(tab: 1 | 2 | 3): Promise<void> {
	await tap(`button[data-path="${worktreeAt(BRANCH).path}"]`);
	await screen("worktree");
	await tap(`.tab:nth-child(${tab})`);
}

/**
 * What crosses the notch (x under 47 or over 797) or the home bar (y over 369), or on the small phone the screen's edges, as lines of text:
 * every piece of text and every control, clipped by what scrolls them out of sight. What sits inside a column that
 * scrolls up and down may start low, since it scrolls clear; what sits inside a row that scrolls sideways may run
 * past the right edge, but never starts under the notch.
 */
const PROBLEMS = `(() => {
	const problems = [];
	const notched = innerWidth === 844;
	const left = notched ? 47 : 0, right = innerWidth - left, bottom = innerHeight - (notched ? 21 : 0);
	const scrolls = (element, axis) => {
		for (let parent = element; parent; parent = parent.parentElement) {
			const style = getComputedStyle(parent);
			const value = axis === "y" ? style.overflowY : style.overflowX;
			const room = axis === "y" ? parent.scrollHeight > parent.clientHeight : parent.scrollWidth > parent.clientWidth;
			if ((value === "auto" || value === "scroll") && room) return parent;
		}
		return null;
	};
	const clipped = (element, box) => {
		for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
			const style = getComputedStyle(parent);
			if (style.overflowX === "visible" && style.overflowY === "visible") continue;
			const clip = parent.getBoundingClientRect();
			if (box.right <= clip.left || box.left >= clip.right || box.bottom <= clip.top || box.top >= clip.bottom) return true;
		}
		return false;
	};
	const check = (element, box, label) => {
		if (box.width === 0 || box.height === 0 || !element.checkVisibility() || clipped(element, box)) return;
		const sideScroller = scrolls(element, "x");
		const tall = scrolls(element, "y");
		const name = label + " in " + (element.closest("[data-screen],[data-sheet]")?.getAttribute("data-screen") ?? "?");
		if (box.left < left - 0.5) problems.push(name + " starts at x " + Math.round(box.left));
		if (!sideScroller && box.right > right + 0.5) problems.push(name + " ends at x " + Math.round(box.right));
		if (!tall && box.bottom > bottom + 0.5) problems.push(name + " ends at y " + Math.round(box.bottom));
	};
	const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		if (!node.textContent.trim() || !node.parentElement || ["SCRIPT", "STYLE"].includes(node.parentElement.tagName)) continue;
		const range = document.createRange();
		range.selectNodeContents(node);
		for (const box of range.getClientRects()) check(node.parentElement, box, JSON.stringify(node.textContent.trim().slice(0, 24)));
	}
	// A row's button, as wide as the screen, is a surface that runs to the edges: its words are checked above.
	for (const control of document.querySelectorAll("button, input, textarea, select, a[href]")) {
		const box = control.getBoundingClientRect();
		if (box.width < 400) check(control, box, control.tagName.toLowerCase() + (control.className ? "." + String(control.className).split(" ")[0] : ""));
	}
	const page = document.scrollingElement;
	if (page.scrollTop !== 0 || page.scrollLeft !== 0 || page.scrollHeight > innerHeight || page.scrollWidth > innerWidth) problems.push("the page scrolls: " + page.scrollWidth + " by " + page.scrollHeight);
	return problems;
})()`;

const fits = async (what: string) => expect([what, await phone!.evaluate<string[]>(PROBLEMS)]).toEqual([what, []]);

describe.skipIf(browserPath === null)("the phone page turned sideways", () => {
	test("the manifest sets no orientation, so it does not hold the home-screen app upright", () => {
		const manifest = JSON.parse(readFileSync(join(projectRoot, "src/phone/public/manifest.webmanifest"), "utf8")) as Record<string, unknown>;
		expect("orientation" in manifest).toBe(false);
	});

	test.each([["844 by 390", false], ["568 by 320", true]] as const)("at %s Welcome and Confirm show every button without scrolling, clear of the notch", async (_size, small) => {
		await open(undefined, small);
		await screen("welcome");
		await fits("welcome");
		for (const name of ["welcome", "confirm"]) {
			if (name === "confirm") {
				await phone!.open(startBridgeLink());
				await screen("confirm");
				await fits("confirm");
			}
			expect(await phone!.evaluate(`(() => {
				const screen = document.querySelector("[data-screen=${name}]");
				const buttons = [...screen.querySelectorAll("button")];
				return screen.scrollHeight <= screen.clientHeight && buttons.length > 0 && buttons.every(button => { const box = button.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; });
			})()`)).toBe(true);
		}
	});

	test.each([["844 by 390", false], ["568 by 320", true]] as const)("at %s Workspace, Settings, the four tabs of a worktree, a file, the Branch and Rebase sheets, Terminal, Diff, Commit, New worktree, and the issues with their sheets stay clear of the notch and the home bar", async (_size, small) => {
		await openDemo(small);
		await fits("workspace");
		await tap("[data-open=settings]");
		await screen("settings");
		await fits("settings");
		await tap("button[aria-label=Back]");
		await screen("workspace");
		await openWorktree(1);
		await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
		await fits("sessions");
		await tap(".tab:nth-child(2)");
		await phone!.until(`document.querySelector("[data-file-path]")`, "the changes showed");
		await phone!.until(`document.querySelector("[data-discard]")`, "the Discard buttons showed");
		await fits("changes");
		await tap("[data-discard]");
		await phone!.until(`document.querySelector("[data-sheet=discard]")`, "the Discard sheet opened");
		await fits("the Discard sheet");
		await tap("[data-sheet=discard] [data-action=cancel]");
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the Discard sheet closed");
		await tap(".tab:nth-child(3)");
		await phone!.until(`document.querySelector("[data-tree-path=src]")`, "the files showed");
		await tap("[data-tree-path=src]");
		await phone!.until(`document.querySelector("[data-tree-path='src/long.ts']")`, "the folder was read");
		await fits("files");
		await tap("[data-tree-path='src/long.ts']");
		await screen("file");
		await phone!.until(`document.querySelector("[data-file=text] .file-line")`, "the file drew");
		await fits("file");
		await tap("button[aria-label='Back to Files']");
		await screen("worktree");
		await tap("[data-tree-path='logo.png']");
		await phone!.until(`document.querySelector("[data-file=image] img")?.complete`, "the picture drew");
		await fits("picture");
		await tap("button[aria-label='Back to Files']");
		await screen("worktree");
		await tap(".tab:nth-child(1)");
		await phone!.until(`document.querySelector("[data-start-session]")`, "the plus showed");
		await fits("the sessions tab");
		await tap("[data-start-session]");
		await phone!.until(`document.querySelector("[data-sheet=start] [data-action-row=setup]")`, "the start sheet opened");
		await phone!.evaluate(`document.querySelector("[data-sheet=start] [data-action-row=setup]").scrollIntoView({ block: "end" })`);
		await fits("the start sheet");
		await tap("[data-sheet=start] [data-action=cancel]");
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the start sheet closed");

		await tap("[data-screen=worktree] .branch-button");
		await phone!.until(`document.querySelector("[data-sheet=branch]")`, "the Branch sheet opened");
		await fits("the branch sheet");
		await tap("[data-action-row=rebase]");
		await phone!.until(`document.querySelector("[data-sheet=rebase]")`, "the sheet opened");
		await fits("the rebase sheet");
		await tap("[data-action=cancel]");
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the sheet closed");
		await tap("[data-screen=worktree] .branch-button");
		await phone!.until(`document.querySelector("[data-sheet=branch]")`, "the Branch sheet opened again");
		await tap("[data-action-row=done]");
		await phone!.until(`document.querySelector("[data-action=remove]")`, "the Done sheet showed its preview");
		await fits("the Done sheet");
		await tap("[data-sheet=done] [data-action=cancel]");
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the Done sheet closed");

		await tap("button[aria-label='Back to Workspace']");
		await screen("workspace");
		await tap(`[data-new-worktree="${timber.path}"]`);
		await screen("new-worktree");
		await fits("new worktree");
		await tap("button[aria-label=Back]");
		await screen("workspace");
		await tap(`[data-issues="${timber.path}"]`);
		await screen("issues");
		await phone!.until(`document.querySelector("[data-issue]")`, "the issues showed");
		await fits("issues");
		await tap("[data-action=filters]");
		await phone!.until(`document.querySelector("[data-sheet=issue-filters]")`, "the Filters sheet opened");
		await fits("the Filters sheet");
		await tap("[data-action=done]");
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the Filters sheet closed");
		await tap("[data-issue]");
		await screen("issue");
		await phone!.until(`document.querySelector(".issue-comment, [aria-label=Description]")`, "the issue was read");
		await fits("an issue");
		await tap("[data-action=move]");
		await phone!.until(`document.querySelector("[data-sheet=issue-statuses]")`, "the Move to sheet opened");
		await fits("the Move to sheet");
		await tap("[data-action=cancel]");
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the Move to sheet closed");
		await tap("[data-screen=issue] button[aria-label=Back]");
		await phone!.until(`!document.querySelector("[data-screen=issue]")`, "the issue closed");
		await tap("[data-screen=issues] button[aria-label=Back]");
		await screen("workspace");
		await tap(`button[data-path="${worktreeAt(BRANCH).path}"]`);
		await screen("worktree");

		await tap(".tab:nth-child(2)");
		await phone!.until(`document.querySelector("[data-file-path]")`, "the changes showed");
		await tap("[data-action=open-commit]");
		await screen("commit");
		await fits("commit");
		await tap("button[aria-label^=Back]");
		await screen("worktree");

		await tap("[data-file-path]");
		await screen("diff");
		await phone!.until(`document.querySelector("[data-screen=diff] .diff-line")`, "the diff showed");
		await fits("diff");
		await tap("button[aria-label=\"Back to Changes\"]");
		await screen("worktree");

		await tap(".tab:nth-child(1)");
		await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
		await tap("[data-session]");
		await screen("terminal");
		await phone!.until(`document.querySelector(".xterm-rows")?.textContent?.trim()`, "the terminal drew");
		await fits("terminal");
		// The text size row (issue 811) is as clear of the notch and the home bar as the header over it.
		await tap(".text-size-open");
		await phone!.until(`document.querySelector("#text-size-row")`, "the text size row opened");
		await fits("terminal with the text size row");
	});

	test("the check itself sees text under the notch and the home bar", async () => {
		await openDemo();
		await phone!.evaluate(`(() => {
			for (const [x, y] of [[10, 100], [820, 100], [100, 380]]) {
				const mark = document.createElement("span");
				mark.textContent = "probe";
				mark.style.cssText = "position:fixed;left:" + x + "px;top:" + y + "px;z-index:99";
				document.body.append(mark);
			}
		})()`);
		expect((await phone!.evaluate<string[]>(PROBLEMS)).length).toBe(3);
	});

	test("the Terminal screen, the commit message and the new worktree's name, and the screen itself, survive a turn and back", async () => {
		await openDemo();
		await openWorktree(1);
		await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
		await tap("[data-session]");
		await screen("terminal");
		await phone!.until(`document.querySelector("[data-key=enter]:not(:disabled)")`, "the keys turned on");
		for (const way of ["upright", "sideways"] as const) {
			await phone!.turn(way);
			expect(await phone!.evaluate(`document.querySelector("[data-screen]").dataset.screen`)).toBe("terminal");
		}
		await tap("button[aria-label^=Back]");
		await screen("worktree");

		await tap(".tab:nth-child(2)");
		await phone!.until(`document.querySelector("[data-file-path]")`, "the changes showed");
		await tap("[data-action=open-commit]");
		await screen("commit");
		await tap(".commit-message");
		await phone!.type("Keep what was typed");
		for (const way of ["upright", "sideways"] as const) {
			await phone!.turn(way);
			expect(await phone!.evaluate(`[document.querySelector("[data-screen]").dataset.screen, document.querySelector(".commit-message").value]`)).toEqual(["commit", "Keep what was typed"]);
		}
		await tap("button[aria-label^=Back]");
		await screen("worktree");

		await tap("button[aria-label='Back to Workspace']");
		await screen("workspace");
		await tap(`[data-new-worktree="${timber.path}"]`);
		await screen("new-worktree");
		await tap("[data-field=name] input");
		await phone!.type("kept-name");
		for (const way of ["upright", "sideways"] as const) {
			await phone!.turn(way);
			expect(await phone!.evaluate(`[document.querySelector("[data-screen]").dataset.screen, document.querySelector("[data-field=name] input").value]`)).toEqual(["new-worktree", "kept-name"]);
		}
	});

	test("Mark read sits between the row and the x sideways, and the x ends clear of the notch (issue 815)", async () => {
		await openDemo();
		const api = sampleRepositories.find(repository => repository.name === "api-server")!;
		await tap(`button[data-path="${api.worktrees[0]!.path}"]`);
		await screen("worktree");
		await phone!.until(`document.querySelector("[data-mark-read]")`, "Mark read showed");
		const ends = await phone!.evaluate<{ row: boolean; close: boolean; clear: number }>(`(() => {
			const mark = document.querySelector("[data-mark-read]");
			const box = mark.getBoundingClientRect();
			const close = mark.parentElement.querySelector("[data-close-session]").getBoundingClientRect();
			return { row: mark.previousElementSibling.getBoundingClientRect().right <= box.left, close: box.right <= close.left, clear: window.innerWidth - close.right };
		})()`);
		expect(ends).toEqual({ row: true, close: true, clear: 47 + 8 });
	});

	test("the diff shows more of a long line sideways, since its pane is wider", async () => {
		await openDemo();
		await phone!.turn("upright");
		await openWorktree(2);
		await phone!.until(`document.querySelector("[data-file-path]")`, "the changes showed");
		await tap("[data-file-path]");
		await phone!.until(`document.querySelector("[data-screen=diff] .diff-line")`, "the diff showed");
		// The sample diffs hold no long line, so a copy of the first is added to the pane with one: what is measured is the
		// pane's width. A copy, since the page draws its own lines again when their colors arrive.
		await phone!.evaluate(`(() => {
			const line = document.querySelector(".diff-text").closest(".diff-line").cloneNode(true);
			line.dataset.longLine = "true";
			line.querySelector(".diff-text").textContent = "x".repeat(300);
			document.querySelector(".diff-pane").append(line);
		})()`);
		const visible = () => phone!.evaluate<number>(`(() => {
			const pane = document.querySelector(".diff-pane");
			const edge = pane.getBoundingClientRect().right;
			let best = 0;
			for (const line of document.querySelectorAll("[data-long-line] .diff-text")) {
				const node = line.firstChild;
				if (!node || node.nodeType !== Node.TEXT_NODE) continue;
				const range = document.createRange();
				let shown = 0;
				for (let end = 1; end <= node.length; end += 1) {
					range.setStart(node, 0);
					range.setEnd(node, end);
					if (range.getBoundingClientRect().right > edge) break;
					shown = end;
				}
				best = Math.max(best, shown);
			}
			return best;
		})()`);
		const upright = await visible();
		await phone!.turn("sideways");
		expect(await visible()).toBeGreaterThan(upright);
	});

	describe("the place in a list", () => {
		/** The offset of item `index` from the top of its scroller, and how far the scroller can scroll. */
		const where = (scroller: string, items: string, index: number) => phone!.evaluate<{ offset: number; top: number; max: number }>(`(() => {
			const list = document.querySelector(${JSON.stringify(scroller)});
			const item = list.querySelectorAll(${JSON.stringify(items)})[${index}];
			return { offset: Math.round(item.getBoundingClientRect().top - list.getBoundingClientRect().top), top: list.scrollTop, max: list.scrollHeight - list.clientHeight };
		})()`);

		/** Scrolls so the last item that still can be the first in view is, and answers its index, or null for a list too short to scroll. */
		const scrollToAnItem = (scroller: string, items: string) => phone!.evaluate<number | null>(`(() => {
			const list = document.querySelector(${JSON.stringify(scroller)});
			const all = [...list.querySelectorAll(${JSON.stringify(items)})];
			const max = list.scrollHeight - list.clientHeight;
			if (max < 40) return null;
			const base = list.getBoundingClientRect().top - list.scrollTop;
			let chosen = -1;
			all.forEach((item, index) => { if (item.getBoundingClientRect().top - base <= max && item.getBoundingClientRect().top - base > 4) chosen = index; });
			if (chosen < 0) return null;
			list.scrollTop = all[chosen].getBoundingClientRect().top - base;
			return chosen;
		})()`);

		/** Turns sideways, upright, and sideways again: the item stays at the top of the view each time, unless the list was too short to allow that. */
		const lost: string[] = [];
		async function keepsPlace(what: string, scroller: string, items: string): Promise<boolean> {
			await phone!.turn("sideways", true);
			await phone!.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))`);
			const index = await scrollToAnItem(scroller, items);
			if (index === null) return false;
			await Bun.sleep(100);
			for (const way of ["upright", "sideways", "upright", "sideways"] as const) {
				await phone!.turn(way, true);
				await phone!.evaluate(`new Promise(done => setTimeout(done, 300))`);
				const found = await where(scroller, items, index);
				// Too short to scroll that far: it then rests at the end.
				const allowed = found.offset <= 2 && found.offset >= -2 || found.top >= found.max - 1;
				if (!allowed) {
					lost.push(`${what} turned ${way}: ${JSON.stringify(found)} for item ${index}`);
					break;
				}
			}
			return true;
		}

		test("Workspace, Settings, the Worktree tabs, File, Diff, Commit and New worktree keep their first row in view through turns", async () => {
			// On the small phone, where every one of these lists is long enough to scroll sideways.
			await openDemo(true);
			const kept: Record<string, boolean> = {};
			kept.workspace = await keepsPlace("workspace", "[data-screen=workspace] .scroller", ".worktree-item");
			await tap("[data-open=settings]");
			await screen("settings");
			// The demo has one to three rows, by what the browser can do: rows are copied in, so there is something to scroll.
			await phone!.evaluate(`(() => { const row = document.querySelector(".settings-rows > :last-child"); for (let each = 0; each < 8; each += 1) row.parentElement.append(row.cloneNode(true)); })()`);
			kept.settings = await keepsPlace("settings", ".settings-rows", ".settings-rows > *");
			await tap("button[aria-label=Back]");
			await screen("workspace");
			await openWorktree(1);
			await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
			// The demo has two sessions: rows are copied in, so there is something to scroll.
			await phone!.evaluate(`(() => { const row = document.querySelector("[data-screen=worktree] .session-item"); for (let each = 0; each < 8; each += 1) row.parentElement.append(row.cloneNode(true)); })()`);
			kept.sessions = await keepsPlace("sessions", "[data-screen=worktree] .scroller", "[data-session]");
			await tap(".tab:nth-child(2)");
			await phone!.until(`document.querySelector("[data-file-path]")`, "the changes showed");
			kept.changes = await keepsPlace("changes", "[data-panel=changes]", "[data-file-path]");
			await tap(".tab:nth-child(3)");
			await phone!.until(`document.querySelector("[data-tree-path=src]")`, "the files showed");
			await tap("[data-tree-path=src]");
			await phone!.until(`document.querySelector("[data-tree-path='src/long.ts']")`, "the folder was read");
			kept.files = await keepsPlace("files", "[data-panel=files] .scroller", "[data-tree-path]");
			await phone!.evaluate(`document.querySelector("[data-tree-path='src/long.ts']").scrollIntoView({ block: "center" })`);
			await tap("[data-tree-path='src/long.ts']");
			await screen("file");
			await phone!.until(`document.querySelector("[data-file=text] .file-line")`, "the file drew");
			kept.file = await keepsPlace("file", ".file-pane", ".file-line");
			await tap("button[aria-label='Back to Files']");
			await screen("worktree");
			await tap("button[aria-label='Back to Workspace']");
			await screen("workspace");
			await tap(`[data-new-worktree="${timber.path}"]`);
			await screen("new-worktree");
			kept.newWorktree = await keepsPlace("new worktree", "[data-screen=new-worktree] .scroller", ".commit-body > *");
			await tap("button[aria-label=Back]");
			await screen("workspace");
			await tap(`button[data-path="${worktreeAt(BRANCH).path}"]`);
			await screen("worktree");

			await tap(".tab:nth-child(2)");
			await phone!.until(`document.querySelector("[data-file-path]")`, "the changes showed");
			await tap("[data-action=open-commit]");
			await screen("commit");
			kept.commit = await keepsPlace("commit", "[data-screen=commit] .scroller", ".commit-body > *");
			await tap("button[aria-label^=Back]");
			await screen("worktree");

			await tap("[data-file-path]");
			await screen("diff");
			await phone!.until(`document.querySelector("[data-screen=diff] .diff-line")`, "the diff showed");
			// The sample diffs are short: lines are copied in, so there is something to scroll.
			await phone!.evaluate(`(() => { const pane = document.querySelector(".diff-inner"); const line = pane.querySelector(".diff-line"); for (let each = 0; each < 80; each += 1) pane.append(line.cloneNode(true)); })()`);
			kept.diff = await keepsPlace("diff", ".diff-pane", ".diff-line");
			expect(kept).toEqual({ workspace: true, settings: true, sessions: true, changes: true, files: true, file: true, newWorktree: true, commit: true, diff: true });
			expect(lost).toEqual([]);
		});
	});

	test("turning keeps the last lines of the terminal in view, and a place scrolled up to is left alone", async () => {
		await openDemo();
		await openWorktree(1);
		await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
		await tap("[data-session]");
		await screen("terminal");
		await phone!.until(`document.querySelector(".xterm-rows")?.textContent?.trim()`, "the terminal drew");
		const lastLinesInView = `(() => {
			const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
			const rows = [...document.querySelectorAll(".xterm-rows > div")].filter(row => row.textContent.trim() !== "");
			const last = rows.at(-1).getBoundingClientRect();
			return last.top >= pane.top - 1 && last.bottom <= pane.bottom + 1;
		})()`;
		for (const way of ["sideways", "upright", "sideways"] as const) {
			await phone!.turn(way);
			await phone!.until(lastLinesInView, `the last lines were in view ${way}`);
		}
		expect(await phone!.evaluate(lastLinesInView)).toBe(true);

		// Scrolled up to read: a turn leaves the place alone (the browser clamps it to what the pane can scroll).
		await phone!.evaluate(`document.querySelector(".terminal-pane").scrollTop = 0`);
		await Bun.sleep(100);
		await phone!.turn("upright");
		await phone!.evaluate(`new Promise(done => setTimeout(done, 300))`);
		expect(await phone!.evaluate(`document.querySelector(".terminal-pane").scrollTop`)).toBe(0);
		await phone!.turn("sideways");
		await phone!.evaluate(`new Promise(done => setTimeout(done, 300))`);
		expect(await phone!.evaluate(`document.querySelector(".terminal-pane").scrollTop`)).toBe(0);
	});

	for (const small of [false, true]) {
		test(`the key bar, with the keyboard button pinned at its end, fits the terminal's bottom row ${small ? "on the smallest phone (568 by 320)" : "(844 by 390)"}`, async () => {
			await openDemo(small);
			await openWorktree(1);
			await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
			await tap("[data-session]");
			await screen("terminal");
			await phone!.until(`document.querySelector("[data-key=enter]:not(:disabled)")`, "the keys turned on");
			const boxes = () => phone!.evaluate<{ barLeft: number; barRight: number; toggleLeft: number; toggleRight: number; toggleWidth: number; toggleHeight: number; rowRight: number; rowWidth: number; inputRight: number; pageWidth: number; innerWidth: number; inputOverflow: number }>(`(() => {
				const box = selector => document.querySelector(selector).getBoundingClientRect();
				const bar = box(".key-bar"), toggle = box(".keyboard-toggle"), input = box(".terminal-input");
				return {
					barLeft: bar.left, barRight: bar.right, toggleLeft: toggle.left, toggleRight: toggle.right, toggleWidth: toggle.width, toggleHeight: toggle.height,
					rowRight: box(".key-row").right, rowWidth: box(".key-row").width, inputRight: input.right,
					pageWidth: document.documentElement.scrollWidth, innerWidth, inputOverflow: document.querySelector(".terminal-input").scrollWidth - document.querySelector(".terminal-input").clientWidth,
				};
			})()`);
			for (const keyboard of [0, 150]) {
				await phone!.keyboard(keyboard);
				await phone!.until(`(document.querySelector("[data-screen=terminal]").dataset.keyboard === "open") === ${keyboard > 0}`, "the keyboard state showed");
				const now = await boxes();
				// The button is inside the bar, and the keys left of it.
				expect(now.toggleRight).toBeLessThanOrEqual(now.barRight + 0.5);
				expect(now.rowRight).toBeLessThanOrEqual(now.toggleLeft + 0.5);
				expect(now.toggleWidth).toBeGreaterThanOrEqual(44);
				expect(now.toggleHeight).toBeGreaterThanOrEqual(44);
				// The keys have all the rest of the width, and nothing overflows the page or the input area.
				expect(now.rowWidth).toBeGreaterThanOrEqual(now.toggleLeft - now.barLeft - 12);
				expect(now.pageWidth).toBeLessThanOrEqual(now.innerWidth);
				expect(now.inputOverflow).toBeLessThanOrEqual(0);
				expect(now.inputRight).toBeLessThanOrEqual(now.innerWidth);
			}
		});
	}

	test("with the keyboard up sideways the header is hidden, and the keys and the last lines are in the visible part", async () => {
		await openDemo();
		await openWorktree(1);
		await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
		await tap("[data-session]");
		await screen("terminal");
		await phone!.until(`document.querySelector(".xterm-rows")?.textContent?.trim()`, "the terminal drew");
		await tap(".text-size-open");
		await phone!.until(`document.querySelector("#text-size-row")`, "the text size row opened");
		await phone!.keyboard(200);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === "open"`, "the screen knew the keyboard was open");
		expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-header")).display`)).toBe("none");
		// The row hides with the header, so the last lines keep the room.
		expect(await phone!.evaluate(`getComputedStyle(document.querySelector("#text-size-row")).display`)).toBe("none");
		await phone!.until(`document.querySelector(".key-bar").getBoundingClientRect().bottom <= visualViewport.height`, "the keys were in the visible part");
		await phone!.until(`(() => {
			const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
			const rows = [...document.querySelectorAll(".xterm-rows > div")].filter(row => row.textContent.trim() !== "");
			const last = rows.at(-1).getBoundingClientRect();
			return last.top >= pane.top - 1 && last.bottom <= pane.bottom + 1 && pane.bottom <= visualViewport.height;
		})()`, "the last lines were in the visible part");
		await phone!.keyboard(0);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === undefined`, "the keyboard closed");
	});

	/** The page as an iPhone's home-screen app has it: loaded again with navigator.standalone true, in the demo. */
	async function openApp(): Promise<void> {
		const started = startBridge();
		phone = await openPhonePage(`http://127.0.0.1:${started.port}/`, { before: `Object.defineProperty(navigator, "standalone", { value: true });` });
		await phone.turn("upright");
		await screen("welcome");
		await tap(".button-second");
		await screen("workspace");
	}

	test("in the home-screen app a keyboard's height that iOS keeps after a turn leaves no gap, and the typed text and text size stay (issue 1159)", async () => {
		await openApp();
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
		await openWorktree(1);
		await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
		await tap("[data-session]");
		await screen("terminal");
		await phone!.until(`document.querySelector("[data-key=enter]:not(:disabled)")`, "the keys turned on");
		await tap(".keyboard-toggle");
		await phone!.type("git status");
		await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("git status")`, "the terminal showed what was typed");
		await phone!.turn("sideways");
		await phone!.keyboard(200);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === "open"`, "the screen knew the keyboard was open");
		const size = await phone!.evaluate(`getComputedStyle(document.querySelector(".xterm-rows")).fontSize`);
		await phone!.evaluate(`document.activeElement.blur()`);
		await phone!.turn("upright");
		await phone!.until(`document.querySelector("[data-screen=terminal]").getBoundingClientRect().height === innerHeight`, "the screen was as tall as the page");
		expect(await phone!.evaluate(`[document.querySelector(".xterm-rows").textContent.includes("git status"), getComputedStyle(document.querySelector(".xterm-rows")).fontSize, visualViewport.height < innerHeight]`)).toEqual([true, size, true]);
	});

	test("in the home-screen app a page iOS moves up after the keyboard closed is put back when the app is come back to (issue 1157)", async () => {
		await openApp();
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
		await openWorktree(1);
		await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
		await tap("[data-session]");
		await screen("terminal");
		// What the browser says of its visible part, as an iPhone does; scrolling the page to its top is what puts it back.
		await phone!.evaluate(`(() => {
			window.pushed = 55;
			Object.defineProperty(VisualViewport.prototype, "offsetTop", { configurable: true, get: () => window.pushed });
			window.scrollTo = (x, y) => { window.pushed = y; };
			document.dispatchEvent(new Event("visibilitychange"));
		})()`);
		await phone!.until(`window.pushed === 0`, "the page was scrolled back to its top");
		expect(await phone!.evaluate(`document.querySelector("[data-screen=terminal]").getBoundingClientRect().top`)).toBe(0);
	});

	test("in the home-screen app a page left short after a turn has its viewport tag written again, and Settings says what to do (issue 1159)", async () => {
		await openApp();
		await tap("[data-open=settings]");
		await screen("settings");
		expect(await phone!.evaluate(`document.querySelector("[data-note=turning]").textContent`)).toContain("use Timber in Safari");
		await phone!.turn("sideways");
		// The page says it is short, as iOS does, until the tag is written.
		await phone!.evaluate(`(() => {
			const tag = document.querySelector("meta[name=viewport]");
			window.tagWas = tag.content;
			window.tagWrites = [];
			Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, get: () => innerHeight - 59 });
			new MutationObserver(() => {
				window.tagWrites.push(tag.content);
				delete document.documentElement.clientHeight;
			}).observe(tag, { attributes: true });
			window.dispatchEvent(new Event("orientationchange"));
		})()`);
		await phone!.until(`window.tagWrites.length === 2`, "the tag was written and put back");
		expect(await phone!.evaluate(`[tagWrites[0].includes("viewport-fit"), tagWrites[1] === tagWas, document.querySelector("[data-screen]").dataset.screen]`)).toEqual([false, true, "settings"]);
	});

	test("in the home-screen app a root taller than a viewport that never grows neither scrolls nor takes the screen with it (issue 1187)", async () => {
		await openApp();
		// Only iOS matches the stylesheet's guard, so its rule is stood in for: the root 62 pixels taller than the window.
		const rule = appRule().replaceAll("100vh", "calc(100dvh + 62px)");
		await phone!.evaluate(`(() => {
			const style = document.createElement("style");
			style.textContent = ${JSON.stringify(rule)};
			document.head.append(style);
		})()`);
		expect(await phone!.evaluate(`document.documentElement.getBoundingClientRect().height - innerHeight`)).toBe(62);
		await phone!.pullDown(".header", -300);
		await Bun.sleep(300);
		expect(await phone!.evaluate(`[scrollY, document.querySelector("[data-screen]").getBoundingClientRect().bottom === innerHeight]`)).toEqual([0, true]);
	});
});

function startBridgeLink(): string {
	return bridge!.newOffer().link;
}
