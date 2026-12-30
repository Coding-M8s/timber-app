import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type RunGit, createGitRunner } from "../src/bun/fetch-git";
import { createFetcher } from "../src/bun/fetcher";
import { createForcePushReader } from "../src/bun/force-push";
import { readBranchSync } from "../src/bun/git-engine";
import { findForcePushable, findRewritten } from "../src/bun/repository-reader";
import { createRepositoryTurns } from "../src/bun/repository-turns";
import { createSyncActions } from "../src/bun/sync-actions";
import { type ForcePushRead, forcePushTargetOf, listReplaced } from "../src/shared/force-push";
import type { Repository, SyncState, Worktree } from "../src/shared/model";
import { NO_UPSTREAM, type SyncActionRequest, suggestsForcePush, syncActionApplies, syncTargetOf } from "../src/shared/sync-actions";
import { LEASE_UNSUPPORTED_MESSAGE } from "../src/shared/timber-publish";
import { windows } from "./support/runtime";
import { git } from "./support/timber";

const testEnvironment = { ...process.env, GIT_CONFIG_GLOBAL: "", GIT_CONFIG_NOSYSTEM: "1", GIT_SSH_COMMAND: undefined, GIT_SSH: undefined };
type Read = Extract<ForcePushRead, { outcome: "read" }>;
type Tracking = Extract<SyncState, { kind: "tracking" }>;

/**
 * Stands in for `timber publish`: it notes its arguments, pushes the worktree's branch with the lease it was
 * given, and writes the record Timber would. Its own rules are Timber's to test. `$OLD_TIMBER` makes it one
 * without the option, as Commander refuses it.
 */
const FAKE_TIMBER = `#!/usr/bin/env bash
printf '%s\\n' "$@" > "$ARGUMENTS_FILE"
lease=""; result=""; folder=""
while [ $# -gt 0 ]; do
	case "$1" in
		publish) ;;
		--force-with-lease=*) if [ -n "$OLD_TIMBER" ]; then echo "error: unknown option '$1'" >&2; exit 1; fi; lease="\${1#*=}" ;;
		--result-file) shift; result="$1" ;;
		--) shift; folder="$1" ;;
	esac
	shift
done
branch="$(git -C "$folder" symbolic-ref --short HEAD)"
record() { printf '{"schemaVersion":1,"command":"publish","outcome":"%s","exitCode":%s,"diagnostic":%s,"materialized":false,"repository":null,"worktree":null,"publish":{"result":"%s","remote":"origin","upstream":"origin/%s","pushedCommit":null,"forced":%s,"replacedCommit":null}}' "$1" "$2" "$3" "$4" "$branch" "$5" > "$result"; }
if git -C "$folder" push -q "--force-with-lease=refs/heads/$branch:$lease" origin "refs/heads/$branch:refs/heads/$branch"; then
	record succeeded 0 null published true
else
	record failed 1 '"The remote branch is no longer at the commit named. Nothing was pushed."' refused false
	exit 1
fi
`;

// Real repositories with a local bare remote. Skipped on Windows, where no platform is verified yet.
describe.skipIf(windows)("Force push against real repositories", () => {
	let root: string;
	let remote: string;
	/** Another clone, that pushes to the same branch. */
	let theirs: string;
	let mine: string;
	let feature: string;

	const commit = (cwd: string, file: string, text = `${file}\n`) => {
		writeFileSync(join(cwd, file), text);
		git(cwd, "add", file);
		git(cwd, "commit", "-q", "-m", `Change ${file}`);
	};
	const head = (cwd: string, ref = "HEAD") => git(cwd, "rev-parse", ref).trim();
	const refs = (cwd: string) => git(cwd, "for-each-ref", "--format=%(refname) %(objectname)");
	const amend = () => git(feature, "commit", "-q", "--amend", "-m", "Work, amended");
	const theyPush = (file: string) => {
		git(theirs, "fetch", "-q", "origin");
		git(theirs, "checkout", "-q", "-B", "feature", "origin/feature");
		commit(theirs, file);
		git(theirs, "push", "-q", "origin", "feature");
	};

	/** What the fetcher of the test was told of each remote's default branch. */
	let askedDefaults: (repository: string) => ReadonlyMap<string, string> = () => new Map();

	/** The list, with the sync states the sidebar reads. */
	async function findRepository(path: string): Promise<Repository | null> {
		if (path !== mine) return null;
		const gitDir = join(mine, ".git");
		const branches = await readBranchSync(gitDir);
		const worktree = (folder: string, primary: boolean): Worktree => {
			const branch = git(folder, "symbolic-ref", "--short", "HEAD").trim();
			return {
				id: folder, path: folder, canonicalPath: folder, branch, head: head(folder), primary, detached: false, locked: false, prunable: false, pathExists: true,
				changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: branches?.get(branch) ?? null, baseCounts: null,
			};
		};
		const worktrees = [worktree(mine, true), worktree(feature, false)];
		const rewritten = await findRewritten(gitDir, worktrees);
		const syncs = await findForcePushable(gitDir, worktrees.map(({ branch }, index) => ({ branch, sync: rewritten[index] ?? null })), null, undefined, askedDefaults(mine));
		return { path: mine, name: "mine", available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: worktrees.map((listed, index) => ({ ...listed, sync: syncs[index] ?? null })) };
	}

	const syncOfWorktree = async (index: number) => (await findRepository(mine))!.worktrees[index]!.sync as Tracking;

	function setUp({ oldTimber = false, whileWaiting, beforeGit }: { oldTimber?: boolean; whileWaiting?: () => void; beforeGit?: (args: readonly string[]) => Promise<void> } = {}) {
		const gitRunner = createGitRunner("git", testEnvironment);
		const runGit: RunGit = async (args, options) => {
			await beforeGit?.(args);
			return gitRunner(args, options);
		};
		const fetcher = createFetcher({ runGit, onChanged: () => {}, onStatus: () => {}, environment: testEnvironment });
		fetcher.sync([{ path: mine, commonDir: join(mine, ".git") }]);
		askedDefaults = fetcher.askedDefaults;
		const timber = join(root, "timber");
		writeFileSync(timber, FAKE_TIMBER);
		chmodSync(timber, 0o755);
		const actions = createSyncActions({
			findRepository, turns: createRepositoryTurns(), runGit,
			fetch: (repository, args, cwd) => fetcher.fetchWith(repository, args, cwd),
			// `whileWaiting` happens after the run was asked for, before its turn beside the fetches comes.
			whileNotFetching: (repository, task) => fetcher.whileNotFetching(repository, async () => {
				whileWaiting?.();
				return task();
			}),
			timber: async () => ({ state: "ready", source: "path", path: timber, version: "0.5.9" }),
			environment: { ...testEnvironment, ARGUMENTS_FILE: join(root, "arguments"), OLD_TIMBER: oldTimber ? "1" : "" },
		});
		const reader = createForcePushReader({ findRepository, runGit });
		const read = async () => await reader({ repository: mine, worktree: feature }) as Read;
		const run = (target: SyncActionRequest["target"], action: SyncActionRequest["action"] = "force-push") => actions.run({ action, repository: mine, worktree: feature, target });
		return { fetcher, read, run, ran: () => existsSync(join(root, "arguments")), arguments: () => readFileSync(join(root, "arguments"), "utf8").trim().split("\n") };
	}

	beforeEach(() => {
		askedDefaults = () => new Map();
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-force-push-")));
		remote = join(root, "remote.git");
		theirs = join(root, "theirs");
		mine = join(root, "mine");
		feature = join(root, "mine-feature");
		git(root, "init", "-q", "--bare", "-b", "main", remote);
		git(root, "clone", "-q", remote, theirs);
		git(theirs, "checkout", "-q", "-b", "main");
		commit(theirs, "readme.md");
		git(theirs, "push", "-q", "origin", "main");
		git(root, "clone", "-q", remote, mine);
		git(mine, "worktree", "add", "-q", "-b", "feature", feature, "main");
		commit(feature, "first.md");
		commit(feature, "work.md");
		git(feature, "push", "-q", "-u", "origin", "feature");
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	describe("where it is offered", () => {
		test("after an amend the row suggests it", async () => {
			amend();
			const sync = await syncOfWorktree(1);
			expect(sync).toMatchObject({ ahead: 1, behind: 1, rewrittenBy: "you", forcePushable: true });
			expect(suggestsForcePush(sync)).toBe(true);
		});

		test("after a rebase the row suggests it", async () => {
			commit(mine, "main.md");
			git(feature, "rebase", "-q", "main");
			expect(suggestsForcePush(await syncOfWorktree(1))).toBe(true);
		});

		test("a branch someone else pushed to is offered it, and the row does not suggest it", async () => {
			const { fetcher } = setUp();
			theyPush("theirs.md");
			commit(feature, "mine.md");
			await fetcher.fetchNow(mine);
			const sync = await syncOfWorktree(1);
			expect(syncActionApplies("force-push", sync)).toBe(true);
			expect(suggestsForcePush(sync)).toBe(false);
		});

		test("never the remote's default branch", async () => {
			git(mine, "commit", "-q", "--allow-empty", "-m", "Mine");
			git(mine, "push", "-q", "origin", "main");
			git(mine, "commit", "-q", "--amend", "--allow-empty", "-m", "Mine, amended");
			const sync = await syncOfWorktree(0);
			expect(sync).toMatchObject({ ahead: 1, behind: 1, rewrittenBy: "you" });
			expect(syncActionApplies("force-push", sync)).toBe(false);
		});

		/** The repository with no `refs/remotes/origin/HEAD`, its `main` amended after it was pushed. */
		const divergeWithNoPointer = () => {
			git(mine, "remote", "set-head", "origin", "--delete");
			git(mine, "commit", "-q", "--allow-empty", "-m", "Mine");
			git(mine, "push", "-q", "origin", "main");
			git(mine, "commit", "-q", "--amend", "--allow-empty", "-m", "Mine, amended");
		};
		/** Whether a diverged `branch` of this name would be offered Force push. */
		const offered = async (branch: string) => {
			const sync: SyncState = { kind: "tracking", upstream: `origin/${branch}`, ahead: 1, behind: 1, remote: "origin", upstreamRef: `refs/remotes/origin/${branch}` };
			const [marked] = await findForcePushable(join(mine, ".git"), [{ branch, sync }], null, undefined, askedDefaults(mine));
			return (marked as Tracking).forcePushable === true;
		};

		test("with no cached default branch main and master are not offered it, before any fetch and with the remote out of reach", async () => {
			divergeWithNoPointer();
			git(mine, "remote", "set-url", "origin", join(root, "nowhere.git"));
			const { fetcher } = setUp();
			expect((await syncOfWorktree(0)).forcePushable).toBeUndefined();
			expect(await offered("master")).toBe(false);
			expect(await fetcher.fetchNow(mine)).toMatchObject({ outcome: "failed" });
			expect((await syncOfWorktree(0)).forcePushable).toBeUndefined();
		});

		test("after a fetch, a default branch of another name is not offered it, and main is", async () => {
			git(theirs, "push", "-q", "origin", "main:develop");
			git(remote, "symbolic-ref", "HEAD", "refs/heads/develop");
			divergeWithNoPointer();
			const { fetcher } = setUp();
			await fetcher.fetchNow(mine);
			expect((await syncOfWorktree(0)).forcePushable).toBe(true);
			expect(await offered("develop")).toBe(false);
			expect(git(mine, "for-each-ref", "refs/remotes/origin/HEAD")).toBe("");
		});

		test("after a fetch, a remote whose default is main keeps it from main", async () => {
			divergeWithNoPointer();
			const { fetcher } = setUp();
			await fetcher.fetchNow(mine);
			expect((await syncOfWorktree(0)).forcePushable).toBeUndefined();
			expect(await offered("master")).toBe(true);
		});

		test("with no cached default branch a rebased feature branch still gets it", async () => {
			git(mine, "remote", "set-head", "origin", "--delete");
			commit(mine, "main.md");
			git(feature, "rebase", "-q", "main");
			expect(suggestsForcePush(await syncOfWorktree(1))).toBe(true);
		});

		test("listing does not wait while the remote is asked for its default branch", async () => {
			divergeWithNoPointer();
			const asked = Promise.withResolvers<void>();
			const answer = Promise.withResolvers<void>();
			const { fetcher } = setUp({
				beforeGit: async args => {
					if (!args.includes("ls-remote")) return;
					asked.resolve();
					await answer.promise;
				},
			});
			const fetched = fetcher.fetchNow(mine);
			await asked.promise;
			expect((await syncOfWorktree(0)).forcePushable).toBeUndefined();
			answer.resolve();
			expect(await fetched).toMatchObject({ outcome: "fetched" });
		});

		test("not for an upstream of another name, which publishing would not replace", async () => {
			git(feature, "branch", "-q", "--set-upstream-to", "origin/main");
			git(mine, "commit", "-q", "--allow-empty", "-m", "Main moved");
			git(mine, "push", "-q", "origin", "main");
			const sync = await syncOfWorktree(1);
			expect(sync.ahead).toBeGreaterThan(0);
			expect(sync.behind).toBeGreaterThan(0);
			expect(sync.forcePushable).toBeUndefined();
		});

		test("not when Git cannot say what the default branches are", async () => {
			amend();
			const sync: SyncState = { kind: "tracking", upstream: "origin/feature", ahead: 1, behind: 1, remote: "origin", upstreamRef: "refs/remotes/origin/feature" };
			expect(await findForcePushable(join(mine, ".git"), [{ branch: "feature", sync }], null, async () => null)).toEqual([sync]);
		});
	});

	describe("what the dialog reads", () => {
		test("the commits it replaces, all once the branch's own after an amend, changing nothing", async () => {
			const { read } = setUp();
			const published = head(feature);
			amend();
			const before = refs(mine);
			const shown = await read();
			expect(shown).toMatchObject({ outcome: "read", branch: "feature", commit: head(feature), lease: published, upstreamRef: "refs/remotes/origin/feature" });
			expect(shown.replaced).toEqual({ count: 1, listed: [{ commit: published, subject: "Change work.md" }] });
			expect(shown.unseen).toEqual({ count: 0, listed: [] });
			expect(refs(mine)).toBe(before);
			expect(git(feature, "status", "--porcelain")).toBe("");
		});

		test("a commit that was never in the branch is told apart, and listed first", async () => {
			const { read, fetcher } = setUp();
			theyPush("theirs.md");
			amend();
			await fetcher.fetchNow(mine);
			const shown = await read();
			expect(shown.replaced.count).toBe(2);
			expect(shown.unseen.listed.map(each => each.subject)).toEqual(["Change theirs.md"]);
			expect(listReplaced(shown).map(each => [each.subject, each.unseen])).toEqual([["Change theirs.md", true], ["Change work.md", false]]);
		});

		test("fails for a worktree that is not listed, and for a branch with no upstream", async () => {
			const runGit = createGitRunner("git", testEnvironment);
			const reader = createForcePushReader({ findRepository, runGit });
			expect(await reader({ repository: mine, worktree: join(root, "nowhere") })).toMatchObject({ outcome: "failed" });
			git(feature, "branch", "-q", "--unset-upstream");
			expect(await reader({ repository: mine, worktree: feature })).toEqual({ outcome: "failed", message: `The branch of ${feature} has no upstream on a remote.` });
		});
	});

	describe("running it", () => {
		test("publishes with the lease the dialog showed, and the remote has the branch", async () => {
			const { read, run, arguments: given } = setUp();
			amend();
			const shown = await read();
			const result = await run(forcePushTargetOf(shown));
			expect(result).toEqual({ outcome: "done", action: "force-push", moved: true, fetchFailure: null, replaced: true });
			expect(given().slice(0, 2)).toEqual(["publish", `--force-with-lease=${shown.lease}`]);
			expect(given().slice(-2)).toEqual(["--", feature]);
			expect(head(remote, "refs/heads/feature")).toBe(head(feature));
		});

		test("a remote that moved since the dialog opened is refused with Timber's reason, also once a fetch brought the commit in", async () => {
			const { read, run, fetcher } = setUp();
			amend();
			const shown = await read();
			theyPush("theirs.md");
			await fetcher.fetchNow(mine);
			const moved = head(remote, "refs/heads/feature");
			const result = await run(forcePushTargetOf(shown));
			expect(result).toMatchObject({ outcome: "refused", action: "force-push", reason: "timber-refused" });
			expect(result.outcome === "refused" && result.failure.diagnostic).toContain("no longer at the commit named");
			expect(head(remote, "refs/heads/feature")).toBe(moved);
		});

		test("a Timber without the option is told in the app's words, and nothing is pushed", async () => {
			const { read, run } = setUp({ oldTimber: true });
			amend();
			const published = head(remote, "refs/heads/feature");
			const result = await run(forcePushTargetOf(await read()));
			expect(result).toMatchObject({ outcome: "failed", action: "force-push", ran: true, failure: { diagnostic: LEASE_UNSUPPORTED_MESSAGE } });
			expect(head(remote, "refs/heads/feature")).toBe(published);
		});

		test("runs nothing when the branch moved, or the request names no commit to replace", async () => {
			const { read, run, ran } = setUp();
			amend();
			const target = forcePushTargetOf(await read());
			const bare = syncTargetOf(await syncOfWorktree(1))!;
			for (const bad of [bare, NO_UPSTREAM, { ...target, lease: "origin/feature" }, { ...target, branch: "other" }]) {
				expect(await run(bad)).toMatchObject({ outcome: "failed", ran: false });
			}
			commit(feature, "later.md");
			const moved = await run(target);
			expect(moved).toMatchObject({ outcome: "failed", ran: false });
			expect(moved.outcome === "failed" && moved.failure.diagnostic).toContain("Close the dialog and open Force push again.");
			expect(ran()).toBe(false);
		});

		test("runs nothing when the branch moves while a fetch is waited for", async () => {
			const { read, run, ran } = setUp({ whileWaiting: () => commit(feature, "meanwhile.md") });
			amend();
			const published = head(remote, "refs/heads/feature");
			expect(await run(forcePushTargetOf(await read()))).toMatchObject({ outcome: "failed", ran: false });
			expect(ran()).toBe(false);
			expect(head(remote, "refs/heads/feature")).toBe(published);
		});

		test("a plain Push given a lease publishes without it", async () => {
			const { read, run, arguments: given } = setUp();
			amend();
			await run(forcePushTargetOf(await read()), "push");
			expect(given().some(each => each.startsWith("--force-with-lease"))).toBe(false);
		});
	});
});
