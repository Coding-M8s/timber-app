import { describe, expect, test } from "bun:test";
import {
	type Draft, draftOf, publishOutcome, pullRequestDialogLook, pullRequestWriter, uncommittedNote, worktreeListed,
} from "../src/mainview/components/generate-pull-request-parts";
import { sampleRepositories } from "../src/mainview/engine/mock";
import type { PullRequestCreationView } from "../src/mainview/pull-request-create-format";
import type { FileChange } from "../src/shared/file-changes";
import type { TimberFailure } from "../src/shared/model";

const written: Draft = { state: "written", title: "Add the thing", body: "Why.", note: "Written by Codex." };
const failure: TimberFailure = { command: "timber pr", diagnostic: "No remote.", output: null };
const change = (path: string): FileChange => ({ area: "unstaged", kind: "modified", path, previousPath: null, added: null, removed: null, version: "" });

describe("pullRequestWriter", () => {
	test("with no agent to run, it is the agent, with no command", () => {
		expect(pullRequestWriter({ ok: false, reason: "No agent." })).toEqual({ name: "The agent", command: "" });
	});
});

describe("draftOf", () => {
	test("a written pull request shows, with what changed meanwhile", () => {
		const draft = draftOf({ outcome: "generated", text: { kind: "pull-request", title: "T", body: "B" }, changed: [], leftOut: 0 }, "Codex");
		expect(draft).toEqual({ state: "written", title: "T", body: "B", note: "Written by Codex. Nothing has been published. Cancel leaves the form's title and description as they were." });
		const moved = draftOf({ outcome: "generated", text: { kind: "pull-request", title: "T", body: "B" }, changed: ["files"], leftOut: 0 }, "Codex");
		expect(moved.state === "written" && moved.note).toContain(" While it wrote, ");
	});

	test("an agent that failed shows its command", () => {
		expect(draftOf({ outcome: "failed", command: "codex exec", message: "No answer." }, "Codex")).toEqual({ state: "failed", command: "codex exec", message: "No answer." });
	});

	test("a refusal says why, and a stop says so", () => {
		expect(draftOf({ outcome: "refused", message: "Nothing to write about." }, "Codex")).toEqual({ state: "failed", command: null, message: "Nothing to write about." });
		expect(draftOf({ outcome: "stopped" }, "Codex")).toEqual({ state: "failed", command: null, message: "It was stopped." });
		expect(draftOf({ outcome: "generated", text: { kind: "commit", message: "m" }, changed: [], leftOut: 0 }, "Codex")).toEqual({ state: "failed", command: null, message: "It was stopped." });
	});
});

describe("publishOutcome", () => {
	const view = (change: Partial<PullRequestCreationView>): PullRequestCreationView => ({ toast: null, failure: null, reported: null, reviewerFailures: null, ...change });

	test("a failure of Timber fails the submission", () => {
		expect(publishOutcome(view({ failure: { title: "Not opened", note: "Nothing was pushed.", failure } }))).toEqual({ ok: false, failure });
	});

	test("nothing shown means nothing ran", () => {
		const outcome = publishOutcome(null);
		expect(outcome.ok).toBe(false);
		expect(!outcome.ok && outcome.failure.diagnostic).toBe("The pull request is already being created, or the worktree left the list. Nothing was run.");
	});

	test("an opened pull request has its toast, and one already open says its number", () => {
		expect(publishOutcome(view({ toast: "Pull request #4 opened" }))).toEqual({ ok: true, toast: "Pull request #4 opened" });
		expect(publishOutcome(view({ reported: { outcome: "exists", number: 7, url: "u", note: null } }))).toEqual({ ok: true, toast: "Pull request #7 was already open" });
		expect(publishOutcome(view({}))).toEqual({ ok: true, toast: "Pull request # was already open" });
	});
});

describe("uncommittedNote", () => {
	test("only while the Changes view shows this worktree's uncommitted files", () => {
		const changes = { worktree: "w", compared: "uncommitted" as const, files: [change("a.ts"), change("a.ts"), change("b.ts")] };
		expect(uncommittedNote(changes, "w")).toBe("2 uncommitted files are not in this pull request.");
		expect(uncommittedNote(changes, "other")).toBeNull();
		expect(uncommittedNote({ ...changes, compared: "base" }, "w")).toBeNull();
		expect(uncommittedNote({ ...changes, files: null }, "w")).toBeNull();
		expect(uncommittedNote(null, "w")).toBeNull();
	});
});

describe("worktreeListed", () => {
	test("finds the worktree in its repository", () => {
		const repository = sampleRepositories[0]!;
		expect(worktreeListed(sampleRepositories, repository.path, repository.worktrees[0]!.id)).toBe(true);
		expect(worktreeListed(sampleRepositories, repository.path, "gone")).toBe(false);
		expect(worktreeListed(sampleRepositories, "/no/such", repository.worktrees[0]!.id)).toBe(false);
	});
});

describe("pullRequestDialogLook", () => {
	test("while writing, nothing can be published", () => {
		expect(pullRequestDialogLook({ state: "writing" }, null, true)).toEqual({
			written: null, title: "Writing the pull request", failureTitle: "The pull request was not opened", canSubmit: false, cancelLabel: "Cancel",
		});
	});

	test("a failed draft closes", () => {
		expect(pullRequestDialogLook({ state: "failed", command: null, message: "m" }, null, true).cancelLabel).toBe("Close");
	});

	test("written text publishes while listed and titled", () => {
		const look = pullRequestDialogLook(written, { title: "Timber refused" }, true);
		expect(look).toEqual({ written, title: "Open this pull request?", failureTitle: "Timber refused", canSubmit: true, cancelLabel: "Cancel" });
		expect(pullRequestDialogLook(written, null, false).canSubmit).toBe(false);
		expect(pullRequestDialogLook({ ...written, title: "  " }, null, true).canSubmit).toBe(false);
	});
});
