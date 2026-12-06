import { describe, expect, test } from "bun:test";
import {
	actedEditorEnding, donePreviewFields, donePreviewRefusal, editorLaunchOf, editorListedProblem, sampleRepositories,
} from "../src/mainview/engine/mock";
import { editorStartedResult } from "../src/shared/editor";
import type { OpenInEditorRequest, Repository, Worktree } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import type { DoneOptions } from "../src/shared/timber-done";

const repository = sampleRepositories[0]!;
const primary = repository.worktrees.find(worktree => worktree.primary)!;
const linked: Worktree = { ...repository.worktrees.find(worktree => !worktree.primary)!, locked: false, changes: { kind: "known", modified: ["a.ts"], untracked: [] } };
const asked = (extra: Partial<OpenInEditorRequest> = {}): OpenInEditorRequest => ({ repository: repository.path, worktree: linked.path, ...extra });
const listedWith = (extra: Partial<Repository>) => () => ({ ...repository, worktrees: [linked], ...extra });
const session: TerminalSession = {
	id: "mock-terminal-1", kind: "editor", name: "nvim", repository: repository.path, worktree: linked.id, path: linked.path,
	shell: "/usr/local/bin/nvim", command: "nvim .", state: { kind: "running" }, status: null, children: [],
};
const options = (extra: Partial<DoneOptions> = {}): DoneOptions => ({ keepBranch: false, keepIgnored: false, base: null, review: "keep", ...extra });

describe("editorListedProblem", () => {
	test("a repository not in the list", () => {
		expect(editorListedProblem(asked(), undefined, listedWith({}))).toEqual({ outcome: "not-listed", message: `${repository.path} is not a repository in this app's list. No editor was started.` });
	});

	test("a repository Git cannot read is not read", () => {
		let reads = 0;
		const problem = editorListedProblem(asked(), { ...repository, available: false }, listed => (reads++, listed));
		expect(problem).toEqual({ outcome: "not-listed", message: `Git cannot read the repository at ${repository.path}. No editor was started.` });
		expect(reads).toBe(0);
	});

	test("a listing Timber could not read", () => {
		expect(editorListedProblem(asked(), repository, listedWith({ failure: "boom" })))
			.toEqual({ outcome: "not-listed", message: `Timber could not list the worktrees of ${repository.path}, so no editor was started: boom` });
	});

	test("a worktree not listed, or with its folder missing", () => {
		expect(editorListedProblem(asked({ worktree: "/nowhere" }), repository, listedWith({}))?.outcome).toBe("not-listed");
		expect(editorListedProblem(asked(), repository, listedWith({ worktrees: [{ ...linked, pathExists: false }] })))
			.toEqual({ outcome: "not-listed", message: `The folder ${linked.path} is missing. No editor was started.` });
	});

	test("a listed worktree has no problem", () => {
		expect(editorListedProblem(asked(), repository, listedWith({}))).toBeNull();
	});
});

describe("editorLaunchOf", () => {
	test("the editor's command for the folder, and how it is shown", () => {
		expect(editorLaunchOf({ command: "code", terminal: false }, asked())).toEqual({ ok: true, executable: "code", arguments: [linked.path], command: `code ${linked.path}` });
	});

	test("a file that steps out of the worktree is refused", () => {
		const launch = editorLaunchOf({ command: "code", terminal: false }, asked({ file: "../x" }));
		expect(launch.ok).toBe(false);
		if (!launch.ok) expect(launch.result).toMatchObject({ outcome: "failed", command: null });
	});

	test("a command that cannot be read is refused", () => {
		const launch = editorLaunchOf({ command: "", terminal: false }, asked());
		expect(launch.ok).toBe(false);
		if (!launch.ok && launch.result.outcome === "failed") expect(launch.result.message.endsWith("Change it in Settings, Editor.")).toBe(true);
	});
});

describe("actedEditorEnding", () => {
	test("a terminal editor never fails right after it starts", () => {
		expect(actedEditorEnding(true, "fails")).toBe("opens");
		expect(actedEditorEnding(false, "fails")).toBe("fails");
		expect(actedEditorEnding(true, "not-found")).toBe("not-found");
	});
});

describe("editorStartedResult", () => {
	test("each way the session starts", () => {
		expect(editorStartedResult({ outcome: "opened", session }, "nvim x")).toEqual({ outcome: "opened", command: "nvim .", session });
		expect(editorStartedResult({ outcome: "not-listed", message: "gone" }, "nvim x")).toEqual({ outcome: "not-listed", message: "gone" });
		expect(editorStartedResult({ outcome: "not-found", command: "nvim .", executable: "nvim", message: "no" }, "nvim x"))
			.toEqual({ outcome: "not-found", command: "nvim .", executable: "nvim", message: "no" });
		expect(editorStartedResult({ outcome: "failed", message: "bad" }, "nvim x")).toEqual({ outcome: "failed", command: "nvim x", message: "bad" });
		expect(editorStartedResult({ outcome: "failed", command: "nvim .", message: "bad" }, "nvim x")).toEqual({ outcome: "failed", command: "nvim .", message: "bad" });
		expect(editorStartedResult({ outcome: "not-configured", message: "none" }, "nvim x")).toEqual({ outcome: "failed", command: "nvim x", message: "none" });
	});
});

describe("donePreviewRefusal", () => {
	const worktrees = repository.worktrees;

	test("Timber's refusals, in its own words", () => {
		expect(donePreviewRefusal(primary, [], options(), worktrees)).toBe("Select an existing linked worktree; the primary worktree cannot be removed.");
		expect(donePreviewRefusal({ ...linked, locked: true }, [], options(), worktrees)).toBe(`Worktree at ${linked.path} is locked; unlock it explicitly before cleanup.`);
		expect(donePreviewRefusal({ ...linked, changes: { kind: "unknown", reason: "x" } }, [], options(), worktrees)).toBe("Cannot verify worktree file status.");
		expect(donePreviewRefusal(linked, ["dist/"], options({ keepIgnored: true }), worktrees))
			.toBe("Ignored files exist. Move them out of the worktree or choose to discard ignored files.");
		expect(donePreviewRefusal(linked, [], options({ base: "nope" }), worktrees)).toBe("Base branch nope is missing or ambiguous. Select an exact branch.");
		expect(donePreviewRefusal(linked, [], options({ base: linked.branch }), worktrees)).toBe("The cleanup target is the base branch and cannot be deleted.");
	});

	test("a preview goes on otherwise", () => {
		expect(donePreviewRefusal(linked, ["dist/"], options(), worktrees)).toBeNull();
		expect(donePreviewRefusal(linked, [], options({ base: linked.branch, keepBranch: true }), worktrees)).toBeNull();
		expect(donePreviewRefusal(linked, [], options({ base: "main" }), worktrees)).toBeNull();
	});
});

describe("donePreviewFields", () => {
	test("the record names the worktree, its files, and the options", () => {
		const fields = donePreviewFields(repository.path, linked.path, linked, ["dist/"], options({ base: "main" }));
		expect(fields.repository).toEqual({ commonGitDir: `${repository.path}/.git`, primaryWorktreeRoot: repository.path, currentWorktreeRoot: repository.path });
		expect(fields.worktree.status).toEqual({ kind: "known", modified: ["a.ts"], untracked: [], ignored: ["dist/"] });
		expect(fields.worktree.canonicalPath).toBe(linked.canonicalPath ?? linked.path);
		expect(fields.options).toEqual({ keepBranch: false, discardIgnored: true, base: "main", keepReview: true });
		expect(fields.review).toBeNull();
	});

	test("each review flag is printed only when given, with the review the removal may delete, as Timber 0.5.0 does (issue 688)", () => {
		const branch = linked.branch!;
		const plain = donePreviewFields(repository.path, linked.path, linked, [], options({ review: "default" }));
		expect(plain.options).toEqual({ keepBranch: false, discardIgnored: true });
		expect(plain.review).toEqual({ remote: "origin", ref: `refs/timber/reviews/${branch}`, when: "merged-author" });
		const deleting = donePreviewFields(repository.path, linked.path, linked, [], options({ review: "delete" }));
		expect(deleting.options).toEqual({ keepBranch: false, discardIgnored: true, deleteReview: true });
		expect(deleting.review).toEqual({ remote: "origin", ref: `refs/timber/reviews/${branch}`, when: "always" });
	});

	test("--delete-review is refused with --keep-branch and on a detached HEAD, as Timber refuses it", () => {
		expect(donePreviewRefusal(linked, [], options({ review: "delete", keepBranch: true }), [linked])).toContain("Cannot combine --keep-branch and --delete-review");
		expect(donePreviewRefusal({ ...linked, branch: null, detached: true }, [], options({ review: "delete" }), [linked])).toContain("detached HEAD");
	});

	test("no base is left out, and unknown files read as none", () => {
		const fields = donePreviewFields(repository.path, "/p", { ...linked, canonicalPath: null, changes: { kind: "unknown", reason: "x" } } as Worktree, [], options({ keepIgnored: true }));
		expect(fields.options).toEqual({ keepBranch: false, discardIgnored: false, keepReview: true });
		expect(fields.worktree.canonicalPath).toBe("/p");
		expect(fields.worktree.status).toEqual({ kind: "known", modified: [], untracked: [], ignored: [] });
	});
});
