import { describe, expect, test } from "bun:test";
import type { FileChange, FileChangeTarget, FileChangesResult, FileDiff, FileDiffResult } from "../src/shared/file-changes";
import type { Repository, SyncState, Worktree } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import { MORE_CHANGED_NOTE, closeSessionNote, closeSessionTitle, closesAtOnce, terminalNotice, terminalSubtitle, terminalTakesInput, changeCounts, changedLabel, changesView, countMarks, diffNotice, diffView, fileRowText, areaLabel, phoneName, pullHeight, pullLabel, pullStart, repositoryProblem, sessionKindLabel, sessionStatus, sessionsIn, statusClass, syncMarkList, syncMarks, waitingBanner, worktreeName, worktreeTag, agentsSummary, isRead, isUnread } from "../src/phone/phone-format";
import { withTerminalChange } from "../src/phone/workspace-reads";
import { withWaitingOrder } from "../src/mainview/waiting";
import type { ProgramStatus } from "../src/shared/program-status";
import { describeShownStatus } from "../src/shared/session-status";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";

const worktree = (change: Partial<Worktree> = {}): Worktree => ({
	id: "id:/work/sample-worktrees/feat-x", path: "/work/sample-worktrees/feat-x", canonicalPath: "/work/sample-worktrees/feat-x", branch: "feat/x", head: "abc",
	primary: false, detached: false, locked: false, prunable: false, pathExists: true, changes: { kind: "known", modified: [], untracked: [] },
	base: null, issue: null, sync: null, baseCounts: null, ...change,
});
const tracking = (ahead: number, behind: number): SyncState => ({ kind: "tracking", upstream: "origin/feat/x", ahead, behind });

describe("a worktree row", () => {
	test("is named after its folder", () => {
		expect(worktreeName(worktree())).toBe("feat-x");
		expect(worktreeName(worktree({ path: "C:\\work\\sample" }))).toBe("sample");
	});

	test("shows ahead and behind only while tracking, and only what is not zero", () => {
		expect(syncMarks(worktree({ sync: tracking(2, 3) }))).toEqual({ ahead: "↑2", behind: "↓3" });
		expect(syncMarks(worktree({ sync: tracking(0, 1) }))).toEqual({ ahead: null, behind: "↓1" });
		expect(syncMarks(worktree({ sync: tracking(0, 0) }))).toEqual({ ahead: null, behind: null });
		expect(syncMarks(worktree({ sync: { kind: "unpublished", unpushed: 4 } }))).toEqual({ ahead: null, behind: null });
		expect(syncMarks(worktree({ sync: { kind: "gone", upstream: "origin/x" } }))).toEqual({ ahead: null, behind: null });
		expect(syncMarks(worktree())).toEqual({ ahead: null, behind: null });
	});
});

describe("a repository", () => {
	const repository = (change: Partial<Repository>): Repository => ({ path: "/work/sample", name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [], ...change });

	test("that failed to list shows why, in its own words", () => {
		expect(repositoryProblem(repository({}))).toBeNull();
		expect(repositoryProblem(repository({ failure: "timber ls failed: boom" }))).toBe("timber ls failed: boom");
		expect(repositoryProblem(repository({ available: false }))).toBe("The folder is missing, or Git no longer reads it as a repository.");
	});

	test("folded, keeps a failure to list and drops the missing folder, which shows no worktrees anyway", () => {
		expect(repositoryProblem(repository({ failure: "timber ls failed: boom" }), true)).toBe("timber ls failed: boom");
		expect(repositoryProblem(repository({ available: false }), true)).toBeNull();
		expect(repositoryProblem(repository({}), true)).toBeNull();
	});
});

describe("a session row", () => {
	const session = (change: Partial<TerminalSession>) => ({ id: "s", kind: "terminal", worktree: "id:/work/sample", ...change }) as TerminalSession;

	test("says Agent for an agent and Shell for anything else", () => {
		expect(sessionKindLabel(session({ kind: "agent" }))).toBe("Agent");
		expect(sessionKindLabel(session({ kind: "terminal" }))).toBe("Shell");
		expect(sessionKindLabel(session({ kind: "timber" }))).toBe("Shell");
	});

	test("belongs to the worktree of its id", () => {
		const one = session({ id: "a", worktree: worktree().id });
		const other = session({ id: "b" });
		expect(sessionsIn([one, other], worktree())).toEqual([one]);
	});
});

describe("the phone's name", () => {
	test("comes from the user agent", () => {
		expect(phoneName("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15", { apple: true, ownApp: false })).toBe("iPhone");
		expect(phoneName("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)", { apple: true, ownApp: false })).toBe("iPad");
		expect(phoneName("Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120 Mobile", { apple: false, ownApp: false })).toBe("Android phone");
		expect(phoneName("Mozilla/5.0 (X11; Linux x86_64) Chrome/120", { apple: false, ownApp: false })).toBe("Phone");
		expect(phoneName("", { apple: false, ownApp: false })).toBe("Phone");
		// The home-screen app has a pairing of its own on an iPhone or iPad. Android's shares the browser's, so it has one name.
		expect(phoneName("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", { apple: true, ownApp: true })).toBe("iPhone app");
		expect(phoneName("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)", { apple: true, ownApp: true })).toBe("iPad app");
		// An iPad's browser calls itself a Mac.
		expect(phoneName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15", { apple: true, ownApp: false })).toBe("iPad");
		expect(phoneName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15", { apple: true, ownApp: true })).toBe("iPad app");
		expect(phoneName("Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120 Mobile", { apple: false, ownApp: true })).toBe("Android phone");
	});
});

describe("live status (issue 452)", () => {
	const session = (change: Partial<TerminalSession> & { id: string }): TerminalSession => ({
		kind: "agent", name: change.id, repository: "/work/sample", worktree: worktree().id, path: worktree().path, shell: "/usr/bin/claude", command: "claude",
		state: { kind: "running" }, status: null, children: [], ...change,
	});
	const status = (state: ProgramStatus["state"], more: Partial<ProgramStatus> = {}): ProgramStatus => ({ state, kind: null, progress: null, app: null, title: null, message: null, ...more });

	test("each status in the desktop's words and color class", () => {
		const cases: [TerminalSession, string, string][] = [
			[session({ id: "a", status: status("working", { progress: 40 }) }), "status-working", "Working, 40%"],
			[session({ id: "b", status: status("blocked", { kind: "permission" }) }), "status-needs-you", "Needs you: approval"],
			[session({ id: "c", status: status("done") }), "status-done", "Done"],
			[session({ id: "d", status: status("idle") }), "status-idle", "Idle"],
			[session({ id: "e", status: status("error") }), "status-error", "Error"],
			[session({ id: "f", state: { kind: "exited", exitCode: 2, signal: null } }), "status-crashed", "Crashed, exit 2"],
			[session({ id: "g", state: { kind: "exited", exitCode: 0, signal: null } }), "status-stopped", "Stopped"],
			[session({ id: "h" }), "status-unknown", "Running"],
		];
		for (const [each, className, full] of cases) {
			const shown = sessionStatus(each)!;
			expect([statusClass(shown.kind), describeShownStatus(shown)]).toEqual([className, full]);
		}
	});

	test("a plain shell has no status; a shell whose program reports one has", () => {
		expect(sessionStatus(session({ id: "s", kind: "terminal", shell: "/bin/zsh" }))).toBeNull();
		expect(sessionStatus(session({ id: "s", kind: "terminal", shell: "/bin/zsh", status: status("working") }))?.kind).toBe("working");
	});

	test("a child that needs you makes its session need you, as on the desktop", () => {
		const parent = session({ id: "p", status: status("working"), children: [{ id: "sub", ...status("blocked", { kind: "question" }) }] });
		expect(sessionStatus(parent)?.kind).toBe("needs-you");
	});

	const listed: Repository = { path: "/work/sample", name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [worktree(), worktree({ id: "id:/work/sample", path: "/work/sample", primary: true, branch: "main" })] };

	test("the banner names the session that waited longest, counts the rest, and goes when none waits", () => {
		const a = session({ id: "a", status: status("blocked") });
		const b = session({ id: "b", worktree: "id:/work/sample", status: status("blocked") });
		const c = session({ id: "c", status: status("blocked") });
		// b started waiting first, then a, then c, whatever order the sessions started in.
		let order = withWaitingOrder([], [b]);
		order = withWaitingOrder(order, [a, b]);
		order = withWaitingOrder(order, [a, b, c]);
		expect(order).toEqual(["b", "a", "c"]);
		const banner = waitingBanner(order, [a, b, c], [listed])!;
		expect([banner.session.id, worktreeName(banner.worktree), banner.more]).toEqual(["b", "sample", 2]);
		// b goes back to work: a has waited longest now.
		const working = { ...b, status: status("working") };
		order = withWaitingOrder(order, [a, working, c]);
		expect(waitingBanner(order, [a, working, c], [listed])).toMatchObject({ session: { id: "a" }, more: 1 });
		order = withWaitingOrder(order, [working]);
		expect(waitingBanner(order, [working], [listed])).toBeNull();
		expect(waitingBanner(order, [a], null)).toBeNull();
	});

	test("a session in a worktree that is not listed is left out of the banner, so Open always has a worktree", () => {
		const gone = session({ id: "gone", worktree: "id:/work/removed", status: status("blocked") });
		const here = session({ id: "here", status: status("blocked") });
		expect(waitingBanner(["gone", "here"], [gone, here], [listed])).toMatchObject({ session: { id: "here" }, more: 0 });
		expect(waitingBanner(["gone"], [gone], [listed])).toBeNull();
	});

	const crashedSession = (id: string, change: Partial<TerminalSession> = {}) => session({ id, state: { kind: "exited", exitCode: 2, signal: null }, ...change });
	const blockedChild = { id: "sub", ...status("blocked", { kind: "question" }) };

	test("only a Done, Error, or crash of the session's own is unread, until it is seen (issue 815)", () => {
		expect(isUnread(session({ id: "a", status: status("done") }))).toBe(true);
		expect(isUnread(session({ id: "a", status: status("error") }))).toBe(true);
		expect(isUnread(crashedSession("a"))).toBe(true);
		expect(isUnread(session({ id: "a", status: status("done"), seen: "done" }))).toBe(false);
		expect(isRead(session({ id: "a", status: status("done"), seen: "done" }))).toBe(true);
		// A mark of another state is stale.
		expect(isUnread(session({ id: "a", status: status("error"), seen: "done" }))).toBe(true);
		expect(isRead(session({ id: "a", status: status("error"), seen: "done" }))).toBe(false);
		// Needs you, Working, Idle, a task that needs you, and a plain shell are never read.
		for (const each of [session({ id: "a", status: status("blocked") }), session({ id: "a", status: status("working") }), session({ id: "a", status: status("idle") }), session({ id: "a", status: status("done"), children: [blockedChild] }), session({ id: "a", kind: "terminal", shell: "/bin/zsh" })]) {
			expect([isUnread(each), isRead(each)]).toEqual([false, false]);
		}
	});

	test("the summary counts each session once: a Done agent with a task that needs you counts as needing you only, and a read Done drops out (issue 815)", () => {
		const sessions = [
			session({ id: "a", status: status("blocked") }),
			session({ id: "b", status: status("working") }),
			session({ id: "c", status: status("working") }),
			session({ id: "d", status: status("done") }),
			session({ id: "e", status: status("done"), seen: "done" }),
			session({ id: "f", status: status("done"), children: [blockedChild] }),
		];
		const summary = agentsSummary(sessions, [listed], null)!;
		expect(summary.words).toBe("2 needs you, 2 working, 1 done");
		expect(summary.parts.map(part => part.kind)).toEqual(["needs-you", "working", "done"]);
		// Mark all read marks the unread ones, and not a Done whose task needs you.
		expect(summary.unread).toEqual(["d"]);
		expect(summary.open).toBeNull();
		expect(summary.label).toBe("Agents: 2 needs you, 2 working, 1 done.");
	});

	test("the summary's tap goes to the session of the banner, and its label says so (issue 815)", () => {
		const waiting = session({ id: "a", name: "Codex", status: status("blocked") });
		const banner = waitingBanner(["a"], [waiting], [listed]);
		const summary = agentsSummary([waiting], [listed], banner)!;
		expect(summary.open).toBe(banner);
		expect(summary.label).toBe("Agents: 1 needs you. Opens Codex in feat-x, which needs you.");
	});

	test("the summary is hidden when nothing is to say, or no agent runs, and leaves out sessions in worktrees that are not listed (issue 815)", () => {
		expect(agentsSummary([], [listed], null)).toBeNull();
		expect(agentsSummary([session({ id: "a", status: status("working") })], null, null)).toBeNull();
		// A plain shell with no status is no agent, and an agent that ended is not running.
		expect(agentsSummary([session({ id: "a", kind: "terminal", shell: "/bin/zsh" })], [listed], null)).toBeNull();
		expect(agentsSummary([crashedSession("a")], [listed], null)).toBeNull();
		// Everything read: no words, so nothing shows.
		expect(agentsSummary([session({ id: "a", status: status("done"), seen: "done" })], [listed], null)).toBeNull();
		// A worktree that is not listed counts for nothing.
		const unlisted = session({ id: "x", worktree: "id:/work/removed", status: status("working") });
		expect(agentsSummary([unlisted], [listed], null)).toBeNull();
		expect(agentsSummary([unlisted, session({ id: "a", status: status("working") })], [listed], null)!.words).toBe("1 working");
		// A shell whose program reports a status runs one, and a crashed shell an agent left is not summed alone.
		expect(agentsSummary([session({ id: "a", kind: "terminal", shell: "/bin/zsh", status: status("working") })], [listed], null)!.words).toBe("1 working");
	});

	test("a worktree's tag is the one saved for it, else Work", () => {
		const tags = [...DEFAULT_TAGS, { id: "spike", name: "Spike", color: 4 as const }];
		const sidebarTags = { worktrees: { "/work/sample": { [worktree().path]: "spike", "/work/sample": "gone" } }, repositories: {}, groups: {}, arenas: {} };
		expect(worktreeTag(tags, sidebarTags, listed, worktree())).toEqual({ id: "spike", name: "Spike", color: 4 });
		expect(worktreeTag(tags, sidebarTags, listed, listed.worktrees[1]!).name).toBe("Work");
		expect(worktreeTag(tags, emptySidebarTags(), listed, worktree()).name).toBe("Work");
	});
});

describe("a session change on the phone", () => {
	const one = { id: "1", name: "one" } as TerminalSession;
	const two = { id: "2", name: "two" } as TerminalSession;

	test("a new session joins at the end, a changed one keeps its place, and one that is gone leaves", () => {
		expect(withTerminalChange([one], { id: "2", session: two })).toEqual([one, two]);
		const renamed = { ...one, name: "renamed" };
		expect(withTerminalChange([one, two], { id: "1", session: renamed })).toEqual([renamed, two]);
		expect(withTerminalChange([one, two], { id: "1", session: null })).toEqual([two]);
		expect(withTerminalChange([one], { id: "3", session: null })).toEqual([one]);
	});
});

describe("a pull to refresh's start", () => {
	test("is the touch's height only at the top of the list", () => {
		expect(pullStart(0, 120)).toBe(120);
		expect(pullStart(undefined, 80)).toBe(80);
		expect(pullStart(4, 120)).toBeNull();
		expect(pullStart(0, undefined)).toBeNull();
	});
});

describe("the Changes tab's words", () => {
	test("counts show only what is more than zero, with a true minus sign", () => {
		expect(changeCounts({ added: 3, removed: 2 })).toEqual({ added: "+3", removed: "−2" });
		expect(changeCounts({ added: 4, removed: 0 })).toEqual({ added: "+4", removed: null });
		expect(changeCounts({ added: 0, removed: 7 })).toEqual({ added: null, removed: "−7" });
		expect(changeCounts({ added: null, removed: null })).toEqual({ added: null, removed: null });
		expect(changeCounts(null)).toEqual({ added: null, removed: null });
	});

	test("the label counts the entries, and says 5,000+ when the list is cut off", () => {
		expect(changedLabel(3, false)).toBe("Changed · 3");
		expect(changedLabel(5000, true)).toBe("Changed · 5,000+");
		expect(areaLabel("Staged", 2)).toBe("Staged · 2");
		expect(MORE_CHANGED_NOTE).toBe("Only the first 5,000 changed files are listed.");
	});

	const target: FileChangeTarget = { area: "unstaged", path: "a.txt", previousPath: null };
	const change = (kind: FileChange["kind"]): FileChange => ({ area: "unstaged", kind, path: "a.txt", previousPath: null, added: 1, removed: 0, version: "v" });
	const read = (diff: FileDiff, file: FileChange | null = change("modified")): FileDiffResult => ({ outcome: "read", file, diff });
	const hunk = { header: "@@ -1 +1 @@", lines: [] };

	test("each answer that has no lines to draw gets its line", () => {
		expect(diffNotice(read({ kind: "binary" }), target)).toBe("Binary file, not shown");
		expect(diffNotice(read({ kind: "too-large", lines: 9000 }), target)).toBe("Too large to show");
		expect(diffNotice(read({ kind: "too-large", lines: null }), target)).toBe("Too large to show");
		expect(diffNotice(read({ kind: "unchanged" }, null), target)).toBe("No longer changed");
		expect(diffNotice({ outcome: "failed", message: "git broke" }, target)).toBe("git broke");
		expect(diffNotice({ outcome: "not-listed", message: "gone" }, target)).toBe("gone");
	});

	test("a text diff with no hunks is an empty file, no line changes, or drawn from its header lines", () => {
		expect(diffNotice(read({ kind: "text", sections: [{ header: ["new file mode 100644"], hunks: [] }] }, change("untracked")), target)).toBe("Empty file");
		expect(diffNotice(read({ kind: "text", sections: [{ header: [], hunks: [] }] }), target)).toBe("No line changes");
		expect(diffNotice(read({ kind: "text", sections: [{ header: ["rename from a.txt", "rename to b.txt"], hunks: [] }] }, change("renamed")), target)).toBeNull();
	});

	test("a text diff with lines has no notice", () => {
		expect(diffNotice(read({ kind: "text", sections: [{ header: [], hunks: [hunk] }] }), target)).toBeNull();
	});
});

describe("marks and rows", () => {
	test("sync and count marks list only what is shown", () => {
		expect(syncMarkList(worktree({ sync: tracking(2, 3) }))).toEqual([{ className: "ahead", text: "↑2" }, { className: "behind", text: "↓3" }]);
		expect(syncMarkList(worktree({ sync: tracking(0, 3) }))).toEqual([{ className: "behind", text: "↓3" }]);
		expect(syncMarkList(worktree())).toEqual([]);
		expect(countMarks({ added: 3, removed: 2 })).toEqual([{ className: "count-added", text: "+3" }, { className: "count-removed", text: "−2" }]);
		expect(countMarks({ added: 0, removed: 2 })).toEqual([{ className: "count-removed", text: "−2" }]);
		expect(countMarks(null)).toEqual([]);
	});

	test("a file row has its name, and a detail only for a folder or a rename", () => {
		expect(fileRowText({ area: "unstaged", path: "a.txt", previousPath: null })).toEqual({ name: "a.txt", detail: null });
		expect(fileRowText({ area: "unstaged", path: "src/a.txt", previousPath: null })).toEqual({ name: "a.txt", detail: "src" });
		expect(fileRowText({ area: "staged", path: "a.txt", previousPath: "b.txt" })).toEqual({ name: "a.txt", detail: "from b.txt" });
		expect(fileRowText({ area: "staged", path: "src/a.txt", previousPath: "b.txt" })).toEqual({ name: "a.txt", detail: "src · from b.txt" });
	});

	test("a nested repository's row is its folder, named without the slash, and says what it is (issue 1586)", () => {
		expect(fileRowText({ area: "untracked", path: "old-clone/", previousPath: null })).toEqual({ name: "old-clone", detail: "Nested repository" });
		expect(fileRowText({ area: "untracked", path: "vendor/old-clone/", previousPath: null })).toEqual({ name: "old-clone", detail: "vendor · Nested repository" });
	});
});

describe("what the screens show from a read", () => {
	const file: FileChange = { area: "unstaged", kind: "modified", path: "a.txt", previousPath: null, added: 1, removed: 0, version: "v" };
	const target: FileChangeTarget = { area: "unstaged", path: "a.txt", previousPath: null };

	const listed = (files: FileChange[], more: boolean) => ({ outcome: "read", files, more } as unknown as FileChangesResult);

	test("the Changes tab", () => {
		expect(changesView({ result: null, problem: null, reading: true })).toEqual({ refreshing: false, problem: null, loading: true, files: null, more: false });
		expect(changesView({ result: listed([file], true), problem: null, reading: true })).toEqual({ refreshing: true, problem: null, loading: false, files: [file], more: true });
		expect(changesView({ result: { outcome: "failed", message: "git broke" }, problem: null, reading: false })).toMatchObject({ problem: "git broke", files: null });
		expect(changesView({ result: listed([], false), problem: "offline", reading: false }).problem).toBe("offline");
		expect(changesView({ result: null, problem: "offline", reading: false }).loading).toBe(false);
	});

	test("the diff screen", () => {
		const loading = diffView(null, null, target);
		expect(loading).toMatchObject({ loading: true, showing: false, failed: false, role: undefined, kept: null, counts: [] });
		const lines = diffView({ outcome: "read", file, diff: { kind: "text", sections: [{ header: [], hunks: [{ header: "@@", lines: [] }] }] } }, null, target);
		expect(lines).toMatchObject({ showing: true, notice: null, gone: false, counts: [{ className: "count-added", text: "+1" }] });
		expect(lines.sections).toHaveLength(1);
		expect(diffView({ outcome: "read", file, diff: { kind: "text", sections: [{ header: [], hunks: [{ header: "@@", lines: [] }] }] } }, "offline", target)).toMatchObject({ showing: true, kept: "offline", notice: "offline", failed: true, role: "alert" });
		expect(diffView({ outcome: "read", file: null, diff: { kind: "unchanged" } }, null, target)).toMatchObject({ gone: true, showing: false, role: "status", notice: "No longer changed", failed: false });
		expect(diffView({ outcome: "read", file, diff: { kind: "binary" } }, null, target)).toMatchObject({ showing: false, notice: "Binary file, not shown", sections: [], role: undefined });
		expect(diffView({ outcome: "failed", message: "git broke" }, null, target)).toMatchObject({ failed: true, role: "alert", notice: "git broke" });
		expect(diffView(null, "offline", target)).toMatchObject({ loading: false, failed: true, notice: "offline" });
	});

	test("a nested repository's diff screen says what it is, not that the read failed (issue 1586)", () => {
		const nested = { area: "untracked" as const, path: "clone/", previousPath: null };
		const says = "clone is a Git checkout of its own inside this worktree, such as a clone or another worktree. It has no diff here: open it on its own to see its changes.";
		for (const answer of [null, { outcome: "failed" as const, message: says }]) {
			expect(diffView(answer, null, nested)).toEqual({ gone: false, counts: [], notice: says, failed: false, loading: false, showing: false, kept: null, role: "status", sections: [] });
		}
	});
});

describe("pull to refresh", () => {
	test("the strip grows with the pull, and says what releasing does", () => {
		expect(pullHeight(true, 100)).toBe(28);
		expect(pullHeight(false, 40)).toBe(20);
		expect(pullHeight(false, 400)).toBe(48);
		expect(pullLabel(true, 0, 70)).toBe("Refreshing…");
		expect(pullLabel(false, 70, 70)).toBe("Release to refresh");
		expect(pullLabel(false, 10, 70)).toBe("Pull to refresh");
		expect(pullLabel(false, 0, 70)).toBeNull();
	});
});

describe("the Terminal screen (issue 450)", () => {
	const running = { id: "s", name: "Claude Code", kind: "agent", worktree: "id:/work/sample-worktrees/feat-x", state: { kind: "running" } } as TerminalSession;
	const ended = (exitCode: number | null, signal: string | null) => ({ ...running, state: { kind: "exited", exitCode, signal } }) as TerminalSession;

	test("names the worktree and whether the session is an agent or a shell", () => {
		expect(terminalSubtitle(worktree(), running)).toBe("feat-x · Agent");
		expect(terminalSubtitle(worktree(), { ...running, kind: "terminal" })).toBe("feat-x · Shell");
	});

	test("says how a session ended, that it crashed, or why it cannot be followed", () => {
		expect(terminalNotice(running, { kind: "following" })).toBeNull();
		expect(terminalNotice(running, { kind: "waiting" })).toBeNull();
		expect(terminalNotice(ended(0, null), { kind: "following" })).toBe("The session ended. Exited with code 0.");
		expect(terminalNotice(ended(null, "SIGSEGV"), { kind: "following" })).toBe("The session ended. Stopped by SIGSEGV.");
		expect(terminalNotice(running, { kind: "gone" })).toBe("The session is no longer on the desktop.");
		expect(terminalNotice(running, { kind: "unsupported", message: "No pseudo terminal." })).toBe("No pseudo terminal.");
		expect(terminalNotice(running, { kind: "failed", message: "Not connected to Timber." })).toBe("Not connected to Timber.");
	});

	test("takes input only for a running, followed session while connected or in the demo", () => {
		expect(terminalTakesInput(running, { kind: "following" }, true)).toBe(true);
		expect(terminalTakesInput(running, { kind: "following" }, false)).toBe(false);
		expect(terminalTakesInput(running, { kind: "waiting" }, true)).toBe(false);
		expect(terminalTakesInput(running, { kind: "gone" }, true)).toBe(false);
		expect(terminalTakesInput(ended(1, null), { kind: "following" }, true)).toBe(false);
	});
});

describe("closing a session (issue 813)", () => {
	const running = { kind: "terminal", name: "Terminal 2", state: { kind: "running" } } as TerminalSession;

	test("the sheet's title names the session, and its note says what closing does for each kind", () => {
		expect(closeSessionTitle(running)).toBe("Close Terminal 2?");
		expect(closeSessionNote(running)).toBe("This ends the session and its processes on the desktop.");
		expect(closeSessionNote({ ...running, kind: "agent" })).toBe("This ends the session and its processes on the desktop.");
		expect(closeSessionNote({ ...running, kind: "multiplexer" })).toBe("This closes it on the desktop. Its multiplexer sessions keep running.");
		expect(closeSessionNote({ ...running, kind: "timber" })).toBe("This ends the session and its processes on the desktop. An agent that waits for it will not start.");
	});

	test("only a session that is not running closes at once", () => {
		expect(closesAtOnce(running)).toBe(false);
		expect(closesAtOnce({ state: { kind: "exited", exitCode: 0, signal: null } })).toBe(true);
	});
});
