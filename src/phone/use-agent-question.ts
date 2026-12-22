import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentId } from "../shared/agent-registry";
import type { PhoneEngine } from "../shared/phone/methods";
import type { StatusKind } from "../shared/program-status";
import type { TerminalSession } from "../shared/terminal";
import { type AgentQuestion, readShown, readsQuestionsOf } from "./agent-question";
import { ANSWER_TEXT, type ShownQuestion, answerQuestion, isOver, takesTap } from "./answer-buttons";
import type { TerminalDrawing } from "./screens/TerminalView";
import { runningAgent } from "./terminal-keys";

export interface AgentQuestionProps {
	engine: PhoneEngine;
	session: TerminalSession;
	/** The terminal takes what is typed: connected, followed, and running. */
	takes: boolean;
	drawing: TerminalDrawing | null;
	/** The last part of the session's output given to the terminal to draw. */
	seq: () => number | null;
	/** What the phone has still to type goes in first, as before a key of the row. */
	before: () => void;
}

export interface AgentQuestionView {
	question: AgentQuestion | null;
	sending: boolean;
	/** Why the last tap sent nothing, or null. */
	note: string | null;
	answer(key: string): void;
}

/** How long the screen is let to finish drawing before it is read. */
const LOOK_AFTER_MILLISECONDS = 50;

/** What the session's agent waits for, or null while its question is not to be read: it does not say that it waits, or the terminal takes nothing. */
function askedOf(session: TerminalSession, takes: boolean): { agent: AgentId; kind: StatusKind } | null {
	const agent = runningAgent(session);
	const kind = session.status?.state === "blocked" ? session.status.kind : null;
	return takes && kind !== null && agent !== undefined && readsQuestionsOf(agent) ? { agent, kind } : null;
}

/** The question on the screen, read each time the terminal drew, and since when it shows. `over` runs once the agent no longer waits. */
function useShownQuestion(drawing: TerminalDrawing | null, asked: ReturnType<typeof askedOf>, over: () => void) {
	const [shown, setShown] = useState<ShownQuestion | null>(null);
	const { agent, kind } = asked ?? {};
	const read = useCallback(() => readShown(agent, kind, drawing?.screen() ?? null), [drawing, agent, kind]);
	const ended = useRef(over);
	ended.current = over;
	const asking = agent !== undefined;
	useEffect(() => {
		if (!asking || drawing === null) return;
		let timer: ReturnType<typeof setTimeout> | null = null;
		const look = () => {
			timer = null;
			const question = read();
			// Still drawing: it is heard again once that is done.
			if (question !== undefined) setShown(before => question === null ? null : before?.question.id === question.id ? before : { question, since: performance.now() });
		};
		const soon = () => void (timer ??= setTimeout(look, LOOK_AFTER_MILLISECONDS));
		soon();
		const stop = drawing.onDrawn(soon);
		return () => {
			stop();
			if (timer !== null) clearTimeout(timer);
			setShown(null);
			ended.current();
		};
	}, [asking, drawing, read]);
	return { shown, read };
}

/** The question the session's agent waits on and the answer to it (issue 1163). Nothing is read while the agent does not say that it waits. */
export function useAgentQuestion({ engine, session, takes, drawing, seq, before }: AgentQuestionProps): AgentQuestionView {
	const [sending, setSending] = useState(false);
	const [note, setNote] = useState<string | null>(null);
	/** The question answered here: its buttons are off until another one shows, or the agent goes on and asks it again. */
	const [answered, setAnswered] = useState<string | null>(null);
	const asked = askedOf(session, takes);
	const { shown, read } = useShownQuestion(drawing, asked, () => {
		setAnswered(null);
		setNote(null);
	});
	/** What a tap that is still on its way finds. Null once the screen is gone. */
	const now = useRef<{ read: typeof read; asking: boolean } | null>(null);
	useEffect(() => {
		now.current = { read, asking: asked !== null };
		return () => void (now.current = null);
	});

	const open = shown?.question.id === answered ? null : shown;
	const answer = (key: string) => {
		if (drawing === null || sending || !takesTap(open, performance.now())) return;
		const { id } = open.question;
		setSending(true);
		setNote(null);
		before();
		answerQuestion({
			read: () => now.current?.read(),
			seq,
			send: part => engine.answerTerminal({ id: session.id, seq: part, question: id, key }),
			drawn: milliseconds => drawnWithin(drawing, milliseconds),
			gone: () => now.current?.asking !== true,
			now: () => performance.now(),
		}, id).catch(() => ANSWER_TEXT.lost).then(problem => {
			setSending(false);
			if (isOver(problem)) setAnswered(id);
			if (now.current?.asking === true) setNote(problem);
		});
	};
	return { question: open?.question ?? null, sending, note, answer };
}

function drawnWithin(drawing: TerminalDrawing, milliseconds: number): Promise<void> {
	return new Promise(resolve => {
		const done = () => {
			clearTimeout(timer);
			stop();
			resolve();
		};
		const timer = setTimeout(done, milliseconds);
		const stop = drawing.onDrawn(done);
	});
}
