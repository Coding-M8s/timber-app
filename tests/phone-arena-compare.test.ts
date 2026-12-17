import { describe, expect, test } from "bun:test";
import { type ArenaInspection, NOTHING_RUN, type PickArenaRequest, type PickArenaResult } from "../src/shared/arenas";
import type { FileChange, FileChangesResult } from "../src/shared/file-changes";
import type { PhoneEngine } from "../src/shared/phone/methods";
import type { TerminalSession } from "../src/shared/terminal";
import { describePick, describePicked } from "../src/mainview/arena-format";
import { attemptChoices, choosePair, describeSideChange, firstPair, joinChanges, keepPair, notChangedNote, openedIsGone, rowAt, rowNeighbors, sideListOf, sideToOpen, targetIn, uncommittedOnlyNote } from "../src/phone/arena-compare";
import { anyWorking, canKeep, inspectionProblem, KEEP_OFF, foldersGoing, keepBlocker, keepOutcomeOf, keepText, keepTextKey, keepUnknownOf, offersKeep, timeTaken } from "../src/phone/arena-view";
import { RUN_GUARD_MS } from "../src/phone/run-guard";
import { askKeep, mayKeep, whyKeepOff } from "../src/phone/use-keep";

const file = (path: string, added: number | null = 1, removed: number | null = 0, area: FileChange["area"] = "base"): FileChange => ({ area, kind: "modified", path, previousPath: null, added, removed, version: "" });
const choice = (label: string) => ({ label, worktree: `/w/${label}` });

describe("which attempts the comparison offers", () => {
	test("offers the attempts whose worktree is listed, in the arena's order, and none of an arena that is gone", () => {
		const rows = { rows: [{ attempt: { label: "a-1" }, worktree: { path: "/w/a-1" } }, { attempt: { label: "b-1" }, worktree: { path: "/w/b-1" } }] };
		expect(attemptChoices(rows as never)).toEqual([choice("a-1"), choice("b-1")]);
		expect(attemptChoices(undefined)).toEqual([]);
	});

	test("shows the first two at first, or the one there is", () => {
		expect(firstPair([choice("a"), choice("b"), choice("c")])).toEqual({ a: "a", b: "b" });
		expect(firstPair([choice("a")])).toEqual({ a: "a", b: null });
		expect(firstPair([])).toEqual({ a: null, b: null });
	});

	test("an attempt that is gone is replaced by one the other side does not show, and the sides never show the same attempt", () => {
		const all = [choice("a"), choice("b"), choice("c")];
		expect(keepPair(all, { a: "a", b: "b" })).toEqual({ a: "a", b: "b" });
		expect(keepPair([choice("b"), choice("c")], { a: "a", b: "b" })).toEqual({ a: "c", b: "b" });
		expect(keepPair([choice("a"), choice("c")], { a: "a", b: "b" })).toEqual({ a: "a", b: "c" });
		expect(keepPair(all, { a: "a", b: "a" })).toEqual({ a: "a", b: "b" });
		expect(keepPair([choice("a")], { a: "a", b: "b" })).toEqual({ a: "a", b: null });
		expect(keepPair([], { a: "a", b: "b" })).toEqual({ a: null, b: null });
	});
});

describe("choosing attempts and opening a file", () => {
	test("a side takes the attempt chosen, and choosing the one the other side shows swaps the two", () => {
		expect(choosePair({ a: "a", b: "b" }, "a", "c")).toEqual({ a: "c", b: "b" });
		expect(choosePair({ a: "a", b: "b" }, "b", "c")).toEqual({ a: "a", b: "c" });
		expect(choosePair({ a: "a", b: "b" }, "a", "b")).toEqual({ a: "b", b: "a" });
	});

	test("a file opens for A when A changed it or is the only one, else for B", () => {
		const [both, onlyB] = [{ path: "x", a: [file("x")], b: [file("x")] }, { path: "y", a: [], b: [file("y")] }];
		expect(sideToOpen(both, choice("b"))).toBe("a");
		expect(sideToOpen(onlyB, choice("b"))).toBe("b");
		expect(sideToOpen(onlyB, null)).toBe("a");
	});

	test("an open file is gone only once both lists are read and neither has it", () => {
		const read = { files: [file("x")], compared: "base" as const };
		const unread = { files: null, compared: null };
		const rows = joinChanges([file("x")], []);
		expect(openedIsGone({ path: "y", side: "a" }, rows, { a: read, b: read })).toBe(true);
		expect(openedIsGone({ path: "x", side: "a" }, rows, { a: read, b: read })).toBe(false);
		expect(openedIsGone({ path: "y", side: "a" }, rows, { a: read, b: unread })).toBe(false);
		expect(openedIsGone(null, rows, { a: read, b: read })).toBe(false);
	});
});

describe("the joined list of files", () => {
	test("holds every file either attempt changed once, in path order, each with its own entries", () => {
		const a = [file("src/z.ts"), file("README.md", 4, 1), file("src/retry.ts", 3, 2)];
		const b = [file("src/retry.ts", 7, 0), file("tests/new.ts", 5, 0)];
		const rows = joinChanges(a, b);
		expect(rows.map(row => row.path)).toEqual(["README.md", "src/retry.ts", "src/z.ts", "tests/new.ts"]);
		expect(rowAt(rows, "src/retry.ts")).toEqual({ path: "src/retry.ts", a: [a[2]!], b: [b[0]!] });
		expect(rowAt(rows, "README.md")!.b).toEqual([]);
		expect(rowAt(rows, "tests/new.ts")!.a).toEqual([]);
		expect(rowAt(rows, "gone")).toBeUndefined();
	});

	test("a path an attempt lists twice stays one row, joined by path and never by area", () => {
		const staged = file("a.ts", 1, 0, "staged");
		const unstaged = file("a.ts", 2, 1, "unstaged");
		const rows = joinChanges([staged, unstaged], [file("a.ts", 9, 9, "base")]);
		expect(rows).toHaveLength(1);
		expect(rows[0]!.a).toEqual([staged, unstaged]);
		expect(describeSideChange(rows[0]!.a)).toBe("+3 -1");
		expect(targetIn(rows[0]!, "a")).toEqual({ area: "staged", path: "a.ts", previousPath: null });
		expect(targetIn(rows[0]!, "b")).toEqual({ area: "base", path: "a.ts", previousPath: null });
	});

	test("a side whose list is not read holds no file", () => {
		expect(joinChanges(null, [file("a.ts")]).map(row => [row.path, row.a.length, row.b.length])).toEqual([["a.ts", 0, 1]]);
		expect(joinChanges(null, null)).toEqual([]);
	});

	test("says what each attempt did: its counts, changed for a file Git counted no lines in, and not changed", () => {
		expect(describeSideChange([file("a", 12, 3)])).toBe("+12 -3");
		expect(describeSideChange([file("a", null, null)])).toBe("changed");
		expect(describeSideChange([])).toBe("not changed");
		expect(targetIn({ path: "a", a: [], b: [] }, "a")).toBeNull();
	});

	test("Previous and Next step through the joined list, and a list of one file has none", () => {
		const rows = joinChanges([file("a"), file("b")], [file("c")]);
		const middle = rowNeighbors(rows, "b")!;
		expect([middle.previous?.path, middle.next?.path, middle.position, middle.total]).toEqual(["a", "c", 2, 3]);
		expect(rowNeighbors(rows, "a")!.previous).toBeNull();
		expect(rowNeighbors(rows, "c")!.next).toBeNull();
		expect(rowNeighbors(rows, "gone")).toBeNull();
		expect(rowNeighbors(joinChanges([file("a")], null), "a")).toBeNull();
	});
});

describe("what a list says about its comparison", () => {
	const read = (compared: "base" | "uncommitted"): FileChangesResult => ({ outcome: "read", files: [file("a")], more: false, compared, base: { usable: false, reason: "x" }, hasCommit: true, operation: null, detached: false });

	test("a list that fell back to the uncommitted changes says so plainly, and one of the base says nothing", () => {
		expect(uncommittedOnlyNote("codex-1", sideListOf(read("uncommitted")))).toContain("only its uncommitted changes");
		expect(uncommittedOnlyNote("codex-1", sideListOf(read("uncommitted")))).toContain("codex-1");
		expect(uncommittedOnlyNote("codex-1", sideListOf(read("base")))).toBeNull();
		expect(uncommittedOnlyNote("codex-1", sideListOf(null))).toBeNull();
	});

	test("an answer that is no list has no files", () => {
		expect(sideListOf({ outcome: "failed", message: "x" })).toEqual({ files: null, compared: null });
		expect(sideListOf(read("base")).compared).toBe("base");
	});

	test("a file the shown attempt did not change says which attempt did", () => {
		expect(notChangedNote("codex-1", "claude-1")).toBe("codex-1 did not change this file. claude-1 did.");
	});
});

test("the Arena screen says why the changes are not counted, and nothing while they are read or counted", () => {
	expect(inspectionProblem(null)).toBeNull();
	expect(inspectionProblem({ state: "inspected", arena: "demo", base: null, winner: null, takesName: true, attempts: [] })).toBeNull();
	expect(inspectionProblem({ state: "failed", message: "Timber ended early." })).toBe("The changes could not be counted: Timber ended early.");
	expect(inspectionProblem({ state: "unsupported" })).toContain("Install a newer Timber.");
});

describe("time taken", () => {
	const session = (over: Partial<TerminalSession>): TerminalSession => ({ id: "s", ...over }) as TerminalSession;

	test("counts the spells that ended and the one going on, and says working or worked", () => {
		expect(timeTaken(session({ worked: 14 * 60_000 }), 5_000)).toBe("Worked 14m");
		expect(timeTaken(session({ workingSince: 1_000_000 }), 1_000_000 + 45_000)).toBe("Working, 45s");
		expect(timeTaken(session({ worked: 60_000, workingSince: 1_000_000 }), 1_000_000 + 125_000)).toBe("Working, 3m");
		expect(timeTaken(session({ worked: 3_725_000 }), 0)).toBe("Worked 1h 2m");
	});

	test("says nothing for an agent that never reported a status, and for no session", () => {
		expect(timeTaken(session({}), 1)).toBeNull();
		expect(timeTaken(null, 1)).toBeNull();
	});

	test("ticks only while an agent works", () => {
		expect(anyWorking([{ session: session({ workingSince: 1 }) }])).toBe(true);
		expect(anyWorking([{ session: session({ worked: 5 }) }, { session: null }])).toBe(false);
		expect(anyWorking([])).toBe(false);
	});
});

describe("when Keep is offered", () => {
	const inspected = (winner: string | null, removed = false): ArenaInspection => ({
		state: "inspected", arena: "x", base: null, winner, takesName: true,
		attempts: [{ label: "a-1", tool: "codex", preset: "codex", model: null, effort: null, branch: "b", path: "/w/a-1", state: "prepared", stage: "ready", removed, archiveRef: null, comparison: null, reason: null }],
	});
	const base = { inspection: inspected(null), winner: null, hasWorktree: true, status: "connected" as const };

	test("only with the comparison read, no winner, the attempt's worktree there, and the desktop to ask (the demo counts)", () => {
		expect(offersKeep(base)).toBe(true);
		expect(offersKeep({ ...base, status: "demo" })).toBe(true);
		expect(offersKeep({ ...base, status: "not-connected" })).toBe(false);
		expect(offersKeep({ ...base, inspection: null })).toBe(false);
		expect(offersKeep({ ...base, inspection: { state: "failed", message: "x" } })).toBe(false);
		expect(offersKeep({ ...base, inspection: { state: "unsupported" } })).toBe(false);
		expect(offersKeep({ ...base, inspection: inspected("a-1") })).toBe(false);
		expect(offersKeep({ ...base, winner: "a-1" })).toBe(false);
		expect(offersKeep({ ...base, hasWorktree: false })).toBe(false);
		expect(canKeep("not-connected")).toBe(false);
	});

	test("the sheet's Keep waits for the comparison read when it opened, and says why it is off", () => {
		expect(keepBlocker(inspected(null), "a-1", false, [])).toContain("Reading the attempts again");
		expect(keepBlocker(null, "a-1", true, [])).toContain("Reading the attempts again");
		expect(keepBlocker(inspected(null), "a-1", true, [])).toBeNull();
		expect(keepBlocker({ state: "failed", message: "Timber is busy" }, "a-1", true, [])).toBe("Timber is busy");
		expect(keepBlocker({ state: "unsupported" }, "a-1", true, [])).toContain("cannot compare");
		expect(keepBlocker(inspected("a-1"), "a-1", true, [])).toContain("already kept");
		expect(keepBlocker(inspected(null, true), "a-1", true, [])).toContain("no longer there");
		expect(keepBlocker(inspected(null), "gone-1", true, [])).toContain("no longer there");
	});

	const two = (takesName: boolean, removed = false): ArenaInspection => {
		const one = inspected(null) as Extract<ArenaInspection, { state: "inspected" }>;
		return { ...one, takesName, attempts: [...one.attempts, { ...one.attempts[0]!, label: "b-1", path: "/w/b-1", removed }] };
	};

	test("another attempt that was kept is named", () => {
		expect(keepBlocker(inspected("b-1"), "a-1", true, [])).toBe("b-1 was already kept in this arena, so a-1 cannot be kept.");
	});

	const held = (worktree: string, ...files: string[]) => ({ worktree, files });

	test("Keep is off while this phone has an edit that is not saved in an attempt that goes, or in the one kept when its folder moves", () => {
		const unsaved = (named: string) => `This phone has edits in ${named} that are not saved. Save or discard them first.`;
		expect(keepBlocker(two(false), "a-1", true, [held("/w/b-1", "x.ts", "y.ts")])).toBe(unsaved("b-1 (x.ts, y.ts)"));
		expect(keepBlocker(two(false), "a-1", true, [held("/w/a-1", "x.ts"), held("/elsewhere", "x.ts")])).toBeNull();
		expect(keepBlocker(two(true), "a-1", true, [held("/w/a-1", "x.ts")])).toBe(unsaved("a-1 (x.ts)"));
		expect(keepBlocker(two(true), "a-1", true, [held("/w/a-1", "x.ts"), held("/w/b-1", "z.ts")])).toBe(unsaved("a-1 (x.ts), b-1 (z.ts)"));
		// An attempt that is gone already has nothing left to lose, and its file could not be opened to discard the edit.
		expect(keepBlocker(two(true, true), "a-1", true, [held("/w/b-1", "x.ts")])).toBeNull();
		expect(foldersGoing(two(false), "a-1")).toEqual(["/w/b-1"]);
		expect(foldersGoing(two(true), "a-1")).toEqual(["/w/a-1", "/w/b-1"]);
		expect([foldersGoing(two(true, true), "b-1"), foldersGoing(null, "a-1")]).toEqual([["/w/a-1"], []]);
	});

	test("the edits can be discarded in the sheet only when nothing else keeps Keep off", () => {
		const edits = [held("/w/b-1", "x.ts")];
		const off = (over: { connected?: boolean; inspection?: ArenaInspection }, fresh = true, kept = edits) => whyKeepOff({ connected: true, inspection: two(false), ...over }, "a-1", fresh, kept).onlyEdits;
		expect(off({})).toBe(true);
		expect([off({ connected: false }), off({}, false), off({ inspection: inspected("b-1") }), off({}, true, [])]).toEqual([false, false, false, false]);
		expect(whyKeepOff({ connected: false, inspection: two(false) }, "a-1", true, edits).blocker).toBe(KEEP_OFF);
	});

	const textOf = (inspection: ArenaInspection | null, sleeping: string[] = []) => keepText({
		repository: "/r", arena: "x", winner: "a-1", inspection, sessions: [], sleeping,
		worktrees: [{ id: "id-a", path: "/w/a-1" }, { id: "id-b", path: "/w/b-1" }],
	});

	test("the sheet says the desktop's sentences, and besides them which attempts that go have an agent asleep", () => {
		const desktop = describePick({ repository: "/r", arena: "x", winner: "a-1", inspection: two(true), sessions: [] });
		expect(textOf(two(true))).toEqual({ command: desktop.command, notes: desktop.notes, removed: ["b-1"] });
		// The winner's own agent is not lost.
		expect(textOf(two(true), ["id-a"]).notes).toEqual(desktop.notes);
		expect(textOf(two(true), ["id-a", "id-b"]).notes).toEqual([...desktop.notes, "An agent sleeps in b-1. It goes with the worktree, so it cannot be woken again."]);
		expect(textOf(two(true, true), ["id-b"]).notes.join(" ")).not.toContain("sleeps");
		expect(textOf(null, ["id-b"]).removed).toEqual([]);
		const three = two(true) as Extract<ArenaInspection, { state: "inspected" }>;
		const both = keepText({ repository: "/r", arena: "x", winner: "c-1", inspection: three, sessions: [], sleeping: ["id-a", "id-b"], worktrees: [{ id: "id-a", path: "/w/a-1" }, { id: "id-b", path: "/w/b-1" }] });
		expect(both.notes.at(-1)).toBe("Agents sleep in a-1, b-1. They go with the worktrees, so they cannot be woken again.");
	});

	test("the sheet is a new one to the finger when its command, what is removed, the attempt, or the edits in the way change, and only then", () => {
		const key = (inspection: ArenaInspection, sleeping: string[] = [], edits: ReturnType<typeof held>[] = []) => keepTextKey("a-1", textOf(inspection, sleeping), edits);
		expect(key(two(false))).not.toBe(key(two(true)));
		expect(key(two(true))).not.toBe(key(two(true, true)));
		expect(keepTextKey("b-1", textOf(two(true)), [])).not.toBe(key(two(true)));
		expect(key(two(true))).toBe(key(two(true), ["id-b"]));
		expect(key(two(true), [], [held("/w/b-1", "x.ts")])).not.toBe(key(two(true)));
		expect(key(two(true), [], [held("/w/b-1", "x.ts")])).not.toBe(key(two(true), [], [held("/w/b-1", "y.ts")]));
	});
});

describe("a press of Keep", () => {
	const inspection: ArenaInspection = {
		state: "inspected", arena: "x", base: null, winner: null, takesName: true,
		attempts: [{ label: "a-1", tool: "codex", preset: "codex", model: null, effort: null, branch: "b", path: "/w/a-1", state: "prepared", stage: "ready", removed: false, archiveRef: null, comparison: null, reason: null }],
	};
	const press = { busy: false, blocker: null, drawnAt: 1_000, now: 1_000 + RUN_GUARD_MS };

	test("runs only with none running, the guard over, and nothing blocking it", () => {
		expect(mayKeep(press)).toBe(true);
		expect(mayKeep({ ...press, busy: true })).toBe(false);
		expect(mayKeep({ ...press, now: press.now - 1 })).toBe(false);
		expect(mayKeep({ ...press, blocker: keepBlocker(inspection, "a-1", false, []) })).toBe(false);
	});

	test("asks for the pick the sheet shows, and an answer that does not come is unknown", async () => {
		const asked: PickArenaRequest[] = [];
		const answering = (answer: () => Promise<PickArenaResult>) => ({ pickArena: (request: PickArenaRequest) => (asked.push(request), answer()) }) as PhoneEngine;
		const picked: PickArenaResult = { outcome: "picked", pick: { name: "x", winner: "a-1", attempts: [], rename: null, renameReason: null } };
		const about = { repository: "/r", arena: "x", inspection };
		expect((await askKeep({ ...about, engine: answering(async () => picked) }, "a-1")).tone).toBe("done");
		expect(asked).toEqual([{ repository: "/r", arena: "x", winner: "a-1", takeName: true }]);
		const lost = await askKeep({ ...about, engine: answering(() => Promise.reject(new Error("The desktop did not answer."))) }, "a-1");
		expect(lost.tone).toBe("unknown");
		expect(lost.text).toContain("The desktop did not answer.");
	});
});

describe("how a Keep ended", () => {
	const attempts = [{ label: "a-1", outcome: "winner" as const, archiveRef: null, reason: null }, { label: "b-1", outcome: "archived" as const, archiveRef: "refs/timber/arena/x/b-1", reason: null }];

	test("a pick that worked says what the desktop's toast says and what became of each attempt", () => {
		const result: PickArenaResult = { outcome: "picked", pick: { name: "x", winner: "a-1", attempts, rename: null, renameReason: null } };
		const outcome = keepOutcomeOf(result, "a-1");
		expect(outcome.tone).toBe("done");
		expect(outcome.title).toBe(describePicked("a-1", null));
		expect(outcome.lines).toEqual(["a-1: Kept as the winner", "b-1: Removed, its work saved under refs/timber/arena/x/b-1"]);
	});

	test("a pick that failed says Timber's reason, with what it did to each attempt, and one that was refused before it ran says nothing was changed only when nothing was", () => {
		const failure = { command: "timber arena pick x --winner a-1", diagnostic: "Timber kept b-1.", output: null };
		const ran = keepOutcomeOf({ outcome: "failed", ran: true, pick: { name: "x", winner: "a-1", attempts, rename: null, renameReason: null }, failure }, "a-1");
		expect(ran).toMatchObject({ tone: "failed", title: "Keeping a-1 did not finish" });
		expect(ran.text).toContain("Timber kept b-1.");
		expect(ran.lines).toHaveLength(2);
		const refused = keepOutcomeOf({ outcome: "failed", ran: false, pick: null, failure }, "a-1");
		expect(refused.title).toBe("a-1 was not kept");
		const untouched = keepOutcomeOf({ outcome: "failed", ran: false, pick: null, failure: { ...failure, command: null, diagnostic: `The phone is gone. ${NOTHING_RUN}` } }, "a-1");
		expect(untouched.title).toBe("Nothing was changed: a-1 was not kept");
		expect(refused.lines).toEqual([]);
	});

	test("no answer says that what it did is unknown and to look at the list, and never that it failed or ran", () => {
		const outcome = keepUnknownOf("a-1", "The desktop did not answer.");
		expect(outcome.tone).toBe("unknown");
		const words = `${outcome.title} ${outcome.text}`;
		expect(words).toContain("unknown");
		expect(words).toContain("Look at the arena's list");
		expect(words).not.toMatch(/\b(failed|did not finish|was kept|ran)\b/i);
	});
});
