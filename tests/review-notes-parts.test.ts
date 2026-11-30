import { describe, expect, test } from "bun:test";
import { NEW_AGENT, firstReviewPick, reviewSendLook } from "../src/mainview/components/review-notes-parts";
import type { AgentSetting } from "../src/shared/agent";
import { PASTE_TEXT_LIMIT, type TerminalSession } from "../src/shared/terminal";

const session = (id: string, more: Partial<TerminalSession> = {}): TerminalSession => ({
	id, kind: "agent", name: id, repository: "/r", worktree: "w", path: "/r", shell: "/bin/x", command: "/bin/x", state: { kind: "running" }, status: null, children: [], ...more,
});
const agent: AgentSetting = { name: "Claude", command: "claude" };

describe("what the Send review dialog picks at first", () => {
	test("the new agent when none runs and there is one to start", () => {
		expect(firstReviewPick([], "w", agent)).toBe(NEW_AGENT);
		expect(firstReviewPick([], "w", null)).toBeNull();
	});

	test("the only running agent, and nothing when there are several", () => {
		expect(firstReviewPick([session("a")], "w", agent)).toBe("a");
		expect(firstReviewPick([session("a"), session("b")], "w", agent)).toBeNull();
	});
});

describe("what the Send review dialog can do", () => {
	const base = { sessions: [session("a")], picked: "a", newAgent: agent, waiting: null, message: "Fix this" };

	test("send to the running agent picked", () => {
		const look = reviewSendLook(base);
		expect(look.chosen?.id).toBe("a");
		expect(look).toMatchObject({ startsNew: false, canSend: true, tooLong: false, sendable: true });
	});

	test("start the new agent, unless a review waits for one already", () => {
		expect(reviewSendLook({ ...base, picked: NEW_AGENT })).toMatchObject({ chosen: null, startsNew: true, sendable: true });
		expect(reviewSendLook({ ...base, picked: NEW_AGENT, waiting: session("b") })).toMatchObject({ startsNew: false, sendable: false });
		expect(reviewSendLook({ ...base, picked: NEW_AGENT, newAgent: null })).toMatchObject({ startsNew: false, sendable: false });
	});

	test("nothing without a pick, a message, or with one too long to paste", () => {
		expect(reviewSendLook({ ...base, picked: null }).sendable).toBe(false);
		expect(reviewSendLook({ ...base, message: null })).toMatchObject({ tooLong: false, sendable: false });
		expect(reviewSendLook({ ...base, message: "x".repeat(PASTE_TEXT_LIMIT + 1) })).toMatchObject({ tooLong: true, sendable: false });
		expect(reviewSendLook({ ...base, message: "x".repeat(PASTE_TEXT_LIMIT) }).tooLong).toBe(false);
	});

	test("there is somewhere to send to while an agent runs or a new one can start", () => {
		expect(reviewSendLook({ ...base, sessions: [], picked: null }).canSend).toBe(true);
		expect(reviewSendLook({ ...base, newAgent: null }).canSend).toBe(true);
		expect(reviewSendLook({ ...base, sessions: [], picked: null, newAgent: null }).canSend).toBe(false);
	});
});
