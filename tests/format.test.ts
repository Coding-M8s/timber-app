import { describe, expect, test } from "bun:test";
import { DELETE_GROUP_HINT, MOVE_GROUP_HINT, TIMBER_INSTALL_COMMAND, TIMBER_LIST_FAILURE_TITLE, describeChanges, describeGroupNameProblem, describeListNotice, describeReloadError, describeRow, describeRowMarkers, describeSync, describeTimberProblem, describeWorktreeKind, describeWorktreeSync, worktreeLabel } from "../src/mainview/format";
import { browserSampleRepositories, createMockEngine, sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import type { Worktree } from "../src/shared/model";
import type { PullRequest, PullRequestEntry } from "../src/shared/pull-requests";

const base: Worktree = {
	id: "/work/app/.git\0verified\0/work/app",
	path: "/work/app",
	canonicalPath: "/work/app",
	branch: "main",
	head: "1234567890abcdef1234567890abcdef12345678",
	primary: true,
	detached: false,
	locked: false,
	prunable: false,
	pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] },
	base: null,
	issue: null,
	sync: { kind: "unpublished" },
	baseCounts: null,
};
const linked: Worktree = { ...base, primary: false };
const missing: Worktree = { ...linked, pathExists: false, prunable: true, canonicalPath: null, changes: { kind: "unknown", reason: "Worktree path is missing" } };
const unread: Worktree = { ...linked, canonicalPath: null, changes: { kind: "unknown", reason: "Cannot inspect worktree; check directory access" } };

describe("describeSync", () => {
	test("covers every state a branch can be in", () => {
		expect(describeSync({ kind: "unpublished" })).toBe("Not published yet");
		expect(describeSync({ kind: "gone", upstream: "origin/x" })).toBe("Upstream origin/x was deleted");
		expect(describeSync({ kind: "tracking", upstream: "origin/x", ahead: 0, behind: 0 })).toBe("In sync with origin/x");
		expect(describeSync({ kind: "tracking", upstream: "origin/x", ahead: 2, behind: 0 })).toBe("2 to push to origin/x");
		expect(describeSync({ kind: "tracking", upstream: "origin/x", ahead: 0, behind: 3 })).toBe("3 to pull from origin/x");
		expect(describeSync({ kind: "tracking", upstream: "origin/x", ahead: 2, behind: 3 })).toBe("2 ahead, 3 behind origin/x");
	});
});

describe("worktree text", () => {
	test("labels a branch by name and a detached HEAD by short commit", () => {
		expect(worktreeLabel(base)).toBe("main");
		expect(worktreeLabel({ ...base, branch: null })).toBe("detached at 1234567");
		expect(worktreeLabel({ ...base, branch: null, head: null })).toBe("detached");
		expect(worktreeLabel({ ...base, branch: null, rebasing: "feat/x" })).toBe("feat/x");
	});

	test("describes changes, and says why when Timber could not read the folder", () => {
		expect(describeChanges(base)).toBe("Clean");
		expect(describeChanges({ ...base, changes: { kind: "known", modified: ["a.ts", "b.ts", "c d.ts"], untracked: ["new.ts"] } })).toBe("3 modified, 1 untracked");
		expect(describeChanges(missing)).toBe("Status unknown: Worktree path is missing");
	});

	test("says how a worktree's branch stands, and that it is unknown when Git could not say", () => {
		expect(describeWorktreeSync(base)).toBe("Not published yet");
		expect(describeWorktreeSync({ ...linked, sync: null })).toBe("Sync unknown");
		expect(describeWorktreeSync({ ...linked, branch: null, detached: true, sync: null })).toBeNull();
	});

	test("says which kind of checkout a worktree is", () => {
		expect(describeWorktreeKind(base)).toBe("Primary checkout");
		expect(describeWorktreeKind(linked)).toBe("Worktree");
		expect(describeWorktreeKind({ ...missing, primary: true })).toBe("Primary checkout");
	});

	test("names the command that failed", () => {
		expect(TIMBER_LIST_FAILURE_TITLE).toBe("timber ls --json failed");
	});
});

describe("describeRowMarkers", () => {
	const tracking = (ahead: number, behind: number): Worktree => ({ ...linked, sync: { kind: "tracking", upstream: "origin/main", ahead, behind } });
	const level = tracking(0, 0);
	/** Each marker as "kind|place|text", which is everything but the tooltip. */
	const shown = (worktree: Worktree) => describeRowMarkers(worktree).map(marker => `${marker.kind}|${marker.place}|${marker.text}`);
	const tooltips = (worktree: Worktree) => describeRowMarkers(worktree).map(marker => marker.tooltip);

	test("a clean worktree that is level with its upstream has no markers", () => {
		expect(describeRowMarkers(level)).toEqual([]);
		expect(describeRowMarkers({ ...level, primary: true })).toEqual([]);
	});

	test("commits to push", () => {
		expect(describeRowMarkers(tracking(2, 0))).toEqual([
			{ kind: "ahead", place: "branch", text: "2", tooltip: "2 commits to push to origin/main, as of the last fetch." },
		]);
		expect(tooltips(tracking(1, 0))).toEqual(["1 commit to push to origin/main, as of the last fetch."]);
	});

	test("commits to pull", () => {
		expect(describeRowMarkers(tracking(0, 3))).toEqual([
			{ kind: "behind", place: "branch", text: "3", tooltip: "3 commits to pull from origin/main, as of the last fetch." },
		]);
		expect(tooltips(tracking(0, 1))).toEqual(["1 commit to pull from origin/main, as of the last fetch."]);
	});

	test("both, with the commits to pull first", () => {
		expect(shown(tracking(12, 1))).toEqual(["behind|branch|1", "ahead|branch|12"]);
	});

	test("local only, for a branch with no upstream", () => {
		expect(describeRowMarkers({ ...linked, sync: { kind: "unpublished" } })).toEqual([
			{ kind: "local-only", place: "branch", text: "local only", tooltip: "This branch has no upstream. It has not been published." },
		]);
	});

	test("a branch never published with commits no remote has shows them as commits to push, and with none keeps local only", () => {
		expect(describeRowMarkers({ ...linked, sync: { kind: "unpublished", unpushed: 2 } })).toEqual([
			{ kind: "ahead", place: "branch", text: "2", tooltip: "2 commits that no remote branch has, as of the last fetch. This branch has not been published yet." },
		]);
		expect(describeRowMarkers({ ...linked, sync: { kind: "unpublished", unpushed: 0 } }).map(marker => marker.kind)).toEqual(["local-only"]);
		expect(describeRowMarkers({ ...linked, branch: null, detached: true, sync: null }).map(marker => marker.kind)).not.toContain("ahead");
		expect(describeSync({ kind: "unpublished", unpushed: 2 })).toBe("Not published yet: 2 to push");
		expect(describeSync({ kind: "unpublished", unpushed: 0 })).toBe("Not published yet");
	});

	test("upstream gone, for a branch whose upstream was deleted", () => {
		expect(describeRowMarkers({ ...linked, sync: { kind: "gone", upstream: "origin/feat/x" } })).toEqual([
			{ kind: "upstream-gone", place: "branch", text: "upstream gone", tooltip: "The upstream branch origin/feat/x no longer exists, as of the last fetch." },
		]);
	});

	test("sync unknown, for a branch Git could not answer about, so it is not taken for up to date", () => {
		expect(describeRowMarkers({ ...level, sync: null })).toEqual([{
			kind: "sync-unknown",
			place: "branch",
			text: "sync unknown",
			tooltip: "Git could not say how this branch stands against its upstream. It may have commits to push or to pull.",
		}]);
	});

	test("merge conflicts (issue 839): a red flag whose sentence says what stopped, on how many files, and what to do next", () => {
		const rebasing: Worktree = { ...level, branch: null, detached: true, sync: null, changes: { kind: "known", modified: ["a", "b"], untracked: [] }, conflicts: { files: 2, operation: "rebase" } };
		expect(describeRowMarkers(rebasing)[0]).toEqual({
			kind: "merge-conflicts",
			place: "state",
			text: "merge conflicts",
			tooltip: "A rebase stopped on conflicts in 2 files. Resolve them in Changes, then go on with git rebase --continue, or undo the rebase with git rebase --abort.",
		});
		const one = (operation: NonNullable<Worktree["conflicts"]>["operation"]) => tooltips({ ...level, conflicts: { files: 1, operation } })[0];
		expect(one("merge")).toBe("A merge stopped on conflicts in 1 file. Resolve it in Changes, then go on with git merge --continue, or undo the merge with git merge --abort.");
		expect(one("cherry-pick")).toBe("A cherry-pick stopped on conflicts in 1 file. Resolve it in Changes, then go on with git cherry-pick --continue, or undo the cherry-pick with git cherry-pick --abort.");
		expect(one("revert")).toBe("A revert stopped on conflicts in 1 file. Resolve it in Changes, then go on with git revert --continue, or undo the revert with git revert --abort.");
		expect(one(null)).toBe("1 file is in conflict. Resolve it in Changes.");
		expect(tooltips({ ...level, conflicts: { files: 3, operation: null } })).toEqual(["3 files are in conflict. Resolve them in Changes."]);
	});

	test("merge conflicts go once no file is in conflict", () => {
		expect(describeRowMarkers({ ...level, conflicts: { files: 0, operation: "rebase" } })).toEqual([]);
		expect(describeRowMarkers(level).map(marker => marker.kind)).not.toContain("merge-conflicts");
	});

	test("a worktree being rebased is flagged rebasing in place of detached HEAD (issue 1544): merge conflicts first, then base counts, then rebasing", () => {
		const stopped: Worktree = {
			...level, branch: null, detached: true, sync: null, rebasing: "feat/x",
			base: { kind: "assigned", ref: "refs/remotes/origin/main" }, baseCounts: { kind: "counted", ahead: 4, behind: 1 },
			changes: { kind: "known", modified: ["a"], untracked: [] }, conflicts: { files: 1, operation: "rebase" },
		};
		expect(describeRowMarkers(stopped).map(marker => marker.kind)).toEqual(["merge-conflicts", "base-counts", "rebasing", "modified"]);
		expect(describeRowMarkers({ ...level, branch: null, detached: true, sync: null, rebasing: "feat/x" })).toEqual([
			{ kind: "rebasing", place: "state", text: "rebasing", tooltip: "A rebase of feat/x is in progress here. The folder is at commit 1234567." },
		]);
	});

	test("merge conflicts come after not from Timber and a removal, before detached HEAD and the pull request's checks", () => {
		const pullRequest: PullRequestEntry = {
			path: linked.path, branch: null, outcome: "found",
			pullRequest: {
				number: 7, url: "https://github.com/o/r/pull/7", title: "", state: "open", baseBranch: "main",
				checks: { summary: "failing", passing: 0, failing: 1, pending: 0, runs: [] },
				review: "none", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor: null,
			},
		};
		const worktree: Worktree = {
			...level, branch: null, detached: true, sync: null, base: { kind: "unassigned" },
			changes: { kind: "known", modified: ["a"], untracked: [] }, conflicts: { files: 1, operation: "rebase" },
		};
		const kinds = describeRowMarkers(worktree, pullRequest, { kind: "running" }).map(marker => marker.kind);
		expect(kinds.slice(0, 3)).toEqual(["not-from-timber", "removing", "merge-conflicts"]);
		expect(kinds.indexOf("merge-conflicts")).toBeLessThan(kinds.indexOf("detached"));
		expect(kinds.indexOf("merge-conflicts")).toBeLessThan(kinds.indexOf("checks-failing"));
		expect(kinds).toContain("checks-failing");
	});

	describe("a pull request that conflicts with its base (issue 1027)", () => {
		const entry = (fields: Partial<PullRequest> = {}): PullRequestEntry => ({
			path: linked.path, branch: "feat/x", outcome: "found",
			pullRequest: {
				number: 42, url: "https://github.com/o/r/pull/42", title: "", state: "open", baseBranch: "main",
				checks: { summary: "failing", passing: 0, failing: 1, pending: 0, runs: [] },
				review: "none", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor: null, mergeable: "conflicting",
				...fields,
			},
		});
		const flag = (pullRequest: PullRequestEntry, worktree: Worktree = level, host?: "github" | "bitbucket") =>
			describeRowMarkers(worktree, pullRequest, null, host).filter(marker => marker.kind === "merge-conflicts");

		test("shows the red flag for an open or draft one, naming the host and the pull request's base, with what to do next", () => {
			expect(flag(entry())).toEqual([{
				kind: "merge-conflicts", place: "state", text: "merge conflicts",
				tooltip: "GitHub says pull request #42 conflicts with main. Rebase this branch onto main, then use Force push in the desktop app.",
			}]);
			expect(flag(entry({ state: "draft", baseBranch: "develop" }), level, "bitbucket").map(marker => marker.tooltip)).toEqual([
				"Bitbucket says pull request #42 conflicts with develop. Rebase this branch onto develop, then use Force push in the desktop app.",
			]);
		});

		test("shows nothing when the host says it merges, cannot say yet, or did not say, or once it is merged or closed", () => {
			expect(flag(entry({ mergeable: "mergeable" }))).toEqual([]);
			expect(flag(entry({ mergeable: "unknown" }))).toEqual([]);
			const older = entry();
			if (older.outcome === "found") delete older.pullRequest.mergeable;
			expect(flag(older)).toEqual([]);
			expect(flag(entry({ state: "merged" }))).toEqual([]);
			expect(flag(entry({ state: "closed" }))).toEqual([]);
			expect(flag({ path: linked.path, branch: "feat/x", outcome: "none" })).toEqual([]);
		});

		test("shows once when the worktree's files conflict too, saying the worktree's first", () => {
			const worktree: Worktree = { ...level, conflicts: { files: 2, operation: "rebase" } };
			const markers = flag(entry(), worktree, "bitbucket");
			expect(markers).toHaveLength(1);
			expect(markers[0]!.tooltip).toBe("A rebase stopped on conflicts in 2 files. Resolve them in Changes, then go on with git rebase --continue, or undo the rebase with git rebase --abort. Bitbucket also says pull request #42 conflicts with main.");
			expect(describeRow(describeRowMarkers(worktree, entry(), null, "bitbucket"))).toContain("Bitbucket also says pull request #42 conflicts with main.");
		});

		test("comes where the worktree's own conflicts do: after not from Timber and a removal, before detached HEAD and the pull request's checks", () => {
			const worktree: Worktree = { ...level, branch: null, detached: true, sync: null, base: { kind: "unassigned" }, changes: { kind: "known", modified: ["a"], untracked: [] } };
			const kinds = describeRowMarkers(worktree, entry(), { kind: "running" }).map(marker => marker.kind);
			expect(kinds.slice(0, 3)).toEqual(["not-from-timber", "removing", "merge-conflicts"]);
			expect(kinds.indexOf("merge-conflicts")).toBeLessThan(kinds.indexOf("detached"));
			expect(kinds.indexOf("merge-conflicts")).toBeLessThan(kinds.indexOf("checks-failing"));
			expect(kinds.filter(kind => kind === "merge-conflicts")).toHaveLength(1);
		});
	});

	test("detached HEAD, which has no upstream state to show or to miss", () => {
		expect(describeRowMarkers({ ...level, branch: null, detached: true, sync: null })).toEqual([
			{ kind: "detached", place: "state", text: "detached HEAD", tooltip: "No branch is checked out here. The folder is at commit 1234567." },
		]);
		expect(tooltips({ ...level, branch: null, detached: true, head: null, sync: null })).toEqual(["No branch is checked out here."]);
	});

	test("locked", () => {
		expect(describeRowMarkers({ ...level, locked: true })).toEqual([
			{ kind: "locked", place: "state", text: "locked", tooltip: "Locked: Git will not prune, move, or remove this worktree until it is unlocked." },
		]);
	});

	test("prunable, for a worktree whose folder is still there", () => {
		expect(describeRowMarkers({ ...level, prunable: true })).toEqual([{
			kind: "prunable",
			place: "state",
			text: "prunable",
			tooltip: "Prunable: Git considers the record of this worktree stale, and git worktree prune would remove the record.",
		}]);
	});

	test("folder missing, which says prunable by itself and never shows as clean", () => {
		expect(describeRowMarkers({ ...missing, sync: level.sync })).toEqual([
			{ kind: "folder-missing", place: "state", text: "folder missing", tooltip: "The folder is missing: /work/app. Its status is unknown." },
		]);
		expect(shown({ ...missing, sync: level.sync, locked: true })).toEqual(["folder-missing|state|folder missing", "locked|state|locked"]);
	});

	test("status unknown, with Timber's reason, and never as clean", () => {
		expect(describeRowMarkers({ ...unread, sync: level.sync })).toEqual([{
			kind: "status-unknown",
			place: "state",
			text: "status unknown",
			tooltip: "Timber could not read this worktree, so it may hold changes. Timber says: Cannot inspect worktree; check directory access.",
		}]);
		expect(shown({ ...unread, sync: level.sync, prunable: true })).toEqual(["status-unknown|state|status unknown", "prunable|state|prunable"]);
		// A reason that already ends a sentence is not given a second full stop.
		expect(tooltips({ ...unread, sync: level.sync, changes: { kind: "unknown", reason: "Disk not ready. " } }))
			.toEqual(["Timber could not read this worktree, so it may hold changes. Timber says: Disk not ready."]);
	});

	test("counts of modified and untracked files", () => {
		expect(describeRowMarkers({ ...level, changes: { kind: "known", modified: ["a.ts", "b.ts", "c d.ts"], untracked: ["new.ts"] } })).toEqual([
			{ kind: "modified", place: "changes", text: "3M", tooltip: "3 files with uncommitted changes: modified, added, deleted, or renamed." },
			{ kind: "untracked", place: "changes", text: "1U", tooltip: "1 untracked file: new, and not added to Git." },
		]);
		expect(describeRowMarkers({ ...level, changes: { kind: "known", modified: ["a.ts"], untracked: [] } })).toEqual([
			{ kind: "modified", place: "changes", text: "1M", tooltip: "1 file with uncommitted changes: modified, added, deleted, or renamed." },
		]);
		expect(describeRowMarkers({ ...level, changes: { kind: "known", modified: [], untracked: ["a", "b"] } })).toEqual([
			{ kind: "untracked", place: "changes", text: "2U", tooltip: "2 untracked files: new, and not added to Git." },
		]);
	});

	test("everything at once, in the order the row shows it", () => {
		const busy: Worktree = { ...tracking(1, 14), locked: true, prunable: true, changes: { kind: "known", modified: ["a"], untracked: ["b"] } };
		expect(shown(busy)).toEqual(["behind|branch|14", "ahead|branch|1", "locked|state|locked", "prunable|state|prunable", "modified|changes|1M", "untracked|changes|1U"]);
		expect(shown({ ...unread, sync: null, locked: true })).toEqual(["sync-unknown|branch|sync unknown", "status-unknown|state|status unknown", "locked|state|locked"]);
	});

	test("every marker has a short text and a whole sentence, and the row's description is all the sentences", () => {
		const all = browserSampleRepositories.flatMap(repository => repository.worktrees).flatMap(worktree => describeRowMarkers(worktree));
		expect(all.length).toBeGreaterThan(0);
		for (const marker of all) {
			expect(marker.text).not.toBe("");
			expect(marker.tooltip).toMatch(/^[A-Z0-9].*\.$/);
		}
		const markers = describeRowMarkers({ ...tracking(2, 0), changes: { kind: "known", modified: ["a"], untracked: [] } });
		expect(describeRow(markers)).toBe("2 commits to push to origin/main, as of the last fetch. 1 file with uncommitted changes: modified, added, deleted, or renamed.");
		expect(describeRow([])).toBe("");
	});
});

describe("sample data", () => {
	test("the browser build shows every marker a row can have, and a row with none", () => {
		const worktrees = browserSampleRepositories.flatMap(repository => repository.worktrees);
		const kinds = new Set(worktrees.flatMap(worktree => describeRowMarkers(worktree)).map(marker => marker.kind));
		expect([...kinds].sort()).toEqual([
			"ahead", "base-counts", "base-unknown", "behind", "detached", "folder-missing", "local-only", "locked", "merge-conflicts", "modified", "not-from-timber", "prunable", "rebasing", "status-unknown", "sync-unknown", "untracked", "upstream-gone",
		]);
		expect(worktrees.some(worktree => describeRowMarkers(worktree).length === 0)).toBe(true);
		expect(new Set(worktrees.map(worktree => worktree.id)).size).toBe(worktrees.length);
	});
});

describe("mock engine", () => {
	test("returns a copy, so the interface cannot change the sample data", async () => {
		const first = await createMockEngine().listRepositories();
		first[0]!.worktrees.length = 0;
		expect((await createMockEngine().listRepositories())[0]!.worktrees.length).toBe(sampleRepositories[0]!.worktrees.length);
	});
});

describe("describeTimberProblem", () => {
	test("has nothing to say when Timber is ready", () => {
		expect(describeTimberProblem(sampleTimberStatuses.ready)).toBeNull();
	});

	test("says Timber is not installed and that the newest release is needed", () => {
		const problem = describeTimberProblem({ state: "not-found", source: "path", path: null })!;
		expect(problem.title).toBe("Timber is not installed");
		expect(problem.text).toBe("Timber app needs the timber command, the newest release, on your PATH.");
		expect(problem.action).toBe("Install it with:");
	});

	test("names the override when it is the one that failed", () => {
		const problem = describeTimberProblem({ state: "not-found", source: "override", path: "/opt/dev/timber" })!;
		expect(problem.text).toContain("TIMBER_APP_TIMBER_PATH points to /opt/dev/timber");
		expect(problem.action).toBeNull();
	});

	test("names the chosen file when it is the one that failed, and offers no installer", () => {
		const problem = describeTimberProblem({ state: "not-found", source: "setting", path: "/opt/timber" })!;
		expect(problem.text).toBe("Settings, Timber, Executable points to /opt/timber, but no Timber answered there. Choose another file, or the Timber that comes with the app.");
		expect(problem.action).toBeNull();
	});

	test("a broken bundled Timber points to reinstalling or choosing another, not to the installer", () => {
		const missing = describeTimberProblem({ state: "not-found", source: "bundled", path: "/app/timber/timber" })!;
		expect(missing.title).toBe("The Timber that comes with the app is not working");
		expect(missing.text).toContain("Reinstall the app, or choose another Timber in Settings, Timber, Executable.");
		expect(missing.action).toBeNull();
		const old = describeTimberProblem({ state: "too-old", source: "bundled", path: "/app/timber/timber", found: "0.1.0", required: "0.1.3" })!;
		expect(old.text).toContain("is 0.1.0, but Timber app needs 0.1.3 or newer");
		expect(old.action).toBeNull();
	});

	test("an old chosen Timber is named as the chosen one", () => {
		const problem = describeTimberProblem({ state: "too-old", source: "setting", path: "/opt/timber", found: "0.1.3", required: "0.1.4", latestRelease: true })!;
		expect(problem.text).toBe("Found Timber 0.1.3 at /opt/timber, the one chosen in Settings, Timber, Executable. Timber app needs the newest release, 0.1.4.");
	});

	test("names the found and required versions for an old Timber", () => {
		const problem = describeTimberProblem({ state: "too-old", source: "path", path: "/usr/bin/timber", found: "0.1.0", required: "0.1.1" })!;
		expect(problem.title).toBe("Timber is too old");
		expect(problem.text).toBe("Found Timber 0.1.0 at /usr/bin/timber. Timber app needs 0.1.1 or newer.");
		expect(problem.action).toBe("Update it with:");
	});

	test("the install command is Timber's own installer", () => {
		expect(TIMBER_INSTALL_COMMAND).toStartWith("curl -fsSL https://github.com/Coding-M8s/timber/releases/");
	});
});

describe("mock engine and Timber", () => {
	test("is ready by default and can stand in for every state", async () => {
		expect((await createMockEngine().timberStatus()).state).toBe("ready");
		for (const status of Object.values(sampleTimberStatuses)) {
			const engine = createMockEngine(sampleRepositories, status);
			expect(await engine.timberStatus()).toEqual(status);
			expect(await engine.recheckTimber()).toEqual(status);
		}
	});

	test("can act out an install between the first look and Retry", async () => {
		let installed = false;
		const engine = createMockEngine(sampleRepositories, () => installed ? sampleTimberStatuses.ready : sampleTimberStatuses["not-found"]);
		expect((await engine.timberStatus()).state).toBe("not-found");
		installed = true;
		expect((await engine.recheckTimber()).state).toBe("ready");
	});
});

describe("describeReloadError", () => {
	test("names the repository when one was being reloaded", () => {
		expect(describeReloadError({ repository: "/work/timber", message: "Git is busy" }, sampleRepositories))
			.toEqual({ title: "Could not refresh timber", text: "Git is busy" });
	});

	test("stays general for a reload of everything or an unknown repository", () => {
		expect(describeReloadError({ repository: null, message: "Git is busy" }, sampleRepositories).title).toBe("Could not refresh");
		expect(describeReloadError({ repository: "/work/gone", message: "Git is busy" }, sampleRepositories).title).toBe("Could not refresh");
	});
});

describe("describeListNotice", () => {
	test("says why a group can't go where it was asked to", () => {
		const said = (notice: Parameters<typeof describeListNotice>[0]) => describeListNotice(notice, sampleRepositories);
		expect(said({ kind: "group-refused", reason: "inside-itself" })).toEqual({ title: "The group can't go there", text: "A group can't go inside itself or one of its own subgroups.", problem: false });
		expect(said({ kind: "group-refused", reason: "too-deep" }).text).toBe("Groups nest at most 3 levels deep.");
		expect(said({ kind: "group-refused", reason: "name-taken", name: "Misc" }).text).toBe("There is already a group named Misc there.");
	});

	test("names the listed repository, falling back to its folder name", () => {
		expect(describeListNotice({ kind: "already-listed", repository: "/work/timber" }, sampleRepositories))
			.toEqual({ title: "timber is already in the list", text: "That folder belongs to it, so nothing was added.", problem: false });
		expect(describeListNotice({ kind: "already-listed", repository: "C:\\work\\other\\" }, sampleRepositories).title)
			.toBe("other is already in the list");
	});

	test("says which folder is not a Git repository and what to pick instead", () => {
		expect(describeListNotice({ kind: "not-a-repository", folder: "/home/sam/Documents" }, [])).toEqual({
			title: "Not a Git repository",
			text: "/home/sam/Documents is not inside a Git repository. Pick a repository folder or one of its worktrees.",
			problem: true,
		});
	});

	test("explains the override and passes a failure on", () => {
		expect(describeListNotice({ kind: "overridden" }, []).title).toBe("The list comes from TIMBER_APP_REPOS");
		expect(describeListNotice({ kind: "failed", action: "add", message: "disk full" }, []))
			.toEqual({ title: "Could not add the repository", text: "disk full", problem: true });
		expect(describeListNotice({ kind: "failed", action: "remove", message: "disk full" }, []).title)
			.toBe("Could not remove the repository");
		expect(describeListNotice({ kind: "failed", action: "reorder", message: "disk full" }, []))
			.toEqual({ title: "Could not save the order of the repositories", text: "disk full", problem: true });
		expect(describeListNotice({ kind: "failed", action: "group", message: "disk full" }, []))
			.toEqual({ title: "Could not save the groups", text: "disk full", problem: true });
	});

	test("the override names grouping too", () => {
		expect(describeListNotice({ kind: "overridden" }, []).text)
			.toBe("That variable is set, so the app shows its repositories and leaves the saved list alone. Unset it to add, remove, reorder, or group repositories here.");
	});
});

describe("repository group words", () => {
	test("say what is wrong with a name", () => {
		expect(describeGroupNameProblem({ kind: "empty" })).toBe("Type a name for the group.");
		expect(describeGroupNameProblem({ kind: "taken", name: "Work" })).toBe("There is already a group named Work.");
	});

	test("say what deleting and moving a group do", () => {
		expect(DELETE_GROUP_HINT).toBe("Its repositories and subgroups move up a level, and stay in the list.");
		expect(MOVE_GROUP_HINT).toBe("Drag to reorder, or onto another group to put it inside. Alt+Up and Alt+Down move it among its neighbors.");
	});
});

describe("the marker for a saved base Timber cannot use", () => {
	const kinds = (worktree: Worktree) => describeRowMarkers(worktree).map(marker => marker.kind);

	test("invalid metadata is marked, with the reason in its sentence", () => {
		const marker = describeRowMarkers({ ...linked, base: { kind: "invalid", reason: "malformed" } }).find(candidate => candidate.kind === "base-unknown")!;
		expect(marker).toMatchObject({ place: "state", text: "base unknown" });
		expect(marker.tooltip).toContain("it is not in the form Timber expects");
		expect(kinds({ ...linked, base: { kind: "invalid", reason: "stale" } })).toContain("base-unknown");
		expect(kinds({ ...linked, base: { kind: "invalid", reason: "unreadable" } })).toContain("base-unknown");
	});

	test("a saved base, no saved base, and a Timber that reports none are not marked", () => {
		expect(kinds({ ...linked, base: { kind: "assigned", ref: "refs/remotes/origin/main" } })).not.toContain("base-unknown");
		expect(kinds({ ...linked, base: { kind: "unassigned" } })).not.toContain("base-unknown");
		expect(kinds({ ...linked, base: null })).not.toContain("base-unknown");
	});

	test("a worktree Timber could not verify is marked for that once, not again for the stale base that follows from it", () => {
		expect(kinds({ ...missing, base: { kind: "invalid", reason: "stale" } })).toEqual(["local-only", "folder-missing"]);
		expect(kinds({ ...unread, base: { kind: "invalid", reason: "stale" } })).toEqual(["local-only", "status-unknown"]);
		// Metadata that is itself broken is still said.
		expect(kinds({ ...unread, base: { kind: "invalid", reason: "malformed" } })).toContain("base-unknown");
	});
});

describe("the row's flag for how far the worktree is from its base", () => {
	const based: Worktree = { ...linked, base: { kind: "assigned", ref: "refs/remotes/origin/main" }, baseCounts: { kind: "counted", ahead: 4, behind: 1 } };
	const stateKinds = (worktree: Worktree) => describeRowMarkers(worktree, null, { kind: "running" }).filter(marker => marker.place === "state").map(marker => marker.kind);

	test("sits on the second line, after a removal and before everything else, with its sentence", () => {
		const marker = describeRowMarkers(based).find(marker => marker.kind === "base-counts");
		expect(marker).toEqual({ kind: "base-counts", place: "state", text: "4 ahead, 1 behind base", tooltip: "4 commits ahead of origin/main and 1 behind, as of the last fetch." });
		expect(stateKinds({ ...based, branch: null, detached: true, locked: true })).toEqual(["removing", "base-counts", "detached", "locked"]);
		expect(describeRow(describeRowMarkers(based))).toContain("4 commits ahead of origin/main and 1 behind, as of the last fetch.");
	});

	test("is left out when level with the base, when Git could not count, and with no base to count against", () => {
		const kinds = (worktree: Worktree) => describeRowMarkers(worktree).map(marker => marker.kind);
		expect(kinds({ ...based, baseCounts: { kind: "counted", ahead: 0, behind: 0 } })).not.toContain("base-counts");
		expect(kinds({ ...based, baseCounts: { kind: "unreadable" } })).not.toContain("base-counts");
		expect(kinds({ ...based, baseCounts: null })).not.toContain("base-counts");
		expect(kinds({ ...based, base: { kind: "unassigned" }, baseCounts: null })).not.toContain("base-counts");
	});

	test("never shows beside base unknown: unusable metadata has nothing to count against", () => {
		const kinds = describeRowMarkers({ ...based, base: { kind: "invalid", reason: "malformed" }, baseCounts: null }).map(marker => marker.kind);
		expect(kinds).toContain("base-unknown");
		expect(kinds).not.toContain("base-counts");
	});
});
