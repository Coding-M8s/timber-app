import { describe, expect, test } from "bun:test";
import { type ListedChop, type RunChopRequest, chopSessionProblem, chopToRun } from "../src/shared/chops";

describe("chopSessionProblem", () => {
	const prompt = { kind: "prompt" as const, name: "Review" };
	const command = { kind: "command" as const, name: "Build" };

	test("fits when no session is named", () => {
		expect(chopSessionProblem({}, prompt)).toBeNull();
		expect(chopSessionProblem({}, command)).toBeNull();
	});

	test("fits a prompt chop with a session named as text", () => {
		expect(chopSessionProblem({ session: "s1" }, prompt)).toBeNull();
	});

	test("refuses a session that is not text for a prompt chop", () => {
		expect(chopSessionProblem({ session: 3 as unknown as string }, prompt)).toBe("The request names no session. Nothing was sent.");
	});

	test("refuses any session for a command chop", () => {
		expect(chopSessionProblem({ session: "s1" }, command)).toBe("Build is a command, which runs in a new session only. Nothing was started.");
	});
});

describe("chopToRun", () => {
	const chops = [
		{ kind: "command", name: "Build", text: "make" },
		{ kind: "prompt", name: "Review", text: "Review this." },
	] as unknown as ListedChop[];
	const request = (more: Partial<RunChopRequest>): RunChopRequest => ({ repository: "/repo", worktree: "/repo", chop: "build", cols: 80, rows: 24, ...more });

	test("finds the chop by name, ignoring case, with its own text", () => {
		expect(chopToRun(chops, request({}))).toEqual({ ok: true, chop: chops[0]!, text: "make" });
	});

	test("edited text replaces the chop's", () => {
		expect(chopToRun(chops, request({ text: "make test" }))).toEqual({ ok: true, chop: chops[0]!, text: "make test" });
	});

	test("refuses a chop not listed, a session that does not fit, and edited text it does not take, in that order", () => {
		expect(chopToRun(chops, request({ chop: "Lint", session: "s1" }))).toEqual({ ok: false, answer: { outcome: "no-chop", message: "No chop called \"Lint\" is in /repo now. Nothing was started." } });
		expect(chopToRun(chops, request({ session: "s1", text: " " }))).toEqual({ ok: false, answer: { outcome: "no-chop", message: "Build is a command, which runs in a new session only. Nothing was started." } });
		expect(chopToRun(chops, request({ chop: "Review", text: " " }))).toEqual({ ok: false, answer: { outcome: "no-chop", message: "The edited prompt is empty. Nothing was started." } });
	});
});
