import { describe, expect, test } from "bun:test";
import {
	arenaBaseRef, arenaLaunchOf, arenaNameOf, comparisonOf, failedAtSetup, inspectedAttempt, newArenaRefusal, newArenaReport, newAttempt, newAttempts, pickOutcomes, sampleArenaTools,
	createMockArenas,
} from "../src/mainview/engine/mock-arenas";
import type { Arena, ArenaAttempt, ArenaGroup, ArenaList } from "../src/shared/arenas";
import type { Repository, TimberStatus } from "../src/shared/model";

const REPO = "/work/timber";
const tool = (name: string, runs = 1, effort: string | null = null, model: string | null = null): ArenaGroup => ({ kind: "tool", tool: name, model, effort, runs });
const attempt = (label: string, extra: Partial<ArenaAttempt> = {}): ArenaAttempt => ({
	label, tool: "codex", preset: "codex", model: null, effort: null, branch: `arena/a/${label}`, path: `${REPO}-worktrees/arena-a-${label}`,
	state: "prepared", stage: "ready", git: "ok", archive: null, ...extra,
});
const readArena = (attempts: ArenaAttempt[]): Extract<Arena, { outcome: "read" }> => ({
	name: "a", outcome: "read", base: { ref: "refs/heads/main", commit: "1" }, createdAt: null, ticket: null, active: false, winner: null, attempts,
});
const empty: ArenaList = { state: "listed", arenas: [] };

describe("the mock arenas' counts", () => {
	test("the first attempt did the most, and odd ones have uncommitted work", () => {
		expect(comparisonOf(0)).toMatchObject({ commits: 2, uncommitted: { files: 0, insertions: 0 }, untracked: 0 });
		expect(comparisonOf(1)).toMatchObject({ commits: 1, uncommitted: { files: 1, insertions: 4 }, untracked: 2 });
		expect(comparisonOf(2)).toMatchObject({ commits: 0, untracked: 0 });
	});

});

describe("the mock arenas' inspect", () => {
	test("an inspected attempt has counts, or a reason once its worktree is removed", () => {
		expect(inspectedAttempt(attempt("codex-1"), 0)).toMatchObject({ removed: false, comparison: comparisonOf(0), reason: null, archiveRef: null });
		const gone = inspectedAttempt(attempt("codex-2", { git: "missing", archive: { ref: "refs/x", commit: "1", present: true } }), 1);
		expect(gone).toMatchObject({ removed: true, comparison: null, reason: "The attempt's worktree was removed.", archiveRef: "refs/x" });
	});

});

describe("the mock arenas' create", () => {
	test("a ticket key becomes a lowercase name, and anything else stays", () => {
		expect(arenaNameOf("TIM-12")).toBe("tim-12");
		expect(arenaNameOf("speed")).toBe("speed");
	});

	test("a create is refused for a bad name, an unknown tool, an effort the tool takes none of, and a name taken", () => {
		expect(newArenaRefusal(empty, "Bad Name", "Bad Name", [tool("codex")], sampleArenaTools)).toContain("Invalid arena name: Bad Name.");
		expect(newArenaRefusal(empty, "a", "a", [tool("nope")], sampleArenaTools)).toStartWith("No matching agent tool. Choices: codex, claude");
		expect(newArenaRefusal(empty, "a", "a", [tool("gemini", 1, "high")], sampleArenaTools)).toEndWith("effort is not supported in arena; use its native default.");
		expect(newArenaRefusal(empty, "a", "a", [tool("pi", 1, "high")], sampleArenaTools)).toBe("Pi effort is not supported in arena; use its native default.");
		expect(newArenaRefusal({ state: "listed", arenas: [readArena([])] }, "a", "a", [tool("codex")], sampleArenaTools)).toBe("Arena already exists; inspect its retained state or choose another name.");
		expect(newArenaRefusal(empty, "a", "a", [tool("codex", 1, "high"), tool("manual")], sampleArenaTools)).toBeNull();
	});

	test("a create is refused, in Timber's words, for an Amp model not written provider/name; Pi's and others' take any", () => {
		expect(newArenaRefusal(empty, "a", "a", [tool("amp", 1, null, "gpt-6")], sampleArenaTools)).toBe("Amp models are written provider/name, such as openai/gpt-6-astra.");
		expect(newArenaRefusal(empty, "a", "a", [tool("amp", 1, null, "openai/gpt-6-astra"), tool("pi", 1, null, "deepseek-v4-pro"), tool("qwen", 1, null, "qwen3-coder")], sampleArenaTools)).toBeNull();
		expect(newArenaRefusal(empty, "a", "a", [tool("amp")], sampleArenaTools)).toBeNull();
	});

	test("a Timber that lists Antigravity CLI takes it with a model and an effort; one that does not refuses it", () => {
		expect(newArenaRefusal(empty, "a", "a", [tool("antigravity", 2, "high", "gemini-pro-orchestrator")], sampleArenaTools)).toBeNull();
		expect(newAttempt(tool("antigravity", 1, "high", "gemini-pro-orchestrator"), "antigravity-1", "a", REPO, undefined)).toMatchObject({ tool: "antigravity", model: "gemini-pro-orchestrator", effort: "high" });
		expect(newArenaRefusal(empty, "a", "a", [tool("antigravity")], { state: "older" })).toBe("No matching agent tool. Choices: codex, claude, cursor, manual.");
		const earlier = { state: "listed" as const, tools: sampleArenaTools.state === "listed" ? sampleArenaTools.tools.filter(entry => entry.tool !== "antigravity") : [] };
		expect(newArenaRefusal(empty, "a", "a", [tool("antigravity")], earlier)).toStartWith("No matching agent tool.");
	});

	test("an older Timber runs only codex, claude, and cursor", () => {
		expect(newArenaRefusal(empty, "a", "a", [tool("gemini")], { state: "older" })).toBe("No matching agent tool. Choices: codex, claude, cursor, manual.");
		expect(newArenaRefusal({ state: "unsupported" }, "a", "a", [tool("codex")], { state: "older" })).toBeNull();
	});

	test("an attempt takes its group's tool, model, and effort, or a preset's saved tool", () => {
		expect(newAttempt(tool("codex", 1, "high", "o3"), "codex-1", "a", REPO, undefined)).toEqual(attempt("codex-1", { model: "o3", effort: "high" }));
		const saved = [{ name: "fast", tool: "claude" }] as never;
		expect(newAttempt({ kind: "preset", preset: "fast", runs: 1 }, "fast-1", "a", REPO, saved)).toMatchObject({ tool: "claude", preset: "fast", model: null, effort: null });
		expect(newAttempt({ kind: "preset", preset: "slow", runs: 1 }, "slow-1", "a", REPO, saved)).toMatchObject({ tool: "wrapper" });
		expect(newAttempt({ kind: "preset", preset: "slow", runs: 1 }, "slow-1", "a", REPO, undefined)).toMatchObject({ tool: "wrapper" });
	});

	test("attempts are numbered from 1 for each tool or preset", () => {
		const labels = newAttempts([tool("codex", 2), tool("claude"), tool("codex")], "a", REPO, undefined).map(made => made.label);
		expect(labels).toEqual(["codex-1", "codex-2", "claude-1", "codex-3"]);
	});

	test("a setup that fails leaves only the first attempt, failed", () => {
		expect(failedAtSetup([attempt("codex-1"), attempt("codex-2")])).toEqual([attempt("codex-1", { state: "setup-failed", stage: "failed" })]);
	});

	test("the base is the branch asked for, or main", () => {
		expect(arenaBaseRef(null).ref).toBe("refs/heads/main");
		expect(arenaBaseRef(" dev ").ref).toBe("refs/heads/dev");
	});

	test("the report names the failed setup only when it failed", () => {
		const base = arenaBaseRef(null);
		expect(newArenaReport("a", base, [attempt("codex-1")], false)).toMatchObject({ failure: null, attempts: [{ label: "codex-1", created: true, failedStage: null }] });
		expect(newArenaReport("a", base, [attempt("codex-1")], true)).toMatchObject({ failure: { stage: "setup", attempt: "codex-1" }, attempts: [{ failedStage: "setup" }] });
	});

});

describe("the mock arenas' pick and launch", () => {
	test("pick wins one, keeps what is gone, keeps the one Timber keeps, and archives work", () => {
		const attempts = [attempt("codex-1"), attempt("codex-2"), attempt("codex-3", { git: "missing", archive: { ref: "refs/old", commit: "1", present: true } }), attempt("codex-4")];
		const outcomes = pickOutcomes(readArena(attempts), "codex-2", attempts[3], "a");
		expect(outcomes.map(outcome => [outcome.outcome, outcome.archiveRef])).toEqual([
			["archived", "refs/timber/arena/a/codex-1"], ["winner", null], ["already-removed", "refs/old"], ["kept", null],
		]);
		expect(pickOutcomes(readArena([attempt("codex-1"), attempt("codex-2"), attempt("codex-3")]), "codex-2", undefined, "a").map(outcome => outcome.outcome)).toEqual(["archived", "winner", "removed"]);
	});

	test("a launch is refused for an unknown attempt, has no agent for a manual one, and runs the tool's program", () => {
		const list: ArenaList = { state: "listed", arenas: [readArena([attempt("codex-1", { model: "o3" }), attempt("manual-1", { tool: "manual" }), attempt("x-1", { tool: "x" })])] };
		expect(arenaLaunchOf(undefined, REPO, "/w", "a", "codex-1")).toMatchObject({ outcome: "failed" });
		expect(arenaLaunchOf(list, REPO, "/w", "a", "nope-1")).toMatchObject({ outcome: "failed" });
		expect(arenaLaunchOf(list, REPO, "/w", "a", "manual-1")).toEqual({ outcome: "no-agent" });
		expect(arenaLaunchOf(list, REPO, "/w", "a", "codex-1")).toMatchObject({ outcome: "ready", argv: ["codex", "--model", "o3", `${REPO}/.git/timber/arenas/a/task.txt`] });
		expect(arenaLaunchOf(list, REPO, "/w", "a", "x-1")).toMatchObject({ outcome: "ready", argv: ["x", `${REPO}/.git/timber/arenas/a/task.txt`] });
	});
});

describe("inspecting a mock arena", () => {
	const arenas = (ready = true) => createMockArenas({
		listed: path => path === "/nowhere" ? undefined : ({ path, worktrees: [] }) as unknown as Repository,
		timber: () => ({ state: ready ? "ready" : "missing" }) as TimberStatus,
		addWorktree: () => {},
		removeWorktree: () => {},
		endSessionsIn: async () => [],
		runningIn: async () => [],
		hasBranch: () => false,
		delay: () => 0,
	});

	test("an arena with two attempts is compared, its attempts in order", async () => {
		const mock = arenas();
		const made = await mock.newArena({ repository: REPO, name: "a", task: "Fix it", base: null, groups: [tool("codex", 2)] });
		expect(made.outcome).toBe("created");
		const inspected = await mock.inspectArena({ repository: REPO, arena: "a" });
		expect(inspected).toMatchObject({ state: "inspected", arena: "a", winner: null });
		expect(inspected.state === "inspected" ? inspected.attempts.map(one => one.label) : []).toEqual(["codex-1", "codex-2"]);
	});

	test("a repository not listed, a Timber not ready, an older Timber, and an unknown arena", async () => {
		expect(await arenas().inspectArena({ repository: "/nowhere", arena: "a" })).toEqual({ state: "failed", message: "/nowhere is not a repository in the app's list." });
		expect(await arenas(false).inspectArena({ repository: REPO, arena: "a" })).toEqual({ state: "failed", message: "Timber is not ready." });
		expect(await arenas().inspectArena({ repository: "/work/billing", arena: "a" })).toEqual({ state: "unsupported" });
		expect(await arenas().inspectArena({ repository: REPO, arena: "zz" })).toEqual({
			state: "failed", message: "timber arena pick zz --inspect --json could not compare the attempts: Arena zz was not found.",
		});
	});
});
