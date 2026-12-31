import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { BRANCH_MENU_ENTRIES, branchMenuEntries, chooseFromBranchMenu } from "../src/mainview/branch-menu-format";
import { DeleteBranchView, type DeleteBranchViewProps } from "../src/mainview/components/DeleteBranchDialog";
import { deleteBranchFailureTitle, deleteBranchOutcome, describeKept, describeLost, describeUnlisted } from "../src/mainview/components/delete-branch-dialog-parts";
import { afterDelete, focusBranch, neighbourBranch } from "../src/mainview/deleted-branch-focus";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";
import { BRANCH_DELETE_TIMBER_VERSION } from "../src/shared/timber-branch-delete";

/**
 * Delete branch (issue 1614) without a window: the menu's entry, what the
 * dialog shows, and what the store does. Its keyboard is in
 * ./branch-menu-browser.test.ts.
 */

const REPOSITORY = sampleRepositories[0]!;
const FEATURE = REPOSITORY.worktrees[1]!;
const MERGED = "spare/merged";
const IDEA = "spare/idea";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};

const commit = (hash: string, parents: string[], subject: string, more: object = {}) => ({ hash: hash.repeat(40), parents: parents.map(parent => parent.repeat(40)), author: "Ada Example", at: 1, subject, ...more });

/** A mock whose `spare/idea` holds two commits of its own, and whose `spare/merged` is on main. */
async function started(version = BRANCH_DELETE_TIMBER_VERSION) {
	const engine = createMockEngine(undefined, { state: "ready", source: "path", path: "/bin/timber", version });
	engine.setBranches(REPOSITORY.path, [MERGED, IDEA].map(selector => ({ kind: "local" as const, selector })));
	engine.setHistory(REPOSITORY.path, {
		commits: [
			commit("c", ["b"], "more of the idea", { branches: [IDEA] }),
			commit("b", ["a"], "try an idea"),
			commit("a", [], "first", { branches: ["main", MERGED] }),
		],
	});
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	return { engine, store };
}

const previewed = async (store: Awaited<ReturnType<typeof started>>["store"], branch: string) => {
	const answer = await store.previewBranchDelete({ repository: REPOSITORY.path, branch });
	if (answer.outcome !== "previewed") throw new Error(JSON.stringify(answer));
	return answer;
};
const names = async (store: Awaited<ReturnType<typeof started>>["store"]) => {
	const read = await store.readLocalBranches(FEATURE.id);
	return read.outcome === "read" ? read.branches.map(branch => branch.name) : [];
};

describe("the menu", () => {
	test("has Delete branch last, set apart and marked as deleting", () => {
		const entries = branchMenuEntries(null);
		expect(entries.map(entry => entry.label)).toEqual(["Open in worktree", "Copy name", "Show in graph", "Delete branch…"]);
		expect(entries[2]!.separatorAfter).toBe(true);
		expect(entries[3]).toMatchObject({ danger: true, disabled: false, note: null });
		expect(BRANCH_MENU_ENTRIES.some(entry => entry.separatorAfter)).toBe(false);
	});

	test("turns it off and says why", () => {
		expect(branchMenuEntries("Needs a newer Timber.")[3]).toMatchObject({ disabled: true, note: "Needs a newer Timber." });
	});

	test("choosing it only opens the dialog", async () => {
		const { store } = await started();
		await chooseFromBranchMenu(store, { repository: REPOSITORY.path, worktree: FEATURE.id }, IDEA, "delete");
		expect(store.getState().dialog).toEqual({ kind: "delete-branch", repository: REPOSITORY.path, branch: IDEA });
		expect(await names(store)).toContain(IDEA);
	});
});

describe("the dialog", () => {
	const idle = { running: false, failure: null };
	const view = async (props: Partial<DeleteBranchViewProps>) => {
		const { store } = await started();
		return renderToStaticMarkup(
			<StoreProvider store={store}>
				<DeleteBranchView branch={IDEA} answer={null} result={null} submission={idle} onDelete={() => {}} onClose={() => {}} {...props} />
			</StoreProvider>,
		);
	};
	const submitDisabled = (markup: string) => /class="button danger"[^>]*disabled/.test(markup);

	test("shows the command, that the remote branch stays, and nothing to press while it asks", async () => {
		const markup = await view({});
		expect(markup).toContain(`apply --approval-file &lt;approved preview&gt; --result-file &lt;temporary file&gt; -- ${IDEA}`);
		expect(markup).toContain("The remote branch stays");
		expect(markup).toContain("Asking Timber");
		expect(submitDisabled(markup)).toBe(true);
	});

	test("shows the last commit's hash and the commits that would be lost", async () => {
		const { store } = await started();
		const answer = await previewed(store, IDEA);
		const markup = await view({ answer });
		expect(markup).toContain("c".repeat(40));
		expect(markup).toContain(describeLost(2));
		expect(markup).toContain("try an idea");
		expect(markup).toContain("b".repeat(12));
		expect(submitDisabled(markup)).toBe(false);
	});

	test("says where the commits are when none would be lost", async () => {
		const { store } = await started();
		const markup = await view({ branch: MERGED, answer: await previewed(store, MERGED) });
		expect(markup).toContain("No commits would be lost: its work is in main.");
	});

	test("shows why it was refused, that nothing was deleted, and offers only Close", async () => {
		const markup = await view({ answer: { outcome: "failed", failure: { command: null, diagnostic: "Branch main is the default branch.", output: null } } });
		expect(markup).toContain("Branch main is the default branch.");
		expect(markup).toContain("Nothing was deleted.");
		expect(markup).toContain(">Close</button>");
		expect(submitDisabled(markup)).toBe(true);
	});

	test("says how to bring back a branch that went though Timber failed", async () => {
		const failure = { command: null, diagnostic: "Review cleanup failed.", output: null };
		const result = { outcome: "failed" as const, ran: true, failure, gone: { commit: "c".repeat(40), restore: "git branch -- 'x' c" } };
		const markup = await view({ result, submission: { running: false, failure } });
		expect(markup).toContain("git branch -- &#x27;x&#x27; c");
		expect(markup).toContain("was deleted, and Timber then failed");
		expect(submitDisabled(markup)).toBe(true);
	});

	test("its words", () => {
		expect(describeLost(1)).toBe("1 commit would be lost");
		expect(describeKept({ preservation: "published", keptIn: "origin/x" })).toBe("No commits would be lost: its commits are on origin/x.");
		expect(describeKept({ preservation: "contained", keptIn: null })).toBe("No commits would be lost: its commits are also in other local branches and tags.");
		expect(describeUnlisted({ lost: [], lostCount: 3 })).toBe("And 3 more, not listed.");
		expect(describeUnlisted({ lost: [], lostCount: 0 })).toBeNull();
		expect(deleteBranchOutcome("x", { outcome: "deleted" })).toEqual({ ok: true, toast: "Deleted branch x" });
		expect(deleteBranchFailureTitle("x", null)).toBe("Timber did not finish deleting x");
		expect(deleteBranchFailureTitle("x", { outcome: "failed", ran: false, failure: { command: null, diagnostic: "Expired.", output: null } })).toBe("x was not deleted");
	});
});

describe("deleting", () => {
	const graphOf = (store: Awaited<ReturnType<typeof started>>["store"]) => store.getState().graphChoices[FEATURE.id];

	test("takes the branch off the list, has it read again, and puts its graph back on the worktree's branch", async () => {
		const { store } = await started();
		store.showBranchInGraph(FEATURE.id, IDEA);
		const { id } = await previewed(store, IDEA);
		expect(await store.deleteBranch({ repository: REPOSITORY.path, branch: IDEA, preview: id })).toEqual({ outcome: "deleted" });
		expect(await names(store)).not.toContain(IDEA);
		expect(store.getState().branchWrites).toBe(1);
		expect(store.getState().deletedBranch).toEqual({ repository: REPOSITORY.path, branch: IDEA });
		expect(graphOf(store)).toEqual({ scope: "branch", ref: null });
		store.branchDeleteSeen();
		expect(store.getState().deletedBranch).toBeNull();
	});

	test("that fails keeps the branch and its graph, and reads the list again", async () => {
		const { engine, store } = await started();
		store.showBranchInGraph(FEATURE.id, IDEA);
		engine.setBranchDeleteEnding("no-result");
		const { id } = await previewed(store, IDEA);
		expect(await store.deleteBranch({ repository: REPOSITORY.path, branch: IDEA, preview: id })).toMatchObject({ outcome: "failed", ran: true });
		expect(await names(store)).toContain(IDEA);
		expect(store.getState().branchWrites).toBe(1);
		expect(store.getState().deletedBranch).toBeNull();
		expect(graphOf(store)).toEqual({ scope: "ref", ref: IDEA });
	});

	test("that Timber could not finish after the branch went puts its graph back too", async () => {
		const { engine, store } = await started();
		store.showBranchInGraph(FEATURE.id, IDEA);
		engine.setBranchDeleteEnding("gone");
		const { id } = await previewed(store, IDEA);
		expect(await store.deleteBranch({ repository: REPOSITORY.path, branch: IDEA, preview: id })).toHaveProperty("gone");
		expect(graphOf(store)).toEqual({ scope: "branch", ref: null });
	});

	test("with no answer says what happened is unknown", async () => {
		const { engine, store } = await started();
		engine.deleteBranch = async () => {
			throw new Error("bridge closed");
		};
		expect(await store.deleteBranch({ repository: REPOSITORY.path, branch: IDEA, preview: "p" })).toMatchObject({
			outcome: "failed", ran: true, failure: { diagnostic: expect.stringContaining("unknown") },
		});
		expect(store.getState().branchWrites).toBe(1);
	});

	test("is refused when the branch moved since the preview", async () => {
		const { engine, store } = await started();
		const { id } = await previewed(store, IDEA);
		engine.setHistory(REPOSITORY.path, { commits: [commit("d", ["a"], "moved on", { branches: [IDEA] }), commit("a", [], "first", { branches: ["main"] })] });
		expect(await store.deleteBranch({ repository: REPOSITORY.path, branch: IDEA, preview: id })).toMatchObject({ outcome: "failed" });
		expect(await names(store)).toContain(IDEA);
	});

	test("is refused for a branch that is not there, and by an older Timber", async () => {
		const { store } = await started();
		const old = await started("0.5.10");
		expect(await old.store.previewBranchDelete({ repository: REPOSITORY.path, branch: IDEA })).toMatchObject({
			outcome: "failed", failure: { diagnostic: "Needs Timber 0.5.11 or newer. This one is 0.5.10. Nothing was run." },
		});
		expect(await store.previewBranchDelete({ repository: REPOSITORY.path, branch: "gone/never" })).toMatchObject({ outcome: "failed" });
	});
});

describe("the branch the keyboard goes to", () => {
	const before = ["a", "b", "c", "d"];

	test("is the one after, else the one before, else none", () => {
		expect(neighbourBranch(before, "b", ["a", "c", "d"])).toBe("c");
		expect(neighbourBranch(before, "d", ["a", "b", "c"])).toBe("c");
		expect(neighbourBranch(before, "b", ["a", "d"])).toBe("d");
		expect(neighbourBranch(before, "b", [])).toBeNull();
		expect(neighbourBranch(before, "x", before)).toBeNull();
	});
});

describe("after a delete", () => {
	const deleted = { repository: "/r", branch: "b" };

	test("the section keeps its list until the branch is gone, waits for the dialog, then moves", () => {
		expect(afterDelete(null, "/r", ["a"], false)).toBe("keep");
		expect(afterDelete(deleted, "/other", ["a"], false)).toBe("keep");
		expect(afterDelete(deleted, "/r", ["a", "b"], false)).toBe("keep");
		expect(afterDelete(deleted, "/r", ["a"], true)).toBe("wait");
		expect(afterDelete(deleted, "/r", ["a"], false)).toBe("move");
	});

	test("the row takes the keyboard, or the heading when there is none", () => {
		const focused: string[] = [];
		const body = {
			querySelectorAll: () => [{ dataset: { branch: "a" }, focus: () => void focused.push("a") }],
			closest: () => ({ querySelector: () => ({ focus: () => void focused.push("heading") }) }),
		};
		focusBranch("a", body);
		focusBranch(null, body);
		focusBranch("gone", body);
		expect(focused).toEqual(["a", "heading", "heading"]);
	});
});
