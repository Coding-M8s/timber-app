import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createWorktreeCommands } from "../src/bun/worktree-commands";
import { MergeDialog, MergeDialogView, type MergeDialogViewProps } from "../src/mainview/components/MergeDialog";
import { createMockEngine, sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import { MOCK_CONFLICTS, type MergeEnding } from "../src/mainview/engine/mock-rebase";
import { BUILT_ON_HINT, MERGE_FOLDER_MISSING, MERGE_TIMBER_UNREAD, builtOnBranch, describeMergeAdds, describeMergeInstead, mergeEntry, mergePlan, presentMerge } from "../src/mainview/merge-format";
import { paletteEntries } from "../src/mainview/palette";
import { BEING_REMOVED_REASON } from "../src/mainview/done-format";
import { createAppStore } from "../src/mainview/store/store";
import { selectedWorktree } from "../src/mainview/store/state";
import { StoreProvider } from "../src/mainview/store/react";
import { RebaseDialog } from "../src/mainview/components/RebaseDialog";
import { workspaceMenuChoice, workspaceMenuItems } from "../src/mainview/workspace-actions-format";
import { worktreeMenuChoice, worktreeMenuItems } from "../src/mainview/worktree-menu-format";
import { branchSheetRows } from "../src/phone/action-plan";
import { mergeSheet, runMerge } from "../src/phone/merge-plan";
import type { Repository, TimberStatus, Worktree } from "../src/shared/model";
import { initialOnto, typedBase } from "../src/shared/rebase-command";
import { MERGE_TIMBER_VERSION, type MergeResult, readMergeResult, whyNoMerge } from "../src/shared/timber-merge";
import { type TimberRun, readTimberResult } from "../src/shared/timber-result";
import { type StandInRun, REAL_TIMBER_TIMEOUT_MS, ready, recordedRebase, standInResultTimber } from "./support/timber";

/**
 * Merge in (issue 1629) without a window: its words, the command the main
 * process runs, the mock engine, the store, the dialog, the menus, the Rebase
 * dialog's hint, and the phone's sheet. Both engines on a real repository are
 * in ./engine-contract/suites/merge.ts.
 */

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const REMOTES = ["origin"];
const newTimber: TimberStatus = { state: "ready", source: "path", path: "/usr/local/bin/timber", version: MERGE_TIMBER_VERSION };
const oldTimber: TimberStatus = { ...newTimber, version: "0.5.10" };
const feature = sampleRepositories[0]!.worktrees.find(worktree => worktree.path === FEATURE)!;
const clean: Worktree = { ...feature, changes: { kind: "known", modified: [], untracked: [] } };

function cleanSamples(change: (worktree: Worktree) => void = () => {}) {
	const copy = structuredClone(sampleRepositories);
	for (const worktree of copy[0]!.worktrees) {
		if (worktree.path !== FEATURE) continue;
		worktree.changes = { kind: "known", modified: [], untracked: [] };
		change(worktree);
	}
	return copy;
}
const cleanEngine = (timber: TimberStatus = newTimber, change?: (worktree: Worktree) => void) => createMockEngine(cleanSamples(change), timber);

async function startedStore(engine = cleanEngine()) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(feature.id);
	await settle();
	return { store, engine };
}

const request = { repository: TIMBER, worktree: FEATURE, onto: "refs/heads/main" };

/** A rebase record recorded from Timber, as `timber merge` writes the same fields under its own name. */
function record(text: string, result: string): string {
	const { rebase, ...rest } = JSON.parse(text);
	return JSON.stringify({ ...rest, command: "merge", merge: { ...rebase, result } });
}
const merged = record(recordedRebase.rebased, "merged");

function read(text: string, exitCode: number): MergeResult {
	const run: TimberRun = { command: "timber merge", result: readTimberResult("merge", text, exitCode), output: { text: "printed\n", truncated: false } };
	return readMergeResult(run, JSON.parse(text).worktree.path);
}

describe("how each recorded merge shows", () => {
	test("a merge, a move forward, and an up to date branch close the dialog with their own toasts", () => {
		const result = read(merged, 0);
		if (result.outcome !== "merged") throw new Error(JSON.stringify(result));
		expect(presentMerge("feat", result).outcome).toEqual({ ok: true, toast: "Merged main into feat" });
		expect(presentMerge("feat", { ...result, fastForward: true }).outcome).toEqual({ ok: true, toast: "Moved feat forward to main" });
		expect(presentMerge("feat", read(record(recordedRebase.upToDate, "up-to-date"), 0)).outcome).toEqual({ ok: true, toast: "feat is already up to date with main" });
	});

	test("conflicts list the files, and a refusal and a failure keep Timber's reason", () => {
		expect(presentMerge("feat", read(record(recordedRebase.conflicts, "conflicts"), 1)).conflicts?.conflicts).toEqual(["a.txt", "my file.txt"]);
		expect(presentMerge("feat", read(record(recordedRebase.refused, "refused"), 1)).failureKind).toBe("refused");
		expect(presentMerge("feat", read(record(recordedRebase.failedHook, "failed"), 1)).failureKind).toBe("failed");
	});

	test("only a Timber with the command can merge, and an older one is told which it needs", () => {
		expect(whyNoMerge(newTimber)).toBeNull();
		expect(whyNoMerge(oldTimber)).toBe(`Needs Timber ${MERGE_TIMBER_VERSION} or newer. This one is 0.5.10.`);
		expect(whyNoMerge(null)).not.toBeNull();
	});
});

describe("the menus and the palette", () => {
	test("the entry names the saved base, or says base without one, and is off with the reason", () => {
		expect(mergeEntry(clean, REMOTES, false, newTimber)).toEqual({ label: "Merge in origin/main\u2026", reason: null });
		expect(mergeEntry({ ...clean, base: null }, REMOTES, false, newTimber).label).toBe("Merge in base\u2026");
		expect(mergeEntry({ ...clean, pathExists: false }, REMOTES, false, newTimber).reason).toBe(MERGE_FOLDER_MISSING);
		expect(mergeEntry(clean, REMOTES, true, newTimber).reason).toBe(BEING_REMOVED_REASON);
		expect(mergeEntry(clean, REMOTES, false, oldTimber).reason).toContain(MERGE_TIMBER_VERSION);
	});

	test("it is directly below Rebase in the worktree menu and the header's More menu, and opens its dialog", () => {
		const entry = mergeEntry(clean, REMOTES, false, newTimber);
		const rows = worktreeMenuItems(clean, false, undefined, undefined, undefined, null, undefined, entry).map(item => item.id);
		expect(rows[rows.indexOf("rebase") + 1]).toBe("merge");
		expect(worktreeMenuChoice(TIMBER, clean, "merge", false, undefined, null, entry)).toEqual({ kind: "merge-worktree", repository: TIMBER, worktree: clean.id });
		const more = workspaceMenuItems(clean, false, null, entry).map(item => item.id);
		expect(more.slice(0, 2)).toEqual(["rebase", "merge"]);
		expect(workspaceMenuChoice(TIMBER, clean, "merge", false, null, entry)).toEqual({ kind: "merge-worktree", repository: TIMBER, worktree: clean.id });
	});

	test("it stays when Pull takes Rebase's place", () => {
		const pull = { action: "pull", label: "Pull", title: "Pull from upstream", opensDialog: false, disabled: false, note: null } as never;
		const entry = mergeEntry(clean, REMOTES, false, newTimber);
		expect(worktreeMenuItems(clean, false, undefined, undefined, undefined, pull, undefined, entry).map(item => item.id).slice(0, 2)).toEqual(["sync:pull", "merge"]);
		expect(workspaceMenuItems(clean, false, pull, entry).map(item => item.id).slice(0, 2)).toEqual(["pull", "merge"]);
	});

	test("the palette lists it after Rebase, off with the reason on an older Timber", async () => {
		for (const [timber, reason] of [[newTimber, null], [oldTimber, `Needs Timber ${MERGE_TIMBER_VERSION} or newer. This one is 0.5.10.`]] as const) {
			const { store } = await startedStore(cleanEngine(timber));
			const entries = paletteEntries(store.getState());
			const at = entries.findIndex(entry => entry.id === "action:merge");
			expect(entries[at]).toMatchObject({ label: "Merge in origin/main", disabledReason: reason });
			expect(entries[at - 1]!.label).toBe("Rebase");
		}
	});
});

describe("what a merge would do", () => {
	test("says whether it adds a merge commit or moves forward, and whether a force push is ruled out", () => {
		const entry = initialOnto(clean.base, REMOTES);
		const both = mergePlan({ ...clean, baseCounts: { kind: "counted", ahead: 4, behind: 1 } }, entry);
		expect(both.sentence).toContain("Merges origin/main, which has 1 commit this branch does not, into this branch.");
		expect(describeMergeAdds(clean.sync, both)).toContain("needs no force push");
		const diverged = { kind: "tracking", upstream: "origin/feat", ahead: 1, behind: 1 } as Worktree["sync"];
		expect(describeMergeAdds(diverged, both)).not.toContain("needs no force push");
		const forward = mergePlan({ ...clean, baseCounts: { kind: "counted", ahead: 0, behind: 2 } }, entry);
		expect(forward.sentence).toContain("moves forward to origin/main");
		expect(describeMergeAdds(clean.sync, forward)).toBeNull();
	});
});

describe("the Rebase dialog's hint", () => {
	const basedOn = (ref: string) => ({ ...clean, id: "other", path: "/work/other", branch: "feat/other", base: { kind: "assigned" as const, ref } });
	const branch = `refs/heads/${clean.branch}`;

	test("shows only when another worktree's saved base is this branch or its upstream", () => {
		expect(builtOnBranch({ worktrees: [clean, basedOn(branch)] }, clean)).toBe(true);
		expect(builtOnBranch({ worktrees: [clean, basedOn("refs/remotes/origin/main")] }, clean)).toBe(false);
		expect(builtOnBranch({ worktrees: [clean, basedOn(`refs/remotes/fork/${clean.branch}`)] }, clean)).toBe(false);
		expect(builtOnBranch({ worktrees: [{ ...clean, base: { kind: "assigned", ref: branch } }] }, clean)).toBe(false);
		expect(builtOnBranch({ worktrees: [clean, basedOn(branch)] }, { ...clean, branch: null })).toBe(false);
	});

	test("its link names what Onto holds", () => {
		expect(describeMergeInstead(initialOnto(clean.base, REMOTES), REMOTES)).toBe("Merge in origin/main instead?");
		expect(describeMergeInstead(typedBase("  "), REMOTES)).toBe("Merge in the base instead?");
	});

	async function rebaseDialog(timber: TimberStatus, otherBase: string | null) {
		const samples = cleanSamples();
		const other = samples[0]!.worktrees.find(worktree => worktree.path !== FEATURE && !worktree.primary)!;
		if (otherBase !== null) other.base = { kind: "assigned", ref: otherBase };
		const { store } = await startedStore(createMockEngine(samples, timber));
		const dialog = { kind: "rebase-worktree", repository: TIMBER, worktree: feature.id } as const;
		store.openDialog(dialog);
		return renderToStaticMarkup(<StoreProvider store={store}><RebaseDialog request={dialog} /></StoreProvider>);
	}

	test("the dialog draws it then, and not with no worktree built on the branch or an older Timber", async () => {
		expect(await rebaseDialog(newTimber, branch)).toContain(BUILT_ON_HINT);
		expect(await rebaseDialog(newTimber, null)).not.toContain(BUILT_ON_HINT);
		expect(await rebaseDialog(oldTimber, branch)).not.toContain(BUILT_ON_HINT);
	});
});

describe("the Merge in dialog", () => {
	const render = (props: Partial<MergeDialogViewProps> = {}) => renderToStaticMarkup(
		<MergeDialogView worktree={clean} path={FEATURE} bases={[]} remotes={REMOTES} entry={initialOnto(clean.base, REMOTES)} onEntry={() => {}} submission={{ running: false, failure: null }} onSubmit={() => {}} onClose={() => {}} {...props} />,
	);

	test("opens with the saved base, or with what the Rebase dialog's hint gave it", async () => {
		const { store } = await startedStore();
		const dialog = { kind: "merge-worktree", repository: TIMBER, worktree: feature.id } as const;
		const drawn = (request: Parameters<typeof MergeDialog>[0]["request"]) => renderToStaticMarkup(<StoreProvider store={store}><MergeDialog request={request} /></StoreProvider>);
		expect(drawn(dialog)).toContain("timber merge --base origin/main ");
		expect(drawn({ ...dialog, entry: typedBase("release") })).toContain("timber merge --base release ");
	});

	test("shows the command before it runs, the arrow from the base to the branch, and that it needs no force push", () => {
		const markup = render();
		expect(markup).toContain(`timber merge --base origin/main --result-file &lt;temporary file&gt; -- ${FEATURE}`);
		expect(markup).toContain("\u2190");
		expect(markup).toContain("needs no force push");
		expect(markup).toContain(">Merge</button>");
	});

	test("warns of files that are not committed", () => {
		expect(render({ worktree: feature })).toContain("rebase-warning");
	});

	test("a failure that ran says a merge can still be in progress and offers Changes; a refusal does not", () => {
		const submission = { running: false, failure: { command: null, diagnostic: "a hook said no", output: null } };
		const failed = render({ submission, failureKind: "failed" });
		expect(failed).toContain("can still be in progress");
		expect(failed).toContain("Open Changes");
		const refused = render({ submission, failureKind: "refused" });
		expect(refused).toContain("Timber refused the merge");
		expect(refused).not.toContain("Open Changes");
	});

	test("conflicts list the files and lead to Changes, with a terminal too", () => {
		const conflicts = read(record(recordedRebase.conflicts, "conflicts"), 1);
		if (conflicts.outcome !== "conflicts") throw new Error("unreachable");
		const markup = render({ conflicts });
		expect(markup).toContain("my file.txt");
		expect(markup).toContain("Open Changes");
		expect(markup).toContain("Open a terminal here");
		expect(markup).toContain("git merge --abort");
	});
});

describe("the mock engine and the store", () => {
	async function ended(ending: MergeEnding, timber = newTimber, change?: (worktree: Worktree) => void) {
		const { store, engine } = await startedStore(cleanEngine(timber, change));
		engine.endMergeResults(ending);
		return { store, engine, result: await store.mergeInBase(request) };
	}
	const listed = (store: Awaited<ReturnType<typeof startedStore>>["store"]) => store.getState().repositories[0]!.worktrees.find(worktree => worktree.path === FEATURE)!;

	test("a merge takes the base's commits, needs only a push, and the list is read again", async () => {
		const { store, result } = await ended("merged", newTimber, worktree => {
			worktree.sync = { kind: "tracking", upstream: "origin/feat/github-issue-lookup", ahead: 0, behind: 0 } as Worktree["sync"];
			worktree.baseCounts = { kind: "counted", ahead: 4, behind: 1 };
		});
		expect(result).toMatchObject({ outcome: "merged", fastForward: false });
		expect(listed(store).baseCounts).toMatchObject({ behind: 0 });
		expect(listed(store).sync).toMatchObject({ behind: 0 });
		expect(listed(store).sync).not.toMatchObject({ ahead: 0 });
		expect((await store.mergeInBase(request)).outcome).toBe("up-to-date");
	});

	test("an older Timber is refused with what it needs, and nothing runs", async () => {
		const { result } = await ended("merged", oldTimber);
		expect(result).toMatchObject({ outcome: "failed", ran: false });
		if (result.outcome === "failed") expect(result.failure.diagnostic).toContain(`Needs Timber ${MERGE_TIMBER_VERSION}`);
	});

	for (const [ending, conflicted] of [["conflicts", MOCK_CONFLICTS.length], ["hook", 0]] as const) {
		test(`after "${ending}", Changes shows the merge in progress and can abort it`, async () => {
			const { store, engine } = await ended(ending);
			await store.showUncommittedChanges(TIMBER, feature.id);
			await settle();
			const read = await engine.readFileChanges({ repository: TIMBER, worktree: FEATURE, compare: "uncommitted" });
			expect(read).toMatchObject({ outcome: "read", operation: "merge" });
			if (read.outcome === "read") expect(read.files.filter(file => file.area === "conflicted")).toHaveLength(conflicted);
			expect(selectedWorktree(store.getState())?.worktree.id).toBe(feature.id);
			await engine.finishOperation({ repository: TIMBER, worktree: FEATURE, operation: "merge", action: "abort", shown: ["merge", "--abort"] });
			expect(await engine.readFileChanges({ repository: TIMBER, worktree: FEATURE, compare: "uncommitted" })).toMatchObject({ operation: null });
		});
	}

	test("an engine that does not answer is a failure that says what it did is unknown", async () => {
		const { store, engine } = await startedStore();
		engine.mergeInBase = async () => {
			throw new Error("bridge closed");
		};
		const result = await store.mergeInBase(request);
		expect(result).toMatchObject({ outcome: "failed", ran: true });
		if (result.outcome === "failed") expect(result.failure.diagnostic).toContain("so what it did is unknown");
	});
});

describe("the phone's Merge in", () => {
	test("its row is below Rebase, off with the reason on an older Timber", () => {
		const rows = branchSheetRows(clean, null, mergeEntry(clean, REMOTES, false, oldTimber));
		expect(rows.map(row => row.id).slice(0, 2)).toEqual(["rebase", "merge"]);
		expect(rows[1]!.blocker).toContain(MERGE_TIMBER_VERSION);
	});

	test("its sheet shows the command, and is off until Timber's version is known", () => {
		const sheet = (timber: TimberStatus | null) => mergeSheet(TIMBER, clean, initialOnto(clean.base, REMOTES), [], REMOTES, timber);
		expect(sheet(newTimber).command).toBe(`timber merge --base origin/main --result-file <temporary file> -- ${FEATURE}`);
		expect(sheet(newTimber).blocker).toBeNull();
		expect(sheet(newTimber).request.onto).toBe("origin/main");
		expect(sheet(null).blocker).not.toBeNull();
	});

	test("a Timber that was not told of keeps it off in its own words", () => {
		expect(mergeEntry(clean, REMOTES, false, "unread").reason).toBe(MERGE_TIMBER_UNREAD);
		expect(mergeSheet(TIMBER, clean, initialOnto(clean.base, REMOTES), [], REMOTES, "unread").blocker).toBe(MERGE_TIMBER_UNREAD);
	});

	test("a conflict offers Changes and a shell, a failure that ran offers Changes, and a refusal neither", async () => {
		const answer = (result: MergeResult) => runMerge({ mergeInBase: async () => result }, clean, request, REMOTES);
		expect(await answer(read(merged, 0))).toMatchObject({ tone: "done" });
		expect(await answer(read(record(recordedRebase.conflicts, "conflicts"), 1))).toMatchObject({ shell: true, changes: "Open Changes", files: ["a.txt", "my file.txt"] });
		expect(await answer(read(record(recordedRebase.failedHook, "failed"), 1))).toMatchObject({ changes: "Open Changes", shell: false });
		const refused = await answer(read(record(recordedRebase.refused, "refused"), 1));
		expect(refused.tone).toBe("refused");
		expect(refused.changes).toBeUndefined();
	});
});

describe("the main process's merge, with a stand-in Timber", () => {
	let root: string;
	let repository: string;
	let folder: string;
	let count = 0;

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-merge-")));
		repository = join(root, "repository");
		mkdirSync(repository);
		folder = join(root, "feat");
		mkdirSync(folder);
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	function commands(run: StandInRun, { version = MERGE_TIMBER_VERSION, head = async (): Promise<string | null> => null } = {}) {
		const timber = standInResultTimber(root, `stand-in-${++count}`, run);
		// As the app's list reads it: the record's worktree, whose folder is there.
		const listed = { path: repository, available: true, failure: null, worktrees: [{ path: folder, pathExists: true }] } as unknown as Repository;
		return {
			timber,
			commands: createWorktreeCommands({
				timber: async () => ({ ...ready(timber.path), version }),
				findRepository: async path => path === repository ? listed : null,
				isListed: async path => path === repository,
				temporaryRoot: root,
				readHead: head,
			}),
		};
	}
	const baseCommit = JSON.parse(merged).merge.baseCommit as string;
	/** The recorded merge, of the worktree this test lists. */
	const here = () => {
		const text = JSON.parse(merged);
		return JSON.stringify({ ...text, worktree: { ...text.worktree, path: folder, canonicalPath: folder } });
	};
	const asked = () => ({ repository, worktree: folder, onto: "refs/heads/main" });

	test("runs the arguments the dialog shows, and tells a move forward by where the branch ended", async () => {
		const forward = commands({ result: here() }, { head: async () => baseCommit });
		expect(await forward.commands.merge(asked())).toMatchObject({ outcome: "merged", fastForward: true });
		expect(forward.timber.notes().arguments.filter(argument => !argument.endsWith(".json"))).toEqual(["merge", "--base", "refs/heads/main", "--result-file", "--", folder]);
		const commit = commands({ result: here() }, { head: async () => "a".repeat(40) });
		expect(await commit.commands.merge(asked())).toMatchObject({ outcome: "merged", fastForward: false });
	});

	test("a HEAD that cannot be read leaves the merge a success", async () => {
		const { commands: merging } = commands({ result: here() }, {
			head: async () => {
				throw new Error("unreadable");
			},
		});
		expect(await merging.merge(asked())).toMatchObject({ outcome: "merged", fastForward: false });
	});

	test("an older Timber is not run", async () => {
		const old = commands({ result: here() }, { version: "0.5.10" });
		const result = await old.commands.merge(asked());
		expect(result).toMatchObject({ outcome: "failed", ran: false });
		expect(() => old.timber.notes()).toThrow();
	});
});
