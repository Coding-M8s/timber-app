import { describe, expect, test } from "bun:test";
import { type CloseState, createSessionCloser } from "../src/phone/use-close-session";
import type { TerminalSession } from "../src/shared/terminal";

/** A closer whose closes the test answers, with the ids it asked for and the state it last told. */
function closer() {
	const asked: string[] = [];
	const answers: PromiseWithResolvers<void>[] = [];
	let state: CloseState | null = null;
	const made = createSessionCloser({
		close: id => {
			asked.push(id);
			const answer = Promise.withResolvers<void>();
			answers.push(answer);
			return answer.promise;
		},
		changed: now => void (state = now),
	});
	return { ...made, asked, answers, state: () => state };
}

const running = (id: string): Pick<TerminalSession, "id" | "name" | "state"> => ({ id, name: `Terminal ${id}`, state: { kind: "running" } });
const ended = (id: string): Pick<TerminalSession, "id" | "name" | "state"> => ({ id, name: `Terminal ${id}`, state: { kind: "exited", exitCode: 0, signal: null } });
const settled = () => Bun.sleep(0);

describe("closing sessions from the phone (issue 813)", () => {
	test("a running session is asked about first, and closed only by Close session", async () => {
		const { press, confirm, cancel, asked, answers, state } = closer();
		press(running("1"));
		expect(asked).toEqual([]);
		expect(state()?.askedId).toBe("1");
		expect(cancel()).toBe(true);
		expect(state()?.askedId).toBeNull();
		confirm();
		expect(asked).toEqual([]);

		press(running("1"));
		confirm();
		expect(asked).toEqual(["1"]);
		expect(state()?.closing).toEqual(["1"]);
		expect(cancel()).toBe(false);
		expect(state()?.askedId).toBe("1");
		answers[0]!.resolve();
		await settled();
		expect(state()).toEqual({ askedId: null, closing: [], sheetProblem: null, listProblem: null });
	});

	test("an ended session closes at once, two presses ask once, and a failure shows above the list until the next close", async () => {
		const { press, asked, answers, state } = closer();
		press(ended("1"));
		press(ended("1"));
		expect(asked).toEqual(["1"]);
		answers[0]!.reject(new Error("No answer."));
		await settled();
		expect(state()).toEqual({ askedId: null, closing: [], sheetProblem: null, listProblem: "Terminal 1 did not close: No answer." });
		press(ended("1"));
		expect(state()?.listProblem).toBeNull();
		answers[1]!.resolve();
		await settled();
		expect(state()).toEqual({ askedId: null, closing: [], sheetProblem: null, listProblem: null });
	});

	test("a failed close keeps its sheet with the reason, which a new press clears", async () => {
		const { press, confirm, answers, state } = closer();
		press(running("1"));
		confirm();
		answers[0]!.reject(new Error("No answer."));
		await settled();
		expect(state()).toEqual({ askedId: "1", closing: [], sheetProblem: "No answer.", listProblem: null });
		press(running("2"));
		expect(state()).toMatchObject({ askedId: "2", sheetProblem: null });
	});

	test("the late answer of one close, good or bad, leaves another session's sheet as it is", async () => {
		for (const good of [true, false]) {
			const { press, confirm, cancel, answers, state } = closer();
			press(running("1"));
			confirm();
			press(running("2"));
			if (good) answers[0]!.resolve();
			else answers[0]!.reject(new Error("No answer."));
			await settled();
			expect(state()).toEqual({ askedId: "2", closing: [], sheetProblem: null, listProblem: null });
			expect(cancel()).toBe(true);
		}
	});
});
