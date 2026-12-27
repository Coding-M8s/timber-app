import { useCallback, useEffect, useRef, useState } from "react";
import { type AgentQuestion, type QuestionScreen, type TerminalScreenRows, askedOf, readAgentQuestion } from "../shared/agent-question";
import type { AgentId } from "../shared/agent-registry";
import type { StatusKind } from "../shared/program-status";
import { ANSWER_TEXT, type ShownQuestion, answerQuestion, isOver, takesTap } from "../shared/answer-question";
import type { Engine } from "../shared/engine";
import type { TerminalSession } from "../shared/terminal";

export interface AgentQuestionProps {
	engine: Pick<Engine, "answerTerminal">;
	session: TerminalSession;
	/** The terminal takes what is typed: connected, followed, and running. */
	takes: boolean;
	drawing: QuestionScreen | null;
	/** The number of the last part of the session's output on the screen: what the phone gave its terminal to draw, or what a card's preview drew. */
	seq: () => number | null;
	/** What is still to be typed goes in first, as what a phone holds before a key of its row. */
	before?: () => void;
	/** What to say when no word came back, in place of the phone's sentence (`ANSWER_TEXT.lost`). */
	lost?: string;
	/** Told why a press sent nothing, or that nobody heard, also once what showed the question is gone. */
	tell?: (problem: string) => void;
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

/**
 * The question on the screen, as `reader` reads it each time the terminal drew, and since when it shows. `over` runs
 * once the agent no longer waits.
 */
export function useShownQuestion<Question extends { id: string }>(drawing: QuestionScreen | null, asked: ReturnType<typeof askedOf>, reader: (agent: AgentId, kind: StatusKind, screen: TerminalScreenRows) => Question | null, over: () => void) {
	const [shown, setShown] = useState<ShownQuestion<Question> | null>(null);
	const { agent, kind } = asked ?? {};
	const read = useCallback(() => {
		const screen = drawing?.screen() ?? null;
		return screen === null || agent === undefined || kind === undefined ? undefined : reader(agent, kind, screen);
	}, [drawing, agent, kind, reader]);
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
export function useAgentQuestion({ engine, session, takes, drawing, seq, before = nothing, lost = ANSWER_TEXT.lost, tell = nothing }: AgentQuestionProps): AgentQuestionView {
	const [sending, setSending] = useState(false);
	const [note, setNote] = useState<string | null>(null);
	/** The question answered here: its buttons are off until another one shows, or the agent goes on and asks it again. */
	const [answered, setAnswered] = useState<string | null>(null);
	const asked = askedOf(session, takes);
	const { shown, read } = useShownQuestion(drawing, asked, readAgentQuestion, () => {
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
		}, id).catch(() => ANSWER_TEXT.lost).then(problem => settle(id, problem));
	};
	/** A press came back: with why nothing was sent, or null. */
	const settle = (id: string, problem: string | null) => {
		setSending(false);
		if (isOver(problem)) setAnswered(id);
		if (now.current?.asking === true) setNote(worded(problem, lost));
		pass(worded(problem, lost), tell);
	};
	return { question: open?.question ?? null, sending, note, answer };
}

const nothing = () => {};

/** Tells why nothing was sent, when something went wrong. */
function pass(said: string | null, tell: (problem: string) => void) {
	if (said !== null) tell(said);
}

/** Why nothing was sent, in this surface's words for an answer no word came back about. */
const worded = (problem: string | null, lost: string) => problem === ANSWER_TEXT.lost ? lost : problem;

export function drawnWithin(drawing: QuestionScreen, milliseconds: number): Promise<void> {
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
