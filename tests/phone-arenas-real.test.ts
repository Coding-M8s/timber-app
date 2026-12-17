import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createArenaCommands } from "../src/bun/arenas";
import { createFileChanges } from "../src/bun/file-changes";
import { phoneHandlers } from "../src/bun/phone-handlers";
import { createWindowPick } from "../src/bun/window-pick";
import { askedPick } from "../src/mainview/engine/pick-asked";
import { type ArenaSessionsHost, createArenaSessions } from "../src/mainview/store/arena-sessions";
import { type AppState, initialState } from "../src/mainview/store/state";
import { type ArenaGroup, type PickArenaRequest, type PickArenaResult, pickTakesName } from "../src/shared/arenas";
import type { Repository, Worktree } from "../src/shared/model";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import type { SleepOutcome } from "../src/shared/sleep";
import type { TerminalSession } from "../src/shared/terminal";
import { manualClock } from "./support/clock";
import { noFileChanges, noSyncSources, noTerminals, otherReads } from "./support/phone";
import { windows } from "./support/runtime";
import { fingerprint, git, gitIdentity, isolatedEnvironment, listedWorktrees, makeRepository, readyAt, realTimber } from "./support/timber";

// Creating an arena makes worktrees and runs setup, so the real Timber takes longer than one command.
setDefaultTimeout(windows ? 120_000 : 60_000);

const ready = readyAt("0.5.2");
const TASK = "Make the login faster.\n";
const manual: ArenaGroup[] = [{ kind: "tool", tool: "manual", model: null, effort: null, runs: 2 }];

/** Whether the Timber found has arenas for apps, and whether its pick has --take-name: an older release may have neither, and then this is skipped. */
function help(executable: string | null, ...args: string[]) {
	if (executable === null) return null;
	return Bun.spawnSync([executable, ...args], { cwd: tmpdir(), stdin: "ignore", stdout: "pipe", stderr: "pipe" });
}
const arenaTimber = (() => {
	const listed = help(realTimber, "__app-arena", "list");
	return realTimber !== null && listed !== null && listed.exitCode !== null && !/unknown command/.test(listed.stderr.toString()) ? realTimber : null;
})();
const renamingTimber = (() => {
	const pick = help(arenaTimber, "arena", "pick", "--help");
	return pick !== null && pickTakesName(pick.stdout.toString(), pick.exitCode) ? arenaTimber : null;
})();

let root: string;
beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-arenas-")));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** One repository with an arena `demo` of two manual attempts, where the first has a commit, an edit, and a new file, and the second a commit of its own. */
async function world(name: string) {
	/** The folders whose sessions were ended, one entry for each pick that came that far. */
	const ended: string[][] = [];
	const base = join(root, name);
	mkdirSync(base);
	const environment = { ...isolatedEnvironment(base), ...gitIdentity };
	const repository = makeRepository(base, "sample", { "tracked.txt": "one\n", ".gitignore": "*.env\n" });
	const commands = createArenaCommands({ timber: async () => ready(arenaTimber!), isListed: path => Promise.resolve(path === repository), endSessionsIn: async paths => (ended.push([...paths]), []), runningIn: async () => [], environment });
	const created = await commands.create({ repository, name: "demo", task: TASK, groups: manual, base: null });
	if (created.outcome !== "created") throw new Error(JSON.stringify(created));
	const [winner, other] = created.arena.attempts.map(attempt => attempt.path) as [string, string];
	writeFileSync(join(winner, "tracked.txt"), "one\nwin\n");
	git(winner, "commit", "-am", "Win");
	writeFileSync(join(winner, "tracked.txt"), "one\nwin\nmore\n");
	writeFileSync(join(winner, "new.txt"), "new\n");
	writeFileSync(join(winner, "local.env"), "SECRET=1\n");
	writeFileSync(join(other, "tracked.txt"), "one\nlose\n");
	git(other, "commit", "-am", "Lose");

	/** What Timber lists as worktrees, as the app's list would: no base saved for an attempt. */
	const listing = async (): Promise<Repository> => ({
		path: repository, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: listedWorktrees(repository).map((path): Worktree => ({
			id: path, path, canonicalPath: realpathSync(path), branch: git(path, "branch", "--show-current").trim(), head: null, primary: path === repository, detached: false, locked: false, prunable: false,
			pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: path === repository ? null : { kind: "unassigned" }, issue: null, sync: null, baseCounts: null,
		})),
	});
	// The window's own pick (src/mainview/store/arena-sessions.ts) over the real commands, with one session running in the winner.
	const session: TerminalSession = { id: "s1", kind: "terminal", name: "zsh", repository, worktree: winner, path: winner, shell: "zsh", command: "zsh", state: { kind: "running" }, status: null, children: [] };
	const state: AppState = { ...initialState, repositories: [await listing()], arenas: { [repository]: await commands.list(repository) }, terminals: [session] };
	const slept: string[] = [];
	/** Where the winner's held chips went: its worktree before the pick, and the one after it, or null when they were dropped. */
	const held: [string, string | null][] = [];
	/** The folders with unsaved text: as the window's own check sees them, and as the main process was last told. */
	const unsaved: { window: string[]; told: string[] } = { window: [], told: [] };
	const unused = () => {
		throw new Error("A pick does not ask for this.");
	};
	const host: ArenaSessionsHost = {
		engine: {
			listArenas: path => commands.list(path), pickArena: request => commands.pick(request, windowPick.whyNot(request)),
			sleepSessions: async request => request.sessions.map(id => (slept.push(id), { id, outcome: "asleep" }) as SleepOutcome),
			newArena: unused, readTimberSettings: unused,
		},
		state: () => state, onScreen: () => ({ kind: "none" }), update: patch => void Object.assign(state, patch), schedule: manualClock().schedule,
		reloadOne: async () => void (state.repositories = [await listing()]),
		holdChips: from => ({ moveTo: async after => (held.push([from, after.id]), null), drop: () => void held.push([from, null]) }),
		select: unused, showWorkspace: unused, showToast: unused, tagCreated: unused, openTerminal: unused, closeTerminal: unused, terminalTurn: unused, keepAgentStarts: unused,
		unsavedWorktrees: () => unsaved.window,
	};
	const windowPicks = createArenaSessions(host);
	const windowPick = createWindowPick({ ask: request => askedPick([asked => windowPicks.pickAsked(asked)], request), unsavedWorktrees: () => unsaved.told });
	const handlers = phoneHandlers({
		...noSyncSources,
		listRepositories: async () => [await listing()],
		listTerminals: () => [],
		listSidebarTags: () => otherReads.listSidebarTags(undefined),
		listTags: () => otherReads.listTags(undefined),
		includes: async path => path === repository,
		loadRepository: async () => null,
		fileChanges: { ...noFileChanges, ...(({ read, diff, readChangedFile }) => ({ read, diff, readChangedFile }))(createFileChanges({ findRepository: async path => path === repository ? listing() : null, attemptBase: (path, worktree) => commands.attemptBase(path, worktree) })) },
		terminals: noTerminals,
		listArenas: path => commands.list(path),
		inspectArena: request => commands.inspect(request),
		listSleepingAgents: async () => [],
		// The main process asks the window, whose own pick runs the command.
		pickArena: windowPick.pick,
	});
	return { base, repository, winner, other, commands, handlers, environment, slept, held, unsaved, ended };
}

/** What a pick left, with each folder named relative to the folder of its world, so two worlds can be compared. */
function left(w: Awaited<ReturnType<typeof world>>, result: PickArenaResult) {
	const named = (text: string) => text.replaceAll(w.base, "<root>");
	return {
		result: JSON.parse(named(JSON.stringify(result))) as unknown,
		worktrees: listedWorktrees(w.repository).map(path => named(path)),
		branches: git(w.repository, "branch", "--format=%(refname:short)").trim().split("\n").sort(),
		archives: git(w.repository, "for-each-ref", "refs/timber/arena", "--format=%(refname) %(contents:subject)").trim().split("\n").sort(),
		files: listedWorktrees(w.repository).map(path => `${named(path)}: ${git(path, "ls-files").trim().split("\n").join(",")}`),
		tracked: listedWorktrees(w.repository).map(path => readFileSync(join(path, "tracked.txt"), "utf8")),
		logs: listedWorktrees(w.repository).map(path => git(path, "log", "--format=%s").trim().split("\n").join("|")),
	};
}

/** A phone that stays connected. */
const stays = () => null;

describe.skipIf(arenaTimber === null || windows)("a phone's arena calls, with the real Timber in real repositories (issue 920)", () => {
	test("listing, comparing, and the Base list and diff of an attempt change no file or ref, and show its committed work", async () => {
		const w = await world("reads");
		const before = fingerprint(w.base);
		const list = await w.handlers.listArenas(w.repository);
		if (list.state !== "listed") throw new Error(JSON.stringify(list));
		expect(list.arenas.map(arena => arena.name)).toEqual(["demo"]);
		const inspection = await w.handlers.inspectArena({ repository: w.repository, arena: "demo" });
		if (inspection.state !== "inspected") throw new Error(JSON.stringify(inspection));
		expect(inspection.attempts.map(attempt => attempt.label)).toEqual(["manual-1", "manual-2"]);

		const arena = list.arenas[0]!;
		const pinned = arena.outcome === "read" ? arena.base : null;
		// Timber saves no base for an attempt: Base is the arena's pinned commit.
		const changes = await w.handlers.readFileChanges({ repository: w.repository, worktree: w.winner, compare: "base" });
		if (changes.outcome !== "read") throw new Error(JSON.stringify(changes));
		expect(changes.compared).toBe("base");
		expect(changes.base).toMatchObject({ usable: true, commit: pinned!.commit });
		expect(changes.files.map(file => file.path).sort()).toEqual(["new.txt", "tracked.txt"]);
		const file = changes.files.find(candidate => candidate.path === "tracked.txt")!;
		const diff = await w.handlers.readFileDiff({ repository: w.repository, worktree: w.winner, compare: "base", file: { area: file.area, path: file.path, previousPath: file.previousPath } });
		if (diff.outcome !== "read" || diff.diff.kind !== "text") throw new Error(JSON.stringify(diff));
		const lines = diff.diff.sections.flatMap(section => section.hunks.flatMap(hunk => hunk.lines.map(line => `${line.kind}:${line.text}`)));
		expect(lines).toEqual(expect.arrayContaining(["added:win", "added:more"]));
		// The other attempt's committed change shows in its own list.
		const second = await w.handlers.readFileChanges({ repository: w.repository, worktree: w.other, compare: "base" });
		if (second.outcome !== "read") throw new Error(JSON.stringify(second));
		expect(second.files.map(candidate => candidate.path)).toEqual(["tracked.txt"]);
		expect(second.compared).toBe("base");
		expect(fingerprint(w.base)).toBe(before);
		// The primary checkout has no base of its own to compare with.
		const primary = await w.handlers.readFileChanges({ repository: w.repository, worktree: w.repository, compare: "base" });
		if (primary.outcome !== "read") throw new Error(JSON.stringify(primary));
		expect(primary.compared).toBe("uncommitted");
		expect(fingerprint(w.base)).toBe(before);
	});

	test("a repository outside the app's list reaches nothing and changes nothing", async () => {
		const w = await world("outside");
		const before = fingerprint(w.base);
		const elsewhere = join(root, "elsewhere");
		expect(await w.handlers.listArenas(elsewhere)).toMatchObject({ state: "failed" });
		expect(await w.handlers.inspectArena({ repository: elsewhere, arena: "demo" })).toMatchObject({ state: "failed" });
		expect(await w.handlers.pickArena({ repository: elsewhere, arena: "demo", winner: "manual-1", takeName: false }, stays)).toMatchObject({ outcome: "failed", ran: false, pick: null });
		expect(fingerprint(w.base)).toBe(before);
	});

	/** The same arena in two identical repositories: one kept through the phone's handlers, one through the desktop's commands. */
	async function samePick(takeName: boolean) {
		const phone = await world(`phone-${takeName}`);
		const desk = await world(`desk-${takeName}`);
		const request = (w: typeof phone): PickArenaRequest & { takeName: boolean } => ({ repository: w.repository, arena: "demo", winner: "manual-1", takeName });
		// The bridge reads the request as a phone sent it before a handler sees it.
		const checked = PHONE_METHODS.pickArena.params(request(phone));
		if (!checked.ok) throw new Error(checked.reason);
		const byPhone = await phone.handlers.pickArena(checked.value as PickArenaRequest & { takeName: boolean }, stays);
		const byDesktop = await desk.commands.pick(request(desk));
		return { phone, desk, byPhone, byDesktop };
	}

	test("a pick through the phone's handlers leaves what the desktop's pick leaves, without the arena's name", async () => {
		const { phone, desk, byPhone, byDesktop } = await samePick(false);
		if (byPhone.outcome !== "picked") throw new Error(JSON.stringify(byPhone));
		expect(byDesktop.outcome).toBe("picked");
		const [kept, dropped] = [left(phone, byPhone), left(desk, byDesktop)];
		expect(kept).toEqual(dropped);
		expect(kept.worktrees).toHaveLength(2);
		expect(kept.branches).toContain("arena/demo/manual-1");
		expect(kept.archives).toEqual(["refs/timber/arena/demo/manual-2 Lose"]);
		expect(existsSync(phone.other)).toBe(false);
		expect(existsSync(phone.winner)).toBe(true);
		// The winner stays where it is, so its session is left alone.
		expect([phone.slept, phone.held]).toEqual([[], []]);
	});

	test.skipIf(renamingTimber === null)("a pick with the arena's name through the phone's handlers leaves what the desktop's pick leaves, the winner moved to the arena's folder", async () => {
		const { phone, desk, byPhone, byDesktop } = await samePick(true);
		if (byPhone.outcome !== "picked") throw new Error(JSON.stringify(byPhone));
		expect(byDesktop.outcome).toBe("picked");
		const [kept, dropped] = [left(phone, byPhone), left(desk, byDesktop)];
		expect(kept).toEqual(dropped);
		expect(byPhone.pick.rename).toMatchObject({ fromBranch: "arena/demo/manual-1", toBranch: "demo" });
		expect(kept.branches).toContain("demo");
		expect(kept.worktrees).toHaveLength(2);
		expect(existsSync(phone.winner)).toBe(false);
		expect(existsSync(byPhone.pick.rename!.toPath)).toBe(true);
		// The winner's session slept before Timber moved the folder, and its held chips went to where the folder is now, to start there.
		expect(phone.slept).toEqual(["s1"]);
		expect(phone.held).toEqual([[phone.winner, byPhone.pick.rename!.toPath]]);
		expect(readFileSync(join(byPhone.pick.rename!.toPath, "tracked.txt"), "utf8")).toBe("one\nwin\nmore\n");
	});

	/** The desktop keeps manual-1, and then a sheet or dialog opened before that keeps manual-2. Answers what that came to, with nothing ended or changed by it. */
	async function staleKeep(w: Awaited<ReturnType<typeof world>>, takeName: boolean, from: "phone" | "desktop") {
		w.ended.length = 0;
		const before = fingerprint(w.base);
		const request = { repository: w.repository, arena: "demo", winner: "manual-2", takeName };
		const answer = from === "phone" ? await w.handlers.pickArena(request, stays) : await w.commands.pick(request);
		expect(w.ended).toEqual([]);
		expect(fingerprint(w.base)).toBe(before);
		return answer.outcome === "failed" && !answer.ran ? answer.failure.diagnostic : answer;
	}
	const OTHER_KEPT = "manual-1 was already kept in this arena, so manual-2 cannot be kept. Nothing was run.";

	for (const takeName of [false, true]) test.skipIf(takeName && renamingTimber === null)(`an attempt kept on the desktop ${takeName ? "with" : "without"} the arena's name stays when an old sheet or dialog keeps another, and the same one can be kept again`, async () => {
		const w = await world(`stale-${takeName}`);
		const first = await w.commands.pick({ repository: w.repository, arena: "demo", winner: "manual-1", takeName });
		if (first.outcome !== "picked") throw new Error(JSON.stringify(first));
		expect(await staleKeep(w, takeName, "phone")).toBe(OTHER_KEPT);
		expect(await staleKeep(w, takeName, "desktop")).toBe(OTHER_KEPT);
		expect(existsSync(first.pick.rename?.toPath ?? w.winner)).toBe(true);
		expect(await w.commands.pick({ repository: w.repository, arena: "demo", winner: "manual-1", takeName })).toMatchObject({ outcome: "picked" });
		expect(existsSync(first.pick.rename?.toPath ?? w.winner)).toBe(true);
	});

	test("an attempt Timber could not remove does not take the place of the one that was kept", async () => {
		const w = await world("partial");
		git(w.repository, "worktree", "lock", w.other);
		expect((await w.commands.pick({ repository: w.repository, arena: "demo", winner: "manual-1", takeName: false })).outcome).toBe("failed");
		git(w.repository, "worktree", "unlock", w.other);
		expect(existsSync(w.other)).toBe(true);
		expect(await staleKeep(w, false, "phone")).toBe(OTHER_KEPT);
		expect(existsSync(w.winner)).toBe(true);
		// The same one again finishes the pick.
		expect((await w.commands.pick({ repository: w.repository, arena: "demo", winner: "manual-1", takeName: false })).outcome).toBe("picked");
		expect([existsSync(w.winner), existsSync(w.other)]).toEqual([true, false]);
	});

	test("a pick that would lose text typed while it waited, or whose phone was removed meanwhile, leaves every file and ref as it was", async () => {
		const w = await world("stopped");
		const before = fingerprint(w.base);
		const request = { repository: w.repository, arena: "demo", winner: "manual-1", takeName: false };
		const answered = async (whyGone: () => string | null) => {
			const answer = await w.handlers.pickArena(request, whyGone);
			return answer.outcome === "failed" && !answer.ran ? answer.failure.diagnostic : answer;
		};
		const unsaved = "The desktop has edits in manual-2 that are not saved. Save or discard them there first. Nothing was run.";
		// The window's own check, then the main process's, with the folders Timber lists.
		w.unsaved.window = [w.other];
		expect(await answered(stays)).toBe(unsaved);
		[w.unsaved.window, w.unsaved.told] = [[], [w.other]];
		expect(await answered(stays)).toBe(unsaved);
		w.unsaved.told = [];
		// Still there when the window was asked, and gone when the main process is about to run Timber.
		let asks = 0;
		expect(await answered(() => asks++ === 0 ? null : "This phone is not connected.")).toBe("This phone is not connected. Nothing was run.");
		expect(asks).toBe(2);
		expect(fingerprint(w.base)).toBe(before);
		expect((await w.handlers.pickArena(request, stays)).outcome).toBe("picked");
		expect(existsSync(w.other)).toBe(false);
	});

	test("a pick the window could not run is told as unknown through the phone's handlers, and nothing changed when it never started", async () => {
		const w = await world("unheard");
		const unheard = phoneHandlers({ ...noSyncSources, listRepositories: async () => [], listTerminals: () => [], listSidebarTags: () => otherReads.listSidebarTags(undefined), listTags: () => otherReads.listTags(undefined), includes: async path => path === w.repository, loadRepository: async () => null, fileChanges: noFileChanges, terminals: noTerminals, pickArena: createWindowPick({ ask: async () => { throw new Error("no window"); }, unsavedWorktrees: () => [] }).pick });
		const before = fingerprint(w.base);
		const answer = await unheard.pickArena({ repository: w.repository, arena: "demo", winner: "manual-1", takeName: false }, stays);
		expect(answer).toMatchObject({ outcome: "failed", ran: true, pick: null });
		expect(fingerprint(w.base)).toBe(before);
	});
});
