import { describe, expect, test } from "bun:test";
import type { Repository, SyncState, Worktree } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import { branchLabel, repositoryProblem, sessionKindLabel, phoneName, sessionsIn, syncMarks, worktreeName } from "../src/phone/phone-format";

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
