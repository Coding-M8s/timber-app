import { describe, expect, test } from "bun:test";
import { COMMITTING } from "../src/mainview/commit-format";
import { commitBoxLook, commitNote } from "../src/mainview/components/commit-box-parts";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { type AppState, type ChangesView, type GenerationRun, initialState } from "../src/mainview/store/state";
import type { FileChange } from "../src/shared/file-changes";

const repository = sampleRepositories[0]!;
// Tracking its upstream, two commits ahead and none behind, so the row offers Push.
const feature = repository.worktrees[1]!;
const staged: FileChange = { area: "staged", kind: "modified", path: "src/rules.ts", previousPath: null, added: null, removed: null, version: "" };
const generation = (change: Partial<GenerationRun> = {}): GenerationRun =>
	({ id: "g", running: false, by: "Codex", held: null, changed: [], leftOut: 0, filled: false, problem: null, ...change });

const view: ChangesView & { files: readonly FileChange[] } = {
	repository: repository.path, worktree: feature.id, files: [staged], more: false, compared: "uncommitted", base: null, problem: null, hasCommit: true,
	operation: null, detached: false, writing: false, settledWrites: 0, writeProblem: null, selected: null, diff: null, unchanged: null,
};
const stateWith = (change: Partial<AppState>): AppState => ({ ...initialState, repositories: sampleRepositories, ...change });

describe("commitNote", () => {
	test("a commit that runs says so first", () => {
		expect(commitNote(true, generation({ running: true }), "Write a commit message first.")).toBe(COMMITTING);
	});

	test("then the agent that writes", () => {
		expect(commitNote(false, generation({ running: true }), "Write a commit message first.")).toContain("Codex");
	});

	test("then why Commit waits, then who wrote the message, then nothing", () => {
		expect(commitNote(false, generation({ filled: true }), "Write a commit message first.")).toBe("Write a commit message first.");
		expect(commitNote(false, generation({ filled: true }), null)).toBe("Written by Codex. Read it before you use it.");
		expect(commitNote(false, generation(), null)).toBe("");
		expect(commitNote(false, undefined, null)).toBe("");
	});
});

describe("commitBoxLook", () => {
	test("with no message, Commit waits for one", () => {
		const look = commitBoxLook(stateWith({}), repository, feature, view);
		expect(look.message).toBe("");
		expect(look.blocker).toBe("Write a commit message first.");
		expect(look.disabled).toBe(true);
		expect(look.running).toBe(false);
		expect(look.committed).toBeNull();
		expect(look.problem).toBeNull();
		expect(look.push).toBeUndefined();
		expect(look.note).toBe("Write a commit message first.");
	});

	test("a message with staged files can commit, unless the writes wait", () => {
		const state = stateWith({ commitMessages: { [feature.id]: "Fix the rules" } });
		expect(commitBoxLook(state, repository, feature, view).disabled).toBe(false);
		expect(commitBoxLook(state, repository, feature, { ...view, writing: true }).disabled).toBe(true);
	});

	test("after a commit the row's Push is offered, and a failed one keeps its problem", () => {
		const problem = { command: "git commit -F -", message: "hook failed" };
		const state = stateWith({ commitRuns: { [feature.id]: { running: false, problem, committed: { commit: "abc1234def", short: "abc1234" } } } });
		const look = commitBoxLook(state, repository, feature, view);
		expect(look.committed?.short).toBe("abc1234");
		expect(look.push?.action).toBe("push");
		expect(look.problem).toBe(problem);
	});

	test("where Push skips its dialog, the offered Push shows its command and says while it runs", () => {
		const committed = { [feature.id]: { running: false, problem: null, committed: { commit: "abc1234def", short: "abc1234" } } };
		const preferences = { ...initialState.preferences, push: { ask: false, skip: [] } };
		const { push } = commitBoxLook(stateWith({ commitRuns: committed, preferences }), repository, feature, view);
		expect(push).toMatchObject({ opensDialog: false, busy: false });
		expect(push!.title).toContain(`timber publish --result-file <temporary file> -- ${feature.path}`);
		const operations = [{ kind: "sync-worktree" as const, action: "push" as const, repository: repository.path, worktree: feature.path }];
		expect(commitBoxLook(stateWith({ commitRuns: committed, preferences, operations }), repository, feature, view).push).toMatchObject({ busy: true, running: true });
	});

	test("a running commit makes Generate wait", () => {
		const state = stateWith({ commitRuns: { [feature.id]: { running: true, problem: null, committed: null } }, generations: { [feature.id]: { commit: generation() } } });
		const look = commitBoxLook(state, repository, feature, view);
		expect(look.running).toBe(true);
		expect(look.generateBlocker).toBe("A commit is running.");
		expect(look.generation?.by).toBe("Codex");
		expect(look.note).toBe(COMMITTING);
	});
});
