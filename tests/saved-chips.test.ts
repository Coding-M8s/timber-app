import { describe, expect, test } from "bun:test";
import { sleepingChipBrand } from "../src/mainview/sleeping-chip";
import { describeSleepingChip, sleepingChipName } from "../src/shared/sleeping-sessions";
import { restoreRequest, savedChipsOf, shownChipOf } from "../src/mainview/store/restore";
import { type AppState, type SavedChip, chipId, chipsOf, initialState, shownChip, shownSession, withoutSession } from "../src/mainview/store/state";
import type { TerminalSession } from "../src/shared/terminal";

const W = "w";

function session(id: string, restored?: number, worktree = W): TerminalSession {
	return {
		id, kind: "terminal", name: id, repository: "/r", worktree, path: "/r/w", shell: "/bin/sh", command: "/bin/sh",
		state: { kind: "running" }, status: null, children: [], ...(restored === undefined ? {} : { restored: { worktree, index: restored } }),
	};
}

const chips: SavedChip[] = [0, 1, 2].map(index => ({ id: `saved-${index}`, repository: "/r", worktree: W, path: "/r/w", index, saved: { kind: "terminal" as const } }));

type Parts = Pick<AppState, "terminals" | "savedChips" | "settledChips" | "shownSessions" | "unseenSessions">;
const parts = (change: Partial<Parts> = {}): Parts => ({ ...initialState, terminals: [], savedChips: chips, settledChips: [], shownSessions: {}, unseenSessions: [], ...change });
const order = (state: Parts) => chipsOf(state, W).map(chipId);

describe("the chips of a worktree", () => {
	test("sleeping chips are in saved order, then sessions that came from none in the order they started", () => {
		expect(order(parts({ terminals: [session("n1"), session("n2")] }))).toEqual(["saved-0", "saved-1", "saved-2", "n1", "n2"]);
	});

	test("a session that opened a saved one takes its place, however late it started", () => {
		const state = parts({ terminals: [session("n1"), session("s2", 2), session("s0", 0)] });
		expect(order(state)).toEqual(["s0", "saved-1", "s2", "n1"]);
	});

	test("a settled chip is gone unless a session holds its place", () => {
		expect(order(parts({ settledChips: ["saved-1"] }))).toEqual(["saved-0", "saved-2"]);
		expect(order(parts({ settledChips: ["saved-1"], terminals: [session("s1", 1)] }))).toEqual(["saved-0", "s1", "saved-2"]);
	});

	test("the chips of another worktree are not here", () => {
		expect(order(parts({ terminals: [session("other", undefined, "x")] }))).toEqual(["saved-0", "saved-1", "saved-2"]);
	});
});

describe("the shown chip", () => {
	test("the one chosen, else the first, which may sleep", () => {
		expect(chipId(shownChip(parts(), W)!)).toBe("saved-0");
		expect(chipId(shownChip(parts({ shownSessions: { [W]: "saved-2" } }), W)!)).toBe("saved-2");
		expect(chipId(shownChip(parts({ shownSessions: { [W]: "gone" } }), W)!)).toBe("saved-0");
		expect(shownChip(parts({ savedChips: [] }), W)).toBeNull();
	});

	test("a chip chosen while it slept is the session it started as", () => {
		const state = parts({ shownSessions: { [W]: "saved-1" }, terminals: [session("s1", 1)] });
		expect(chipId(shownChip(state, W)!)).toBe("s1");
		expect(shownSession(state, W)!.id).toBe("s1");
	});

	test("there is no shown session while the shown chip sleeps", () => {
		expect(shownSession(parts({ shownSessions: { [W]: "saved-1" }, terminals: [session("s0", 0)] }), W)).toBeNull();
		expect(shownSession(parts({ shownSessions: { [W]: "s0" }, terminals: [session("s0", 0)] }), W)!.id).toBe("s0");
	});
});

describe("taking a chip away", () => {
	test("closing the shown chip chooses the nearest chip after it, which may sleep and stays asleep", () => {
		const state = parts({ shownSessions: { [W]: "s0" }, terminals: [session("s0", 0)] });
		const next = withoutSession(state, "s0");
		expect(next.terminals).toEqual([]);
		expect(next.shownSessions[W]).toBe("saved-1");
		// It never sleeps again, and its place is gone.
		expect(next.settledChips).toEqual(["saved-0"]);
		expect(order({ ...state, ...next })).toEqual(["saved-1", "saved-2"]);
	});

	test("the last chip chooses the one before it", () => {
		const state = parts({ shownSessions: { [W]: "saved-2" } });
		expect(withoutSession(state, "saved-2").shownSessions[W]).toBe("saved-1");
	});

	test("closing a sleeping chip settles it, and only the chosen chip moves the choice", () => {
		const state = parts({ shownSessions: { [W]: "saved-0" } });
		const apart = withoutSession(state, "saved-1");
		expect(apart.settledChips).toEqual(["saved-1"]);
		expect(apart.shownSessions).toEqual({ [W]: "saved-0" });
	});

	test("the last chip leaves nothing chosen", () => {
		const state = parts({ savedChips: [chips[0]!], shownSessions: { [W]: "saved-0" } });
		expect(withoutSession(state, "saved-0").shownSessions).toEqual({});
	});
});

describe("starting a sleeping chip", () => {
	const job = { repository: "/r", worktreeId: W, path: "/r/w", shown: 1, sessions: [{ kind: "terminal" as const }, { kind: "agent" as const, agent: "Codex", conversation: "01a17995-a303-7160-8d6d-d7587e0d5d50", name: "review" }] };

	test("each saved session is a chip with an id of its own, and the saved shown one is found", () => {
		const made = savedChipsOf([job]);
		expect(made.map(chip => [chip.id, chip.worktree, chip.index])).toEqual([["saved-0", W, 0], ["saved-1", W, 1]]);
		expect(shownChipOf(job, made)).toBe("saved-1");
		expect(shownChipOf({ ...job, shown: 5 }, made)).toBeNull();
	});

	test("the request names where it starts, which saved session it is, and for an agent its conversation and name", () => {
		const [terminal, agent] = savedChipsOf([job]);
		expect(restoreRequest(terminal!)).toEqual({ repository: "/r", worktree: "/r/w", cols: 80, rows: 24, restore: { worktree: W, index: 0 } });
		expect(restoreRequest(agent!)).toEqual({
			repository: "/r", worktree: "/r/w", cols: 80, rows: 24, restore: { worktree: W, index: 1 }, agent: "Codex", resume: "01a17995-a303-7160-8d6d-d7587e0d5d50", name: "review",
		});
	});
});

describe("how a sleeping chip reads", () => {
	const agents = [{ name: "Claude Code", command: "claude" }, { name: "Mine", command: "wrapper", agent: "codex" as const }, { name: "Plain", command: "plain-tool" }];

	test("its name is the saved one, else its agent's, else Terminal", () => {
		expect(sleepingChipName({ kind: "terminal", name: "dev" })).toBe("dev");
		expect(sleepingChipName({ kind: "terminal" })).toBe("Terminal");
		expect(sleepingChipName({ kind: "agent", agent: "Codex" })).toBe("Codex");
		expect(sleepingChipName({ kind: "agent", agent: "Codex", name: "review" })).toBe("review");
	});

	test("its mark is its agent's, by the agent in Settings", () => {
		expect(sleepingChipBrand({ kind: "agent", agent: "Claude Code" }, agents)).toBe("claude");
		expect(sleepingChipBrand({ kind: "agent", agent: "Mine" }, agents)).toBe("codex");
		expect(sleepingChipBrand({ kind: "agent", agent: "Plain" }, agents)).toBeNull();
		expect(sleepingChipBrand({ kind: "agent", agent: "Gone" }, agents)).toBeNull();
		expect(sleepingChipBrand({ kind: "terminal" }, agents)).toBeNull();
		// A command that starts with env is the agent it runs (issue 659).
		const envRows = [{ name: "Personal", command: "env CLAUDE_CONFIG_DIR=/x claude" }, { name: "Plain", command: "env A=1 sh" }];
		expect(sleepingChipBrand({ kind: "agent", agent: "Personal" }, envRows)).toBe("claude");
		expect(sleepingChipBrand({ kind: "agent", agent: "Plain" }, envRows)).toBeNull();
	});

	test("the pane says what will start", () => {
		expect(describeSleepingChip({ kind: "agent", agent: "Claude Code", conversation: "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11" }, "/w")).toBe("Claude Code, back in its conversation");
		expect(describeSleepingChip({ kind: "agent", agent: "Claude Code" }, "/w")).toBe("Claude Code, in a new conversation");
		expect(describeSleepingChip({ kind: "multiplexer", multiplexer: "Zellij", name: "logs" }, "/w")).toBe("Zellij, attached to its session again");
		expect(sleepingChipName({ kind: "multiplexer", multiplexer: "Zellij" })).toBe("Zellij");
		expect(sleepingChipName({ kind: "multiplexer", multiplexer: "Zellij", name: "logs" })).toBe("logs");
		expect(sleepingChipBrand({ kind: "multiplexer", multiplexer: "Zellij" }, [])).toBeNull();
		expect(describeSleepingChip({ kind: "terminal", name: "dev" }, "/home/me/gits/w")).toBe("Terminal in /home/me/gits/w");
	});
});
