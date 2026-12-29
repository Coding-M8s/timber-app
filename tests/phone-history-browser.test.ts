import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { type CommitHistoryRequest, HISTORY_PAGE } from "../src/shared/commit-history";
import { shortCommit } from "../src/shared/file-changes";
import { browserPath } from "./support/browser";
import { fingerprint, git, realTimber } from "./support/timber";
import { onScreen, pairWith, phone, primary, realHandlers, repositories, root, setUpPhonePage, startBridge } from "./support/phone-page";

setUpPhonePage();

/*
 * Issue 818: browsing a worktree's commit history on the phone, against the real handlers over a real temporary
 * repository: the list in pages of 50 as it is scrolled, a commit's files, one file's diff, and the same places on
 * the way back.
 */

/** The commits a test worktree is given on its own branch, past what the sample repository has. */
const COMMITS = 120;
/** The commit that changes two files, in the middle of the second page. */
const MIDDLE = 70;

describe.skipIf(browserPath === null || realTimber === null)("the phone page's commit history", () => {
	let made = 0;

	/**
	 * A new worktree of `sample` with `COMMITS` commits on its branch, made with `git fast-import` so they cost
	 * nothing. Commit k appends the line `entry k` to log.txt, and commit `MIDDLE` also adds src/part.txt.
	 */
	async function makeWorktree(): Promise<string> {
		made += 1;
		const path = join(root, "sample-worktrees", `history-${made}`);
		git(primary, "worktree", "add", "-q", "-b", `history/${made}`, path);
		const head = git(path, "rev-parse", "HEAD").trim();
		const start = Math.floor(Date.now() / 1000) - COMMITS * 3600;
		const stream: string[] = [];
		for (let k = 1; k <= COMMITS; k += 1) {
			const person = `Ada Tester <ada@example.invalid> ${start + k * 3600} +0000`;
			const message = `Commit ${k}`;
			const log = `${Array.from({ length: k }, (_, at) => `entry ${at + 1}`).join("\n")}\n`;
			stream.push(`commit refs/heads/history/${made}`, `author ${person}`, `committer ${person}`, `data ${message.length}`, message);
			if (k === 1) stream.push(`from ${head}`);
			stream.push("M 100644 inline log.txt", `data ${log.length}`, log);
			if (k === MIDDLE) stream.push("M 100644 inline src/part.txt", "data 5", "part\n");
			stream.push("");
		}
		const result = Bun.spawnSync(["git", "-C", path, "fast-import", "--quiet"], { stdin: Buffer.from(`${stream.join("\n")}\n`), stderr: "pipe" });
		if (result.exitCode !== 0) throw new Error(`fast-import failed: ${result.stderr.toString()}`);
		git(path, "reset", "--hard", "-q");
		await repositories.list();
		return path;
	}

	/** The commits Git lists from HEAD, newest first, as the screen is to show them. */
	const listed = (worktree: string) => git(worktree, "log", "--format=%H").trim().split("\n");

	/** Opens the phone on the worktree's Changes tab. */
	async function openChanges(worktree: string, options: Parameters<typeof startBridge>[0] = {}) {
		const { link } = startBridge(options);
		await pairWith(link());
		await onScreen("workspace");
		const row = `document.querySelector(${JSON.stringify(`button[data-path=${JSON.stringify(worktree)}]`)})`;
		const deadline = Date.now() + 20_000;
		while (!(await phone!.evaluate<boolean>(`Boolean(${row})`))) {
			if (Date.now() > deadline) throw new Error("Never happened: the worktree showed");
			await Bun.sleep(50);
		}
		await phone!.tap(`button[data-path=${JSON.stringify(worktree)}]`);
		await onScreen("worktree");
		await phone!.tap(".tabs .tab:nth-child(2)");
		await phone!.until(`document.querySelector("[data-panel=changes]") && !document.querySelector("[data-loading]")`, "the changes were read");
	}

	const openHistory = async () => {
		await phone!.tap(`[data-action="open-history"]`);
		await onScreen("commits");
		await phone!.until(`document.querySelector("[data-screen=commits] button[data-commit]")`, "the first commits showed");
	};

	const shownHashes = () => phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-screen=commits] button[data-commit]")].map(row => row.dataset.commit)`);
	const scrollOf = () => phone!.evaluate<number>(`document.querySelector("[data-panel=commits]").scrollTop`);
	const scrollToEnd = () => phone!.evaluate(`(() => { const list = document.querySelector("[data-panel=commits]"); list.scrollTop = list.scrollHeight; return true; })()`);
	const pageFits = () => phone!.evaluate<boolean>(`document.documentElement.scrollHeight <= innerHeight && document.body.scrollHeight <= innerHeight`);

	/** Scrolls the list to its end until `count` commits show, with no more than `count`. */
	async function loadUntil(count: number) {
		const deadline = Date.now() + 30_000;
		for (;;) {
			await scrollToEnd();
			if ((await shownHashes()).length >= count) return;
			if (Date.now() > deadline) throw new Error(`Never happened: ${count} commits showed`);
			await Bun.sleep(100);
		}
	}

	/** The real handlers with the page reads counted by how many commits each skips, and a next page failing once while `failNext` is set. */
	const counting = (counted: { pages: number[]; failures: number }, failNext: { value: boolean } = { value: false }) => (handlers: ReturnType<typeof realHandlers>) => ({
		...handlers,
		readCommitHistory: async (request: CommitHistoryRequest) => {
			counted.pages.push(request.skip);
			if (request.skip > 0 && failNext.value) {
				failNext.value = false;
				counted.failures += 1;
				return { outcome: "failed" as const, message: "Git took too long to list the commits." };
			}
			return handlers.readCommitHistory(request);
		},
	});

	test("a row opens the list, and scrolling loads the rest a page at a time with no repeat", async () => {
		const worktree = await makeWorktree();
		const hashes = listed(worktree);
		expect(hashes.length).toBeGreaterThan(COMMITS);
		const counted = { pages: [] as number[], failures: 0 };
		const before = [fingerprint(primary), fingerprint(worktree)];
		await openChanges(worktree, { handlers: counting(counted)(realHandlers()) });
		// The row is at least a finger's height and sits under Compare with, for Base as for Uncommitted.
		expect(await phone!.evaluate(`(() => { const row = document.querySelector("[data-action=open-history]"); const compare = document.querySelector("[data-compare]"); return [Math.round(row.getBoundingClientRect().height) >= 44, row.classList.contains("row"), Boolean(row.querySelector("svg")), compare.getBoundingClientRect().bottom <= row.getBoundingClientRect().top + 1]; })()`)).toEqual([true, true, true, true]);
		await phone!.tap(`[data-compare-choice="base"]`);
		await phone!.until(`document.querySelector("[data-panel=changes]") && !document.querySelector("[data-loading]")`, "Base was read");
		expect(await phone!.evaluate(`Boolean(document.querySelector("[data-action=open-history]"))`)).toBe(true);
		await phone!.tap(`[data-compare-choice="uncommitted"]`);
		await phone!.until(`document.querySelector("[data-compare-choice=uncommitted][aria-pressed=true]")`, "Uncommitted was chosen");

		await openHistory();
		expect(await phone!.evaluate(`document.querySelector("[data-screen=commits] h1").textContent`)).toBe("Commit history");
		expect(await phone!.evaluate(`document.querySelector("[data-screen=commits] .worktree-title .row-detail").textContent`)).toBe(worktree.split("/").pop());
		expect(await phone!.evaluate(`document.querySelector("[data-screen=commits] .back").getAttribute("aria-label")`)).toBe("Back to Changes");
		await phone!.until(`document.querySelectorAll("[data-screen=commits] button[data-commit]").length === ${HISTORY_PAGE}`, "the first page showed");
		expect((await shownHashes())).toEqual(hashes.slice(0, HISTORY_PAGE));

		// The newest commit: its subject, author, age, short hash, a full date in the title, and a finger's height.
		const first = await phone!.evaluate<{ subject: string; who: string; hash: string; title: string; height: number }>(`(() => {
			const row = document.querySelector("[data-screen=commits] button[data-commit]");
			return { subject: row.querySelector(".commit-subject").textContent, who: row.querySelector(".commit-who").textContent, hash: row.querySelector(".commit-hash").textContent, title: row.title, height: Math.round(row.getBoundingClientRect().height) };
		})()`);
		expect(first.subject).toBe(`Commit ${COMMITS}`);
		expect(first.who).toMatch(/^Ada Tester, (just now|\d+ minutes? ago|\d+ hours? ago)$/);
		expect(first.hash).toBe(shortCommit(hashes[0]!));
		expect(first.title).not.toBe("");
		expect(first.height).toBeGreaterThanOrEqual(44);
		// The subject is cut with an ellipsis, not wrapped.
		expect(await phone!.evaluate(`(() => { const style = getComputedStyle(document.querySelector("[data-screen=commits] .commit-subject")); return [style.textOverflow, style.whiteSpace]; })()`)).toEqual(["ellipsis", "nowrap"]);
		expect(await pageFits()).toBe(true);

		// Scrolling to the end asks for the next page, once, after the commits shown.
		await loadUntil(hashes.length);
		await phone!.until(`document.querySelectorAll("[data-screen=commits] button[data-commit]").length === ${hashes.length}`, "every commit showed");
		const shown = await shownHashes();
		expect(shown).toEqual(hashes);
		expect(new Set(shown).size).toBe(shown.length);
		expect(counted.pages).toEqual([0, HISTORY_PAGE, HISTORY_PAGE * 2]);
		// No more to ask for: no sentinel.
		expect(await phone!.evaluate(`Boolean(document.querySelector("[data-sentinel]"))`)).toBe(false);
		await Bun.sleep(300);
		expect(counted.pages).toHaveLength(3);
		expect(await pageFits()).toBe(true);
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
	});

	test("a commit lists its files, a file opens its diff, and back and back return to the same place", async () => {
		const worktree = await makeWorktree();
		const hashes = listed(worktree);
		const middle = hashes[COMMITS - MIDDLE]!;
		const before = [fingerprint(primary), fingerprint(worktree)];
		await openChanges(worktree);
		await openHistory();
		// Every page, so none is still on its way to change the list while it is scrolled.
		await loadUntil(hashes.length);
		await phone!.until(`!document.querySelector("[data-sentinel]")`, "no page was left to read");
		// Put the commit in the middle of the view and note where the list is.
		await phone!.evaluate(`(() => { const row = document.querySelector("[data-commit='${middle}']"); row.scrollIntoView({ block: "center" }); return true; })()`);
		await Bun.sleep(100);
		const place = await scrollOf();
		const loaded = (await shownHashes()).length;
		expect(place).toBeGreaterThan(500);

		await phone!.tap(`[data-commit="${middle}"]`);
		await onScreen("commit-files");
		await phone!.until(`document.querySelector("[data-screen=commit-files] button[data-file-path]")`, "the commit's files showed");
		const head = await phone!.evaluate<{ title: string; facts: string; back: string; label: string; paths: string[]; areas: string[]; groups: number; text: string }>(`(() => {
			const screen = document.querySelector("[data-screen=commit-files]");
			return {
				title: screen.querySelector("h1").textContent,
				facts: screen.querySelector("[data-commit-facts]").textContent,
				back: screen.querySelector(".back").getAttribute("aria-label"),
				label: screen.querySelector("[data-label=changed]").textContent,
				paths: [...screen.querySelectorAll("button[data-file-path]")].map(row => row.dataset.filePath),
				areas: [...screen.querySelectorAll("button[data-file-path]")].map(row => row.dataset.fileArea),
				groups: screen.querySelectorAll(".group-name").length,
				text: screen.textContent,
			};
		})()`);
		// The connection stays on the title's line, not under it.
		expect(await phone!.evaluate(`(() => { const header = document.querySelector("[data-screen=commit-files] .header"); return header.querySelector(".status").getBoundingClientRect().top < header.querySelector(".worktree-title").getBoundingClientRect().bottom; })()`)).toBe(true);
		expect(head.title).toBe(`Commit ${MIDDLE}`);
		expect(head.facts).toContain("Ada Tester");
		expect(head.facts).toContain(shortCommit(middle));
		expect(head.back).toBe("Back to Commit history");
		expect(head.label).toBe("Changed · 2");
		expect(head.paths).toEqual(["log.txt", "src/part.txt"]);
		expect(head.areas).toEqual(["base", "base"]);
		expect(head.groups).toBe(0);
		expect(head.text).not.toContain("Since the base");
		expect(await pageFits()).toBe(true);

		// A file's diff is the existing Diff screen: the commit's own lines, and no row for unchanged lines.
		await phone!.tap(`button[data-file-path="log.txt"]`);
		await onScreen("diff");
		await phone!.until(`document.querySelector("[data-screen=diff] .diff-line")`, "the diff showed");
		const diff = await phone!.evaluate<{ added: string[]; removed: string[]; gaps: number; back: string; position: string }>(`(() => {
			const screen = document.querySelector("[data-screen=diff]");
			const texts = kind => [...screen.querySelectorAll(".diff-inner .diff-line[data-line=" + kind + "] .diff-text")].map(line => line.textContent);
			return { added: texts("added"), removed: texts("removed"), gaps: screen.querySelectorAll("[data-gap]").length, back: screen.querySelector(".back").getAttribute("aria-label"), position: screen.querySelector("[data-position]").textContent };
		})()`);
		expect(diff.added).toEqual([`entry ${MIDDLE}`]);
		expect(diff.removed).toEqual([]);
		expect(diff.gaps).toBe(0);
		expect(diff.position).toBe("1 of 2");
		// Next file steps through the commit's files.
		await phone!.tap(`[data-step="next"]`);
		await phone!.until(`document.querySelector("[data-screen=diff] .diff-path")?.textContent === "src/part.txt" && document.querySelector("[data-screen=diff] .diff-line")`, "the next file showed");
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-screen=diff] .diff-line[data-line=added] .diff-text")].map(line => line.textContent)`)).toEqual(["part"]);
		await phone!.tap(`[data-step="previous"]`);
		await phone!.until(`document.querySelector("[data-screen=diff] .diff-path")?.textContent === "log.txt" && document.querySelector("[data-screen=diff] .diff-line")`, "the first file was back");

		// Back to the commit, then back to the list: the same commits, at the same place.
		await phone!.tap(`[data-screen=diff] .back`);
		await onScreen("commit-files");
		await phone!.until(`document.querySelector("[data-screen=commit-files] button[data-file-path]")`, "the commit's files were back");
		await phone!.tap(`[data-screen=commit-files] .back`);
		await onScreen("commits");
		await phone!.until(`document.querySelector("[data-commit='${middle}']")`, "the list was back");
		expect((await shownHashes()).length).toBe(loaded);
		expect(Math.abs((await scrollOf()) - place)).toBeLessThanOrEqual(2);
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
	});

	test("a page that fails keeps the list, says why, and works after Try again", async () => {
		const worktree = await makeWorktree();
		const hashes = listed(worktree);
		const counted = { pages: [] as number[], failures: 0 };
		const failNext = { value: true };
		const before = [fingerprint(primary), fingerprint(worktree)];
		await openChanges(worktree, { handlers: counting(counted, failNext)(realHandlers()) });
		// Keeps every watch of the list's end, to say again what Chrome may say late: that the end came into view.
		await phone!.evaluate(`(() => { const Real = window.IntersectionObserver; window.endNotices = []; window.IntersectionObserver = class extends Real { constructor(heard, options) { super(heard, options); window.endNotices.push(() => heard([{ isIntersecting: true }], this)); } }; })()`);
		await openHistory();
		await phone!.until(`document.querySelectorAll("[data-screen=commits] button[data-commit]").length === ${HISTORY_PAGE}`, "the first page showed");
		await scrollToEnd();
		await phone!.until(`document.querySelector("[data-page-problem]")`, "the failed page was said");
		expect(await phone!.evaluate(`document.querySelector("[data-page-problem] [role=alert]").textContent`)).toBe("Git took too long to list the commits.");
		expect(await phone!.evaluate(`document.querySelector("[data-action=retry-page]").textContent`)).toBe("Try again");
		expect((await shownHashes())).toEqual(hashes.slice(0, HISTORY_PAGE));
		// No sentinel, and nothing asks again by itself.
		expect(await phone!.evaluate(`Boolean(document.querySelector("[data-sentinel]"))`)).toBe(false);
		// Nor does a notice that was on its way as the end of the list went (issue 1527).
		expect(await phone!.evaluate(`(async () => { window.endNotices.forEach(notice => notice()); await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); return [window.endNotices.length > 0, Boolean(document.querySelector("[data-page-problem]"))]; })()`)).toEqual([true, true]);
		await scrollToEnd();
		await Bun.sleep(500);
		expect(counted.failures).toBe(1);
		expect(counted.pages).toEqual([0, HISTORY_PAGE]);
		expect(await phone!.evaluate(`document.querySelector("[data-action=retry-page]").getBoundingClientRect().height >= 44`)).toBe(true);
		expect(await pageFits()).toBe(true);

		await phone!.tap(`[data-action="retry-page"]`);
		await phone!.until(`document.querySelectorAll("[data-screen=commits] button[data-commit]").length >= ${HISTORY_PAGE * 2}`, "the page came after Try again");
		expect(await phone!.evaluate(`Boolean(document.querySelector("[data-page-problem]"))`)).toBe(false);
		await loadUntil(hashes.length);
		await phone!.until(`document.querySelectorAll("[data-screen=commits] button[data-commit]").length === ${hashes.length}`, "every commit showed");
		expect((await shownHashes())).toEqual(hashes);
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
	});

	const FAKE = "f".repeat(40);

	/**
	 * The real handlers, except that the newest page read after the first waits for `release` and is then a short list
	 * from another commit, as after a rebase, so it replaces the list; the page after that list is the end; and the second
	 * page of the first list fails when `failSecond` is set. `calls` notes the commit each page goes on from.
	 */
	const replacing = (behavior: { calls: (string | null)[]; release: Promise<void>; failSecond: boolean }) => (handlers: ReturnType<typeof realHandlers>) => {
		let newest = 0;
		return {
			...handlers,
			readCommitHistory: async (request: CommitHistoryRequest) => {
				const from = request.tips?.[0] ?? null;
				behavior.calls.push(from);
				if (from === FAKE) return { outcome: "read" as const, commits: [], more: false, tips: [FAKE] };
				if (from === null && (newest += 1) > 1) {
					await behavior.release;
					const real = await handlers.readCommitHistory(request);
					if (real.outcome !== "read") return real;
					return { outcome: "read" as const, commits: [{ ...real.commits[0]!, hash: FAKE }, real.commits[1]!, real.commits[2]!], more: true, tips: [FAKE] };
				}
				if (from !== null && behavior.failSecond) return { outcome: "failed" as const, message: "Git took too long to list the commits." };
				return handlers.readCommitHistory(request);
			},
		};
	};

	/** Waits until a page that goes on from `tip` was asked for `count` times. */
	async function askedFrom(calls: readonly (string | null)[], tip: string | null, count = 1) {
		const deadline = Date.now() + 10_000;
		while (calls.filter(call => call === tip).length < count) {
			if (Date.now() > deadline) throw new Error(`Never happened: a page from ${tip} was asked for`);
			await Bun.sleep(50);
		}
	}

	const toTop = () => phone!.evaluate(`(() => { document.querySelector("[data-panel=commits]").scrollTop = 0; return true; })()`);
	const showsCommits = (count: number, what: string) => phone!.until(`document.querySelectorAll("[data-screen=commits] button[data-commit]").length === ${count}`, what);

	test("a next page asked for before the list was replaced is not used, and the new end is asked for", async () => {
		const worktree = await makeWorktree();
		let release = () => {};
		const behavior = { calls: [] as (string | null)[], release: new Promise<void>(done => { release = done; }), failSecond: false };
		await openChanges(worktree, { handlers: replacing(behavior)(realHandlers()) });
		await openHistory();
		await showsCommits(HISTORY_PAGE, "the first page showed");
		// The newest page is read again and waits, and the next page of the old list waits its turn after it.
		await phone!.pullDown(`[data-panel=commits]`, 200);
		await askedFrom(behavior.calls, null, 2);
		await scrollToEnd();
		await phone!.until(`document.querySelector("[data-sentinel][aria-busy=true]")`, "the next page was asked for");
		release();
		await askedFrom(behavior.calls, FAKE);
		await phone!.until(`!document.querySelector("[data-sentinel]")`, "no page was left to read");
		expect((await shownHashes())).toHaveLength(3);
		expect(await phone!.evaluate(`document.body.textContent.includes("Reading older commits")`)).toBe(false);
	});

	test("a page problem goes when the list is replaced, and the new end is asked for", async () => {
		const worktree = await makeWorktree();
		const behavior = { calls: [] as (string | null)[], release: Promise.resolve(), failSecond: true };
		await openChanges(worktree, { handlers: replacing(behavior)(realHandlers()) });
		await openHistory();
		await showsCommits(HISTORY_PAGE, "the first page showed");
		await scrollToEnd();
		await phone!.until(`document.querySelector("[data-page-problem]")`, "the failed page was said");
		await toTop();
		await phone!.pullDown(`[data-panel=commits]`, 200);
		await showsCommits(3, "the list was replaced");
		expect(await phone!.evaluate(`Boolean(document.querySelector("[data-page-problem]"))`)).toBe(false);
		await askedFrom(behavior.calls, FAKE);
	});

	test("a pull made before the page draws any of it still reads the list again (issue 1130)", async () => {
		const worktree = await makeWorktree();
		const counted = { pages: [] as number[], failures: 0 };
		await openChanges(worktree, { handlers: counting(counted)(realHandlers()) });
		await openHistory();
		await showsCommits(HISTORY_PAGE, "the first page showed");
		expect(counted.pages).toEqual([0]);
		// Every touch in one task, as a busy phone hands them over after a quick pull.
		await phone!.evaluate(`(() => {
			const row = document.querySelector("[data-screen=commits] button[data-commit]");
			const top = row.getBoundingClientRect().top;
			const touch = (type, down) => {
				const at = new Touch({ identifier: 1, target: row, clientX: 100, clientY: top + down });
				row.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === "touchend" ? [] : [at], changedTouches: [at] }));
			};
			touch("touchstart", 0);
			for (let step = 1; step <= 8; step += 1) touch("touchmove", 25 * step);
			touch("touchend", 200);
		})()`);
		const deadline = Date.now() + 10_000;
		while (counted.pages.length < 2 && Date.now() < deadline) await Bun.sleep(25);
		expect(counted.pages).toEqual([0, 0]);
	});

	test("a commit that cannot be read says why on its files, and on a file's diff, and stays", async () => {
		const worktree = await makeWorktree();
		const handlers = realHandlers();
		const failed = { outcome: "failed" as const, message: "fatal: bad object" };
		let filesFail = true;
		await openChanges(worktree, { handlers: {
			...handlers,
			readCommitFiles: async request => filesFail ? failed : handlers.readCommitFiles(request),
			readCommitFileDiff: async () => failed,
		} });
		await openHistory();
		const newest = `[data-commit="${listed(worktree)[0]!}"]`;
		await phone!.tap(newest);
		await onScreen("commit-files");
		await phone!.until(`document.querySelector("[data-screen=commit-files] [role=alert]")?.textContent === ${JSON.stringify(failed.message)}`, "the files said why");
		await phone!.tap(`[data-screen=commit-files] .back`);
		await onScreen("commits");
		filesFail = false;
		await phone!.tap(newest);
		await onScreen("commit-files");
		await phone!.until(`document.querySelector("button[data-file-path='log.txt']")`, "the files showed");
		await phone!.tap(`button[data-file-path="log.txt"]`);
		await onScreen("diff");
		await phone!.until(`document.querySelector("[data-screen=diff]").textContent.includes(${JSON.stringify(failed.message)})`, "the diff said why");
	});

	test("pulling the list down puts a commit made since on top and keeps what was loaded", async () => {
		const worktree = await makeWorktree();
		const count = listed(worktree).length;
		await openChanges(worktree);
		await openHistory();
		// Every page, so none is still on its way to change the list while it is scrolled.
		await loadUntil(count);
		await phone!.until(`!document.querySelector("[data-sentinel]")`, "no page was left to read");
		git(worktree, "commit", "-q", "--allow-empty", "-m", "Made since");
		await toTop();
		await phone!.pullDown(`[data-panel=commits]`, 200);
		await showsCommits(count + 1, "the new commit showed above the loaded pages");
		expect(await shownHashes()).toEqual(listed(worktree));
	});
});
