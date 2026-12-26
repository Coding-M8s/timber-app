import { describe, expect, test } from "bun:test";
import { type BoardGroup, WORKER_GROUP_ORDER, describeWorkerSummary, workerGroup } from "../src/shared/worker-groups";

describe("the group of a worker on the Orchestration board (issue 1090)", () => {
	test("a worker whose agent needs you is in Needs you, whatever its pull request says", () => {
		for (const pullRequest of [null, "open", "draft", "merged", "closed"] as const) {
			expect(workerGroup({ agent: "needs-you", pullRequest })).toBe("needs-you");
		}
	});

	test("a merged pull request comes before an open one and before the agent's work", () => {
		expect(workerGroup({ agent: "working", pullRequest: "merged" })).toBe("merged");
		expect(workerGroup({ agent: null, pullRequest: "merged" })).toBe("merged");
	});

	test("an open or draft pull request is Pull request open, even while the agent works", () => {
		expect(workerGroup({ agent: "working", pullRequest: "open" })).toBe("pull-request");
		expect(workerGroup({ agent: "done", pullRequest: "draft" })).toBe("pull-request");
	});

	test("a pull request closed without merging is in neither pull request group", () => {
		expect(workerGroup({ agent: "working", pullRequest: "closed" })).toBe("working");
		expect(workerGroup({ agent: null, pullRequest: "closed" })).toBe("idle");
	});

	test("an agent that works, or runs without reporting a status, is Working", () => {
		expect(workerGroup({ agent: "working", pullRequest: null })).toBe("working");
		expect(workerGroup({ agent: "unknown", pullRequest: null })).toBe("working");
	});

	test("every other worker is Idle: done, ended, asleep, or not started", () => {
		for (const agent of ["done", "idle", "error", "stopped", "crashed", null] as const) {
			expect(workerGroup({ agent, pullRequest: null })).toBe("idle");
		}
	});

	test("a worker whose agent asks a crew question is in Needs you, merged or working (issue 1235)", () => {
		expect(workerGroup({ agent: "working", pullRequest: "merged", asks: true })).toBe("needs-you");
		expect(workerGroup({ agent: null, pullRequest: null, asks: true })).toBe("needs-you");
	});

	test("the board draws Needs you first and Merged last", () => {
		expect(WORKER_GROUP_ORDER).toEqual(["needs-you", "pull-request", "working", "queued", "idle", "merged"]);
	});
});

describe("the Orchestration board's summary line", () => {
	test("counts each group in the board's order and leaves out the empty ones", () => {
		const groups: BoardGroup[] = ["merged", "queued", "working", "needs-you", "pull-request", "working"];
		expect(describeWorkerSummary(groups)).toBe("1 needs you, 1 pull request open, 2 working, 1 queued, 1 merged");
	});

	test("says several in the plural", () => {
		expect(describeWorkerSummary(["needs-you", "needs-you", "pull-request", "pull-request", "idle"])).toBe("2 need you, 2 pull requests open, 1 idle");
	});

	test("says so when there are no workers", () => {
		expect(describeWorkerSummary([])).toBe("No workers");
	});
});
