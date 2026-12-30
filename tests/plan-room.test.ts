import { describe, expect, test } from "bun:test";
import type { AgentSetting } from "../src/shared/agent";
import type { UsageWindow } from "../src/shared/agent-usage";
import type { PlanReading } from "../src/shared/plan-hold";
import { type PlanRoom, planRoom } from "../src/shared/plan-room";

/** What each purpose keeps and reads (issue 1574). How windows are judged is tests/plan-hold.test.ts's. */

const NOW = Date.UTC(2026, 11, 29, 12);
const RESET = new Date(NOW + 2 * 3_600_000).toISOString();

const window = (percentUsed: number, model: string | null = null): UsageWindow => ({ label: "5-hour", percentUsed, resetsAt: RESET, model });
const plan = (windows: UsageWindow[], change: Partial<PlanReading> = {}): PlanReading =>
	({ account: "a", name: "First saved", agent: "claude", reading: { state: "read", windows }, readAt: NOW, stale: false, ...change });
const used = (percent: number) => plan([window(percent)]);
/** All of Fable's own window used, and 5% of the main one. */
const fableFull = plan([window(5), window(100, "Fable")]);
const codexSpark = plan([window(100), window(50, "GPT-5.3-Codex-Spark")], { agent: "codex" });

const ok: PlanRoom = { state: "ok" };
const unknown: PlanRoom = { state: "unknown" };
const failed: PlanRoom = { state: "unknown", failed: true };
const low = (percentLeft: number, { reserved = false, model = null as string | null, agent = "claude" as PlanReading["agent"] } = {}): PlanRoom =>
	({ state: "low", limit: { label: "5-hour", model, percentLeft, resetsAt: RESET, reserved }, agent, name: "First saved" });

interface Case {
	purpose: "start" | "take over" | "used up";
	floor?: number;
	reserve?: number;
	/** Whether an orchestrator is on the plan's account. */
	orchestrated?: boolean;
	/** The model picked. */
	model?: string;
	command?: string;
	read?: PlanReading | null | "fails";
	room: PlanRoom;
	/** False where nothing is read. */
	reads?: false;
}

const CASES: [string, Case][] = [
	["start keeps the floor", { purpose: "start", read: used(91), room: low(9) }],
	["start keeps no reserve on another account", { purpose: "start", read: used(85), room: ok }],
	["start keeps the reserve on an orchestrator's account", { purpose: "start", orchestrated: true, read: used(85), room: low(15, { reserved: true }) }],
	["start with both at 0 reads nothing", { purpose: "start", floor: 0, reserve: 0, orchestrated: true, read: used(100), room: ok, reads: false }],
	["start with no floor reads for the reserve", { purpose: "start", floor: 0, read: used(100), room: ok }],
	["start with no floor keeps the reserve", { purpose: "start", floor: 0, orchestrated: true, read: used(95), room: low(5, { reserved: true }) }],
	["take over keeps the floor", { purpose: "take over", read: used(91), room: low(9) }],
	["take over keeps the reserve", { purpose: "take over", orchestrated: true, read: used(85), room: low(15, { reserved: true }) }],
	["take over with both at 0 still has no room on an account at its end", { purpose: "take over", floor: 0, reserve: 0, read: used(100), room: low(0) }],
	["take over with both at 0 has room below the end", { purpose: "take over", floor: 0, reserve: 0, read: used(99), room: ok }],
	["used up keeps nothing", { purpose: "used up", orchestrated: true, read: used(99), room: ok }],
	["used up at the end", { purpose: "used up", floor: 0, reserve: 0, read: used(100), room: low(0) }],
	["the command's own model is judged", { purpose: "used up", command: "claude --model fable", read: fableFull, room: low(0, { model: "Fable" }) }],
	["a command with no model is held to the main windows", { purpose: "used up", read: fableFull, room: ok }],
	["the model picked is judged over the command's", { purpose: "start", command: "claude --model fable", model: "opus", read: fableFull, room: ok }],
	["the model picked is judged", { purpose: "take over", model: "fable", read: fableFull, room: low(0, { model: "Fable" }) }],
	["a model with its own windows is not held to the main ones", { purpose: "used up", command: "codex", model: "gpt-5.3-codex-spark", read: codexSpark, room: ok }],
	["without one it is", { purpose: "used up", command: "codex", read: codexSpark, room: low(0, { agent: "codex" }) }],
	["no reading", { purpose: "start", read: null, room: unknown }],
	["a read that fails", { purpose: "start", read: "fails", room: failed }],
	["a take over's read that fails", { purpose: "take over", read: "fails", room: failed }],
	["a used up read that fails", { purpose: "used up", read: "fails", room: failed }],
	["numbers over an hour old", { purpose: "used up", read: plan([window(100)], { readAt: NOW - 3_600_001 }), room: unknown }],
];

describe("plan room", () => {
	test.each(CASES)("%s", async (_name, { purpose, floor = 10, reserve = 10, orchestrated = false, model, command = "claude", read = null, room, reads }) => {
		const row: AgentSetting = { name: "Worker", command };
		const orchestrator: AgentSetting = { name: "Lead", command: "claude" };
		const asked: AgentSetting[] = [];
		const parts = {
			async planFor(of: AgentSetting) {
				asked.push(of);
				if (read === "fails") throw new Error("The client could not start.");
				return read;
			},
			accountFor: () => read === null || read === "fails" ? null : read.account,
			orchestrators: () => orchestrated ? ["Lead"] : [],
			clock: { now: () => NOW },
		};
		const settings = { agents: [row, orchestrator], planHoldPercent: floor, orchestratorReservePercent: reserve };
		const answer = purpose === "used up" ? await planRoom(parts, { purpose, row, model }) : await planRoom(parts, { purpose, row, model, settings });
		expect(answer).toEqual(room);
		expect(asked).toEqual(reads === false ? [] : [row]);
	});

	test("the command given is judged over the row's", async () => {
		const answer = await planRoom(
			{ planFor: async () => fableFull, clock: { now: () => NOW } },
			{ purpose: "used up", row: { name: "Worker", command: "claude" }, command: { executable: "claude", arguments: ["--model", "fable"], chosen: undefined } },
		);
		expect(answer).toEqual(low(0, { model: "Fable" }));
	});
});
