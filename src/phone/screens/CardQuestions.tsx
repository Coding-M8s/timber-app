import { useRef, useState } from "react";
import type { CrewQuestionViewProps } from "../../mainview/components/card-addons/CrewQuestion";
import { useStill, useStillPress } from "../../mainview/components/card-addons/still";
import { ASKS_WORDS, type WorkerTile, describeWorkerIssue } from "../../mainview/orchestration-format";
import { useAgentQuestion } from "../../mainview/use-agent-question";
import { takesAnswers } from "../../shared/answer-question";
import { type CrewQuestion, NOT_WAITING, crewChoices } from "../../shared/crew";
import { ORCHESTRATOR_NAME } from "../../shared/orchestrator";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { sendCrewAnswer } from "../crew-answer";
import { ORCHESTRATOR_CARD_KEY } from "../orchestration";
import type { PhoneOrchestration } from "../orchestration-reads";
import type { LineScreen } from "../screen-pool";
import { NOT_CONNECTED } from "../socket-engine";
import { AnswerList } from "./AnswerButtons";
import { keepFocus } from "./KeyBar";

/** Said on a card when no word came back after a tap on an agent's own question. */
export const CARD_LOST = "The phone did not hear whether the answer arrived. Open the session to check.";

/** What the board's questions are answered with (issue 1236). */
export interface CardAsking {
	/** Null while not connected: nothing can be sent. */
	engine: PhoneEngine | null;
	board: PhoneOrchestration;
	/** An agent's own question took no answer, or nobody heard: said over the cards unless the agent no longer waits. */
	agentFailed: (session: string, issue: string, problem: string) => void;
	/** A crew question's answer did not arrive. */
	crewFailed: (issue: string, problem: string) => void;
}

/** A card with no engine takes no tap, so this is never asked. */
const OFFLINE: Pick<PhoneEngine, "answerTerminal"> = { answerTerminal: () => Promise.reject(new Error(NOT_CONNECTED)) };

interface CrewProps {
	questions: readonly CrewQuestion[];
	/** The session whose screen the card has: one asked from another session says which. */
	shown: string | null;
	issue: string;
	asking: CardAsking;
}

/**
 * The middle of a worker's card: the last lines of its agent's screen, or, while something there asks, the question
 * and its answers in their place. The card keeps its size, and the element with `data-screen-of` stays, so the
 * session is followed all along.
 */
export function WorkerScreen({ worker, lines, drawing, asking }: { worker: WorkerTile; lines: string | undefined; drawing: LineScreen | null; asking: CardAsking }) {
	const { session, questions, note } = worker;
	const crew: CrewProps = { questions, shown: session?.id ?? null, issue: describeWorkerIssue(worker), asking };
	if (session !== null) return <SessionScreen session={session} lines={lines} drawing={drawing} crew={crew} />;
	if (questions.length === 0) return <p className="worker-note">{note}</p>;
	return <div className="worker-screen worker-asks"><CrewQuestions {...crew} /></div>;
}

function SessionScreen({ session, lines, drawing, crew }: { session: TerminalSession; lines: string | undefined; drawing: LineScreen | null; crew: CrewProps }) {
	const { engine, board, agentFailed } = crew.asking;
	const { question, sending, answer } = useAgentQuestion({
		engine: engine ?? OFFLINE, session, takes: engine !== null && drawing !== null && takesAnswers(session), drawing,
		seq: () => drawing?.seq() ?? null, lost: CARD_LOST, tell: problem => agentFailed(session.id, crew.issue, problem),
	});
	const choices = useRef<HTMLDivElement>(null);
	// A press on a card that just slid under the finger sends nothing.
	const still = useStill(choices, question !== null);
	const press = (key: string) => {
		if (!still()) return;
		board.tell(null);
		answer(key);
	};
	const asks = question !== null || crew.questions.length > 0;
	return (
		<div className={asks ? "worker-screen worker-asks" : "worker-screen"} data-screen-of={session.id} aria-hidden={asks ? undefined : true}>
			{!asks && <pre>{lines}</pre>}
			{question !== null && (
				<div ref={choices}>
					<p className="card-asked">{question.asked}</p>
					<AnswerList question={question} disabled={sending} note={null} answer={press} />
				</div>
			)}
			<CrewQuestions {...crew} />
		</div>
	);
}

/** Each question of `timber crew ask`, oldest first. */
function CrewQuestions({ questions, shown, issue, asking }: CrewProps) {
	return questions.map(question => (
		<CrewAnswer key={`${question.session} ${question.id}`} question={question} asker={question.session === shown ? null : question.name} issue={issue} asking={asking} />
	));
}

/** The answer in hand: what is written, kept on the board, and whether it is on its way. */
function useCrewAnswer({ session, id }: CrewQuestion, issue: string, { engine, board, crewFailed }: CardAsking) {
	const key = `${session} ${id}`;
	const [draft, setDraft] = useState(() => board.draft(key));
	const [sending, setSending] = useState(false);
	const write = (text: string) => {
		setDraft(text);
		board.keepDraft(key, text);
	};
	const send = async (text: string) => {
		if (engine === null || sending || text.trim() === "") return;
		setSending(true);
		board.tell(null);
		const problem = await sendCrewAnswer(engine, { session, id, text });
		setSending(false);
		finish(problem);
	};
	/** What was written goes only once the answer arrived. */
	const finish = (problem: string | null) => {
		if (problem === null) write("");
		else crewFailed(issue, problem);
	};
	return { draft, sending, connected: engine !== null, write, send };
}

function CrewAnswer({ question, asker, issue, asking }: { question: CrewQuestion; asker: string | null; issue: string; asking: CardAsking }) {
	const { draft, sending, connected, write, send } = useCrewAnswer(question, issue, asking);
	const controls = useRef<HTMLDivElement>(null);
	const press = useStillPress(controls, send);
	return <CrewQuestionCard question={question} asker={asker} draft={draft} sending={sending} connected={connected} controls={controls} onDraft={write} onPress={press} />;
}

/** The desktop view's props, and whether there is a desktop to send to. */
export type CrewQuestionCardProps = Pick<CrewQuestionViewProps, "question" | "asker" | "draft" | "sending" | "controls" | "onDraft" | "onPress"> & {
	connected: boolean;
};

export function CrewQuestionCard({ question, asker, draft, sending, connected, controls, onDraft, onPress }: CrewQuestionCardProps) {
	// The field stays on while the connection is away: turning it off would close the keyboard mid-word.
	const off = sending || !connected;
	return (
		<div className="card-crew" role="group" aria-label={`Question from ${question.name}`}>
			{asker !== null && <p className="card-asks-note">Asked by {asker}</p>}
			<p className="card-asked">{question.text}</p>
			{question.waiting === false && <p className="card-asks-note">{NOT_WAITING}</p>}
			<div className="card-crew-answer" ref={controls}>
				{crewChoices(question.text).map((choice, index) => (
					<button key={`${index} ${choice}`} type="button" className="answer" disabled={off} onPointerDown={keepFocus} onClick={() => onPress(choice)}>
						<span className="answer-words">{choice}</span>
					</button>
				))}
				<div className="card-crew-own">
					<textarea rows={2} aria-label="Your answer" placeholder="Your answer" value={draft} disabled={sending} onChange={event => onDraft(event.target.value)} />
					<button type="button" className="button-small" data-crew-send="true" disabled={off || draft.trim() === ""} onPointerDown={keepFocus} onClick={() => onPress(draft)}>Send</button>
				</div>
			</div>
		</div>
	);
}

/** The card of the questions that wait on the orchestrator (issue 1236). The phone has no other tile of it yet. */
export function OrchestratorGroup({ questions, asking }: { questions: readonly CrewQuestion[]; asking: CardAsking }) {
	if (questions.length === 0) return null;
	return (
		<section className="worker-group" data-worker-group="orchestrator" aria-labelledby="workers-orchestrator">
			<h2 id="workers-orchestrator" className="worker-group-name">{ORCHESTRATOR_NAME}</h2>
			<ul className="worker-cards">
				<li className="worker-card highlighted" data-card={ORCHESTRATOR_CARD_KEY} aria-label={`${ORCHESTRATOR_NAME}: ${ASKS_WORDS}`}>
					<div className="worker-head"><span className="worker-issue">{ASKS_WORDS}</span></div>
					<div className="worker-screen worker-asks"><CrewQuestions questions={questions} shown={null} issue={ORCHESTRATOR_NAME} asking={asking} /></div>
				</li>
			</ul>
		</section>
	);
}
