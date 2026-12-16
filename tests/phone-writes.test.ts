import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGitRunner } from "../src/bun/fetch-git";
import { createFetcher } from "../src/bun/fetcher";
import { createFileChanges } from "../src/bun/file-changes";
import { readBranchSync } from "../src/bun/git-engine";
import { createSidebarTags } from "../src/bun/sidebar-tags";
import { createSettingsHolder, writeSettings } from "../src/bun/settings";
import { createWorktreeCommands } from "../src/bun/worktree-commands";
import { createGitWrites } from "../src/bun/git-writes";
import { type PhoneHandlers } from "../src/bun/phone-bridge";
import { phoneHandlers } from "../src/bun/phone-handlers";
import { countUnpushed } from "../src/bun/repository-reader";
import { createRepositoryTurns } from "../src/bun/repository-turns";
import { createSyncActions } from "../src/bun/sync-actions";
import { type ReadChanges, commitPlan, commitRows, syncSheet } from "../src/phone/commit-plan";
import { shownIndexCommand } from "../src/mainview/store/changes-view";
import { COMMIT_ARGUMENTS, COMMIT_COMMAND_LINE } from "../src/shared/commit-staged";
import type { FileChange } from "../src/shared/file-changes";
import { describeGitCommand } from "../src/shared/index-writes";
import type { Repository, Worktree } from "../src/shared/model";
import { PHONE_METHODS, type PhoneEngineMethod } from "../src/shared/phone/methods";
import { type SyncActionKind, actionTargetOf, describeSyncStep, syncActionSteps } from "../src/shared/sync-actions";
import { noFileChanges, noSyncSources, noTerminals, otherReads } from "./support/phone";
import { windows } from "./support/runtime";
import { git, isolatedEnvironment, listedWorktrees, makeRepository, ready, realTimber, REAL_TIMBER_TIMEOUT_MS } from "./support/timber";
import { DEFAULT_TAGS, REVIEW_TAG_ID, emptySidebarTags, worktreeTagId } from "../src/shared/worktree-tags";

/*
 * The phone's writes (issue 454) against real temporary repositories. Each request is built by the phone's own
 * builders (src/phone/commit-plan.ts), checked as the bridge checks it (PHONE_METHODS), and run by the handler
 * table the app builds, over the real Changes and sync code.
 */

/** The person's own Git config stays out, and commits get a test identity. */
const ISOLATED = {
	GIT_CONFIG_GLOBAL: "", GIT_CONFIG_NOSYSTEM: "1",
	GIT_AUTHOR_NAME: "Timber Test", GIT_AUTHOR_EMAIL: "test@example.invalid", GIT_COMMITTER_NAME: "Timber Test", GIT_COMMITTER_EMAIL: "test@example.invalid",
};

/** Sends a request as the bridge does: its params must be taken first, then the handler answers. */
async function send(handlers: PhoneHandlers, method: PhoneEngineMethod, request: unknown): Promise<unknown> {
	const checked = PHONE_METHODS[method].params(request);
	if (!checked.ok) throw new Error(`The bridge would refuse ${method}: ${"reason" in checked ? checked.reason : ""}`);
	return (handlers[method] as (params: unknown) => Promise<unknown>)(checked.value);
}

/** The refs of a repository, to show a read changed none. */
const refs = (cwd: string) => git(cwd, "for-each-ref", "--format=%(refname) %(objectname)");
const head = (cwd: string, ref = "HEAD") => git(cwd, "rev-parse", ref).trim();
const staged = (cwd: string) => git(cwd, "diff", "--cached", "--name-only").trim();

let root: string;

describe.skipIf(windows)("the phone stages, unstages, and commits as the window does", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-writes-")));
	});
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	interface Sample {
		primary: string;
		linked: string;
		fileChanges: ReturnType<typeof createFileChanges>;
		handlers: PhoneHandlers;
	}

	/** A repository with a linked worktree on feat/x, in the state `setUp` leaves it, with the Changes side and the phone's table over it. */
	function sample(name: string, setUp: (linked: string) => void): Sample {
		const primary = join(root, name);
		const linked = join(root, `${name}-worktrees`, "feat x");
		git(root, "init", "--initial-branch=main", primary);
		for (const [file, text] of Object.entries({ "keep.txt": "one\n", "other.txt": "other\n", "pre.txt": "pre\n" })) writeFileSync(join(primary, file), text);
		git(primary, "add", "--all");
		git(primary, "commit", "-m", "Files");
		git(primary, "worktree", "add", "-b", "feat/x", linked);
		setUp(linked);
		const listed: Repository = {
			path: primary, name, available: true, failure: null, setup: "repository", fallbackBase: null,
			worktrees: [primary, linked].map(path => ({
				id: path, path, canonicalPath: path, branch: "feat/x", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
				pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
			})),
		};
		const findRepository = async (path: string) => (path === primary ? listed : null);
		const writes = createGitWrites({ findRepository, turns: createRepositoryTurns(), onWritten: () => {}, environment: ISOLATED });
		const fileChanges = createFileChanges({ findRepository, writes });
		const handlers = phoneHandlers({
			listRepositories: async () => [listed],
			listTerminals: () => [],
			listSidebarTags: async () => emptySidebarTags(),
			listTags: async () => [...DEFAULT_TAGS],
			includes: async path => path === primary,
			loadRepository: async () => listed,
			fileChanges,
			terminals: noTerminals,
			...noSyncSources,
		});
		return { primary, linked, fileChanges, handlers };
	}

	/** The changes of the worktree as the phone reads them, through the bridge's check. */
	async function readOf(sampled: Sample): Promise<ReadChanges> {
		const answer = await send(sampled.handlers, "readFileChanges", { repository: sampled.primary, worktree: sampled.linked, compare: "uncommitted" }) as Awaited<ReturnType<typeof sampled.fileChanges.read>>;
		if (answer.outcome !== "read") throw new Error(`The changes were not read: ${JSON.stringify(answer)}`);
		return answer;
	}

	/** Edits keep.txt and other.txt, adds new.txt, and has pre.txt staged as a deletion, so the list holds all three areas. */
	const mixed = (linked: string) => {
		writeFileSync(join(linked, "keep.txt"), "one\nedited\n");
		writeFileSync(join(linked, "other.txt"), "other\nedited\n");
		writeFileSync(join(linked, "new.txt"), "new\n");
		writeFileSync(join(linked, "pre.txt"), "pre\nstaged\n");
		git(linked, "add", "pre.txt");
	};

	/** The keys of the rows for these files, in the group named. */
	const keysOf = (read: ReadChanges, wanted: ReadonlyArray<[group: string, path: string]>) =>
		new Set(commitRows(read.files).filter(row => wanted.some(([group, path]) => row.group === group && row.file.path === path)).map(row => row.key));

	test("stages two files, unstages one, and commits exactly the ticked files, as the window's own calls do on a twin", async () => {
		const phone = sample("phone", mixed);
		const twin = sample("twin", mixed);
		const before = refs(phone.linked);

		// The read leaves the refs and the index as they were.
		const read = await readOf(phone);
		expect(refs(phone.linked)).toBe(before);
		expect(staged(phone.linked)).toBe("pre.txt");

		// Tick keep.txt and new.txt, and untick the staged pre.txt: other.txt stays out.
		const toggled = keysOf(read, [["Unstaged", "keep.txt"], ["Untracked", "new.txt"], ["Staged", "pre.txt"]]);
		expect(toggled.size).toBe(3);
		const place = { repository: phone.primary, worktree: phone.linked };
		const plan = commitPlan(place, read, toggled, "Commit what was ticked");
		expect(plan.blocker).toBeNull();
		expect(plan.stage?.request.files.map(file => file.path).sort()).toEqual(["keep.txt", "new.txt"]);
		expect(plan.unstage?.request.files.map(file => file.path)).toEqual(["pre.txt"]);

		expect(await send(phone.handlers, "stageFiles", plan.stage!.request)).toMatchObject({ outcome: "written", command: describeGitCommand(plan.stage!.command) });
		expect(await send(phone.handlers, "unstageFiles", plan.unstage!.request)).toMatchObject({ outcome: "written", command: describeGitCommand(plan.unstage!.command) });
		expect(staged(phone.linked).split("\n").sort()).toEqual(["keep.txt", "new.txt"]);
		const first = head(phone.linked);
		const committed = await send(phone.handlers, "commitStaged", plan.commit);

		expect(committed).toMatchObject({ outcome: "committed", command: COMMIT_COMMAND_LINE });
		expect(head(phone.linked)).not.toBe(first);
		expect(head(phone.linked)).toBe((committed as { commit: string }).commit);
		expect(git(phone.linked, "show", "--name-only", "--format=%s", "HEAD").trim().split("\n")).toEqual(["Commit what was ticked", "", "keep.txt", "new.txt"]);
		// What was not ticked stays in the worktree, and pre.txt is an edit again, not staged.
		expect(git(phone.linked, "status", "--porcelain").split("\n").filter(Boolean).sort()).toEqual([" M other.txt", " M pre.txt"]);

		// The window's own calls on a twin in the same state.
		const twinRead = await twin.fileChanges.read({ repository: twin.primary, worktree: twin.linked, compare: "uncommitted" });
		if (twinRead.outcome !== "read") throw new Error("not read");
		const targets = (area: FileChange["area"], paths: string[]) => twinRead.files.filter(file => file.area === area && paths.includes(file.path)).map(file => ({ area: file.area, path: file.path, previousPath: file.previousPath }));
		const stageTargets = [...targets("unstaged", ["keep.txt"]), ...targets("untracked", ["new.txt"])];
		const unstageTargets = targets("staged", ["pre.txt"]);
		const stageCommand = shownIndexCommand(twinRead, "stage", stageTargets);
		const unstageCommand = shownIndexCommand(twinRead, "unstage", unstageTargets);
		const desktop = [
			await twin.fileChanges.stage({ repository: twin.primary, worktree: twin.linked, files: stageTargets, shown: [...stageCommand.args] }),
			await twin.fileChanges.unstage({ repository: twin.primary, worktree: twin.linked, files: unstageTargets, shown: [...unstageCommand.args] }),
			await twin.fileChanges.commit({ repository: twin.primary, worktree: twin.linked, message: "Commit what was ticked", shown: [...COMMIT_ARGUMENTS] }),
		];

		expect(desktop[0]).toMatchObject({ outcome: "written", command: describeGitCommand(stageCommand) });
		expect(desktop[2]).toMatchObject({ outcome: "committed", command: COMMIT_COMMAND_LINE });
		// The same request, and the same result in shape, tree, files, and what is left over.
		expect(plan.stage!.request.shown).toEqual([...stageCommand.args]);
		expect(plan.unstage!.request.shown).toEqual([...unstageCommand.args]);
		expect(git(phone.linked, "rev-parse", "HEAD^{tree}")).toBe(git(twin.linked, "rev-parse", "HEAD^{tree}"));
		expect(git(phone.linked, "show", "--name-status", "--format=%s", "HEAD")).toBe(git(twin.linked, "show", "--name-status", "--format=%s", "HEAD"));
		expect(git(phone.linked, "status", "--porcelain")).toBe(git(twin.linked, "status", "--porcelain"));
		expect(Object.keys(committed as object).sort()).toEqual(Object.keys(desktop[2] as object).sort());
	});

	test("the plan's commands are the strings the window shows for the same files", async () => {
		const sampled = sample("commands", mixed);
		const read = await readOf(sampled);
		const toggled = keysOf(read, [["Unstaged", "keep.txt"], ["Untracked", "new.txt"], ["Staged", "pre.txt"]]);
		const plan = commitPlan({ repository: sampled.primary, worktree: sampled.linked }, read, toggled, "Message");
		const desktopStage = shownIndexCommand(read, "stage", plan.stage!.request.files);
		const desktopUnstage = shownIndexCommand(read, "unstage", plan.unstage!.request.files);
		expect(plan.commands).toEqual([describeGitCommand(desktopStage), describeGitCommand(desktopUnstage), COMMIT_COMMAND_LINE]);
		expect(plan.commands[0]).toBe("git add -- keep.txt new.txt");
		expect(plan.commit.shown).toEqual([...COMMIT_ARGUMENTS]);
		// Nothing ticked differently from the index: only the commit remains.
		expect(commitPlan({ repository: sampled.primary, worktree: sampled.linked }, read, new Set(), "Message").commands).toEqual([COMMIT_COMMAND_LINE]);
	});

	test("a failing pre-commit hook answers failed with the hook's text, and HEAD and the staged files stay", async () => {
		const sampled = sample("hook", linked => {
			writeFileSync(join(linked, "keep.txt"), "one\ntwo\n");
			git(linked, "add", "keep.txt");
		});
		const common = git(sampled.linked, "rev-parse", "--path-format=absolute", "--git-common-dir").trim();
		const hook = join(common, "hooks", "pre-commit");
		writeFileSync(hook, "#!/bin/sh\necho 'lint: 2 problems in keep.txt' >&2\nexit 1\n");
		chmodSync(hook, 0o755);
		const read = await readOf(sampled);
		const plan = commitPlan({ repository: sampled.primary, worktree: sampled.linked }, read, new Set(), "Will not happen");
		expect(plan.stage).toBeNull();
		expect(plan.unstage).toBeNull();
		const before = head(sampled.linked);

		const answer = await send(sampled.handlers, "commitStaged", plan.commit);

		expect(answer).toEqual({ outcome: "failed", command: COMMIT_COMMAND_LINE, message: expect.stringContaining("lint: 2 problems in keep.txt") });
		expect(head(sampled.linked)).toBe(before);
		expect(staged(sampled.linked)).toBe("keep.txt");
	});

	test("a request for a file that is not listed, or a command that is not the one shown, is refused and changes nothing", async () => {
		const sampled = sample("refused", mixed);
		const before = [refs(sampled.linked), git(sampled.linked, "status", "--porcelain")];
		const place = { repository: sampled.primary, worktree: sampled.linked };
		const ghost = { area: "unstaged" as const, path: "ghost.txt", previousPath: null };
		expect(await send(sampled.handlers, "stageFiles", { ...place, files: [ghost], shown: ["add", "--", "ghost.txt"] })).toMatchObject({ outcome: "refused" });
		const read = await readOf(sampled);
		const plan = commitPlan(place, read, keysOf(read, [["Unstaged", "keep.txt"]]), "m");
		expect(await send(sampled.handlers, "stageFiles", { ...plan.stage!.request, shown: ["add", "--all"] })).toMatchObject({ outcome: "refused" });
		expect(await send(sampled.handlers, "commitStaged", { ...plan.commit, shown: ["commit", "-a", "-F", "-"] })).toMatchObject({ outcome: "refused" });
		expect(await send(sampled.handlers, "stageFiles", { ...plan.stage!.request, worktree: join(root, "elsewhere") })).toMatchObject({ outcome: "refused" });
		expect([refs(sampled.linked), git(sampled.linked, "status", "--porcelain")]).toEqual(before);
	});
});

describe.skipIf(windows)("the phone pulls and pushes as the window does", () => {
	let folder: string;
	let timberEnvironment: Record<string, string | undefined>;
	let remote: string;
	let mine: string;
	let feature: string;
	let theirs: string;
	let fresh: string | null;
	const testEnvironment = { ...process.env, GIT_CONFIG_GLOBAL: "", GIT_CONFIG_NOSYSTEM: "1", GIT_SSH_COMMAND: undefined, GIT_SSH: undefined };

	const commit = (cwd: string, file: string, text: string) => {
		writeFileSync(join(cwd, file), text);
		git(cwd, "add", file);
		git(cwd, "commit", "-q", "-m", `Change ${file}`);
	};

	/** The repository as the app's list answers, with the branches' sync as the sidebar reads it. */
	async function findRepository(path: string): Promise<Repository | null> {
		if (path !== mine) return null;
		const branches = await readBranchSync(join(mine, ".git"));
		const worktree = (place: string, branch: string, primary: boolean): Worktree => ({
			id: place, path: place, canonicalPath: place, branch, head: head(place), primary, detached: false, locked: false, prunable: false, pathExists: true,
			changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: branches?.get(branch) ?? null, baseCounts: null,
		});
		const worktrees = [worktree(mine, "main", true), worktree(feature, "feature", false), ...(fresh === null ? [] : [worktree(fresh, "fresh", false)])];
		const syncs = await countUnpushed(join(mine, ".git"), worktrees);
		return { path: mine, name: "mine", available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: worktrees.map((listed, index) => ({ ...listed, sync: syncs[index] ?? null })) };
	}

	const listedBranch = async (branch: string) => (await findRepository(mine))!.worktrees.find(worktree => worktree.branch === branch)!;

	function setUp() {
		const runGit = createGitRunner("git", testEnvironment);
		const fetcher = createFetcher({ runGit, onChanged: () => {}, onStatus: () => {}, environment: testEnvironment });
		fetcher.sync([{ path: mine, commonDir: join(mine, ".git") }]);
		const actions = createSyncActions({
			findRepository,
			turns: createRepositoryTurns(),
			runGit,
			fetch: (repository, args, cwd) => fetcher.fetchWith(repository, args, cwd),
			whileNotFetching: (repository, task) => fetcher.whileNotFetching(repository, task),
			timber: async () => (realTimber ? ready(realTimber) : { state: "not-found", source: "path", path: null }),
			environment: timberEnvironment,
		});
		const handlers: PhoneHandlers = {
			...otherReads,
			listRepositories: async () => [],
			listTerminals: async () => [],
			runSyncAction: request => actions.run(request),
		};
		return { fetcher, handlers };
	}

	/** The phone's sheet for a branch's action: its request must be the window's, and its commands the window's strings. */
	async function sheetFor(action: SyncActionKind, branch: string) {
		const worktree = await listedBranch(branch);
		const sheet = syncSheet(action, mine, worktree, action === "pull" ? "Pull" : "Push");
		if (sheet === null) throw new Error("The branch names nothing to sync with.");
		const target = actionTargetOf(action, worktree.sync)!;
		expect(sheet.request).toEqual({ action, repository: mine, worktree: worktree.path, target });
		expect(sheet.commands).toEqual(syncActionSteps(action, target, worktree.path).map(describeSyncStep));
		return sheet;
	}

	beforeEach(() => {
		fresh = null;
		folder = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-sync-")));
		timberEnvironment = { ...isolatedEnvironment(folder), GIT_SSH_COMMAND: undefined, GIT_SSH: undefined };
		remote = join(folder, "remote.git");
		mine = join(folder, "mine");
		feature = join(folder, "mine-feature");
		theirs = join(folder, "theirs");
		git(folder, "init", "-q", "--bare", "-b", "main", remote);
		git(folder, "clone", "-q", remote, theirs);
		git(theirs, "checkout", "-q", "-b", "main");
		commit(theirs, "readme.md", "one\n");
		git(theirs, "push", "-q", "origin", "main", "main:feature");
		git(theirs, "checkout", "-q", "-b", "feature", "--track", "origin/feature");
		git(folder, "clone", "-q", remote, mine);
		git(mine, "branch", "-q", "--track", "feature", "origin/feature");
		git(mine, "worktree", "add", "-q", feature, "feature");
	});

	afterEach(() => rmSync(folder, { recursive: true, force: true }));

	test("pulls a branch that is behind, and HEAD is the upstream's commit", async () => {
		const { fetcher, handlers } = setUp();
		commit(theirs, "two.md", "second\n");
		git(theirs, "push", "-q", "origin", "feature");
		await fetcher.fetchNow(mine);
		expect((await listedBranch("feature")).sync).toMatchObject({ behind: 1, ahead: 0 });
		const sheet = await sheetFor("pull", "feature");
		const mainBefore = head(mine);

		const answer = await send(handlers, "runSyncAction", sheet.request);

		expect(answer).toEqual({ outcome: "done", action: "pull", moved: true, fetchFailure: null });
		expect(head(feature)).toBe(head(theirs));
		expect(readFileSync(join(feature, "two.md"), "utf8")).toBe("second\n");
		// Nothing else moved.
		expect(head(mine)).toBe(mainBefore);
	});

	test("a pull of a diverged branch is refused with Git's words, and the branch stays", async () => {
		const { fetcher, handlers } = setUp();
		commit(theirs, "two.md", "theirs\n");
		git(theirs, "push", "-q", "origin", "feature");
		commit(feature, "mine.md", "mine\n");
		await fetcher.fetchNow(mine);
		const sheet = await sheetFor("pull", "feature");
		const before = head(feature);

		const answer = await send(handlers, "runSyncAction", sheet.request);

		expect(answer).toMatchObject({ outcome: "refused", action: "pull", reason: "diverged" });
		expect(head(feature)).toBe(before);
	});

	test("pushes a branch that is ahead, and the remote's branch is the local HEAD", async () => {
		const { fetcher, handlers } = setUp();
		commit(feature, "mine.md", "mine\n");
		await fetcher.fetchNow(mine);
		expect((await listedBranch("feature")).sync).toMatchObject({ ahead: 1, behind: 0 });
		const sheet = await sheetFor("push", "feature");

		const answer = await send(handlers, "runSyncAction", sheet.request);

		expect(answer).toMatchObject({ outcome: "done", action: "push" });
		expect(git(remote, "rev-parse", "refs/heads/feature").trim()).toBe(head(feature));
	});

	test.skipIf(realTimber === null)("publishes a branch that was never published, and the remote has it at the local HEAD", async () => {
		const { handlers } = setUp();
		fresh = join(folder, "mine-fresh");
		git(mine, "worktree", "add", "-q", "-b", "fresh", fresh, "main");
		commit(fresh, "fresh.md", "fresh\n");
		const sheet = await sheetFor("push", "fresh");
		expect(sheet.request.target).toEqual({ kind: "no-upstream" });

		const answer = await send(handlers, "runSyncAction", sheet.request);

		expect(answer).toMatchObject({ outcome: "done", action: "push" });
		expect(git(remote, "rev-parse", "refs/heads/fresh").trim()).toBe(head(fresh));
	}, REAL_TIMBER_TIMEOUT_MS);

	test("a request that names another upstream than the branch has is refused, and the remote is untouched", async () => {
		const { fetcher, handlers } = setUp();
		commit(feature, "mine.md", "mine\n");
		await fetcher.fetchNow(mine);
		const sheet = await sheetFor("push", "feature");
		const remoteBefore = refs(remote);

		const answer = await send(handlers, "runSyncAction", { ...sheet.request, target: { remote: "origin", upstreamRef: "refs/remotes/origin/main" } });

		expect(answer).toMatchObject({ outcome: expect.stringMatching(/refused|failed/) });
		expect(refs(remote)).toBe(remoteBefore);
	});
});

describe.skipIf(windows || realTimber === null)("the phone makes a worktree and tags it as the window does, with the installed Timber", () => {
	let folder: string;

	beforeEach(() => {
		folder = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-actions-")));
	});
	afterEach(() => rmSync(folder, { recursive: true, force: true }));

	test("newWorktree creates a worktree through the handler table, setWorktreeTag tags it, and the window's reads show both", async () => {
		const primary = makeRepository(folder, "shop");
		const environment = isolatedEnvironment(folder);
		const settingsFile = join(folder, "config", "timber-app", "settings.json");
		await writeSettings(settingsFile, { repositories: [{ path: primary, commonDir: join(primary, ".git") }] });
		const holder = createSettingsHolder(settingsFile, () => {});
		const scratch = join(folder, "temporary");
		mkdirSync(scratch);
		const worktrees = createWorktreeCommands({
			timber: async () => ready(realTimber!),
			findRepository: async () => null,
			isListed: async path => path === primary,
			environment,
			temporaryRoot: scratch,
		});
		const sidebarTags = createSidebarTags(holder, {});
		const handlers = phoneHandlers({
			listRepositories: async () => [],
			listTerminals: () => [],
			listSidebarTags: () => sidebarTags.list(),
			listTags: async () => [...DEFAULT_TAGS],
			includes: async path => path === primary,
			loadRepository: async () => null,
			fileChanges: noFileChanges,
			terminals: noTerminals,
			...noSyncSources,
			worktrees,
			sidebarTags,
		});

		const made = await send(handlers, "newWorktree", { repository: primary, name: "phone idea", base: null }) as Awaited<ReturnType<typeof worktrees.create>>;
		if (made.outcome !== "succeeded") throw new Error(`Timber did not create it: ${JSON.stringify(made)}`);
		expect(made.created).toBe(true);
		expect(listedWorktrees(primary)).toContain(made.worktree.path);
		expect(git(made.worktree.path, "branch", "--show-current").trim()).toBe(made.worktree.branch!);

		expect(worktreeTagId(await send(handlers, "listSidebarTags", undefined) as never, primary, made.worktree.path)).toBe("work");
		const tagged = await send(handlers, "setWorktreeTag", { repository: primary, worktree: made.worktree.path, tag: REVIEW_TAG_ID });
		expect(tagged).toMatchObject({ outcome: "saved" });
		expect(worktreeTagId(await send(handlers, "listSidebarTags", undefined) as never, primary, made.worktree.path)).toBe(REVIEW_TAG_ID);
		// A repository outside the list is never tagged, and nothing is written for it.
		expect(await send(handlers, "setWorktreeTag", { repository: join(folder, "elsewhere"), worktree: made.worktree.path, tag: REVIEW_TAG_ID })).toEqual({ outcome: "unknown" });
		// A request that reaches past the phone's shape is refused before the table is called.
		expect(send(handlers, "newWorktree", { repository: primary, name: "x", base: null, branch: "main" })).rejects.toThrow("refuse");
	}, REAL_TIMBER_TIMEOUT_MS);

	test("a new branch starts from another worktree's branch, a rebase moves it onto the base picked, and one that conflicts is left paused with its files (issue 820)", async () => {
		const primary = makeRepository(folder, "shop");
		const scratch = join(folder, "temporary");
		mkdirSync(scratch);
		const listed = () => listedWorktrees(primary).map(path => ({ path }));
		const worktrees = createWorktreeCommands({
			timber: async () => ready(realTimber!),
			findRepository: async path => path === primary ? { path: primary, available: true, failure: null, worktrees: listed() } as never : null,
			isListed: async path => path === primary,
			environment: isolatedEnvironment(folder),
			temporaryRoot: scratch,
		});
		const handlers = phoneHandlers({ ...noSyncSources, includes: async (path: string) => path === primary, fileChanges: noFileChanges, terminals: noTerminals, worktrees } as never);
		const commit = (where: string, text: string, message: string) => {
			writeFileSync(join(where, "shared.txt"), text);
			git(where, "add", "shared.txt");
			git(where, "commit", "-m", message);
		};
		const create = async (name: string, base: string | null) => {
			const made = await send(handlers, "newWorktree", { repository: primary, name, base }) as Awaited<ReturnType<typeof worktrees.create>>;
			if (made.outcome !== "succeeded") throw new Error(`Timber did not create it: ${JSON.stringify(made)}`);
			return made.worktree.path;
		};
		const main = git(primary, "branch", "--show-current").trim();
		// Timber runs Git with an isolated environment, and a rebase makes commits, so the repository names who makes them.
		git(primary, "config", "user.name", "Test");
		git(primary, "config", "user.email", "test@example.com");
		git(primary, "branch", "parent");
		const parent = join(folder, "parent");
		git(primary, "worktree", "add", parent, "parent");
		commit(parent, "parent\n", "parent");
		const child = await create("child", "refs/heads/parent");
		expect(git(child, "rev-parse", "HEAD")).toBe(git(parent, "rev-parse", "HEAD"));
		expect(git(child, "branch", "--show-current").trim()).toBe("child");

		// The primary checkout moves on in another file, and the child is rebased onto it.
		writeFileSync(join(primary, "other.txt"), "other\n");
		git(primary, "add", "other.txt");
		git(primary, "commit", "-m", "other");
		const onto = `refs/heads/${main}`;
		expect(await send(handlers, "rebaseWorktree", { repository: primary, worktree: child, onto })).toMatchObject({ outcome: "rebased", base: onto, baseSaved: true });
		expect(git(child, "merge-base", "HEAD", main).trim()).toBe(git(primary, "rev-parse", "HEAD").trim());

		// Then in the same file: Git pauses, and nothing is aborted or continued.
		commit(primary, "main\n", "conflict");
		expect(await send(handlers, "rebaseWorktree", { repository: primary, worktree: child, onto })).toMatchObject({ outcome: "conflicts", base: onto, conflicts: ["shared.txt"] });
		expect(git(child, "status", "--porcelain")).toContain("AA shared.txt");
		// A base Timber cannot find is refused in its own words, and makes nothing.
		const before = listedWorktrees(primary);
		expect(await send(handlers, "newWorktree", { repository: primary, name: "lost", base: "refs/heads/nope" })).toMatchObject({ outcome: "failed", created: false, failure: { diagnostic: expect.stringContaining("refs/heads/nope") } });
		expect(listedWorktrees(primary)).toEqual(before);
	}, REAL_TIMBER_TIMEOUT_MS);
});
