import { useCallback, useEffect, useRef, useState } from "react";
import { drawnWithin, useShownQuestion } from "../mainview/use-agent-question";
import { type QuestionScreen, askedOf } from "../shared/agent-question";
import { type QuestionTaps, readQuestionTaps, tapsQuestionsOf } from "../shared/question-taps";
import type { TerminalSession } from "../shared/terminal";
import type { PhoneEngine } from "../shared/phone/methods";
import { type ChoiceTap, type TapHost, type TapQueue, createTapQueue } from "./tap-answer";

/**
 * Taps on the choices of the question a session's agent waits on (issue 1209, see docs/phone.md), with the answer
 * buttons on or off. Nothing is read while the agent does not say that it waits. What a tap does is in ./tap-answer.ts.
 */

export interface TapAnswerProps extends Pick<TapHost, "seq" | "before" | "hold"> {
	engine: Pick<PhoneEngine, "answerTerminal">;
	session: TerminalSession;
	/** The terminal takes what is typed. */
	takes: boolean;
	drawing: QuestionScreen | null;
}

export interface TapAnswerView extends Pick<TapQueue, "typed"> {
	/** A finger went down on this cell of the program's screen: what its lift does, or null where there is no choice. */
	aim(cell: Parameters<TapQueue["aim"]>[0]): ChoiceTap | null;
	/** Why the last tap did not all go, or null. */
	note: string | null;
}

export function useTapAnswer(props: TapAnswerProps): TapAnswerView {
	const { session, takes, drawing } = props;
	const [note, setNote] = useState<string | null>(null);
	/** What a tap that is still on its way asks. Null once the screen is gone. */
	const host = useRef<Omit<TapHost, "note" | "now"> | null>(null);
	const [queue] = useState(() => createTapQueue({
		read: () => host.current?.read(),
		asking: () => host.current?.asking() === true,
		shown: () => host.current?.shown() ?? null,
		seq: () => host.current?.seq() ?? null,
		send: request => host.current!.send(request),
		drawn: milliseconds => host.current!.drawn(milliseconds),
		before: () => host.current?.before(),
		hold: () => host.current!.hold(),
		note: setNote,
		now: () => performance.now(),
	}));
	const asked = askedOf(session, takes, tapsQuestionsOf);
	/** The question as last read of a drawn screen: a finger that goes down while output is drawn is over its rows. */
	const newest = useRef<QuestionTaps | null>(null);
	const reader = useCallback((...screen: Parameters<typeof readQuestionTaps>) => {
		const taps = readQuestionTaps(...screen);
		if (taps !== null) newest.current = taps;
		return taps;
	}, []);
	const { shown, read } = useShownQuestion(drawing, asked, reader, () => {
		queue.over();
		setNote(null);
	});
	useEffect(() => {
		host.current = {
			read,
			asking: () => asked !== null && drawing !== null,
			shown: () => shown !== null && newest.current?.id === shown.question.id ? { question: newest.current, since: shown.since } : shown,
			seq: props.seq,
			send: request => props.engine.answerTerminal({ id: session.id, ...request }),
			drawn: milliseconds => drawnWithin(drawing!, milliseconds),
			before: props.before,
			hold: props.hold,
		};
		return () => void (host.current = null);
	});
	return { aim: queue.aim, typed: queue.typed, note };
}
