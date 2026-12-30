import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SyncActionDialogView } from "../src/mainview/components/SyncActionDialog";
import { WorktreeRow } from "../src/mainview/components/WorktreeRow";
import { replacementOf } from "../src/mainview/components/sync-action-dialog-parts";
import { createMockEngine } from "../src/mainview/engine/mock";
import type { SyncEnding } from "../src/mainview/engine/mock-sync";
import { paletteEntries } from "../src/mainview/palette";
import { createAppStore } from "../src/mainview/store/store";
import { describeReplacedCommits, describeRowSyncControls, describeSyncRefusalNote, presentSyncResult, syncMenuEntries } from "../src/mainview/sync-action-format";
import { worktreeMenuChoice, worktreeMenuItems } from "../src/mainview/worktree-menu-format";
import { syncButtons } from "../src/phone/commit-plan";
import { type ForcePushRead, forcePushTargetOf } from "../src/shared/force-push";
import type { Worktree } from "../src/shared/model";
import { readSyncParams } from "../src/shared/phone/write-params";
import { LEASE_UNSUPPORTED_MESSAGE, readPublishResult } from "../src/shared/timber-publish";
import { pullsInsteadOfRebase } from "../src/shared/fallback-base";

const REPOSITORY = "/work/timber";
const BRANCH = "fix/macos-portability";
const PATH = "/work/timber-worktrees/fix-macos-portability";
const IDLE = { running: false, failure: null };
type Read = Extract<ForcePushRead, { outcome: "read" }>;

/** Waits for what the store does by itself. The test's own time limit ends a wait for what never comes. */
async function until(done: () => boolean): Promise<void> {
	while (!done()) await Bun.sleep(1);
}

async function setUp(by: "them" | "you" | null = "you") {
	const engine = createMockEngine();
	engine.rewriteUpstream(REPOSITORY, BRANCH, by);
	const store = createAppStore(engine);
	store.start();
	await until(() => store.getState().repositories.some(each => each.path === REPOSITORY));
	const worktree = () => store.getState().repositories.find(each => each.path === REPOSITORY)!.worktrees.find(each => each.path === PATH)!;
	const read = async () => await store.readForcePush({ repository: REPOSITORY, worktree: PATH }) as Read;
	const push = async (shown: Read) => store.runSyncAction({ action: "force-push", repository: REPOSITORY, worktree: PATH, target: forcePushTargetOf(shown) });
	return { engine, store, worktree, read, push };
}

const row = (worktree: Worktree) => renderToStaticMarkup(<WorktreeRow worktree={worktree} selected={false} onSelect={() => {}} onSyncAction={() => {}} />);
const dialog = (worktree: Worktree, read: ForcePushRead | null) => renderToStaticMarkup(
	<SyncActionDialogView
		action="force-push" worktree={worktree} path={worktree.path} result={null} submission={IDLE} onSubmit={() => {}} onClose={() => {}}
		replacement={read === null ? { state: "reading" } : replacementOf(read)}
	/>,
);

describe("where Force push is offered", () => {
	test("the row shows it only for a branch rewritten here; the menu and the palette list it for any diverged branch", async () => {
		for (const by of ["them", "you", null] as const) {
			const { store, worktree } = await setUp(by);
			const markup = row(worktree());
			expect(markup.includes(">Force push</button>")).toBe(by === "you");
			expect(markup.includes("with-force-push")).toBe(by === "you");
			expect(worktreeMenuItems(worktree()).map(item => item.id)).toContain("sync:force-push");
			expect(worktreeMenuChoice(REPOSITORY, worktree(), "sync:force-push")).toEqual({ kind: "sync-action", action: "force-push", repository: REPOSITORY, worktree: worktree().id });
			store.select(worktree().id);
			expect(paletteEntries(store.getState()).filter(entry => entry.id === "action:sync:force-push").map(entry => entry.label)).toEqual(["Force push"]);
		}
	});

	test("is not listed for the default branch", async () => {
		const { engine, store } = await setUp();
		engine.rewriteUpstream(REPOSITORY, "main", "you");
		await until(() => {
			const sync = store.getState().repositories.find(each => each.path === REPOSITORY)!.worktrees[0]!.sync;
			return sync?.kind === "tracking" && sync.ahead > 0;
		});
		const main = store.getState().repositories.find(each => each.path === REPOSITORY)!.worktrees[0]!;
		expect(syncMenuEntries(main).map(entry => entry.action)).not.toContain("force-push");
	});

	test("with no cached default branch, main waits for a fetch, and then the remote's answer decides", async () => {
		for (const remoteDefault of ["main", "develop"]) {
			const { engine, store } = await setUp();
			const main = () => store.getState().repositories.find(each => each.path === REPOSITORY)!.worktrees[0]!;
			const offered = () => syncMenuEntries(main()).map(entry => entry.action).includes("force-push");
			engine.forgetRemoteHead(REPOSITORY, remoteDefault);
			engine.rewriteUpstream(REPOSITORY, "main", "you");
			await until(() => { const sync = main().sync; return sync?.kind === "tracking" && sync.ahead > 0; });
			expect(offered()).toBe(false);
			await engine.fetchNow(REPOSITORY);
			if (remoteDefault === "main") {
				await Bun.sleep(20);
				expect(offered()).toBe(false);
				continue;
			}
			await until(offered);
			const shown = await store.readForcePush({ repository: REPOSITORY, worktree: main().path }) as Read;
			expect(await store.runSyncAction({ action: "force-push", repository: REPOSITORY, worktree: main().path, target: forcePushTargetOf(shown) })).toMatchObject({ outcome: "done" });
		}
	});

	test("steps aside on the row, and is off in the menu, while a pull runs", async () => {
		const { worktree } = await setUp();
		const pulling = { pullAsks: true, pulling: true, pushAsks: true, pushing: false };
		expect(describeRowSyncControls(worktree(), pulling).map(control => control.action)).not.toContain("force-push");
		expect(syncMenuEntries(worktree(), pulling).find(entry => entry.action === "force-push")?.busyReason).toBe("Pulling now.");
	});

	test("always opens its dialog, also where Push does not ask", async () => {
		const { engine, store, worktree } = await setUp();
		await store.savePreferences({ push: { ask: false, skip: [] } });
		store.openDialog({ kind: "sync-action", action: "force-push", repository: REPOSITORY, worktree: worktree().id });
		expect(store.getState().dialog).toMatchObject({ kind: "sync-action", action: "force-push" });
		expect(engine.syncActionRequests()).toEqual([]);
	});

	test("the phone does not offer it, and a phone that asks for it is refused", async () => {
		const { worktree, read } = await setUp();
		expect(syncButtons(worktree())).toEqual([]);
		const target = forcePushTargetOf(await read());
		expect(() => readSyncParams({ action: "force-push", repository: REPOSITORY, worktree: PATH, target })).toThrow("action as pull or push");
	});
});

describe("Pull in Rebase's place with no cached default branch", () => {
	test("Rebase stays before a fetch, and after it the remote's answer decides", async () => {
		for (const remoteDefault of ["main", "develop"]) {
			const { engine, store } = await setUp();
			const repository = () => store.getState().repositories.find(each => each.path === REPOSITORY)!;
			const pulls = () => pullsInsteadOfRebase(repository(), repository().worktrees[0]!);
			expect(pulls()).toBe(true);
			engine.forgetRemoteHead(REPOSITORY, remoteDefault);
			await until(() => repository().fallbackBase === null);
			expect(pulls()).toBe(false);
			await engine.fetchNow(REPOSITORY);
			await until(() => repository().fallbackBase === `refs/remotes/origin/${remoteDefault}`);
			expect(pulls()).toBe(remoteDefault === "main");
		}
	});
});

describe("the Force push dialog", () => {
	test("shows the command with the full lease and the commits it replaces", async () => {
		const { worktree, read } = await setUp();
		const shown = await read();
		const markup = dialog(worktree(), shown);
		expect(markup).toContain(`timber publish --force-with-lease=${shown.lease} --result-file`);
		expect(markup).toContain("3 commits on origin/fix/macos-portability will be replaced:");
		expect(markup).toContain('aria-label="Commits that will be replaced"');
		expect(markup).not.toContain("Warning:");
	});

	test("warns of commits that were never in the branch, and marks them", async () => {
		const { worktree, read } = await setUp("them");
		const markup = dialog(worktree(), await read());
		expect(markup).toContain("Warning: 3 commits on origin/fix/macos-portability were never in fix/macos-portability");
		expect(markup).toContain("<strong>Never in fix/macos-portability: </strong>");
	});

	test("cannot be submitted while it reads, or when the read failed", async () => {
		const { worktree } = await setUp();
		for (const read of [null, { outcome: "failed", message: "Git could not say." } as const]) {
			const markup = dialog(worktree(), read);
			expect(markup).toContain("Nothing to run");
			expect(markup).toMatch(/<button type="submit"[^>]*disabled/);
		}
	});

	test("counts what the list does not name, and says so when there is nothing to replace", () => {
		const base = { outcome: "read", branch: "feat", commit: "a".repeat(40), remote: "origin", upstreamRef: "refs/remotes/origin/feat", lease: "b".repeat(40) } as const;
		const listed = [{ commit: "c".repeat(40), subject: "One" }];
		expect(describeReplacedCommits({ ...base, replaced: { count: 3, listed }, unseen: { count: 1, listed } })).toMatchObject({
			text: "3 commits on origin/feat will be replaced:", more: "and 2 more",
			warning: "Warning: 1 commit on origin/feat was never in feat, as far as Git's reflog says. Force push removes it from origin/feat.",
		});
		const none = { count: 0, listed: [] };
		expect(describeReplacedCommits({ ...base, replaced: none, unseen: none }).text).toBe("origin/feat has no commits that feat lacks, so nothing is replaced.");
	});
});

describe("how a force push ends", () => {
	const ending = async (ended: SyncEnding) => {
		const { engine, worktree, read, push } = await setUp();
		const shown = await read();
		engine.endSyncActions(ended);
		const result = await push(shown);
		return { result, worktree };
	};

	test("one that worked says commits were replaced, and the row is level", async () => {
		const { result, worktree } = await ending("force-pushed");
		expect(presentSyncResult("force-push", BRANCH, `origin/${BRANCH}`, result)).toEqual({ ok: true, toast: `Force pushed ${BRANCH} to origin/${BRANCH}, replacing commits there.`, problem: false });
		expect(worktree().sync).toMatchObject({ ahead: 0, behind: 0 });
	});

	test("says neutrally what happened when nothing was replaced", () => {
		const done = { outcome: "done", action: "force-push", fetchFailure: null } as const;
		expect(presentSyncResult("force-push", "feat", "origin/feat", { ...done, moved: true })).toMatchObject({ toast: "Pushed feat to origin/feat." });
		expect(presentSyncResult("force-push", "feat", "origin/feat", { ...done, moved: false })).toMatchObject({ toast: "origin/feat is already at the commit of feat." });
	});

	test("a refusal keeps Timber's words under a note that fits any refusal", async () => {
		const { result, worktree } = await ending("lease-moved");
		expect(result).toMatchObject({ outcome: "refused", reason: "timber-refused" });
		expect(result.outcome === "refused" && result.failure.diagnostic).toContain("is no longer at");
		expect(describeSyncRefusalNote(result)).toBe("Timber refused, so nothing was pushed. If the remote branch moved, fetch, then open Force push again to see its commits.");
		expect(worktree().sync).toMatchObject({ ahead: 3, behind: 3 });
	});

	test("an older Timber and an unreachable remote are failures", async () => {
		expect((await ending("old-timber")).result).toMatchObject({ outcome: "failed", failure: { diagnostic: LEASE_UNSUPPORTED_MESSAGE } });
		expect((await ending("offline")).result).toMatchObject({ outcome: "failed", action: "force-push" });
	});

	test("only Force push reads an unknown option as an old Timber, and the record says whether commits were replaced", () => {
		const unknown = `error: unknown option '--force-with-lease=${"b".repeat(40)}'`;
		const run = { command: "timber publish", result: { outcome: "failed", diagnostic: "no result", record: null }, output: { text: unknown, truncated: false } } as const;
		expect(readPublishResult(run, PATH, "force-push")).toMatchObject({ failure: { diagnostic: LEASE_UNSUPPORTED_MESSAGE } });
		expect(readPublishResult(run, PATH)).toMatchObject({ action: "push", failure: { diagnostic: "no result" } });
		const published = (forced: boolean) => ({ ...run, result: { outcome: "succeeded", record: { repository: null, worktree: null, materialized: false, fields: { publish: { result: "published", remote: "origin", upstream: "origin/x", pushedCommit: null, forced } } } } }) as const;
		expect(readPublishResult(published(true), PATH, "force-push")).toEqual({ outcome: "done", action: "force-push", moved: true, fetchFailure: null, replaced: true });
		expect(readPublishResult(published(false), PATH, "force-push")).toEqual({ outcome: "done", action: "force-push", moved: true, fetchFailure: null });
	});
});
