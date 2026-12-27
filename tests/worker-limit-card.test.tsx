import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkerLimitView } from "../src/mainview/components/card-addons/WorkerLimit";
import type { WorkerLimit } from "../src/shared/worker-limit";

const now = Date.UTC(2026, 11, 26, 12);
const offers = [{ agent: "Claude Code", command: "claude --model opus" }];
const card = (limit: Omit<WorkerLimit, "worktree" | "worked"> & { worked?: string[] }, reported = false) =>
	renderToStaticMarkup(<WorkerLimitView limit={{ worktree: "/w", worked: [], ...limit }} reported={reported} busy={false} failure={null} now={now} onChange={() => {}} onCopy={() => {}} />);

describe("the plan limit on a worker's card", () => {
	test("says why it stopped, shows what would start before the press, and offers waiting with its words", () => {
		const html = card({ stopped: { agent: "Codex", why: "Codex's 5-hour limit is used up.", resetsAt: new Date(now + 3_600_000).toISOString(), offers, wait: { session: "s", message: "Go on." } } });
		for (const part of ["is used up", "Resets ", "claude --model opus", "Continue with Claude Code", "Go on.", "Wait for the reset", "It left no report."]) expect(html).toContain(part);
	});

	test("says why nothing is offered, why it did not switch by itself, and why it cannot wait", () => {
		const html = card({ stopped: { agent: "Codex", why: "Used up.", resetsAt: null, offers: [], noOffer: "No other saved agent can take over now.", asksFirst: "The orchestrator is paused.", noWait: "No reset time." } }, true);
		for (const part of ["No other saved agent", "did not switch by itself. The orchestrator is paused.", "No reset time."]) expect(html).toContain(part);
		expect(html).not.toContain("Wait for the reset");
		expect(html).not.toContain("It left no report.");
	});

	test("says who worked on it, and a switch that did not finish with a way out", () => {
		expect(card({ worked: ["Codex", "Claude Code"] })).toContain("Worked on by Codex, then Claude Code.");
		expect(card({ worked: ["Codex", "Claude Code"], handover: "The task." })).toContain("Copy handover");
		const html = card({ unfinished: { to: "Claude Code", why: "It did not start.", offers } });
		for (const part of ["Claude Code did not take over. It did not start.", "Continue with Claude Code", "Dismiss"]) expect(html).toContain(part);
	});
});
