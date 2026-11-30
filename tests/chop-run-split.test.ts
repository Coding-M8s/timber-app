import { describe, expect, test } from "bun:test";
import type { MissingPick } from "../src/shared/agent-lookup";
import type { RunChopResult } from "../src/shared/chops";
import type { TerminalSession } from "../src/shared/terminal";
import { chopRunProblem, copiedFor, promptPlace } from "../src/mainview/store/chop-run";

function agent(id: string): TerminalSession {
	return { id, worktree: "w", kind: "agent", state: { kind: "running" } } as unknown as TerminalSession;
}

describe("promptPlace", () => {
	test("a new agent when none runs, the one running agent, or null to ask", () => {
		expect(promptPlace([], "w")).toEqual({ session: null });
		expect(promptPlace([agent("a")], "w")).toEqual({ session: "a" });
		expect(promptPlace([agent("a"), agent("b")], "w")).toBeNull();
	});
});

describe("copiedFor", () => {
	test("copies when no agent was found, or the repository's pick is missing", () => {
		expect(copiedFor("none-found")).toBe("none-found");
		const missing = { name: "claude" } as unknown as MissingPick;
		expect(copiedFor(missing)).toBe(missing);
	});

	test("leaves it to the main process otherwise", () => {
		expect(copiedFor(null)).toBeNull();
		expect(copiedFor("not-known")).toBeNull();
		expect(copiedFor("none-saved")).toBeNull();
	});
});

describe("chopRunProblem", () => {
	test("keeps the command of a run that was not found or failed", () => {
		expect(chopRunProblem({ outcome: "failed", message: "no", command: "make" } as Parameters<typeof chopRunProblem>[0])).toEqual({ message: "no", command: "make" });
		expect(chopRunProblem({ outcome: "not-found", message: "no", command: "x" } as Parameters<typeof chopRunProblem>[0])).toEqual({ message: "no", command: "x" });
	});

	test("has no command otherwise", () => {
		expect(chopRunProblem({ outcome: "failed", message: "no" } as Parameters<typeof chopRunProblem>[0])).toEqual({ message: "no", command: null });
		expect(chopRunProblem({ outcome: "no-chop", message: "none" } as Exclude<RunChopResult, { outcome: "opened" | "sent" | "needs-approval" }>)).toEqual({ message: "none", command: null });
	});
});
