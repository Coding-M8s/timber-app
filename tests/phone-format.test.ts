import { describe, expect, test } from "bun:test";
import type { Repository, SyncState, Worktree } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import { branchLabel, phoneName, pullStart, repositoryProblem, sessionKindLabel, sessionStatus, sessionsIn, statusClass, statusWord, syncMarks, waitingBanner, worktreeName, worktreeStatus, worktreeTag } from "../src/phone/phone-format";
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
	test("is named after its folder, with its branch, or detached", () => {
		expect(worktreeName(worktree())).toBe("feat-x");
		expect(worktreeName(worktree({ path: "C:\\work\\sample" }))).toBe("sample");
		expect(branchLabel(worktree())).toBe("feat/x");
		expect(branchLabel(worktree({ branch: null, detached: true }))).toBe("detached");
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
		expect(phoneName("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15")).toBe("iPhone");
		expect(phoneName("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)")).toBe("iPad");
		expect(phoneName("Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120 Mobile")).toBe("Android phone");
		expect(phoneName("Mozilla/5.0 (X11; Linux x86_64) Chrome/120")).toBe("Phone");
		expect(phoneName("")).toBe("Phone");
	});
});

describe("live status (issue 452)", () => {
	const session = (change: Partial<TerminalSession> & { id: string }): TerminalSession => ({
		kind: "agent", name: change.id, repository: "/work/sample", worktree: worktree().id, path: worktree().path, shell: "/usr/bin/claude", command: "claude",
		state: { kind: "running" }, status: null, children: [], ...change,
	});
	const status = (state: ProgramStatus["state"], more: Partial<ProgramStatus> = {}): ProgramStatus => ({ state, kind: null, progress: null, app: null, title: null, message: null, ...more });

	test("each status in the desktop's words and color class", () => {
		const cases: [TerminalSession, string, string, string][] = [
			[session({ id: "a", status: status("working", { progress: 40 }) }), "status-working", "Working", "Working, 40%"],
			[session({ id: "b", status: status("blocked", { kind: "permission" }) }), "status-needs-you", "Needs you", "Needs you: approval"],
			[session({ id: "c", status: status("done") }), "status-done", "Done", "Done"],
			[session({ id: "d", status: status("idle") }), "status-idle", "Idle", "Idle"],
			[session({ id: "e", status: status("error") }), "status-error", "Error", "Error"],
			[session({ id: "f", state: { kind: "exited", exitCode: 2, signal: null } }), "status-crashed", "Crashed", "Crashed, exit 2"],
			[session({ id: "g", state: { kind: "exited", exitCode: 0, signal: null } }), "status-stopped", "Stopped", "Stopped"],
			[session({ id: "h" }), "status-unknown", "Running", "Running"],
		];
		for (const [each, className, word, full] of cases) {
			const shown = sessionStatus(each)!;
			expect([statusClass(shown.kind), statusWord(shown), describeShownStatus(shown)]).toEqual([className, word, full]);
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

	test("a worktree shows the most urgent of its sessions, and nothing without any", () => {
		const here = (id: string, state: ProgramStatus["state"]) => session({ id, status: status(state) });
		expect(worktreeStatus([], worktree())).toBeNull();
		expect(worktreeStatus([session({ id: "s", kind: "terminal", shell: "/bin/zsh" })], worktree())).toBeNull();
		expect(worktreeStatus([here("a", "idle"), here("b", "done")], worktree())?.kind).toBe("done");
		expect(worktreeStatus([here("a", "idle"), here("b", "working"), here("c", "done")], worktree())?.kind).toBe("working");
		expect(worktreeStatus([here("a", "working"), here("b", "error")], worktree())?.kind).toBe("error");
		expect(worktreeStatus([here("a", "error"), session({ id: "b", state: { kind: "exited", exitCode: 1, signal: null } })], worktree())?.kind).toBe("crashed");
		expect(worktreeStatus([here("a", "error"), here("b", "blocked")], worktree())?.kind).toBe("needs-you");
		// Sessions of another worktree do not count.
		expect(worktreeStatus([session({ id: "x", worktree: "id:/elsewhere", status: status("blocked") })], worktree())).toBeNull();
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

	test("a worktree's tag is the one saved for it, else Work", () => {
		const tags = [...DEFAULT_TAGS, { id: "spike", name: "Spike", color: 4 as const }];
		const sidebarTags = { worktrees: { "/work/sample": { [worktree().path]: "spike", "/work/sample": "gone" } }, repositories: {}, groups: {} };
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
