import { describe, expect, test } from "bun:test";
import { PROMPT_STILL_STARTING } from "../src/shared/agent-prompt";
import { NO_MARKS, TYPING_WHILE_ASKING } from "../src/shared/follow-up";
import { createStatusRecords, createStatusScanner } from "../src/shared/program-status";
import { type InputKind, type SessionInputState, createSessionInput } from "../src/shared/session-input";
import type { PromptDelivery, TerminalSession } from "../src/shared/terminal";

const agent: TerminalSession = {
	id: "session-1", kind: "agent", name: "Claude", repository: "/work/timber", worktree: "w1", path: "/work/timber-fix",
	shell: "/bin/bash", command: "claude", state: { kind: "running" }, status: null, children: [],
};

/** A pretend session: what was written into it, and the Enters still to come. No pseudo terminal. */
function pretend(more: Partial<SessionInputState> = {}, known?: Parameters<typeof createSessionInput>[1]) {
	const records = createStatusRecords();
	const state: SessionInputState = { session: agent, program: "claude", records, pasteOn: true, promptWaits: false, chopWaits: false, ...more };
	const written: [InputKind, string][] = [];
	const turns: string[] = [];
	const later: (() => void)[] = [];
	const seen = { active: 0, marksChanged: 0 };
	let program: object | null = {};
	let now = 10_000;
	const input = createSessionInput({
		state: () => state,
		recipient: () => program,
		write: (bytes, kind) => void written.push([kind, bytes]),
		active: () => void seen.active++,
		marksChanged: () => void seen.marksChanged++,
		turn: turn => void turns.push(turn),
		afterPaste: task => void later.push(task),
		now: () => now,
	}, known);
	const scanner = createStatusScanner();
	return {
		input, state, written, turns, later, seen,
		/** The program reports its status. */
		says(report: string) {
			for (const event of scanner.scan(`\x1b]7501;${report}\x1b\\`)) records.apply(event);
			input.noteTurn();
			input.forgetAnswered();
		},
		/** The moment after the paste is over. */
		moment: () => later.splice(0).forEach(task => task()),
		become(next: object | null) {
			program = next;
		},
		wait(milliseconds: number) {
			now += milliseconds;
		},
	};
}

const PASTE = "\x1b[200~Fix it.\x1b[201~";

describe("an answer of several keys (issue 1209)", () => {
	const answer = { id: "session-1", seq: 3, question: "q" };

	test("a step does not answer the question, and only the sender of the last one goes on at once", () => {
		const session = pretend();
		session.says("state=blocked:kind=question");
		const step = session.input.answer({ ...answer, key: "1", step: true }, 3);
		expect(step).toEqual({ outcome: "sent", input: 1 });
		// Another sender, such as a card on the desktop, waits.
		expect(session.input.answer({ ...answer, key: "2" }, 3)).toEqual({ outcome: "typed" });
		expect(session.input.answer({ ...answer, key: "\r", after: 1 }, 3)).toEqual({ outcome: "sent" });
		expect(session.written.map(([, bytes]) => bytes)).toEqual(["1", "\r"]);
		// Answered now.
		session.wait(5000);
		expect(session.input.answer({ ...answer, key: "1" }, 3).outcome).toBe("refused");
	});

	test("something else typed after the step makes the next key wait", () => {
		const session = pretend();
		session.says("state=blocked:kind=question");
		session.input.answer({ ...answer, key: "1", step: true }, 3);
		session.input.type("x");
		expect(session.input.answer({ ...answer, key: "\r", after: 1 }, 3)).toEqual({ outcome: "typed" });
	});

	test("a prompt that waits is no reason to refuse, a command that waits is", () => {
		const trust = pretend({ promptWaits: true });
		trust.says("state=blocked:kind=permission");
		expect(trust.input.answer({ ...answer, key: "\r" }, 3)).toEqual({ outcome: "sent" });
		const chop = pretend({ chopWaits: true });
		chop.says("state=blocked:kind=permission");
		expect(chop.input.answer({ ...answer, key: "\r" }, 3).outcome).toBe("refused");
	});
});

describe("delivery (issue 1334)", () => {
	test("pastes at once, and presses Enter a moment later", () => {
		const session = pretend();
		session.says("state=done");
		const settled: string[] = [];
		expect(session.input.deliver("Fix it.", true, outcome => void settled.push(outcome))).toEqual({ outcome: "pasted" });
		expect(session.written).toEqual([["paste", PASTE]]);
		expect(session.input.marks()).toMatchObject({ draft: true, awaiting: true });
		session.moment();
		expect(session.written).toEqual([["paste", PASTE], ["enter", "\r"]]);
		expect([settled, session.input.marks().draft, session.input.marks().awaiting]).toEqual([["entered"], false, true]);
	});

	for (const [what, question] of [["its own question", "state=blocked:kind=permission"], ["a child's question", "state=blocked:kind=permission:id=review"]] as const) {
		test(`presses no Enter when ${what} came after the paste`, () => {
			const session = pretend();
			const settled: string[] = [];
			session.input.deliver("Fix it.", true, outcome => void settled.push(outcome));
			session.says(question);
			session.moment();
			expect([session.written, settled]).toEqual([[["paste", PASTE]], ["asked"]]);
		});
	}

	test("presses no Enter once the session is gone, or another program took it over", () => {
		for (const next of [null, {}]) {
			const session = pretend();
			const settled: string[] = [];
			session.input.deliver("Fix it.", true, outcome => void settled.push(outcome));
			session.become(next);
			session.moment();
			expect([session.written, settled]).toEqual([[["paste", PASTE]], ["ended"]]);
		}
	});

	test("writes nothing into a question, for text that cannot be pasted, or for a line break with no bracketed paste", () => {
		const session = pretend({ pasteOn: false });
		expect(session.input.deliver("one\ntwo", true)).toMatchObject({ outcome: "not-ready" });
		expect(session.input.deliver("a\x1b[201~b", true)).toMatchObject({ outcome: "refused" });
		session.says("state=blocked:kind=permission");
		expect(session.input.deliver("Fix it.", false)).toEqual({ outcome: "not-ready", message: TYPING_WHILE_ASKING });
		expect([session.written, session.later.length, session.seen.active]).toEqual([[], 0, 0]);
	});

	test("an agent still waiting for its own prompt takes no paste, and a waiting chop does not stop one", () => {
		const waiting = pretend({ promptWaits: true });
		const refused = { outcome: "not-ready", message: PROMPT_STILL_STARTING } as const;
		expect(waiting.input.paste("x")).toEqual(refused);
		expect(waiting.input.sendPrompt(agent.repository, agent.path, "x")).toEqual(refused);
		expect(waiting.input.attach(["/tmp/a.png"], "", true)).toEqual(refused);
		const chop = pretend({ chopWaits: true });
		expect(chop.input.paste("x")).toEqual({ outcome: "pasted" });
		expect(chop.input.followState().block).toBe("starting");
	});

	test("a prompt goes only to a running agent of the worktree named", () => {
		const session = pretend();
		expect(session.input.sendPrompt("/work/other", agent.path, "x")).toMatchObject({ outcome: "not-agent" });
		expect(session.input.sendPrompt(agent.repository, "/work/other", "x")).toMatchObject({ outcome: "not-agent" });
		expect(pretend({ session: { ...agent, kind: "terminal" } }).input.sendPrompt(agent.repository, agent.path, "x")).toMatchObject({ outcome: "not-agent" });
		expect(pretend({ session: { ...agent, state: { kind: "exited", exitCode: 0, signal: null } } }).input.sendPrompt(agent.repository, agent.path, "x")).toMatchObject({ outcome: "gone" });
		expect(session.written).toEqual([]);
	});

	test("a waiting prompt says it is sent only once Enter went, a waiting review at once", () => {
		const session = pretend();
		const told: (PromptDelivery | "pasted")[] = [];
		session.input.deliverPrompt("Fix it.", "prompt", () => told.push("pasted"), prompt => told.push(prompt));
		expect(told).toEqual(["pasted"]);
		session.moment();
		expect(told).toEqual(["pasted", { state: "sent" }]);

		const asked = pretend();
		const outcome: PromptDelivery[] = [];
		asked.input.deliverPrompt("Fix it.", "prompt", () => {}, prompt => outcome.push(prompt));
		asked.says("state=blocked:kind=permission");
		asked.moment();
		expect(outcome).toEqual([{ state: "not-sent", message: expect.stringContaining("asked a question") }]);

		const review = pretend();
		const pasted: (PromptDelivery | "pasted")[] = [];
		review.input.deliverPrompt("Fix it.", "review", () => pasted.push("pasted"), prompt => pasted.push(prompt));
		expect([pasted, review.later.length]).toEqual([["pasted", { state: "sent", what: "review" }], 0]);

		const refused = pretend({ pasteOn: false });
		const none: unknown[] = [];
		expect(refused.input.deliverPrompt("one\ntwo", "prompt", () => none.push("pasted"), prompt => none.push(prompt))).toMatchObject({ outcome: "not-ready" });
		expect(none).toEqual([]);
	});

	test("an agent gets each attached path as a paste of its own, then the text, then Enter", () => {
		const session = pretend();
		expect(session.input.attach(["/tmp/a b.png"], "Look.", true)).toEqual({ outcome: "pasted" });
		session.moment();
		expect(session.written).toEqual([["paste", "\x1b[200~'/tmp/a b.png' \x1b[201~"], ["paste", "\x1b[200~Look.\x1b[201~"], ["enter", "\r"]]);
		const shell = pretend({ session: { ...agent, kind: "terminal" }, pasteOn: false });
		shell.input.attach(["/tmp/a.png"], "cat", true);
		expect(shell.written).toEqual([["paste", "cat /tmp/a.png"]]);
		const inserted = pretend();
		inserted.input.attach(["/tmp/a.png"], "", false);
		expect([inserted.written.length, inserted.later.length]).toEqual([1, 0]);
	});
});

describe("turns, marks, and blocks (issue 1334)", () => {
	test("tells each turn once, and what a person types holds a follow-up until the next one", () => {
		const session = pretend();
		expect(session.input.followState().block).toBe("unknown");
		session.says("state=working");
		session.says("state=working");
		session.says("state=done");
		expect([session.turns, session.input.atPrompt()]).toEqual([["working", "ready"], true]);
		expect(session.input.followState()).toEqual({ block: null, state: "done", worked: true, asks: false });
		session.input.write("half a line");
		expect(session.input.followState().block).toBe("typing");
		expect(session.input.followUp("Fix it.", true)).toEqual({ outcome: "waits", block: "typing" });
		// A person's press puts it in anyway, with no Enter.
		expect(session.input.followUp("Fix it.", false)).toEqual({ outcome: "typed" });
		expect(session.later.length).toBe(0);
		session.says("state=working");
		session.says("state=done");
		expect(session.input.marks()).toMatchObject({ touched: false, awaiting: false });
		session.input.reset();
		expect([session.input.marks().worked, session.input.atPrompt()]).toEqual([false, false]);
	});

	test("a session taken over keeps its marks and the turn it was in", () => {
		const records = createStatusRecords();
		for (const event of createStatusScanner().scan("\x1b]7501;state=done\x1b\\")) records.apply(event);
		const session = pretend({ records }, { marks: { ...NO_MARKS, worked: true }, turnState: "done" });
		expect([session.input.atPrompt(), session.input.marks().worked]).toEqual([true, true]);
		session.input.noteTurn();
		expect(session.turns).toEqual([]);
	});

	test("a terminal's own report is passed on and is not typing, and nothing goes to a session that ended", () => {
		const session = pretend();
		session.input.write("\x1b[I");
		expect([session.written, session.seen.marksChanged]).toEqual([[["report", "\x1b[I"]], 0]);
		session.state.session = { ...agent, state: { kind: "exited", exitCode: 0, signal: null } };
		session.input.write("y");
		expect(session.written.length).toBe(1);
		expect(session.input.followUp("Fix it.", true)).toEqual({ outcome: "waits", block: "gone" });
	});

	test("a child's question blocks a follow-up, and is not the session's own", () => {
		const session = pretend();
		session.says("state=done");
		session.says("state=blocked:kind=permission:id=review");
		expect([session.input.asks(), session.input.followState().asks, session.input.followState().block]).toEqual([false, true, "asking"]);
	});

	test("answers a question with one key, once, and again after the agent went on", () => {
		const session = pretend();
		const request = { id: agent.id, seq: 3, question: "Run it?", key: "1" };
		session.says("state=blocked:kind=permission");
		expect(session.input.answer(request, 4)).toEqual({ outcome: "moved" });
		expect(session.input.answer(request, 3)).toEqual({ outcome: "sent" });
		expect(session.written).toEqual([["answer", "1"]]);
		session.input.printed();
		session.wait(5000);
		expect(session.input.answer(request, 3)).toMatchObject({ outcome: "refused" });
		session.says("state=working");
		session.says("state=blocked:kind=permission");
		expect(session.input.answer(request, 3)).toEqual({ outcome: "sent" });
	});
});
