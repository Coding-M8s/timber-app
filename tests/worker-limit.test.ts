import { describe, expect, test } from "bun:test";
import { whyAgentMayNot } from "../src/shared/agent-rules";
import { fallbackNote, readRows } from "../src/shared/crew-plan";
import { readCrewSettings } from "../src/shared/crews";
import { programByName } from "../src/shared/dispatch-offer";
import { HANDOVER_LIMIT, handoverText, workerHandover } from "../src/shared/handover";
import { fallbackProblem, readSwitches, readWorkerLimitRequest, stoppedBy, takenOverBy, usedUp, whyNoWait } from "../src/shared/worker-limit";
import { editedRow } from "../src/mainview/crew-plan-format";
import { PLAN_NOW, planRead } from "./support/dispatch-scene";

const session = (state: Parameters<typeof stoppedBy>[0]["session"]["state"], change: Partial<Parameters<typeof stoppedBy>[0]["session"]> = {}) =>
	({ id: "s", agent: "codex" as const, name: "Codex", conversation: null, block: null, state, worked: true, asks: false, ...change });

describe("what counts as stopped", () => {
	test.each([
		["error", null, false, { asks: false, byItself: true }],
		["error", null, true, { asks: false, byItself: true }],
		["error", "open", false, { asks: false, byItself: false }],
		["idle", null, false, { asks: false, byItself: false }],
		["done", null, false, { asks: false, byItself: false }],
		["idle", null, true, null],
		["done", "open", true, null],
		["error", "merged", false, null],
		["error", "closed", false, null],
		["working", null, false, null],
		[null, null, false, null],
	] as const)("state %s, pull request %s, report %s", (state, pull, reported, stopped) => {
		expect(stoppedBy({ session: session(state), pull, reported })).toEqual(stopped);
	});

	test("one that shows a question offers a switch on a press only, report or not", () => {
		expect(stoppedBy({ session: session("blocked", { asks: true }), pull: null, reported: true })).toEqual({ asks: true, byItself: false });
	});

	test("an agent that never worked, or is starting, did not stop", () => {
		expect(stoppedBy({ session: session("error", { worked: false }), pull: null, reported: false })).toBeNull();
		expect(stoppedBy({ session: session("error", { block: "starting" }), pull: null, reported: false })).toBeNull();
	});

	test("only a window at its end uses an account up", () => {
		expect(usedUp(planRead("codex", 99), null, false, PLAN_NOW)).toBeNull();
		expect(usedUp(planRead("codex", 100), null, false, PLAN_NOW)).not.toBeNull();
		expect(usedUp(null, null, false, PLAN_NOW)).toBeNull();
	});

	test("waiting needs a reset time", () => {
		expect(whyNoWait(null)).not.toBeNull();
		expect(whyNoWait(new Date(PLAN_NOW).toISOString())).toBeNull();
	});
});

describe("who may take over", () => {
	const ask = (agent: "codex" | "claude" | null, account: string | null, used: { provider: string | null; account: string | null }[], signIns: Record<string, string> = {}) =>
		whyAgentMayNot({ agent, name: "Next", act: "start", by: "person", inApprovedPlan: false, takesOver: { used, account } }, { agentSignInKinds: signIns, agentFollowUpsOff: [] });

	test("an agent of another provider may", () => {
		expect(ask("claude", "a", [{ provider: "openai", account: "b" }])).toBeNull();
	});

	test("a second account of a provider used already may not, even on a press", () => {
		expect(ask("codex", "b", [{ provider: "openai", account: "a" }])).toBe("Next would use a second account of a provider this worker used already.");
		expect(ask("codex", null, [{ provider: "openai", account: null }])).not.toBeNull();
		expect(ask("codex", "a", [{ provider: "openai", account: "a" }])).toBeNull();
	});

	test("the whole chain counts, not the last step", () => {
		const chain = [{ provider: "openai", account: "a" }, { provider: "anthropic", account: "b" }, { provider: "google", account: "c" }];
		expect(ask("codex", "other", chain)).not.toBeNull();
		expect(ask("claude", "other", chain)).not.toBeNull();
	});

	test("with a provider that cannot be told, nothing takes over", () => {
		expect(ask(null, "a", [{ provider: "openai", account: "a" }])).not.toBeNull();
		expect(ask("claude", "a", [{ provider: null, account: null }])).not.toBeNull();
	});
});

describe("a fallback in a plan and a crew", () => {
	const rules = { agents: [{ name: "Codex", command: "codex" }, { name: "Claude Code", command: "claude" }, { name: "Codex Two", command: "env A=1 codex" }], programOf: programByName, kinds: {} };
	const row = { id: 1, title: "Parser", brief: "Write it.", issue: { kind: "use", tracker: "github", key: "12" }, agent: "Codex" };

	test("a row keeps its fallback, and one that cannot be read refuses the row", () => {
		expect(readRows([{ ...row, fallback: { agent: "Claude Code", model: "opus" } }])).toMatchObject({ ok: true, value: [{ fallback: { agent: "Claude Code", model: "opus" } }] });
		expect(readRows([{ ...row, fallback: "Claude Code" }]).ok).toBe(false);
	});

	test("an edit of a row, on the desktop or a phone, keeps its fallback until it is changed", () => {
		const read = readRows([{ ...row, fallback: { agent: "Claude Code" } }]);
		const [kept] = read.ok ? read.value : [];
		expect(editedRow(kept!, { title: "New" }).fallback).toEqual({ agent: "Claude Code" });
		expect(editedRow(kept!, { fallback: undefined }).fallback).toBeUndefined();
	});

	test("a fallback of the same provider, or one not saved, is a problem", () => {
		expect(fallbackProblem("Codex", { agent: "Claude Code" }, rules)).toBeNull();
		expect(fallbackProblem("Codex", { agent: "Codex Two" }, rules)).toContain("same provider");
		expect(fallbackProblem("Codex", { agent: "Gone" }, rules)).toContain("no agent named Gone");
	});

	test("the plan says what would run, and whether Timber starts it by itself", () => {
		expect(fallbackNote("Codex", { agent: "Claude Code" }, rules)).toContain("claude");
		expect(fallbackNote("Codex", { agent: "Gone" }, rules)).toBe("");
	});

	test("a crew role keeps its fallback", () => {
		const settings = readCrewSettings({ list: [{ name: "Duo", implementer: { agent: "Codex", fallback: { agent: "Claude Code", effort: "high" } } }], default: "Duo", repositories: {} });
		expect(settings?.list[0]?.implementer).toEqual({ agent: "Codex", fallback: { agent: "Claude Code", effort: "high" } });
	});
});

describe("what is saved and asked", () => {
	const record = { worktree: "/w", history: [{ agent: "Codex", provider: "openai", account: "a" }, { agent: "Claude Code", provider: "anthropic", account: null }] };

	test("who worked on it is read back, and the last has the worker", () => {
		expect(readSwitches([record, { worktree: 1 }, "x"])).toEqual([record]);
		expect(takenOverBy([record], "/w")).toBe("Claude Code");
		expect(takenOverBy([{ ...record, history: record.history.slice(0, 1) }], "/w")).toBeNull();
		expect(takenOverBy(undefined, "/w")).toBeNull();
	});

	test("a request with no known change is not one", () => {
		expect(readWorkerLimitRequest({ repository: "/r", worktree: "/w", change: { kind: "switch", agent: "Codex" } })).not.toBeNull();
		for (const change of [{ kind: "switch" }, { kind: "stop" }, null]) expect(readWorkerLimitRequest({ repository: "/r", worktree: "/w", change })).toBeNull();
	});
});

describe("a handover", () => {
	const work = { from: "Codex", brief: "Write it.", report: null, commits: [], committed: [], uncommitted: [], questions: ["Which port?"] };

	test("says who stopped, the task, the report or that there is none, and the open questions", () => {
		const text = workerHandover(work);
		for (const part of ["from Codex", "Write it.", "It left no report.", "Which port?"]) expect(text).toContain(part);
	});

	test("carries nothing a terminal would act on, and is cut at its limit", () => {
		expect(handoverText("a\u001b[201~b\r\nc")).not.toContain("\u001b");
		const long = workerHandover({ ...work, brief: "x".repeat(50_000), report: "y".repeat(50_000), commits: Array.from({ length: 5000 }, () => "z".repeat(80)) });
		expect(long.length).toBeLessThanOrEqual(HANDOVER_LIMIT + 100);
	});
});
