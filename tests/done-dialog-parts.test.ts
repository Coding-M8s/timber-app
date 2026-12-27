import { describe, expect, test } from "bun:test";
import { baseOf, committedBase, doneDialogTarget, doneSubmission } from "../src/mainview/components/done-dialog-parts";
import { sampleRepositories } from "../src/mainview/engine/mock";
import type { Removal } from "../src/mainview/store/state";
import { DEFAULT_DONE_OPTIONS } from "../src/shared/timber-done";
import type { TimberFailure } from "../src/shared/model";

const repository = sampleRepositories[0]!;
const worktree = repository.worktrees[1]!;
const failure: TimberFailure = { command: "timber __ide-done apply", diagnostic: "it broke", output: null };
const removalOf = (status: Removal["status"], tree = worktree): Removal => ({ repository: repository.path, worktree: tree, toast: "Removed", status });

describe("baseOf", () => {
	test("trims the draft, and an empty one is Timber's own choice", () => {
		expect(baseOf("  main ")).toBe("main");
		expect(baseOf("   ")).toBeNull();
	});
});

describe("doneDialogTarget", () => {
	const request = { kind: "done-worktree" as const, repository: repository.path, worktree: worktree.id };

	test("finds the listed worktree and its removal by registered path", () => {
		const removal = removalOf({ kind: "running" });
		const target = doneDialogTarget({ repositories: sampleRepositories, removals: [removal], phoneRemovals: [] }, request);
		expect(target.repository).toBe(repository);
		expect(target.listed).toBe(worktree);
		expect(target.removal).toBe(removal);
	});

	test("a worktree that left the list is found in the removals by identity", () => {
		const gone = { ...worktree, id: "gone-id", path: "/elsewhere" };
		const removal = removalOf({ kind: "failed", failure, gone: true }, gone);
		const target = doneDialogTarget({ repositories: sampleRepositories, removals: [removal], phoneRemovals: [] }, { ...request, worktree: "gone-id" });
		expect(target.listed).toBeNull();
		expect(target.removal).toBe(removal);
	});

	test("nothing listed and nothing on record", () => {
		const target = doneDialogTarget({ repositories: sampleRepositories, removals: [], phoneRemovals: [] }, { ...request, repository: "/no/such" });
		expect(target).toEqual({ repository: undefined, listed: null, removal: null });
	});
});

describe("doneSubmission", () => {
	test("no removal is idle", () => {
		expect(doneSubmission(null)).toEqual({ running: false, submission: { running: false, failure: null } });
	});

	test("a running removal runs", () => {
		expect(doneSubmission(removalOf({ kind: "running" }))).toEqual({ running: true, submission: { running: true, failure: null } });
	});

	test("a failed removal shows its failure", () => {
		expect(doneSubmission(removalOf({ kind: "failed", failure, gone: false }))).toEqual({ running: false, submission: { running: false, failure } });
	});
});

describe("committedBase", () => {
	test("the same base asks for nothing", () => {
		expect(committedBase(" ", DEFAULT_DONE_OPTIONS)).toBeNull();
	});

	test("a new base asks for the options with it", () => {
		expect(committedBase(" develop ", DEFAULT_DONE_OPTIONS)).toEqual({ ...DEFAULT_DONE_OPTIONS, base: "develop" });
	});
});
