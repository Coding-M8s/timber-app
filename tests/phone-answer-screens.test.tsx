import { describe, expect, test } from "bun:test";
import { Terminal } from "@xterm/xterm";
import { renderToStaticMarkup } from "react-dom/server";
import type { AgentQuestionProps } from "../src/mainview/use-agent-question";
import { createDemoEngine } from "../src/phone/demo-engine";
import { AnswerButtons, AnswerList } from "../src/phone/screens/AnswerButtons";
import { readAgentQuestion, screenRows } from "../src/shared/agent-question";
import type { PhoneEngine } from "../src/shared/phone/methods";
import type { TerminalSession } from "../src/shared/terminal";

/* The answer buttons as they first draw, and the demo's question (issue 1163), in Bun. */

const ignore = () => {};
const keptAs = (text: string | null) => ({ get: () => text, set: ignore });
const question = { id: "q", asked: "", choices: [{ key: "1", label: "Yes", detail: "" }, { key: "3", label: "Blue", detail: "Like the sky" }] };
const list = (change: Partial<Parameters<typeof AnswerList>[0]> = {}) => renderToStaticMarkup(<AnswerList question={question} disabled={false} note={null} answer={ignore} {...change} />);

test("a button for each choice, with its key and the words under it", () => {
	expect([...list().matchAll(/data-answer="(\d)"/g)].map(match => match[1])).toEqual(["1", "3"]);
	expect(list()).toContain("Like the sky");
	expect(list().match(/answer-detail/g)).toHaveLength(1);
	expect(list({ disabled: true }).match(/disabled=""/g)).toHaveLength(2);
	expect(list({ question: null })).toBe("");
	expect(list({ question: null, note: "Nothing was sent." })).toContain('role="status"');
});

test("nothing of it draws without the switch, nor before a question was read with it", () => {
	const props: AgentQuestionProps = { engine: {} as PhoneEngine, session: { id: "s1", kind: "agent", program: "codex", status: { state: "blocked", kind: "permission" } } as unknown as TerminalSession, takes: true, drawing: null, seq: () => null, before: ignore };
	for (const store of [undefined, keptAs(null), keptAs("off"), keptAs("on")]) expect(renderToStaticMarkup(<AnswerButtons store={store} {...props} />)).toBe("");
});

describe("the demo", () => {
	async function asking(engine: PhoneEngine) {
		const session = (await engine.listTerminals()).find(each => each.status?.state === "blocked")!;
		const read = async () => {
			const reading = await engine.subscribeTerminal(session.id);
			if (reading.outcome !== "subscribed") throw new Error(reading.outcome);
			const terminal = new Terminal({ cols: reading.cols, rows: reading.rows, allowProposedApi: true });
			await new Promise<void>(done => terminal.write(reading.data, done));
			return { seq: reading.seq, question: readAgentQuestion(session.program!, "permission", screenRows(terminal)) };
		};
		return { session, read };
	}

	test("shows a question that can be answered once with the switch on", async () => {
		const engine = await createDemoEngine(() => true);
		const { session, read } = await asking(engine);
		const { seq, question } = await read();
		expect(question?.choices.map(({ key }) => key)).toEqual(["1", "2", "3"]);
		const answer = { id: session.id, seq, question: question!.id, key: "1" };
		expect(await engine.answerTerminal({ ...answer, seq: seq - 1 })).toEqual({ outcome: "moved" });
		expect(await engine.answerTerminal(answer)).toEqual({ outcome: "sent" });
		expect((await engine.answerTerminal(answer)).outcome).toBe("refused");
		expect((await engine.listTerminals()).find(each => each.id === session.id)?.status?.state).toBe("working");
		expect((await read()).question).toBeNull();
	});

	test("is as it was with the switch off", async () => {
		const { read } = await asking(await createDemoEngine());
		expect((await read()).question).toBeNull();
	});
});
