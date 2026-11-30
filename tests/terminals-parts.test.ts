import { describe, expect, test } from "bun:test";
import type { OpenTerminalRequest } from "../src/shared/terminal";
import { reviewChopOf, workflowRequestReadable } from "../src/shared/open-request";
import {
	batchRefusal, checkOpenRequest, chopRequestProblem, conversationPick, deliveredTextOf, lookupRefusal, nextPromptWait, notStartedWords,
	savedPartsOf, sessionBaseOf, setupRequestReadable,
} from "../src/bun/terminals-parts";

const request = (more: Partial<OpenTerminalRequest> = {}): OpenTerminalRequest => ({ repository: "/repo", worktree: "/repo", cols: 80, rows: 24, ...more });
const id = "0b6a9f43-6d5f-4b0e-9b1c-2f9a6c1d3e4f";

describe("deliveredTextOf", () => {
	test("a review, a rebase prompt, and a plain prompt", () => {
		expect(deliveredTextOf({ kind: "prompt", text: "x", review: true })).toBe("review");
		expect(deliveredTextOf({ kind: "prompt", text: "x", rebase: true })).toBe("rebase");
		expect(deliveredTextOf({ kind: "prompt", text: "x" })).toBe("prompt");
	});
});

describe("chopRequestProblem", () => {
	test("an editor starts with nothing else", () => {
		expect(chopRequestProblem(request(), undefined, {})).toBeNull();
		for (const more of [{ agent: "a" }, { review: "r" }, { resume: id }, { name: "n" }, { timberWorktreeSetup: {} }]) {
			expect(chopRequestProblem(request(more), undefined, {})).toContain("The editor starts on its own");
		}
		expect(chopRequestProblem(request(), { kind: "command", name: "c", text: "ls" }, {})).toContain("The editor starts on its own");
	});

	test("a command chop runs in a plain shell, with a clean name and text", () => {
		expect(chopRequestProblem(request(), { kind: "command", name: "Build", text: "make" }, undefined)).toBeNull();
		expect(chopRequestProblem(request({ agent: "a" }), { kind: "command", name: "Build", text: "make" }, undefined)).toContain("A chop runs in a shell");
		expect(chopRequestProblem(request({ arenaAttempt: { arena: "a", attempt: "b" } }), { kind: "command", name: "Build", text: "make" }, undefined)).toContain("A chop runs in a shell");
		expect(chopRequestProblem(request(), { kind: "command", name: " Build ", text: "make" }, undefined)).toBe("The chop cannot be typed into a shell. Nothing was started.");
		expect(chopRequestProblem(request(), { kind: "command", name: "Build", text: "a\rb" }, undefined)).toBe("The chop cannot be typed into a shell. Nothing was started.");
	});

	test("a prompt chop goes to an agent from Settings only, with text that pastes", () => {
		expect(chopRequestProblem(request({ agent: "a" }), { kind: "prompt", text: "fix it" }, undefined)).toBeNull();
		expect(chopRequestProblem(request(), { kind: "prompt", text: "fix it" }, undefined)).toBe("A prompt goes to an agent from Settings only. Nothing was started.");
		expect(chopRequestProblem(request({ agent: "a", workflowAgent: { workflow: "w" } }), { kind: "prompt", text: "fix it" }, undefined)).toBe("A prompt goes to an agent from Settings only. Nothing was started.");
		expect(chopRequestProblem(request({ agent: "a" }), { kind: "prompt", text: "  " }, undefined)).toBe("The prompt cannot be sent to an agent. Nothing was started.");
	});
});

describe("reviewChopOf", () => {
	test("no review keeps the chop", () => {
		const chop = { kind: "command" as const, name: "c", text: "ls" };
		expect(reviewChopOf(request(), chop)).toEqual({ ok: true, chop });
	});

	test("a review becomes a prompt chop with no Enter for a fresh agent from Settings", () => {
		expect(reviewChopOf(request({ agent: "a", review: "look" }), undefined)).toEqual({ ok: true, chop: { kind: "prompt", text: "look", review: true } });
	});

	test("a review with anything else, or that does not paste, is refused", () => {
		const fresh = "A review goes to a new agent from Settings only. Nothing was started.";
		expect(reviewChopOf(request({ review: "look" }), undefined)).toEqual({ ok: false, result: { outcome: "failed", message: fresh } });
		expect(reviewChopOf(request({ agent: "a", review: "look", resume: id }), undefined)).toEqual({ ok: false, result: { outcome: "failed", message: fresh } });
		expect(reviewChopOf(request({ agent: "a", review: "look" }), { kind: "prompt", text: "x" })).toEqual({ ok: false, result: { outcome: "failed", message: fresh } });
		expect(reviewChopOf(request({ agent: "a", review: "a\rb" }), undefined)).toEqual({
			ok: false, result: { outcome: "failed", message: "The review cannot be pasted: The text has a carriage return. Line breaks must be \\n. Nothing was started." },
		});
	});
});

describe("workflowRequestReadable", () => {
	test("only a workflow name and a picked agent's name are read", () => {
		expect(workflowRequestReadable(request())).toBe(true);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review" } }))).toBe(true);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", agent: "Claude" } }))).toBe(true);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "--all" } }))).toBe(false);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", agent: 3 as unknown as string } }))).toBe(false);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review" }, agent: "Claude" }))).toBe(false);
		expect(workflowRequestReadable(request({ workflowAgent: null as unknown as { workflow: string } }))).toBe(false);
	});
});

describe("checkOpenRequest", () => {
	test("the chop checks come first, then the review, then the workflow", () => {
		expect(checkOpenRequest(request({ review: "look", workflowAgent: { workflow: "--x" } }), undefined, {})).toEqual({
			ok: false, result: { outcome: "failed", message: "The editor starts on its own, not with an agent, setup, a workflow, an arena attempt, or a chop. The editor was not started." },
		});
		expect(checkOpenRequest(request({ review: "look", workflowAgent: { workflow: "--x" } }), undefined, undefined)).toEqual({
			ok: false, result: { outcome: "failed", message: "A review goes to a new agent from Settings only. Nothing was started." },
		});
		expect(checkOpenRequest(request({ workflowAgent: { workflow: "--x" } }), undefined, undefined)).toEqual({
			ok: false, result: { outcome: "failed", message: "The request for a workflow's agent cannot be read. Nothing was started." },
		});
		expect(checkOpenRequest(request({ agent: "a", review: "look" }), undefined, undefined)).toEqual({ ok: true, chop: { kind: "prompt", text: "look", review: true } });
	});
});

describe("setupRequestReadable", () => {
	test("an object with no workflow or a workflow name, and no agent", () => {
		expect(setupRequestReadable({}, false)).toBe(true);
		expect(setupRequestReadable({ workflow: "review" }, false)).toBe(true);
		expect(setupRequestReadable({}, true)).toBe(false);
		expect(setupRequestReadable({ workflow: "--force" }, false)).toBe(false);
		expect(setupRequestReadable(null as unknown as { workflow?: string }, false)).toBe(false);
		expect(setupRequestReadable("x" as unknown as { workflow?: string }, false)).toBe(false);
	});
});

describe("notStartedWords", () => {
	const none = { attempt: null, agent: null, workflow: null, editor: false, setup: null, chop: undefined };
	test("the first thing the request starts is named", () => {
		expect(notStartedWords({ ...none, attempt: "attempt-2", agent: "Claude" })).toBe("attempt-2 was not started.");
		expect(notStartedWords({ ...none, agent: "Claude", workflow: "review" })).toBe("Claude was not started.");
		expect(notStartedWords({ ...none, workflow: "review", editor: true })).toBe("The agent of the review workflow was not started.");
		expect(notStartedWords({ ...none, editor: true, setup: "Setup" })).toBe("The editor was not started.");
		expect(notStartedWords({ ...none, setup: "Setup", chop: { kind: "command", name: "Build", text: "make" } })).toBe("Setup was not started.");
		expect(notStartedWords({ ...none, chop: { kind: "command", name: "Build", text: "make" } })).toBe("Build was not started.");
		expect(notStartedWords({ ...none, chop: { kind: "prompt", text: "x" } })).toBe("No terminal was started.");
		expect(notStartedWords(none)).toBe("No terminal was started.");
	});
});

describe("savedPartsOf", () => {
	const tag = { worktree: "w1", index: 0 };
	test("an own launch reads the conversation, name, and tag", () => {
		expect(savedPartsOf(request({ resume: id, name: " Mine ", restore: tag }), true, true, undefined)).toEqual({ resume: id, name: "Mine", restored: tag });
	});

	test("only an agent reads a conversation, only a UUID is one, and a chop keeps no name", () => {
		expect(savedPartsOf(request({ resume: id }), true, false, undefined).resume).toBeNull();
		expect(savedPartsOf(request({ resume: "../x" }), true, true, undefined).resume).toBeNull();
		expect(savedPartsOf(request({ name: "Mine" }), true, true, { kind: "prompt", text: "x" }).name).toBeNull();
		expect(savedPartsOf(request({ restore: { worktree: "", index: 0 } }), true, true, undefined).restored).toBeNull();
	});

	test("nothing is read for another launch", () => {
		expect(savedPartsOf(request({ resume: id, name: "Mine", restore: tag }), false, true, undefined)).toEqual({ resume: null, name: null, restored: null });
	});
});

describe("sessionBaseOf", () => {
	const base = { chop: undefined, savedName: null, timberRun: false, launched: true, fixedName: false, naming: "branch" as const, base: "Claude", branch: "feat-x" };
	test("a command chop's name, then a saved name, then the naming in Settings", () => {
		expect(sessionBaseOf({ ...base, chop: { kind: "command", name: "Build", text: "make" }, savedName: "Mine" })).toBe("Build");
		expect(sessionBaseOf({ ...base, savedName: "Mine" })).toBe("Mine");
		expect(sessionBaseOf(base)).toBe("Claude: feat-x");
		expect(sessionBaseOf({ ...base, launched: false, base: "Terminal" })).toBe("feat-x");
	});

	test("a Timber command and a launch with a fixed name keep their base", () => {
		expect(sessionBaseOf({ ...base, timberRun: true, base: "Setup" })).toBe("Setup");
		expect(sessionBaseOf({ ...base, fixedName: true, base: "attempt-1" })).toBe("attempt-1");
	});
});

describe("refusals of an executable", () => {
	test("a relative path fails, anything else is not found", () => {
		expect(lookupRefusal({ reason: "relative", message: "m" }, "c", "x")).toEqual({ outcome: "failed", command: "c", message: "m" });
		expect(lookupRefusal({ reason: "missing", message: "m" }, "c", "x")).toEqual({ outcome: "not-found", command: "c", executable: "x", message: "m" });
	});

	test("a batch file is named with the program's own .exe to use", () => {
		const result = batchRefusal("C:\\bin\\claude.cmd", ["C:\\bin\\claude.cmd", "-p"], "Claude", "Settings, Agents");
		expect(result).toEqual({ outcome: "failed", command: "'C:\\bin\\claude.cmd' -p", message: "C:\\bin\\claude.cmd is a batch file, which Windows runs through cmd.exe, so the app does not start Claude with it. Use Claude's own .exe, as a full path if needed, in Settings, Agents. Nothing was started." });
	});
});

describe("conversationPick", () => {
	const fresh = { fresh: ["--session-id"] };
	let made = 0;
	const newId = () => `new-${++made}`;
	test("a saved conversation still there is gone back to, and no new id is made", () => {
		made = 0;
		expect(conversationPick({ recipe: fresh, resume: id, folder: "/f", exists: () => true, newId })).toEqual({ resume: id });
		expect(made).toBe(0);
	});

	test("otherwise a fresh one when the agent takes a new id, once", () => {
		made = 0;
		expect(conversationPick({ recipe: fresh, resume: id, folder: "/f", exists: () => false, newId })).toEqual({ fresh: "new-1" });
		expect(conversationPick({ recipe: fresh, resume: id, folder: null, exists: () => true, newId })).toEqual({ fresh: "new-2" });
		expect(made).toBe(2);
	});

	test("none for an agent with no recipe or no fresh start", () => {
		expect(conversationPick({ recipe: null, resume: id, folder: "/f", exists: () => true, newId })).toBeNull();
		expect(conversationPick({ recipe: { fresh: null }, resume: null, folder: "/f", exists: () => true, newId })).toBeNull();
	});
});

describe("nextPromptWait", () => {
	test("at the deadline when the agent reports or paste is off", () => {
		expect(nextPromptWait({ left: 900, waitsForReport: true, pasteOn: true, quietWait: 100, busyWait: 200 })).toBe(900);
		expect(nextPromptWait({ left: 900, waitsForReport: false, pasteOn: false, quietWait: 100, busyWait: 200 })).toBe(900);
	});

	test("sooner, at the first wait still ahead, for an agent that never probed", () => {
		expect(nextPromptWait({ left: 900, waitsForReport: false, pasteOn: true, quietWait: 100, busyWait: 200 })).toBe(100);
		expect(nextPromptWait({ left: 900, waitsForReport: false, pasteOn: true, quietWait: -5, busyWait: 200 })).toBe(200);
		expect(nextPromptWait({ left: 50, waitsForReport: false, pasteOn: true, quietWait: 100, busyWait: 200 })).toBe(50);
		expect(nextPromptWait({ left: 900, waitsForReport: false, pasteOn: true, quietWait: 0, busyWait: -1 })).toBe(900);
	});
});
