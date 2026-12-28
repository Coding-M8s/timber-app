import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SyncActionDialogView } from "../src/mainview/components/SyncActionDialog";
import { WorktreeRow } from "../src/mainview/components/WorktreeRow";
import { alignmentOf, targetOf, withUndo } from "../src/mainview/components/sync-action-dialog-parts";
import { createMockEngine } from "../src/mainview/engine/mock";
import type { SyncEnding } from "../src/mainview/engine/mock-sync";
import { paletteEntries } from "../src/mainview/palette";
import { createAppStore } from "../src/mainview/store/store";
import { createSubmission } from "../src/mainview/store/submission";
import { describeOwnCommits, describeRowSyncControls, syncMenuEntries } from "../src/mainview/sync-action-format";
import { worktreeMenuChoice, worktreeMenuItems } from "../src/mainview/worktree-menu-format";
import { syncButtons } from "../src/phone/commit-plan";
import { ALIGN_BLOCKED, type AlignRead, alignTargetOf } from "../src/shared/align";
import type { SyncState, Worktree } from "../src/shared/model";
import { readSyncParams } from "../src/shared/phone/write-params";

const REPOSITORY = "/work/timber";
const BRANCH = "fix/macos-portability";
const PATH = "/work/timber-worktrees/fix-macos-portability";
const IDLE = { running: false, failure: null };
type Read = Extract<AlignRead, { outcome: "read" }>;

/** Waits for what the store does by itself. The test's own time limit ends a wait for what never comes. */
async function until(done: () => boolean): Promise<void> {
	while (!done()) await Bun.sleep(1);
}

async function setUp(by: "them" | "you" | null = "them") {
	const engine = createMockEngine();
	engine.rewriteUpstream(REPOSITORY, BRANCH, by);
	const store = createAppStore(engine);
	store.start();
	await until(() => store.getState().repositories.some(each => each.path === REPOSITORY));
	const worktree = () => store.getState().repositories.find(each => each.path === REPOSITORY)!.worktrees.find(each => each.path === PATH)!;
	const read = async () => await store.readAlign({ repository: REPOSITORY, worktree: PATH }) as Read;
	const align = async (shown: Read) => store.runSyncAction({ action: "align", repository: REPOSITORY, worktree: PATH, target: alignTargetOf(shown, new Date(2026, 11, 28, 10, 11, 12)) });
	return { engine, store, worktree, read, align };
}

const row = (worktree: Worktree) => renderToStaticMarkup(<WorktreeRow worktree={worktree} selected={false} onSelect={() => {}} onSyncAction={() => {}} />);
const dialog = (worktree: Worktree, read: AlignRead | null) => renderToStaticMarkup(
	<SyncActionDialogView
		action="align" worktree={worktree} path={worktree.path} result={null} submission={IDLE} onSubmit={() => {}} onClose={() => {}}
		alignment={read === null ? { state: "reading" } : alignmentOf(read, new Date(2026, 11, 28, 10, 11, 12))}
	/>,
);

describe("where Align is offered", () => {
	test("the row shows it beside both counts only when someone else rewrote the upstream; the menu and the palette list it for any diverged branch", async () => {
		for (const by of ["them", "you", null] as const) {
			const { store, worktree } = await setUp(by);
			const markup = row(worktree());
			expect(markup.includes(">Align</button>")).toBe(by === "them");
			expect(markup).toContain('class="sync behind"');
			expect(markup).toContain('class="sync ahead"');
			expect(worktreeMenuItems(worktree()).map(item => item.id)).toContain("sync:align");
			expect(worktreeMenuChoice(REPOSITORY, worktree(), "sync:align")).toEqual({ kind: "sync-action", action: "align", repository: REPOSITORY, worktree: worktree().id });
			store.select(worktree().id);
			expect(paletteEntries(store.getState()).filter(entry => entry.id === "action:sync:align").map(entry => entry.label)).toHaveLength(1);
		}
	});

	test("is not listed for a branch that is only behind or only ahead, and steps aside on the row while a pull runs", async () => {
		const { worktree } = await setUp();
		const having = (change: Partial<Extract<SyncState, { kind: "tracking" }>>): Worktree => ({ ...worktree(), sync: { ...worktree().sync, ...change } as SyncState });
		expect(syncMenuEntries({ ...having({ ahead: 0 }), sync: { kind: "tracking", upstream: "origin/x", ahead: 0, behind: 2, remote: "origin", upstreamRef: "refs/remotes/origin/x" } }).map(entry => entry.action)).toEqual(["pull"]);
		expect(syncMenuEntries(having({ behind: 0 })).map(entry => entry.action)).toEqual(["align"]);
		expect(describeRowSyncControls(worktree(), { pullAsks: true, pulling: true, pushAsks: true, pushing: false }).map(control => control.action)).toEqual(["pull"]);
		expect(syncMenuEntries(worktree(), { pullAsks: true, pulling: true, pushAsks: true, pushing: false })).toMatchObject([{ action: "align", busyReason: "Pulling now." }, { action: "force-push", busyReason: "Pulling now." }]);
	});

	test("always opens its dialog, also where Pull does not ask", async () => {
		const { engine, store, worktree } = await setUp();
		await store.savePreferences({ pull: { ask: false, skip: [] } });
		store.openDialog({ kind: "sync-action", action: "align", repository: REPOSITORY, worktree: worktree().id });
		expect(store.getState().dialog).toMatchObject({ kind: "sync-action", action: "align" });
		expect(engine.syncActionRequests()).toEqual([]);
	});

	test("the phone does not offer it, and a phone that asks for it is refused", async () => {
		const { worktree, read } = await setUp();
		expect(syncButtons(worktree())).toEqual([]);
		const target = alignTargetOf(await read(), new Date());
		expect(() => readSyncParams({ action: "align", repository: REPOSITORY, worktree: PATH, target })).toThrow("action as pull or push");
	});
});

describe("the Align dialog", () => {
	test("shows its commands and that nothing is lost when every commit was on the upstream", async () => {
		const { worktree, read } = await setUp();
		const markup = dialog(worktree(), await read());
		expect(markup).toContain("git fetch origin");
		expect(markup).toContain(`git reset --keep refs/remotes/origin/${BRANCH}`);
		expect(markup).not.toContain("git branch --no-track");
		expect(markup).toContain(`Every commit of ${BRANCH} was on origin/${BRANCH} before, so there is nothing to keep.`);
	});

	test("lists the commits it keeps and the backup command", async () => {
		const { worktree, read } = await setUp(null);
		const shown = await read();
		const markup = dialog(worktree(), shown);
		expect(markup).toContain(`git branch --no-track backup/${BRANCH}-20261228-101112 refs/heads/${BRANCH}`);
		expect(shown.own.listed.length).toBe(shown.own.count);
		expect(new Set(shown.own.listed.map(each => each.commit.slice(0, 7))).size).toBe(shown.own.count);
		for (const { subject } of shown.own.listed) expect(markup).toContain(subject);
	});

	test("cannot be submitted while it reads, when the read failed, or with uncommitted changes, and says why", async () => {
		const { worktree, read } = await setUp();
		const shown = await read();
		const off = (markup: string) => /<button[^>]*type="submit"[^>]*disabled/.test(markup) || /<button[^>]*disabled[^>]*type="submit"/.test(markup);
		expect(off(dialog(worktree(), shown))).toBe(false);
		const reading = dialog(worktree(), null);
		expect(off(reading)).toBe(true);
		expect(reading).toContain("Reading which commits only");
		const failed = dialog(worktree(), { outcome: "failed", message: "Git could not say." });
		expect(off(failed)).toBe(true);
		expect(failed).toContain("Git could not say.");
		const changed = dialog(worktree(), { ...shown, changed: true });
		expect(off(changed)).toBe(true);
		expect(changed).toContain(ALIGN_BLOCKED);
	});

	test("runs what it shows: nothing until the branch is read, and then the target as read", async () => {
		const { worktree, read } = await setUp(null);
		const shown = alignmentOf(await read(), new Date());
		expect(targetOf("align", worktree(), { state: "reading" })).toBeNull();
		expect(targetOf("align", worktree(), { state: "failed", message: "No." })).toBeNull();
		expect(targetOf("align", worktree(), shown)).toBe((shown as Extract<typeof shown, { state: "read" }>).target);
	});

	test("the toast offers Undo only for a run that worked and kept a backup", () => {
		const undo = { repository: REPOSITORY, branch: "x", commit: "a", backup: "backup/x-20261228-101112", backupCommit: "b", checkout: PATH };
		const action = { label: "Undo", title: "Runs git", run: () => {} };
		const worked = { ok: true as const, toast: "Aligned" };
		const failed = { ok: false as const, failure: { command: null, diagnostic: "No.", output: null } };
		expect(withUndo(worked, undo, () => action)).toEqual({ ...worked, action });
		expect(withUndo(worked, null, () => action)).toBe(worked);
		expect(withUndo(failed, undo, () => action)).toBe(failed);
	});

	test("names at most the commits that were read, and counts the rest", () => {
		const own = { count: 3, listed: [{ commit: "a".repeat(40), subject: "One" }] };
		expect(describeOwnCommits(own, "x", "origin/x", "backup/x-20261228-101112")).toMatchObject({ lines: [{ short: "aaaaaaa", subject: "One" }], more: "and 2 more" });
	});
});

describe("Align in the mock engine", () => {
	test("levels the row by itself, and Undo from the toast puts the commits back", async () => {
		const { store, worktree, read, align } = await setUp(null);
		const before = worktree().sync;
		const result = await align(await read());
		expect(result).toMatchObject({ outcome: "done", moved: true, aligned: { backup: { branch: `backup/${BRANCH}-20261228-101112` } } });
		expect(worktree().sync).toMatchObject({ ahead: 0, behind: 0 });
		const { backup, commit, branch } = (result as Extract<typeof result, { outcome: "done" }>).aligned!;
		const undo = store.undoAction({ repository: REPOSITORY, branch, commit, backup: backup!.branch, backupCommit: backup!.commit, checkout: PATH });
		expect(undo).toMatchObject({ label: "Undo", title: expect.stringContaining("git reset --keep") });
		undo.run();
		await until(() => JSON.stringify(worktree().sync) === JSON.stringify(before));
		expect(worktree().sync).toEqual(before);
	});

	test("ends as chosen, and leaves the row as it was when it did not work", async () => {
		const { engine, worktree, read, align } = await setUp();
		const before = worktree().sync;
		const endings: [SyncEnding, string][] = [["fetch-failed", "failed"], ["local-changes", "refused"], ["failed", "failed"]];
		for (const [ending, outcome] of endings) {
			engine.endSyncActions(ending);
			expect((await align(await read())).outcome).toBe(outcome as "failed");
			expect(worktree().sync).toEqual(before);
		}
		const stale = { ...await read(), commit: "f".repeat(40) };
		expect(await align(stale)).toMatchObject({ outcome: "failed", ran: false });
		engine.setChanges(PATH, { modified: ["a.ts"] });
		expect(await align(await read())).toMatchObject({ outcome: "refused", reason: "local-changes" });
	});

	test("a submission hands the toast's action on", async () => {
		const seen: unknown[] = [];
		const action = { label: "Undo", title: "Runs git", run: () => {} };
		await createSubmission((...all) => seen.push(all)).submit(async () => ({ ok: true, toast: "Aligned", action }));
		expect(seen).toEqual([["Aligned", false, action]]);
	});
});
