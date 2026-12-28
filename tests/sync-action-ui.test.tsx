import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SyncActionDialogView, type SyncActionDialogViewProps } from "../src/mainview/components/SyncActionDialog";
import { SyncActionButton, WorktreeRow } from "../src/mainview/components/WorktreeRow";
import { createMockEngine, sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import type { SyncEnding } from "../src/mainview/engine/mock-sync";
import { createAppStore } from "../src/mainview/store/store";
import {
	actionTargetOfWorktree, describeRowSyncControls, describeSyncCommands, describeSyncControls, describeSyncIntro, describeSyncRefusalNote, presentPublishResult, presentSyncResult, pullInsteadOfRebase, syncMenuEntries,
} from "../src/mainview/sync-action-format";
import { worktreeMenuChoice, worktreeMenuItems } from "../src/mainview/worktree-menu-format";
import { BEING_REMOVED_REASON } from "../src/mainview/done-format";
import type { SyncState, TimberStatus, Worktree } from "../src/shared/model";
import { NO_UPSTREAM, type SyncActionResult } from "../src/shared/sync-actions";
import { paletteEntries } from "../src/mainview/palette";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};

const target = { remote: "origin", upstreamRef: "refs/remotes/origin/feat/x" };
const tracking = (ahead: number, behind: number, extra: Partial<Extract<SyncState, { kind: "tracking" }>> = {}): SyncState =>
	({ kind: "tracking", upstream: "origin/feat/x", ahead, behind, ...target, ...extra });

const behind: Worktree = {
	id: "/work/app/.git\0verified\0/work/app-worktrees/feat-x",
	path: "/work/app-worktrees/feat-x",
	canonicalPath: "/work/app-worktrees/feat-x",
	branch: "feat/x",
	head: "1234567890abcdef1234567890abcdef12345678",
	primary: false,
	detached: false,
	locked: false,
	prunable: false,
	pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] },
	base: null,
	issue: null,
	sync: tracking(0, 3),
	baseCounts: null,
};

const renderRow = (worktree: Worktree, withAction = true, removing = false) => renderToStaticMarkup(
	<WorktreeRow
		worktree={worktree}
		selected={false}
		onSelect={() => {}}
		removal={removing ? { kind: "running" } as never : null}
		{...(withAction ? { onSyncAction: () => {} } : {})}
	/>,
);

describe("the Pull control on a row", () => {
	test("a branch that is behind and not ahead gets a Pull control with its count, beside the row's button, not inside it", () => {
		const markup = renderRow(behind);
		const control = /<span class="row-sync"><button type="button" class="sync behind row-sync-button" aria-haspopup="dialog" aria-label="([^"]+)" title="([^"]+)">(.*?)<\/button><\/span>/.exec(markup);
		expect(control).not.toBeNull();
		expect(control![1]).toBe("Pull 3 commits into feat/x from origin/feat/x");
		expect(control![3]!.replace(/<svg.*?<\/svg>/, "")).toBe("3");
		// The row's own button ends before the control starts: a button is never inside another.
		const rowButton = markup.indexOf("<button type=\"button\" class=\"row\"");
		const rowEnd = markup.indexOf("</button>", rowButton);
		expect(markup.indexOf("row-sync")).toBeGreaterThan(rowEnd);
		// The count is drawn once: the marker it replaces is not drawn inside the row, and its sentence stays in the description.
		expect(markup.match(/class="sync behind/g)?.length).toBe(1);
		expect(markup).toContain("3 commits to pull from origin/feat/x, as of the last fetch.");
		expect(markup).toContain("row-item with-sync");
	});

	test("without a way to act, the behind count stays a marker", () => {
		const markup = renderRow(behind, false);
		expect(markup).not.toContain("row-sync");
		expect(markup).toContain("<span class=\"sync behind\"");
	});

	test("is not offered for a diverged, level, force-pushed, gone, unpublished, or detached branch, nor while Timber removes the worktree", () => {
		const cases: Worktree[] = [
			{ ...behind, sync: tracking(1, 3) },
			{ ...behind, sync: tracking(0, 0) },
			{ ...behind, sync: tracking(0, 3, { forcePushed: { at: 5 } }) },
			{ ...behind, sync: { kind: "gone", upstream: "origin/feat/x" } },
			{ ...behind, sync: { kind: "unpublished" } },
			{ ...behind, branch: null, detached: true, sync: null },
		];
		for (const worktree of cases) {
			expect(describeSyncControls(worktree).filter(control => control.action !== "align")).toEqual([]);
			expect(renderRow(worktree)).not.toContain("row-sync");
		}
		expect(renderRow(behind, true, true)).not.toContain("row-sync");
	});
});

describe("Pull in the worktree menu", () => {
	test("comes before Done while it applies, and opens the dialog for the row's worktree", () => {
		expect(worktreeMenuItems(behind).map(item => item.id)).toEqual(["rebase", "sync:pull", "copy-path", "show-in-file-manager", "open-terminal", "run-setup", "start-workflow", "done"]);
		expect(worktreeMenuItems(behind)[1]).toMatchObject({ label: "Pull", disabled: false, note: null });
		expect(worktreeMenuChoice("/work/app", behind, "sync:pull")).toEqual({ kind: "sync-action", action: "pull", repository: "/work/app", worktree: behind.id });
	});

	test("is not listed when it does not apply, and is off while Timber removes the worktree", () => {
		const diverged = { ...behind, sync: tracking(1, 3) };
		expect(worktreeMenuItems(diverged).map(item => item.id)).toEqual(["rebase", "sync:align", "copy-path", "show-in-file-manager", "open-terminal", "run-setup", "start-workflow", "done"]);
		expect(worktreeMenuChoice("/work/app", diverged, "sync:pull")).toBeNull();
		expect(worktreeMenuItems(behind, true)[1]).toMatchObject({ id: "sync:pull", disabled: true, note: BEING_REMOVED_REASON });
		expect(worktreeMenuChoice("/work/app", behind, "sync:pull", true)).toBeNull();
	});
});

describe("the Pull dialog", () => {
	const view = (props: Partial<SyncActionDialogViewProps> = {}) => renderToStaticMarkup(
		<SyncActionDialogView action="pull" worktree={behind} path={behind.path} result={null} submission={{ running: false, failure: null }} onSubmit={() => {}} onClose={() => {}} {...props} />,
	);

	test("shows both commands before they run, and says the second runs even when the fetch fails", () => {
		expect(describeSyncCommands("pull", target, behind.path)).toEqual({
			command: "git fetch origin",
			followUps: [{ note: "Then, even when the fetch fails, on the commits fetched last:", command: "git merge --ff-only --no-autostash refs/remotes/origin/feat/x" }],
		});
		const markup = view();
		expect(markup).toContain("Pull feat/x");
		expect(markup).toContain("<pre class=\"dialog-command\" aria-label=\"Command that will run\">git fetch origin</pre>");
		expect(markup).toContain("git merge --ff-only --no-autostash refs/remotes/origin/feat/x");
		expect(markup).toContain(`Both commands run in ${behind.path}.`);
		expect(markup).toContain("never makes a merge commit");
	});

	test("a diverged branch's refusal shows Git's words and points to Rebase", () => {
		const refused: SyncActionResult = {
			outcome: "refused", action: "pull", reason: "diverged", fetchFailure: null,
			failure: { command: "git merge --ff-only --no-autostash refs/remotes/origin/feat/x", diagnostic: "fatal: Not possible to fast-forward, aborting.", output: null },
		};
		const markup = view({ result: refused, submission: { running: false, failure: refused.failure } });
		expect(markup).toContain("fatal: Not possible to fast-forward, aborting.");
		expect(markup).toContain("Rebase it onto its upstream");
		expect(describeSyncRefusalNote({ ...refused, reason: "local-changes" })).toContain("your files are as they were");
	});

	test("where Pull takes Rebase's place, a diverged branch's refusal does not point to Rebase", () => {
		const refused: SyncActionResult = {
			outcome: "refused", action: "pull", reason: "diverged", fetchFailure: null,
			failure: { command: "git merge --ff-only --no-autostash refs/remotes/origin/feat/x", diagnostic: "fatal: Not possible to fast-forward, aborting.", output: null },
		};
		const markup = view({ result: refused, rebaseOffered: false, submission: { running: false, failure: refused.failure } });
		expect(markup).toContain("fatal: Not possible to fast-forward, aborting.");
		expect(markup).toContain("decide in a terminal");
		expect(markup).not.toContain("Rebase it onto its upstream");
		expect(describeSyncRefusalNote({ ...refused, reason: "local-changes" }, false)).toContain("your files are as they were");
	});

	test("a worktree that left the list, or lost its upstream, runs nothing", () => {
		expect(view({ worktree: null })).toContain("Nothing was run.");
		expect(view({ worktree: { ...behind, sync: { kind: "unpublished" } } })).toContain("Nothing to run");
	});

	test("a pull that worked closes with a toast, which says when the fetch failed and is then marked as a problem", () => {
		expect(presentSyncResult("pull", "feat/x", "origin/feat/x", { outcome: "done", action: "pull", moved: true, fetchFailure: null }))
			.toEqual({ ok: true, toast: "Pulled origin/feat/x into feat/x.", problem: false });
		const offline = presentSyncResult("pull", "feat/x", "origin/feat/x", { outcome: "done", action: "pull", moved: true, fetchFailure: { kind: "offline", message: "Could not resolve host: example.com", at: 1 } });
		expect(offline).toMatchObject({ ok: true, problem: true });
		if (!offline.ok) throw new Error("unreachable");
		expect(offline.toast).toContain("The fetch failed, so these are the commits fetched last. Git said: Could not resolve host: example.com");
	});
});

describe("a pull through the store and the mock engine", () => {
	const TIMBER = "/work/timber";
	const main = sampleRepositories[0]!.worktrees.find(worktree => worktree.primary)!;

	async function started(ending: SyncEnding = "pulled") {
		const engine = createMockEngine(structuredClone(sampleRepositories), sampleTimberStatuses.ready);
		engine.endSyncActions(ending);
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		return { store, engine };
	}
	const listed = (store: Awaited<ReturnType<typeof started>>["store"]) => store.getState().repositories[0]!.worktrees.find(worktree => worktree.id === main.id)!;

	test("the sample's main branch is behind, so it offers Pull", () => {
		expect(main.sync).toMatchObject({ kind: "tracking", behind: 2, ahead: 0, remote: "origin", upstreamRef: "refs/remotes/origin/main" });
		expect(describeSyncControls(main).map(control => control.action)).toEqual(["pull"]);
	});

	test("the row's counts follow a pull without a manual refresh", async () => {
		const { store, engine } = await started();
		const request = { action: "pull" as const, repository: TIMBER, worktree: main.path, target: { remote: "origin", upstreamRef: "refs/remotes/origin/main" } };
		expect(await store.runSyncAction(request)).toEqual({ outcome: "done", action: "pull", moved: true, fetchFailure: null });
		expect(listed(store).sync).toMatchObject({ behind: 0, ahead: 0 });
		expect(describeSyncControls(listed(store))).toEqual([]);
		expect(engine.syncActionRequests()).toEqual([request]);
	});

	test("each ending the mock acts out", async () => {
		const request = { action: "pull" as const, repository: TIMBER, worktree: main.path, target: { remote: "origin", upstreamRef: "refs/remotes/origin/main" } };
		const fetchFailed = await started("fetch-failed");
		expect(await fetchFailed.store.runSyncAction(request)).toMatchObject({ outcome: "done", fetchFailure: { kind: "offline" } });
		expect(listed(fetchFailed.store).sync).toMatchObject({ behind: 0 });
		for (const ending of ["diverged", "local-changes"] as const) {
			const { store } = await started(ending);
			expect(await store.runSyncAction(request)).toMatchObject({ outcome: "refused", reason: ending });
			expect(listed(store).sync).toMatchObject({ behind: 2 });
		}
		const failed = await started("failed");
		expect(await failed.store.runSyncAction(request)).toMatchObject({ outcome: "failed", ran: true });
		// The upstream the commands named is not the branch's now: nothing runs.
		const moved = await started();
		expect(await moved.store.runSyncAction({ ...request, target: { remote: "origin", upstreamRef: "refs/remotes/origin/other" } })).toMatchObject({ outcome: "failed", ran: false });
		expect(listed(moved.store).sync).toMatchObject({ behind: 2 });
	});
});

const ahead: Worktree = { ...behind, sync: tracking(2, 0) };

describe("the Push control on a row", () => {
	test("a branch that is ahead and not behind gets a Push control with its count, in place of the ahead marker", () => {
		const markup = renderRow(ahead);
		const control = /<span class="row-sync"><button type="button" class="sync ahead row-sync-button" aria-haspopup="dialog" aria-label="([^"]+)" title="([^"]+)">(.*?)<\/button><\/span>/.exec(markup);
		expect(control).not.toBeNull();
		expect(control![1]).toBe("Push 2 commits from feat/x to origin/feat/x");
		expect(control![2]).toBe("2 commits to push to origin/feat/x. Click to see the Timber command, then push.");
		expect(control![3]!.replace(/<svg.*?<\/svg>/, "")).toBe("2");
		// The ahead count is drawn once, and its sentence stays in the row's description.
		expect(markup.match(/class="sync ahead/g)?.length).toBe(1);
		expect(markup).toContain("2 commits to push to origin/feat/x, as of the last fetch.");
	});

	test("without a way to act, the ahead count stays a marker", () => {
		expect(renderRow(ahead, false)).toContain("<span class=\"sync ahead\"");
	});

	test("is not offered for a behind, diverged, level, force-pushed, gone, unpublished, or detached branch, nor while Timber removes the worktree", () => {
		const cases: Worktree[] = [
			behind,
			{ ...behind, sync: tracking(1, 3) },
			{ ...behind, sync: tracking(0, 0) },
			{ ...behind, sync: tracking(2, 0, { forcePushed: { at: 5 } }) },
			{ ...behind, sync: { kind: "gone", upstream: "origin/feat/x" } },
			{ ...behind, sync: { kind: "unpublished" } },
			{ ...behind, branch: null, detached: true, sync: null },
		];
		for (const worktree of cases) {
			expect(describeSyncControls(worktree).map(control => control.action)).not.toContain("push");
			expect(renderRow(worktree)).not.toContain("sync ahead row-sync-button");
		}
		expect(renderRow(ahead, true, true)).not.toContain("row-sync");
	});
});

describe("Push in the worktree menu", () => {
	test("comes before Done while it applies, and opens the dialog for the row's worktree", () => {
		expect(worktreeMenuItems(ahead).map(item => item.id)).toEqual(["rebase", "sync:push", "copy-path", "show-in-file-manager", "open-terminal", "run-setup", "start-workflow", "done"]);
		expect(worktreeMenuItems(ahead)[1]).toMatchObject({ label: "Push", disabled: false, note: null });
		expect(worktreeMenuChoice("/work/app", ahead, "sync:push")).toEqual({ kind: "sync-action", action: "push", repository: "/work/app", worktree: ahead.id });
	});

	test("is not listed for a branch that is behind or diverged, and is off while Timber removes the worktree", () => {
		expect(worktreeMenuItems(behind).map(item => item.id)).toEqual(["rebase", "sync:pull", "copy-path", "show-in-file-manager", "open-terminal", "run-setup", "start-workflow", "done"]);
		expect(worktreeMenuChoice("/work/app", behind, "sync:push")).toBeNull();
		expect(worktreeMenuItems({ ...behind, sync: tracking(1, 3) }).map(item => item.id)).toEqual(["rebase", "sync:align", "copy-path", "show-in-file-manager", "open-terminal", "run-setup", "start-workflow", "done"]);
		expect(worktreeMenuItems(ahead, true)[1]).toMatchObject({ id: "sync:push", disabled: true, note: BEING_REMOVED_REASON });
		expect(worktreeMenuChoice("/work/app", ahead, "sync:push", true)).toBeNull();
	});
});

describe("the Push dialog", () => {
	const view = (props: Partial<SyncActionDialogViewProps> = {}) => renderToStaticMarkup(
		<SyncActionDialogView action="push" worktree={ahead} path={ahead.path} result={null} submission={{ running: false, failure: null }} onSubmit={() => {}} onClose={() => {}} {...props} />,
	);

	test("shows the timber publish command before it runs", () => {
		expect(describeSyncCommands("push", target, ahead.path)).toEqual({ command: `timber publish --result-file <temporary file> -- ${ahead.path}`, followUps: [] });
		const markup = view();
		expect(markup).toContain("Push feat/x");
		expect(markup).toContain(`<pre class="dialog-command" aria-label="Command that will run">timber publish --result-file &lt;temporary file&gt; -- ${ahead.path}</pre>`);
		expect(markup).toContain("2 commits ahead of origin/feat/x.");
		expect(markup).toContain("never force-pushes, never asks for a password");
	});

	test("a refusal or a failure shows Timber's words", () => {
		const command = `timber publish --result-file <temporary file> -- ${ahead.path}`;
		const refused: SyncActionResult = {
			outcome: "refused", action: "push", reason: "timber-refused", fetchFailure: null,
			failure: { command, diagnostic: "The remote branch origin/feat/x has moved on: it has commits this branch does not contain.", output: null },
		};
		const refusedMarkup = view({ result: refused, submission: { running: false, failure: refused.failure } });
		expect(refusedMarkup).toContain("Could not push");
		expect(refusedMarkup).toContain("has moved on");
		expect(refusedMarkup).toContain("Timber refused, so nothing was pushed and no branch changed.");
		const failed: SyncActionResult = { outcome: "failed", action: "push", ran: true, failure: { command, diagnostic: "Git push to origin/feat/x failed (network, remote, hook or another Git error).", output: null } };
		expect(view({ result: failed, submission: { running: false, failure: failed.failure } })).toContain("Git push to origin/feat/x failed");
		expect(describeSyncRefusalNote(failed)).toBeNull();
	});

	test("a push that worked closes with a toast", () => {
		expect(presentSyncResult("push", "feat/x", "origin/feat/x", { outcome: "done", action: "push", moved: true, fetchFailure: null }))
			.toEqual({ ok: true, toast: "Pushed feat/x to origin/feat/x.", problem: false });
		expect(presentSyncResult("push", "feat/x", "origin/feat/x", { outcome: "done", action: "push", moved: false, fetchFailure: null }))
			.toEqual({ ok: true, toast: "origin/feat/x already has every commit of feat/x.", problem: false });
	});
});

describe("a push through the store and the mock engine", () => {
	const TIMBER = "/work/timber";
	const lookup = sampleRepositories[0]!.worktrees.find(worktree => worktree.branch === "feat/github-issue-lookup")!;
	const request = { action: "push" as const, repository: TIMBER, worktree: lookup.path, target: { remote: "origin", upstreamRef: "refs/remotes/origin/feat/github-issue-lookup" } };

	async function started(ending: SyncEnding = "pushed", timber: TimberStatus = sampleTimberStatuses.ready) {
		const engine = createMockEngine(structuredClone(sampleRepositories), timber);
		engine.endSyncActions(ending);
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		return { store, engine };
	}
	const listed = (store: Awaited<ReturnType<typeof started>>["store"]) => store.getState().repositories[0]!.worktrees.find(worktree => worktree.id === lookup.id)!;

	test("the sample's feat/github-issue-lookup is ahead, so it offers Push", () => {
		expect(lookup.sync).toMatchObject({ kind: "tracking", ahead: 2, behind: 0 });
		expect(describeSyncControls(lookup).map(control => control.action)).toEqual(["push"]);
	});

	test("the row's counts follow a push without a manual refresh, and the control goes", async () => {
		const { store, engine } = await started();
		expect(await store.runSyncAction(request)).toEqual({ outcome: "done", action: "push", moved: true, fetchFailure: null });
		expect(listed(store).sync).toMatchObject({ ahead: 0, behind: 0 });
		expect(describeSyncControls(listed(store))).toEqual([]);
		expect(engine.syncActionRequests()).toEqual([request]);
	});

	test("a refusal or a failure, offline included, leaves the counts as they were", async () => {
		for (const ending of ["remote-moved", "offline", "sign-in", "failed"] as const) {
			const { store } = await started(ending);
			const result = await store.runSyncAction(request);
			expect(result.outcome).toBe(ending === "remote-moved" ? "refused" : "failed");
			if (result.outcome === "done") throw new Error("unreachable");
			expect(result.failure.command).toBe(`timber publish --result-file <temporary file> -- ${lookup.path}`);
			expect(listed(store).sync).toMatchObject({ ahead: 2, behind: 0 });
		}
	});

	test("a pull ending does not decide a push, nor a push ending a pull", async () => {
		const { store } = await started("diverged");
		expect(await store.runSyncAction(request)).toMatchObject({ outcome: "done", action: "push" });
		const main = sampleRepositories[0]!.worktrees.find(worktree => worktree.primary)!;
		const pushEnding = await started("remote-moved");
		expect(await pushEnding.store.runSyncAction({ action: "pull", repository: TIMBER, worktree: main.path, target: { remote: "origin", upstreamRef: "refs/remotes/origin/main" } }))
			.toMatchObject({ outcome: "done", action: "pull" });
	});

	test("runs nothing when Timber is not ready", async () => {
		const { store } = await started("pushed", sampleTimberStatuses["not-found"]);
		expect(await store.runSyncAction(request)).toMatchObject({ outcome: "failed", action: "push", ran: false, failure: { diagnostic: "Timber is not ready. Nothing was run." } });
	});
});

/** The sample worktree that is ahead of its upstream and not behind. */
const feature = sampleRepositories[0]!.worktrees.find(worktree => worktree.sync?.kind === "tracking" && worktree.sync.ahead > 0 && worktree.sync.behind === 0)!;

describe("Pull without its dialog", () => {
	const TIMBER = "/work/timber";
	const main = sampleRepositories[0]!.worktrees.find(worktree => worktree.primary)!;
	const pullRequest = { kind: "sync-action" as const, action: "pull" as const, repository: TIMBER, worktree: main.id };

	async function started(pull: { ask: boolean; skip: string[] }, ending: SyncEnding = "pulled") {
		const engine = createMockEngine(structuredClone(sampleRepositories), sampleTimberStatuses.ready);
		engine.endSyncActions(ending);
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		await store.savePreferences({ pull });
		return { store, engine };
	}

	test("the row's control, its menu entry, and the palette say Pull runs at once, and Push still opens its dialog", () => {
		const skipping = { pullAsks: false, pulling: false, pushAsks: true, pushing: false };
		const [pull] = describeSyncControls(behind, skipping);
		expect(pull).toMatchObject({ opensDialog: false, busy: false, title: "3 commits to pull from origin/feat/x, as of the last fetch. Click to pull now, without asking first." });
		expect(describeSyncControls(behind)[0]).toMatchObject({ opensDialog: true, title: "3 commits to pull from origin/feat/x, as of the last fetch. Click to see the commands, then pull." });
		expect(describeSyncControls(ahead, skipping)[0]).toMatchObject({ action: "push", opensDialog: true });
		const markup = renderToStaticMarkup(<WorktreeRow worktree={behind} selected={false} onSelect={() => {}} onSyncAction={() => {}} syncOptions={skipping} />);
		expect(markup).toContain("class=\"sync behind row-sync-button\"");
		expect(markup).not.toContain("aria-haspopup=\"dialog\"");
	});

	const pulling = { pullAsks: false, pulling: true, pushAsks: true, pushing: false };
	const row = (worktree: Worktree, options = pulling, extra: Partial<Parameters<typeof WorktreeRow>[0]> = {}) =>
		renderToStaticMarkup(<WorktreeRow worktree={worktree} selected={false} onSelect={() => {}} onSyncAction={() => {}} syncOptions={options} {...extra} />);
	const pullButton = (markup: string) => /<button type="button" class="sync behind row-sync-button"[^>]*>.*?<\/button>/.exec(markup)?.[0] ?? null;
	const itemClass = (markup: string) => /^<div class="([^"]*)"/.exec(markup)![1]!;

	test("while one runs, the control is busy with the working mark and its count, and the menu entry is off", () => {
		expect(describeSyncControls(behind, pulling)[0]).toMatchObject({ busy: true, title: "Pulling origin/feat/x into feat/x." });
		const button = pullButton(row(behind))!;
		expect(button).toContain("aria-disabled=\"true\"");
		expect(button).toContain("aria-busy=\"true\"");
		expect(button).toContain("status-glyph status-working");
		// The mark takes the arrow's place.
		expect(button.match(/<svg/g)).toHaveLength(1);
		expect(button).toEndWith("</svg>3</button>");
		// The count holds the place, so no other room is kept.
		expect(itemClass(row(behind))).toBe("row-item with-sync");
		const atRest = pullButton(row(behind, { pullAsks: false, pulling: false, pushAsks: true, pushing: false }))!;
		expect(atRest).not.toContain("aria-busy");
		expect(atRest).not.toContain("status-glyph");
		expect(worktreeMenuItems(behind, false, pulling)[1]).toMatchObject({ id: "sync:pull", disabled: true, note: "Pulling now." });
		expect(worktreeMenuChoice("/work/app", behind, "sync:pull", false, pulling)).toBeNull();
	});

	test("a row where no Pull control applies gets the mark alone, only while a pull runs", () => {
		const level = { ...behind, sync: tracking(0, 0) };
		expect(describeRowSyncControls(behind, pulling)).toEqual(describeSyncControls(behind, pulling));
		expect(describeRowSyncControls(level)).toEqual([]);
		expect(describeRowSyncControls(level, pulling)).toEqual([{ action: "pull", text: "", label: "Pulling origin/feat/x into feat/x", title: "Pulling origin/feat/x into feat/x.", opensDialog: false, busy: true, running: true, command: null }]);
		expect(describeRowSyncControls({ ...behind, sync: tracking(2, 0) }, pulling).map(control => [control.action, control.text])).toEqual([["pull", ""], ["push", "2"]]);
		// The list may be read again mid-pull and no longer name an upstream, or a branch.
		for (const worktree of [{ ...behind, sync: null }, { ...behind, sync: { kind: "gone" as const, upstream: "origin/feat/x" } }]) {
			expect(describeRowSyncControls(worktree, pulling).find(control => control.action === "pull")!.title).toBe("Pulling into feat/x.");
		}
		expect(describeRowSyncControls({ ...behind, branch: null }, pulling)).toHaveLength(1);
		// Menus and the palette still list only what applies.
		expect(syncMenuEntries(level, pulling)).toEqual([]);
	});

	test("the mark alone keeps room on the first line, never widening the second, and a diverged branch keeps its markers", () => {
		const level = row({ ...behind, sync: tracking(0, 0) });
		expect(itemClass(level)).toBe("row-item with-mark-room");
		expect(level).toContain("aria-label=\"Pulling origin/feat/x into feat/x\"");
		const diverged = row({ ...behind, sync: tracking(1, 3) });
		expect(itemClass(diverged)).toBe("row-item with-mark-room");
		expect(diverged).toContain("<span class=\"sync behind\"");
		expect(pullButton(diverged)).not.toBeNull();
		// Beside a Push control, the row keeps its room for that and for the mark.
		expect(itemClass(row({ ...behind, sync: tracking(2, 0) }))).toBe("row-item with-sync with-mark-room");
	});

	test("a primary checkout that can pull with no count of its own keeps the room before the pull starts", () => {
		const level: Worktree = { ...behind, primary: true, sync: tracking(0, 0) };
		const idle = { pullAsks: false, pulling: false, pushAsks: true, pushing: false };
		const pullInstead = pullInsteadOfRebase({ fallbackBase: "refs/remotes/origin/feat/x" }, { ...level, base: { kind: "unassigned" } }, idle);
		expect(pullInstead).not.toBeNull();
		expect(itemClass(row(level, idle, { pullInstead }))).toBe("row-item with-mark-room");
		expect(itemClass(row(level, idle))).toBe("row-item");
		expect(row(level, idle, { pullInstead })).not.toContain("row-sync");
	});

	test("a snoozed row shows the mark with no count while a pull runs, in room it kept", () => {
		const snooze = { snoozed: true, note: null };
		const atRest = row(behind, { pullAsks: false, pulling: false, pushAsks: true, pushing: false }, { snooze });
		expect(atRest).not.toContain("row-sync");
		expect(itemClass(atRest)).toBe("row-item snoozed with-mark-room");
		const running = row(behind, pulling, { snooze });
		expect(pullButton(running)).toContain("aria-busy=\"true\"");
		expect(pullButton(running)).toEndWith("</svg></button>");
		expect(itemClass(running)).toBe("row-item snoozed with-mark-room");
		// Ahead, it says nothing of Push.
		expect(row({ ...behind, sync: tracking(2, 0) }, pulling, { snooze })).not.toContain("sync ahead");
	});

	test("a Push that cannot be pressed, as on a phone that is not connected, is not said to be busy", () => {
		const push = { ...describeSyncControls({ ...behind, sync: tracking(2, 0) })[0]!, busy: true };
		const markup = renderToStaticMarkup(<SyncActionButton control={push} onChoose={() => {}} onFocus={() => {}} onBlur={() => {}} />);
		expect(markup).not.toContain("aria-busy");
		expect(markup).not.toContain("status-glyph");
	});

	test("a repository that skips it pulls at once and says so in a toast, with no dialog", async () => {
		const { store, engine } = await started({ ask: true, skip: [TIMBER] });
		store.openDialog(pullRequest);
		expect(store.getState().dialog).toBeNull();
		expect(store.getState().operations).toContainEqual({ kind: "sync-worktree", action: "pull", repository: TIMBER, worktree: main.path });
		// A second Pull while it runs does nothing.
		store.openDialog(pullRequest);
		await settle();
		expect(engine.syncActionRequests()).toEqual([{ action: "pull", repository: TIMBER, worktree: main.path, target: { remote: "origin", upstreamRef: "refs/remotes/origin/main" } }]);
		expect(store.getState().dialog).toBeNull();
		expect(store.getState().toasts.at(-1)).toMatchObject({ text: "Pulled origin/main into main." });
		expect(store.getState().operations.some(operation => operation.kind === "sync-worktree")).toBe(false);
	});

	test("with Ask before pulling off, every repository pulls at once, and the palette closes", async () => {
		const { store, engine } = await started({ ask: false, skip: [] });
		store.openPalette();
		store.openDialog(pullRequest);
		expect(store.getState().dialog).toBeNull();
		await settle();
		expect(engine.syncActionRequests()).toHaveLength(1);
	});

	test("a repository that asks shows the dialog, and so does Push there, whatever Pull does", async () => {
		const asking = await started({ ask: true, skip: ["/work/other"] });
		asking.store.openDialog(pullRequest);
		expect(asking.store.getState().dialog).toEqual(pullRequest);
		const { store, engine } = await started({ ask: false, skip: [TIMBER] });
		const push = { kind: "sync-action" as const, action: "push" as const, repository: TIMBER, worktree: feature.id };
		store.openDialog(push);
		expect(store.getState().dialog).toEqual(push);
		await settle();
		expect(engine.syncActionRequests()).toEqual([]);
	});

	test("a refusal or a failure opens the dialog on what Git said", async () => {
		for (const ending of ["diverged", "local-changes", "failed"] as const) {
			const { store } = await started({ ask: true, skip: [TIMBER] }, ending);
			store.openDialog(pullRequest);
			await settle();
			const dialog = store.getState().dialog;
			expect(dialog).toMatchObject({ ...pullRequest, ended: { outcome: ending === "failed" ? "failed" : "refused" } });
			if (dialog?.kind !== "sync-action" || !dialog.ended) throw new Error("unreachable");
			expect(dialog.ended.failure.command).toBe("git merge --ff-only --no-autostash refs/remotes/origin/main");
		}
	});

	test("a refusal while another dialog is open leaves that dialog and says what Git said in a toast", async () => {
		const { store } = await started({ ask: true, skip: [TIMBER] }, "diverged");
		store.openDialog(pullRequest);
		store.openDialog({ kind: "new-worktree", repository: TIMBER });
		await settle();
		expect(store.getState().dialog).toEqual({ kind: "new-worktree", repository: TIMBER });
		expect(store.getState().toasts.at(-1)).toMatchObject({ problem: true });
		expect(store.getState().toasts.at(-1)!.text).toStartWith("Could not pull into main. ");
	});

	test("a refusal for a worktree that left the list says what Git said in a toast", async () => {
		const { store, engine } = await started({ ask: true, skip: [TIMBER] }, "diverged");
		store.openDialog(pullRequest);
		// The list read after the pull no longer has the worktree.
		const without = structuredClone(sampleRepositories);
		without[0]!.worktrees = without[0]!.worktrees.filter(worktree => worktree.id !== main.id);
		engine.setRepositories(without);
		await settle();
		expect(store.getState().dialog).toBeNull();
		expect(store.getState().toasts.at(-1)).toMatchObject({ problem: true });
	});

	test("removing a repository drops its switch, so after adding it again the dialog shows", async () => {
		const { store, engine } = await started({ ask: true, skip: [TIMBER, "/work/other"] });
		await store.removeRepository(TIMBER);
		expect(store.getState().preferences.pull.skip).toEqual(["/work/other"]);
		expect((await engine.loadPreferences()).pull.skip).toEqual(["/work/other"]);
	});
});

describe("Push without its dialog", () => {
	const TIMBER = "/work/timber";
	const COMMAND = `timber publish --result-file <temporary file> -- ${feature.path}`;
	const push = { kind: "sync-action" as const, action: "push" as const, repository: TIMBER, worktree: feature.id };
	const skipping = { pullAsks: true, pulling: false, pushAsks: false, pushing: false };
	const pushing = { ...skipping, pushing: true };
	const row = (worktree: Worktree, options: typeof skipping, extra: Partial<Parameters<typeof WorktreeRow>[0]> = {}) =>
		renderToStaticMarkup(<WorktreeRow worktree={worktree} selected={false} onSelect={() => {}} onSyncAction={() => {}} syncOptions={options} {...extra} />);
	const pushButton = (markup: string) => /<button type="button" class="sync ahead row-sync-button"[^>]*>.*?<\/button>/.exec(markup)?.[0] ?? null;
	const itemClass = (markup: string) => /^<div class="([^"]*)"/.exec(markup)![1]!;

	async function started(setting: { ask: boolean; skip: string[] }, ending: SyncEnding = "pushed") {
		const engine = createMockEngine(structuredClone(sampleRepositories), sampleTimberStatuses.ready);
		engine.endSyncActions(ending);
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		await store.savePreferences({ push: setting });
		return { store, engine };
	}

	test("the control's tooltip, the menu entry, and the palette's line all show the command that runs, and Pull still asks", async () => {
		const [control] = describeSyncControls(feature, skipping);
		expect(control).toMatchObject({ action: "push", opensDialog: false, busy: false, running: false, command: COMMAND });
		expect(control!.title).toEndWith(`Click to push now, without asking first. Runs ${COMMAND}`);
		expect(row(feature, skipping)).not.toContain("aria-haspopup=\"dialog\"");
		expect(describeSyncControls(behind, skipping)[0]).toMatchObject({ action: "pull", opensDialog: true });
		// A menu entry has no tooltip, so the command is a note drawn under it, on an entry that can be chosen.
		expect(worktreeMenuItems(feature, false, skipping).find(item => item.id === "sync:push")).toMatchObject({ disabled: false, note: `Pushes now, without asking first. Runs ${COMMAND}` });
		expect(worktreeMenuChoice(TIMBER, feature, "sync:push", false, skipping)).toEqual(push);
		expect(worktreeMenuItems(feature).find(item => item.id === "sync:push")).toMatchObject({ disabled: false, note: null });

		const { store } = await started({ ask: true, skip: [TIMBER] });
		store.select(feature.id);
		const entry = paletteEntries(store.getState()).find(candidate => candidate.id === "action:sync:push")!;
		expect(entry).toMatchObject({ disabledReason: null, showsCommand: true, action: { kind: "dialog", request: push } });
		expect(entry.hint).toEndWith(`Runs ${COMMAND}`);
	});

	test("while one runs, the control has the working mark and its count, the menu entry is off, and Pull's is not", () => {
		const button = pushButton(row(feature, pushing))!;
		expect(button).toContain("aria-disabled=\"true\"");
		expect(button).toContain("aria-busy=\"true\"");
		expect(button).toContain("status-glyph status-working");
		expect(button.match(/<svg/g)).toHaveLength(1);
		expect(pushButton(row(feature, skipping))).not.toContain("status-glyph");
		expect(itemClass(row(feature, pushing))).toBe(itemClass(row(feature, skipping)));
		expect(worktreeMenuItems(feature, false, pushing).find(item => item.id === "sync:push")).toMatchObject({ disabled: true, note: "Pushing now." });
		expect(syncMenuEntries(behind, pushing)[0]).toMatchObject({ action: "pull", busyReason: null });
	});

	test("the mark stays until the push ends when the count goes first, and a snoozed row shows it in room it kept", () => {
		const level = { ...behind, sync: tracking(0, 0) };
		expect(describeRowSyncControls(level, pushing)).toEqual([{ action: "push", text: "", label: "Pushing feat/x to origin/feat/x", title: "Pushing feat/x to origin/feat/x.", opensDialog: false, busy: true, running: true, command: null }]);
		expect(describeRowSyncControls({ ...behind, sync: null }, pushing)[0]!.title).toBe("Pushing feat/x.");
		const snooze = { snoozed: true, note: null };
		const ahead = { ...behind, sync: tracking(2, 0) };
		expect(row(ahead, skipping, { snooze })).not.toContain("row-sync");
		expect(itemClass(row(ahead, skipping, { snooze }))).toBe("row-item snoozed with-mark-room");
		expect(itemClass(row(ahead, pushing, { snooze }))).toBe("row-item snoozed with-mark-room");
		expect(pushButton(row(ahead, pushing, { snooze }))).toContain("aria-busy=\"true\"");
		// Where Push asks there is never a mark, so no room is kept for one.
		expect(itemClass(row(ahead, { ...skipping, pushAsks: true }, { snooze }))).toBe("row-item snoozed");
	});

	test("a repository that skips it pushes at once, once, and says so in a toast", async () => {
		const { store, engine } = await started({ ask: true, skip: [TIMBER] });
		store.openPalette();
		store.openDialog(push);
		expect(store.getState().dialog).toBeNull();
		expect(store.getState().operations).toContainEqual({ kind: "sync-worktree", action: "push", repository: TIMBER, worktree: feature.path });
		store.openDialog(push);
		await settle();
		expect(engine.syncActionRequests()).toEqual([{ action: "push", repository: TIMBER, worktree: feature.path, target: { remote: "origin", upstreamRef: "refs/remotes/origin/feat/github-issue-lookup" } }]);
		expect(store.getState().dialog).toBeNull();
		expect(store.getState().toasts.at(-1)).toMatchObject({ text: "Pushed feat/github-issue-lookup to origin/feat/github-issue-lookup." });
		expect(store.getState().operations.some(operation => operation.kind === "sync-worktree")).toBe(false);
	});

	test("with Ask before pushing off, every repository pushes at once", async () => {
		const { store, engine } = await started({ ask: false, skip: [] });
		store.openDialog(push);
		expect(store.getState().dialog).toBeNull();
		await settle();
		expect(engine.syncActionRequests()).toHaveLength(1);
	});

	test("a refusal and a failure open the dialog on Timber's words and the command that ran, without the box", async () => {
		for (const [ending, outcome, words] of [["remote-moved", "refused", "has moved on"], ["offline", "failed", "Git push to origin/feat/github-issue-lookup failed"]] as const) {
			const { store } = await started({ ask: true, skip: [TIMBER] }, ending);
			store.openDialog(push);
			await settle();
			const { dialog } = store.getState();
			if (dialog?.kind !== "sync-action" || !dialog.ended) throw new Error("the dialog did not open on the outcome");
			expect(dialog).toMatchObject({ ...push, ended: { outcome, failure: { command: COMMAND } } });
			expect(dialog.ended.failure.diagnostic).toContain(words);
		}
	});

	test("a refusal while another dialog is open says what Timber said in a toast", async () => {
		const { store } = await started({ ask: false, skip: [] }, "remote-moved");
		store.openDialog(push);
		store.openDialog({ kind: "new-worktree", repository: TIMBER });
		await settle();
		expect(store.getState().dialog).toEqual({ kind: "new-worktree", repository: TIMBER });
		expect(store.getState().toasts.at(-1)!.text).toStartWith("Could not push feat/github-issue-lookup. The remote branch");
	});

	test("publishing a branch never published always asks, and its control and entry say so", async () => {
		const spike = sampleRepositories[0]!.worktrees.find(worktree => worktree.sync?.kind === "unpublished" && (worktree.sync.unpushed ?? 0) > 0)!;
		expect(describeSyncControls(spike, skipping)[0]).toMatchObject({ action: "push", opensDialog: true, command: null });
		const { store, engine } = await started({ ask: false, skip: [TIMBER] });
		const publish = { ...push, worktree: spike.id };
		store.openDialog(publish);
		expect(store.getState().dialog).toEqual(publish);
		await settle();
		expect(engine.syncActionRequests()).toEqual([]);
	});

	test("a branch Push is not offered to asks, since nothing showed its command", async () => {
		const main = sampleRepositories[0]!.worktrees.find(worktree => worktree.primary)!;
		const { store, engine } = await started({ ask: false, skip: [] });
		store.openDialog({ ...push, worktree: main.id });
		expect(store.getState().dialog).toMatchObject({ kind: "sync-action", action: "push" });
		await settle();
		expect(engine.syncActionRequests()).toEqual([]);
	});

	test("removing a repository drops its switch and keeps the others'", async () => {
		const { store, engine } = await started({ ask: true, skip: [TIMBER, "/work/other"] });
		await store.removeRepository(TIMBER);
		expect(store.getState().preferences.push.skip).toEqual(["/work/other"]);
		expect((await engine.loadPreferences()).push.skip).toEqual(["/work/other"]);
	});
});

describe("the Pull dialog's box", () => {
	const view = (props: Partial<SyncActionDialogViewProps> = {}) => renderToStaticMarkup(
		<SyncActionDialogView action="pull" worktree={behind} path={behind.path} result={null} submission={{ running: false, failure: null }} onSubmit={() => {}} onClose={() => {}} {...props} />,
	);

	test("is offered, unticked, only when asked for", () => {
		const markup = view({ skipChoice: { repository: "app", checked: false, onChange: () => {} } });
		expect(markup).toContain("Don&#x27;t ask before pulling in app");
		expect(markup).toMatch(/<input type="checkbox" aria-describedby="[^"]+"\/>/);
		expect(view()).not.toContain("ask before pulling");
		expect(view({ action: "push", worktree: feature, skipChoice: { repository: "app", checked: false, onChange: () => {} } })).toContain("Don&#x27;t ask before pushing in app");
		expect(view({ skipChoice: { repository: "app", checked: true, onChange: () => {} } })).toMatch(/<input type="checkbox" aria-describedby="[^"]+" checked=""\/>/);
	});

	test("after a run, a worktree that went is not said to have run nothing", () => {
		const failed: SyncActionResult = { outcome: "failed", action: "pull", ran: true, failure: { command: null, diagnostic: "Git stopped.", output: null } };
		expect(view({ worktree: null, result: failed })).not.toContain("Nothing was run.");
		expect(view({ worktree: null, result: failed })).toContain("This worktree left the list.");
	});
});

describe("Pull in place of Rebase, for a primary checkout whose base is its upstream", () => {
	const primary: Worktree = {
		...behind,
		id: "/work/app/.git\0verified\0/work/app",
		path: "/work/app",
		canonicalPath: "/work/app",
		branch: "main",
		primary: true,
		base: { kind: "unassigned" },
		sync: { kind: "tracking", upstream: "origin/main", ahead: 0, behind: 3, remote: "origin", upstreamRef: "refs/remotes/origin/main" },
	};
	const repository = { fallbackBase: "refs/remotes/origin/main" };
	const asking = { pullAsks: true, pulling: false, pushAsks: true, pushing: false };
	const withSync = (sync: SyncState): Worktree => ({ ...primary, sync });

	test("when the row offers Pull, it is that same Pull", () => {
		expect(pullInsteadOfRebase(repository, primary, asking)).toEqual(syncMenuEntries(primary, asking)[0]!);
	});

	test("it is offered also when the branch is level, ahead, diverged, or its upstream was rewritten, where the row offers none", () => {
		const level = { kind: "tracking", upstream: "origin/main", ahead: 0, behind: 0, remote: "origin", upstreamRef: "refs/remotes/origin/main" } as const;
		for (const sync of [level, { ...level, ahead: 2 }, { ...level, ahead: 1, behind: 1 }, { ...level, behind: 1, forcePushed: { at: 1 } }]) {
			expect(syncMenuEntries(withSync(sync), asking).some(entry => entry.action === "pull")).toBe(false);
			const pull = pullInsteadOfRebase(repository, withSync(sync), asking)!;
			expect(pull).toMatchObject({ action: "pull", label: "Pull", opensDialog: true, busyReason: null });
			expect(pull.title).toBe("Fetches origin/main and fast-forwards main to it, never rewriting its commits. Shows the commands, then pulls.");
		}
		const skipping = pullInsteadOfRebase(repository, withSync(level), { pullAsks: false, pulling: false, pushAsks: true, pushing: false })!;
		expect(skipping).toMatchObject({ opensDialog: false, title: "Fetches origin/main and fast-forwards main to it, never rewriting its commits. Pulls now, without asking first." });
		expect(pullInsteadOfRebase(repository, withSync(level), { pullAsks: false, pulling: true, pushAsks: true, pushing: false })).toMatchObject({ busyReason: "Pulling now.", title: "Pulling origin/main into main." });
	});

	test("its dialog shows the row's commands, and says nothing of a count when the branch is not behind", () => {
		const level = withSync({ kind: "tracking", upstream: "origin/main", ahead: 0, behind: 0, remote: "origin", upstreamRef: "refs/remotes/origin/main" });
		expect(describeSyncIntro("pull", level)[0]).toStartWith("Pull fetches origin/main and fast-forwards main to it");
		expect(describeSyncIntro("pull", primary)[0]).toStartWith("3 commits behind origin/main as of the last fetch.");
		expect(describeSyncCommands("pull", { remote: "origin", upstreamRef: "refs/remotes/origin/main" }, primary.path).command).toBe("git fetch origin");
	});

	test("none where Rebase stays: a linked worktree, an unknown fallback base, or no upstream on a remote", () => {
		expect(pullInsteadOfRebase(repository, { ...primary, primary: false }, asking)).toBeNull();
		expect(pullInsteadOfRebase({ fallbackBase: null }, primary, asking)).toBeNull();
		expect(pullInsteadOfRebase(repository, withSync({ kind: "unpublished" }), asking)).toBeNull();
	});
});

const unpublished = (unpushed?: number): Worktree => ({ ...behind, sync: unpushed === undefined ? { kind: "unpublished" } : { kind: "unpublished", unpushed } });

describe("Push for a branch that was never published", () => {
	test("one with commits no remote has gets the blue up arrow with its count as the Push control, in place of local only", () => {
		const markup = renderRow(unpublished(3));
		const control = /<span class="row-sync"><button type="button" class="sync ahead row-sync-button" aria-haspopup="dialog" aria-label="([^"]+)" title="([^"]+)">(.*?)<\/button><\/span>/.exec(markup);
		expect(control).not.toBeNull();
		expect(control![1]).toBe("Push 3 commits from feat/x, publishing it");
		expect(control![2]).toBe("3 commits that no remote branch has, as of the last fetch. feat/x has not been published yet. Click to see the Timber command, then publish it and set its upstream.");
		expect(control![3]!.replace(/<svg.*?<\/svg>/, "")).toBe("3");
		expect(markup).not.toContain("local only");
		expect(markup).toContain("3 commits that no remote branch has, as of the last fetch. This branch has not been published yet.");
		// Without a way to act, the count stays a marker with the arrow.
		expect(renderRow(unpublished(3), false)).toContain("<span class=\"sync ahead\"");
	});

	test("one with no commits of its own, or not counted, keeps local only and gets no Push; a detached HEAD and an upstream that is gone are unchanged", () => {
		for (const worktree of [unpublished(0), unpublished()]) {
			expect(describeSyncControls(worktree)).toEqual([]);
			expect(worktreeMenuItems(worktree).map(item => item.id)).toEqual(["rebase", "copy-path", "show-in-file-manager", "open-terminal", "run-setup", "start-workflow", "done"]);
			const markup = renderRow(worktree);
			expect(markup).toContain("local only");
			expect(markup).not.toContain("row-sync");
			expect(actionTargetOfWorktree("push", worktree)).toBeNull();
		}
		for (const worktree of [{ ...behind, branch: null, detached: true, sync: null }, { ...behind, sync: { kind: "gone", upstream: "origin/feat/x" } } satisfies Worktree]) {
			expect(describeSyncControls(worktree)).toEqual([]);
			expect(renderRow(worktree)).not.toContain("row-sync");
		}
	});

	test("Push is in the row's menu, before Done, and opens the same dialog; Pull is never offered", () => {
		const worktree = unpublished(1);
		expect(worktreeMenuItems(worktree).map(item => item.id)).toEqual(["rebase", "sync:push", "copy-path", "show-in-file-manager", "open-terminal", "run-setup", "start-workflow", "done"]);
		expect(worktreeMenuItems(worktree)[1]).toMatchObject({ label: "Push", disabled: false, note: null });
		expect(worktreeMenuChoice("/work/app", worktree, "sync:push")).toEqual({ kind: "sync-action", action: "push", repository: "/work/app", worktree: worktree.id });
		expect(worktreeMenuChoice("/work/app", worktree, "sync:pull")).toBeNull();
		expect(actionTargetOfWorktree("push", worktree)).toEqual(NO_UPSTREAM);
		expect(actionTargetOfWorktree("pull", worktree)).toBeNull();
	});

	test("the dialog shows timber publish before it runs, and says it publishes the branch and sets its upstream", () => {
		const worktree = unpublished(2);
		expect(describeSyncCommands("push", NO_UPSTREAM, worktree.path)).toEqual({ command: `timber publish --result-file <temporary file> -- ${worktree.path}`, followUps: [] });
		expect(describeSyncIntro("push", worktree)).toEqual([
			"2 commits that no remote branch has. feat/x has not been published yet.",
			"Push runs timber publish, which publishes feat/x under its own name and sets its upstream. Timber picks the remote: the one set in its configuration, or the repository's only remote. It never force-pushes, never asks for a password, and refuses when it cannot tell which remote to use.",
		]);
		const markup = renderToStaticMarkup(
			<SyncActionDialogView action="push" worktree={worktree} path={worktree.path} result={null} submission={{ running: false, failure: null }} onSubmit={() => {}} onClose={() => {}} />,
		);
		expect(markup).toContain(`<pre class="dialog-command" aria-label="Command that will run">timber publish --result-file &lt;temporary file&gt; -- ${worktree.path}</pre>`);
		expect(markup).toContain("publishes feat/x under its own name and sets its upstream");
		expect(markup).not.toContain("disabled");
	});

	test("a Timber refusal shows Timber's words, and a publish that worked names the new upstream in its toast", () => {
		const worktree = unpublished(2);
		const diagnostic = "Remote is missing or ambiguous; set remote in Timber configuration, or set the branch upstream with Git.";
		const refused: SyncActionResult = { outcome: "refused", action: "push", reason: "timber-refused", fetchFailure: null, failure: { command: "timber publish", diagnostic, output: null } };
		const markup = renderToStaticMarkup(
			<SyncActionDialogView action="push" worktree={worktree} path={worktree.path} result={refused} submission={{ running: false, failure: refused.failure }} onSubmit={() => {}} onClose={() => {}} />,
		);
		expect(markup).toContain("Remote is missing or ambiguous");
		expect(markup).toContain("Timber refused, so nothing was pushed and no branch changed.");
		const done: SyncActionResult = { outcome: "done", action: "push", moved: true, fetchFailure: null };
		expect(presentPublishResult("feat/x", "origin/feat/x", done)).toEqual({ ok: true, toast: "Published feat/x to origin/feat/x and set its upstream.", problem: false });
		expect(presentPublishResult("feat/x", null, done)).toEqual({ ok: true, toast: "Published feat/x and set its upstream.", problem: false });
		expect(presentPublishResult("feat/x", null, refused)).toEqual({ ok: false, failure: refused.failure });
	});
});

describe("publishing through the store and the mock engine", () => {
	const TIMBER = "/work/timber";
	const spike = sampleRepositories[0]!.worktrees.find(worktree => worktree.branch === "spike/new-idea")!;
	const request = { action: "push" as const, repository: TIMBER, worktree: spike.path, target: NO_UPSTREAM };

	async function started(ending: SyncEnding = "pushed") {
		const engine = createMockEngine(structuredClone(sampleRepositories), sampleTimberStatuses.ready);
		engine.endSyncActions(ending);
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		return { store, engine };
	}
	const listed = (store: Awaited<ReturnType<typeof started>>["store"]) => store.getState().repositories[0]!.worktrees.find(worktree => worktree.id === spike.id)!;

	test("the sample's spike/new-idea was never published and has a commit, so it offers Push, also in the palette", async () => {
		expect(spike.sync).toEqual({ kind: "unpublished", unpushed: 1 });
		expect(describeSyncControls(spike).map(control => control.action)).toEqual(["push"]);
		const { store } = await started();
		store.select(spike.id);
		const push = paletteEntries(store.getState()).find(entry => entry.label === "Push");
		expect(push).toMatchObject({ section: "worktree", icon: "push", repository: TIMBER, hint: "Opens Push for spike/new-idea, which shows the Timber command before it runs." });
		expect(push?.action).toEqual({ kind: "dialog", request: { kind: "sync-action", action: "push", repository: TIMBER, worktree: spike.id } });
	});

	test("after a publish the row reads again and tracks its new upstream with no ahead count, without a manual refresh", async () => {
		const { store, engine } = await started();
		expect(await store.runSyncAction(request)).toEqual({ outcome: "done", action: "push", moved: true, fetchFailure: null });
		expect(listed(store).sync).toMatchObject({ kind: "tracking", upstream: "origin/spike/new-idea", ahead: 0, behind: 0 });
		expect(describeSyncControls(listed(store))).toEqual([]);
		expect(engine.syncActionRequests()).toEqual([request]);
	});

	test("a refusal or a failure, no remote and offline included, changes nothing", async () => {
		for (const ending of ["no-remote", "offline", "sign-in", "failed"] as const) {
			const { store } = await started(ending);
			const result = await store.runSyncAction(request);
			expect(result.outcome).toBe(ending === "no-remote" ? "refused" : "failed");
			if (result.outcome === "done") throw new Error("unreachable");
			expect(result.failure.command).toBe(`timber publish --result-file <temporary file> -- ${spike.path}`);
			if (ending === "no-remote") expect(result.failure.diagnostic).toBe("Remote is missing or ambiguous; set remote in Timber configuration, or set the branch upstream with Git.");
			expect(listed(store).sync).toEqual({ kind: "unpublished", unpushed: 1 });
		}
	});

	test("a branch that gained an upstream since the dialog opened is refused with a message to look again", async () => {
		const { store } = await started();
		const lookup = sampleRepositories[0]!.worktrees.find(worktree => worktree.branch === "feat/github-issue-lookup")!;
		const result = await store.runSyncAction({ ...request, worktree: lookup.path });
		expect(result).toMatchObject({ outcome: "failed", action: "push", ran: false });
		if (result.outcome !== "failed") throw new Error("unreachable");
		expect(result.failure.diagnostic).toContain("Look at the command again.");
	});
});
