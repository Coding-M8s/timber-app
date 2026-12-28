import { describe, expect, test } from "bun:test";
import type { ArenaAttempt, ArenaList } from "../src/shared/arenas";
import type { Repository, Worktree } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import { type OnScreen, type OnScreenState, boardShown, coverOf, onScreen, reviewShown, sessionShown, workspaceShown, worktreeShown } from "../src/mainview/on-screen";
import { type DiffTab, type FileView, type ReviewTab, type SavedChip, initialState } from "../src/mainview/store/state";

/**
 * What the main pane shows (issue 798): one table of every kind, a board or
 * an arena's dashboard covering each of the selected worktree's tabs, and
 * the helpers read from it.
 */

const REPO = "/work/timber";
const W = "id:/w/feature";
const ATTEMPT = "id:/w/demo-codex-1";

const worktree = (id: string, path: string): Worktree => ({
	id, path, canonicalPath: path, branch: path.split("/").at(-1)!, head: null, primary: false, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
});
const repository = { path: REPO, name: "timber", available: true, worktrees: [worktree(W, "/w/feature"), worktree(ATTEMPT, "/w/demo-codex-1")] } as unknown as Repository;
const attempt: ArenaAttempt = { label: "codex-1", tool: "codex", preset: "codex", model: null, effort: null, branch: "arena/demo/codex-1", path: "/w/demo-codex-1", state: "launched", stage: "launched", git: "ok", archive: null };
const arenaList = (attempts: ArenaAttempt[]): ArenaList => ({
	state: "listed",
	arenas: [{ name: "demo", outcome: "read", base: { ref: "refs/heads/main", commit: "abc" }, createdAt: null, ticket: null, active: false, winner: null, attempts }],
} as ArenaList);

const session = (id: string, fields: Partial<TerminalSession> = {}): TerminalSession => ({
	id, repository: REPO, worktree: W, path: "/w/feature", name: id, shell: "/bin/zsh", kind: "agent", state: { kind: "running" }, status: null, children: [], ...fields,
} as TerminalSession);
const file = { id: "doc-1", worktree: W, path: "notes.md" } as FileView;
const diff: DiffTab = { id: "doc-2", worktree: W, file: { area: "unstaged", path: "a.ts", previousPath: null }, preview: false };
const sleeping: SavedChip = { id: "saved-1", repository: REPO, worktree: W, path: "/w/feature", index: 0, saved: { kind: "agent", agent: "Codex" } } as SavedChip;

/** The selected worktree in its Workspace tab, with one running session, a file tab, and a diff tab, none of them shown yet. */
function base(change: Partial<OnScreenState> = {}): OnScreenState {
	return {
		...initialState,
		repositories: [repository],
		arenas: { [REPO]: arenaList([attempt]) },
		selection: { repository: REPO, worktree: W },
		tab: "workspace",
		terminals: [session("s1")],
		files: { [file.id]: file },
		diffs: { [diff.id]: diff },
		...change,
	};
}

const board: OnScreen = { kind: "board", repository: REPO };
const arena: OnScreen = { kind: "arena", repository: REPO, arena: "demo" };

describe("what is on screen", () => {
	const cases: [string, Partial<OnScreenState>, OnScreen][] = [
		["nothing selected", { selection: null }, { kind: "none" }],
		["the chosen chip's session", {}, { kind: "session", worktree: W, session: session("s1") }],
		["a session that ended is still the one on screen", { terminals: [session("s1", { state: { kind: "exited", exitCode: 0, signal: null } })] }, { kind: "session", worktree: W, session: session("s1", { state: { kind: "exited", exitCode: 0, signal: null } }) }],
		["no chip", { terminals: [] }, { kind: "worktree", worktree: W, tab: "workspace" }],
		["a chosen chip that sleeps", { terminals: [], savedChips: [sleeping] }, { kind: "worktree", worktree: W, tab: "workspace" }],
		["a file tab in place of the chip", { shownDocs: { [W]: file.id } }, { kind: "file", worktree: W, view: file }],
		["a diff tab in place of the chip", { shownDocs: { [W]: diff.id } }, { kind: "diff", worktree: W, diff }],
		["a shown tab that is gone hides the chip too", { shownDocs: { [W]: "doc-9" } }, { kind: "worktree", worktree: W, tab: "workspace" }],
		["the Pull request tab, over a shown file", { tab: "pull-request", shownDocs: { [W]: file.id } }, { kind: "worktree", worktree: W, tab: "pull-request" }],
		["the Review tab", { tab: "review" }, { kind: "worktree", worktree: W, tab: "review" }],
		["a board with nothing selected", { selection: null, main: board as Extract<OnScreen, { kind: "board" }> }, board],
		["a board of a repository no longer listed, with a worktree selected", { main: { kind: "board", repository: "/gone" } }, { kind: "session", worktree: W, session: session("s1") }],
		["a board of a repository no longer listed, with nothing selected", { selection: null, main: { kind: "board", repository: "/gone" } }, { kind: "none" }],
		["an arena whose attempts are gone leaves the worktree showing", { main: { kind: "arena", repository: REPO, arena: "demo" }, arenas: { [REPO]: arenaList([{ ...attempt, git: "missing" }]) } }, { kind: "session", worktree: W, session: session("s1") }],
		["an arena the list does not have", { main: { kind: "arena", repository: REPO, arena: "other" } }, { kind: "session", worktree: W, session: session("s1") }],
		["an arena of a repository whose arenas were not read", { main: { kind: "arena", repository: REPO, arena: "demo" }, arenas: {} }, { kind: "session", worktree: W, session: session("s1") }],
	];
	for (const [name, change, expected] of cases) test(name, () => expect(onScreen(base(change))).toEqual(expected));

	describe("a board or an arena's dashboard covers every tab", () => {
		const tabs: [string, Partial<OnScreenState>][] = [
			["the session", {}],
			["a file tab", { shownDocs: { [W]: file.id } }],
			["a diff tab", { shownDocs: { [W]: diff.id } }],
			["a Workspace tab with no chip", { terminals: [] }],
			["the Pull request tab", { tab: "pull-request" }],
			["the Review tab", { tab: "review" }],
		];
		for (const [name, change] of tabs) {
			test(`the board over ${name}`, () => expect(onScreen(base({ ...change, main: { kind: "board", repository: REPO } }))).toEqual(board));
			test(`the dashboard over ${name}`, () => expect(onScreen(base({ ...change, main: { kind: "arena", repository: REPO, arena: "demo" } }))).toEqual(arena));
		}
	});
});

describe("what the helpers read from it", () => {
	const kinds: [OnScreen, { board: string | null; worktree: string | null; workspace: string | null; session: string | null }][] = [
		[{ kind: "none" }, { board: null, worktree: null, workspace: null, session: null }],
		[board, { board: REPO, worktree: null, workspace: null, session: null }],
		[arena, { board: null, worktree: null, workspace: null, session: null }],
		[{ kind: "session", worktree: W, session: session("s1") }, { board: null, worktree: W, workspace: W, session: "s1" }],
		[{ kind: "file", worktree: W, view: file }, { board: null, worktree: W, workspace: W, session: null }],
		[{ kind: "diff", worktree: W, diff }, { board: null, worktree: W, workspace: W, session: null }],
		[{ kind: "worktree", worktree: W, tab: "workspace" }, { board: null, worktree: W, workspace: W, session: null }],
		[{ kind: "worktree", worktree: W, tab: "pull-request" }, { board: null, worktree: W, workspace: null, session: null }],
		[{ kind: "worktree", worktree: W, tab: "review" }, { board: null, worktree: W, workspace: null, session: null }],
	];
	for (const [on, expected] of kinds) {
		const name = on.kind === "worktree" ? `worktree in ${on.tab}` : on.kind;
		test(name, () => expect({
			board: boardShown(on), worktree: worktreeShown(on), workspace: workspaceShown(on), session: sessionShown(on)?.id ?? null,
		}).toEqual(expected));
	}
});

describe("reviewShown", () => {
	const reviewTab = (round: number | null): ReviewTab => ({
		repository: REPO, path: "/w/feature", branch: "feature", problem: null, syncing: false, syncFailure: null, syncedAt: null, round: null, pending: {},
		record: { round, rounds: round === null ? [] : [round] } as ReviewTab["record"],
	});
	const withReview = (change: Partial<OnScreenState & Pick<typeof initialState, "reviewTabs" | "reviewUnsupported">> = {}) => ({
		...base({ tab: "review" }),
		reviewUnsupported: false,
		reviewTabs: { [W]: reviewTab(2) },
		...change,
	});

	test("names the selected worktree only when its Review tab draws", () => {
		expect(reviewShown(withReview())).toBe(W);
		expect(reviewShown(withReview({ tab: "workspace" }))).toBeNull();
		expect(reviewShown(withReview({ tab: "pull-request" }))).toBeNull();
		expect(reviewShown(withReview({ selection: null }))).toBeNull();
		expect(reviewShown(withReview({ main: { kind: "board", repository: REPO } }))).toBeNull();
		expect(reviewShown(withReview({ main: { kind: "arena", repository: REPO, arena: "demo" } }))).toBeNull();
		expect(reviewShown(withReview({ reviewUnsupported: true }))).toBeNull();
		expect(reviewShown(withReview({ reviewTabs: {} }))).toBeNull();
		expect(reviewShown(withReview({ reviewTabs: { [W]: reviewTab(null) } }))).toBeNull();
	});
});

test("what covers the worktree is a board or a dashboard, by its repository (issue 1514)", () => {
	expect(coverOf({ kind: "orchestration", repository: REPO })).toEqual({ kind: "orchestration", repository: REPO });
	expect(coverOf({ kind: "arena", repository: REPO, arena: "demo" })).toEqual({ kind: "arena", repository: REPO });
	expect(coverOf({ kind: "board", repository: REPO })).toEqual({ kind: "board", repository: REPO });
	expect(coverOf({ kind: "worktree", worktree: W, tab: "workspace" })).toBeNull();
});
