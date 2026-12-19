import { describe, expect, test } from "bun:test";
import { createEventHub } from "../src/bun/event-hub";
import { afterAnswer, createPullRequestChanges } from "../src/bun/pull-request-changes";
import type { SyncActionRequest, SyncActionResult } from "../src/shared/sync-actions";
import type { CreatePullRequestResult } from "../src/shared/timber-pr";

function setup() {
	const phones: string[] = [];
	const window: string[] = [];
	const events = createEventHub({
		window: (name, wire) => {
			if (name === "pullRequestsChanged") window.push((wire as { repository: string }).repository);
		},
		phones: (name, data) => {
			if (name === "pullRequestsChanged") phones.push((data as { repository: string }).repository);
		},
	});
	const changes = createPullRequestChanges(events);
	return { changes, phones, window };
}
const request = { repository: "/r" };
const created: CreatePullRequestResult = { outcome: "created", number: 3, url: "https://example.invalid/3", base: "main", published: true, reviewers: [] };
const push = (action: "push" | "pull"): SyncActionRequest => ({ action, repository: "/r", worktree: "/w", target: { kind: "no-upstream" } });
const done = (action: "push" | "pull"): SyncActionResult => ({ outcome: "done", action, moved: true, fetchFailure: null });
const failure = { command: null, diagnostic: "no", output: null };

describe("pull requests changed (issue 867)", () => {
	test("a pull request the window made is told to the phones only", () => {
		const { changes, phones, window } = setup();
		changes.created(request, created, false);
		expect(phones).toEqual(["/r"]);
		expect(window).toEqual([]);
	});

	test("one a phone made is told to the phones and the window", () => {
		const { changes, phones, window } = setup();
		changes.created(request, created, true);
		changes.created(request, { ...created, outcome: "exists" }, true);
		expect(phones).toEqual(["/r", "/r"]);
		expect(window).toEqual(["/r", "/r"]);
	});

	test("a pull request that was refused or failed changes nothing", () => {
		const { changes, phones, window } = setup();
		changes.created(request, { outcome: "refused", failure }, true);
		changes.created(request, { outcome: "failed", ran: true, published: false, failure }, true);
		expect(phones).toEqual([]);
		expect(window).toEqual([]);
	});

	test("a Push that worked is told, by the side that did it, and a Pull or a failed Push is not", () => {
		const { changes, phones, window } = setup();
		changes.synced(push("push"), done("push"), false);
		expect([phones.length, window.length]).toEqual([1, 0]);
		changes.synced(push("push"), done("push"), true);
		expect([phones.length, window.length]).toEqual([2, 1]);
		changes.synced(push("pull"), done("pull"), true);
		changes.synced(push("push"), { outcome: "failed", action: "push", ran: true, failure }, true);
		changes.synced(push("push"), { outcome: "refused", action: "push", reason: "diverged", fetchFailure: null, failure }, true);
		expect([phones.length, window.length]).toEqual([2, 1]);
	});

	test("afterAnswer answers what the call answered, even when telling fails", async () => {
		const seen: unknown[] = [];
		const wrapped = afterAnswer(async (value: number) => value * 2, (value, result) => {
			seen.push([value, result]);
			throw new Error("telling failed");
		});
		expect(await wrapped(4)).toBe(8);
		expect(seen).toEqual([[4, 8]]);
	});
});
