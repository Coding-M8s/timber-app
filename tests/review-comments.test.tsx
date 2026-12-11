import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { sampleSpreadEdit } from "../src/mainview/engine/mock-file-changes";
import { QUOTE_FRAME, commentThreads, notedLineOf, threadNoteText } from "../src/mainview/review-comments-format";
import { createAppStore } from "../src/mainview/store/store";
import type { DiffLine } from "../src/shared/file-changes";
import { defaultLayout } from "../src/shared/layout";
import type { PullRequestComment, PullRequestComments } from "../src/shared/pull-request-comments";
import type { PullRequestEntry, PullRequestList } from "../src/shared/pull-requests";
import { plannedRead } from "../src/mainview/store/review-comments";
import { buildReviewMessage, notableLine } from "../src/shared/review";

/*
 * The pull request's review comments in the Changes view's Base comparison
 * (issue 753), over the mock engine and the store, drawn as the window draws
 * them. How threads are placed is tested in ./review-comments-format.test.ts.
 */

const settle = () => Bun.sleep(0);
const TIMBER = "/work/timber";
const FEATURE = sampleRepositories[0]!.worktrees[1]!;
const BRANCH = FEATURE.branch!;

const comment = (fields: Partial<PullRequestComment> & Pick<PullRequestComment, "id" | "body">): PullRequestComment => ({
	replyTo: null, author: "mona", createdAt: "2026-12-09T10:00:00Z", updatedAt: "2026-12-09T10:00:00Z", deleted: false,
	path: "src/a.ts", newLine: null, oldLine: null, originalNewLine: null, originalOldLine: null, outdated: false, resolved: false, ...fields,
});

/** Comments on src/a.ts, a file of 30 lines with line 10 edited, so its one hunk shows lines 7 to 13. */
const COMMENTS: PullRequestComment[] = [
	comment({ id: "added", newLine: 10, body: "ADDED-NOTE on the new line ten" }),
	comment({ id: "reply", replyTo: "added", author: "hubot", createdAt: "2026-12-09T11:00:00Z", newLine: 10, body: "REPLY-NOTE agreed" }),
	comment({ id: "removed", oldLine: 10, body: "REMOVED-NOTE on the old line ten" }),
	comment({ id: "context", newLine: 12, body: "CONTEXT-NOTE on line twelve" }),
	comment({ id: "gap", newLine: 2, body: "GAP-NOTE on unchanged line two" }),
	comment({ id: "outdated", outdated: true, originalNewLine: 9, body: "OUTDATED-NOTE was on nine" }),
	comment({ id: "file", body: "FILE-NOTE on the whole file" }),
	comment({ id: "gone", newLine: 400, body: "GONE-NOTE past the end" }),
	comment({ id: "general", path: null, body: "GENERAL-NOTE on the pull request" }),
];

const found = (comments = COMMENTS): PullRequestComments => ({
	ok: true, outcome: "found", branch: BRANCH, host: "github",
	pullRequest: { number: 42, url: "https://github.com/example/timber/pull/42", state: "open", headCommit: null }, complete: true, comments,
});

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);

/** A store on the sample data with FEATURE selected, comparing with its base, and src/a.ts open in the diff tab. */
async function baseStore(answer: PullRequestComments | null = found()) {
	const engine = createMockEngine();
	await engine.saveLayout(defaultLayout());
	engine.setFileChanges(FEATURE.path, [sampleSpreadEdit("src/a.ts", 30, [10]), sampleSpreadEdit("src/b.ts", 20, [5])]);
	engine.setPullRequestComments(FEATURE.path, answer);
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	store.showSidePanel("changes");
	await store.readChanges(TIMBER, FEATURE.id);
	await store.compareChanges("base");
	await store.openReviewComments(TIMBER, FEATURE.id);
	const file = store.getState().changes!.files!.find(candidate => candidate.path === "src/a.ts")!;
	await store.selectChangedFile(file);
	return { engine, store };
}

/** Where a text is in the markup, which must hold it. */
function at(markup: string, text: string): number {
	const index = markup.indexOf(text);
	if (index < 0) throw new Error(`${text} is not shown`);
	return index;
}

const occurrences = (markup: string, text: string) => markup.split(text).length - 1;

describe("review comments in the diff against the base", () => {
	test("each thread shows under its line in Unified: added, removed, and context", async () => {
		const { store } = await baseStore();
		const markup = render(store);
		// A changed line's changed words are marked, so the added line is found by its mark.
		const line = (n: number, times = 1) => times === 10 ? `line${n} = ${n}<span class="diff-word"> * 10` : `export const line${n} = ${n};`;
		// Removed line 10, then added line 10, each followed by its thread before the next line.
		expect(at(markup, line(10))).toBeLessThan(at(markup, "REMOVED-NOTE"));
		expect(at(markup, "REMOVED-NOTE")).toBeLessThan(at(markup, line(10, 10)));
		expect(at(markup, line(10, 10))).toBeLessThan(at(markup, "ADDED-NOTE"));
		expect(at(markup, "ADDED-NOTE")).toBeLessThan(at(markup, "REPLY-NOTE"));
		expect(at(markup, "REPLY-NOTE")).toBeLessThan(at(markup, line(11)));
		expect(at(markup, line(12))).toBeLessThan(at(markup, "CONTEXT-NOTE"));
		expect(at(markup, "CONTEXT-NOTE")).toBeLessThan(at(markup, line(13)));
		// Read-only: no reply, resolve, or delete.
		expect(markup).not.toMatch(/>(Reply|Resolve|Delete comment)</);
		expect(occurrences(markup, ">Add to review notes<")).toBe(4);
		// General comments are not shown in the diff.
		expect(markup).not.toContain("GENERAL-NOTE");
	});

	test("a comment on an unchanged line opens that line's gap by itself", async () => {
		const { store } = await baseStore();
		const markup = render(store);
		expect(at(markup, "export const line2 = 2;")).toBeLessThan(at(markup, "GAP-NOTE"));
		expect(at(markup, "GAP-NOTE")).toBeLessThan(at(markup, "export const line3 = 3;"));
		// The gap after the hunk holds no comment and stays shut.
		expect(markup).toContain("Show 17 unchanged lines");
	});

	test("outdated, whole-file, and lines no longer in the diff show at the top under Not on a current line", async () => {
		const { store } = await baseStore();
		const markup = render(store);
		const top = at(markup, "Not on a current line");
		for (const text of ["OUTDATED-NOTE", "FILE-NOTE", "GONE-NOTE"]) {
			expect(at(markup, text)).toBeGreaterThan(top);
			expect(at(markup, text)).toBeLessThan(at(markup, "export const line1 = 1;"));
		}
		expect(markup).toContain("Written on line 9");
		expect(markup).toContain("On the whole file");
	});

	test("each thread shows once under its row in Split", async () => {
		const { store } = await baseStore();
		store.chooseDiffLayout("split");
		const markup = render(store);
		for (const text of ["ADDED-NOTE", "REMOVED-NOTE", "REPLY-NOTE", "CONTEXT-NOTE", "GAP-NOTE", "OUTDATED-NOTE"]) expect(occurrences(markup, text)).toBe(1);
		expect(at(markup, "export const line12 = 12;")).toBeLessThan(at(markup, "CONTEXT-NOTE"));
		expect(at(markup, "CONTEXT-NOTE")).toBeLessThan(at(markup, "export const line13 = 13;"));
	});

	test("comment text is drawn as plain text, never as markup", async () => {
		const { store } = await baseStore(found([comment({ id: "x", newLine: 10, body: "<img src=x onerror=alert(1)> **bold**" })]));
		const markup = render(store);
		expect(markup).toContain("&lt;img src=x onerror=alert(1)&gt; **bold**");
		expect(markup).not.toContain("<img src=x");
	});

	test("the Changes list counts each file's comments, and says how many there are, with Refresh showing its command", async () => {
		const { store } = await baseStore();
		const markup = render(store);
		expect(markup).toContain("8 review comments on #42.");
		expect(markup).toMatch(/aria-label="[^"]*a\.ts[^"]*, 8 review comments"/);
		expect(markup).toMatch(/aria-label="[^"]*b\.ts[^"]*"/);
		expect(markup).not.toMatch(/aria-label="[^"]*b\.ts[^"]*review comment/);
		expect(markup).toContain(`title="Read the review comments again: timber __app-pr comments --branch ${BRANCH} --json"`);
	});

	test("Uncommitted shows no comments and no counts", async () => {
		const { store } = await baseStore();
		await store.compareChanges("uncommitted");
		const file = store.getState().changes!.files!.find(candidate => candidate.path === "src/a.ts")!;
		await store.selectChangedFile(file);
		const markup = render(store);
		expect(markup).not.toContain("ADDED-NOTE");
		expect(markup).not.toContain("review comment");
	});
});

describe("a thread as a review note", () => {
	test("makes a note on the thread's line with the quoted, attributed text, and the agent message shows it", async () => {
		const { store } = await baseStore();
		const view = store.getState().changes!;
		const diff = view.diff?.outcome === "read" && view.diff.diff.kind === "text" ? view.diff.diff : null;
		const line = diff!.sections[0]!.hunks[0]!.lines.find(candidate => candidate.kind === "added" && candidate.newLine === 10) as DiffLine;
		expect(notableLine(line)).toBe(true);
		const thread = commentThreads(COMMENTS).find(candidate => candidate.root.id === "added")!;
		// What the thread's "Add to review notes" sends to the store.
		expect(store.addReviewNote(FEATURE.id, { comparison: "base", file: view.selected!, lines: [notedLineOf(line as never)], text: threadNoteText(thread) })).toBeNull();
		const notes = store.getState().reviews[FEATURE.id]!;
		expect(notes).toHaveLength(1);
		expect(notes[0]!.lines).toEqual([{ kind: "added", text: "export const line10 = 10 * 10;", oldLine: null, newLine: 10 }]);
		const message = buildReviewMessage(notes);
		expect(message).toContain(["src/a.ts:10", "> +export const line10 = 10 * 10;", QUOTE_FRAME, "From mona:", "> ADDED-NOTE on the new line ten", "Reply from hubot:", "> REPLY-NOTE agreed"].join("\n"));
	});
});

describe("when there are no comments to show, the diff still works", () => {
	const DIFF_LINE = "export const line12 = 12;";

	test("no pull request: the list already says so, and Timber is not asked until Refresh", async () => {
		const engine = createMockEngine();
		await engine.saveLayout(defaultLayout());
		engine.setFileChanges(FEATURE.path, [sampleSpreadEdit("src/a.ts", 30, [10])]);
		engine.setPullRequests(TIMBER, { ok: true, host: "github", worktrees: [{ path: FEATURE.path, branch: BRANCH, outcome: "none" }] });
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		await settle();
		expect(store.getState().pullRequests[TIMBER]?.ok).toBe(true);
		store.select(FEATURE.id);
		store.showSidePanel("changes");
		await store.readChanges(TIMBER, FEATURE.id);
		await store.compareChanges("base");
		await store.openReviewComments(TIMBER, FEATURE.id);
		expect(engine.pullRequestCommentReads(FEATURE.path)).toBe(0);
		await store.selectChangedFile(store.getState().changes!.files![0]!);
		const markup = render(store);
		expect(markup).toContain("No open pull request, so no review comments.");
		expect(markup).toContain(DIFF_LINE);
		await store.refreshReviewComments(TIMBER, FEATURE.id);
		expect(engine.pullRequestCommentReads(FEATURE.path)).toBe(1);
	});

	test("no login: one line with Timber's words, and the diff", async () => {
		const { store } = await baseStore({ ok: true, outcome: "failed", branch: BRANCH, reason: "sign-in-needed", diagnostic: "No usable GitHub login." });
		const markup = render(store);
		expect(markup).toContain("Timber is not signed in to the host, so review comments cannot be read. Run timber setup.");
		expect(markup).toContain("No usable GitHub login.");
		expect(markup).toContain(DIFF_LINE);
	});

	test("a failed read: one line with why, and the diff", async () => {
		const { store } = await baseStore({ ok: false, message: "timber __app-pr comments exited with code 2: boom" });
		const markup = render(store);
		expect(markup).toContain("Could not read the review comments.");
		expect(markup).toContain(DIFF_LINE);
	});

	test("comments are kept per worktree while the window is open, and read again only by Refresh", async () => {
		const { engine, store } = await baseStore();
		expect(engine.pullRequestCommentReads(FEATURE.path)).toBe(1);
		await store.openReviewComments(TIMBER, FEATURE.id);
		expect(engine.pullRequestCommentReads(FEATURE.path)).toBe(1);
		engine.setPullRequestComments(FEATURE.path, found([comment({ id: "new", newLine: 10, body: "NEW-NOTE after refresh" })]));
		await store.refreshReviewComments(TIMBER, FEATURE.id);
		expect(engine.pullRequestCommentReads(FEATURE.path)).toBe(2);
		expect(render(store)).toContain("NEW-NOTE after refresh");
	});
});

describe("when a worktree's comments are read", () => {
	const worktree = { path: "/w/feat", branch: "feat" };
	const list = (entry: PullRequestEntry): PullRequestList => ({ ok: true, host: "github", worktrees: [entry] });
	const pull = (state: "open" | "draft" | "merged" | "closed") => list({ path: "/w/feat", branch: "feat", outcome: "found", pullRequest: { state } as never });
	const kept = { branch: "feat", reading: false, answer: null };

	test("kept for the branch: nothing, unless Refresh asks", () => {
		expect(plannedRead(worktree, kept, undefined, false)).toBe("keep");
		expect(plannedRead(worktree, kept, undefined, true)).toBe("ask");
		expect(plannedRead(worktree, { ...kept, branch: "other" }, undefined, false)).toBe("ask");
	});

	test("a detached HEAD, or a branch whose only pull requests are merged or closed, answers none without asking Timber", () => {
		expect(plannedRead({ path: "/w/feat", branch: null }, undefined, undefined, true)).toBe("none");
		expect(plannedRead(worktree, undefined, pull("merged"), false)).toBe("none");
		expect(plannedRead(worktree, undefined, pull("closed"), false)).toBe("none");
		expect(plannedRead(worktree, undefined, list({ path: "/w/feat", branch: "feat", outcome: "none" }), false)).toBe("none");
	});

	test("an open or draft pull request, a failed or missing list, and Refresh ask Timber", () => {
		expect(plannedRead(worktree, undefined, pull("open"), false)).toBe("ask");
		expect(plannedRead(worktree, undefined, pull("draft"), false)).toBe("ask");
		expect(plannedRead(worktree, undefined, { ok: false, message: "offline" }, false)).toBe("ask");
		expect(plannedRead(worktree, undefined, list({ path: "/w/feat", branch: "feat", outcome: "failed", reason: "offline", diagnostic: "x" }), false)).toBe("ask");
		expect(plannedRead(worktree, undefined, undefined, false)).toBe("ask");
		expect(plannedRead(worktree, undefined, pull("merged"), true)).toBe("ask");
	});
});
