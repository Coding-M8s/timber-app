import { type KeyboardEvent, type Ref, useRef, useState } from "react";
import { type CrewQuestion, crewChoices } from "../../../shared/crew";
import { useStore } from "../../store/react";
import type { CardAddOnProps } from "./card-addon";
import { useStill } from "./still";

/** Said under a question whose `timber crew ask` gave up waiting, or was not seen. */
export const NOT_WAITING = "The agent is not waiting right now. It gets your answer when it asks again.";

/** The questions a worker's agents asked with `timber crew ask`, on its card (issue 1235). */
export function CrewQuestionAddOn({ worker }: CardAddOnProps) {
	return <CrewQuestions questions={worker.questions} shown={worker.session?.id ?? null} />;
}

/** Each question, oldest first. `shown` is the session whose screen the tile has: one asked from another session says which. */
export function CrewQuestions({ questions, shown }: { questions: readonly CrewQuestion[]; shown: string | null }) {
	return questions.map(question => <WaitingQuestion key={`${question.session} ${question.id}`} question={question} asker={question.session === shown ? null : question.name} />);
}

/** The answer in hand: what is written, whether it is on its way, and why the last one was not taken. */
function useCrewAnswer({ session, id }: CrewQuestion) {
	const store = useStore();
	const [draft, setDraft] = useState(() => store.crewDraft(id));
	const [sending, setSending] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const write = (text: string) => {
		setDraft(text);
		store.keepCrewDraft(id, text);
	};
	const send = async (text: string) => {
		if (sending || text.trim() === "") return;
		setSending(true);
		setFailure(null);
		const result = await store.answerCrewQuestion({ session, id, text });
		setSending(false);
		if (result.outcome === "refused") setFailure(result.message);
	};
	return { draft, sending, failure, write, send };
}

function WaitingQuestion({ question, asker }: { question: CrewQuestion; asker: string | null }) {
	const { draft, sending, failure, write, send } = useCrewAnswer(question);
	const controls = useRef<HTMLDivElement>(null);
	// As for a terminal's question (issue 1228): a press on a card that just slid under the pointer sends nothing.
	const still = useStill(controls, true);
	const press = (text: string) => {
		if (still()) void send(text);
	};
	return (
		<CrewQuestionView question={question} asker={asker} draft={draft} sending={sending} failure={failure} controls={controls} onDraft={write} onPress={press} onEnter={() => void send(draft)} />
	);
}

export interface CrewQuestionViewProps {
	question: CrewQuestion;
	/** The session that asked, when the tile shows another one's screen. */
	asker: string | null;
	draft: string;
	sending: boolean;
	failure: string | null;
	/** The element the buttons and the field are in. */
	controls?: Ref<HTMLDivElement>;
	onDraft: (text: string) => void;
	onPress: (text: string) => void;
	onEnter: () => void;
}

export function CrewQuestionView({ question, asker, draft, sending, failure, controls, onDraft, onPress, onEnter }: CrewQuestionViewProps) {
	// Enter sends; Shift+Enter, and an Enter that ends an input method's composing, are typing.
	const typed = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
		event.preventDefault();
		onEnter();
	};
	return (
		<div className="card-question crew-question" role="group" aria-label={`Question from ${question.name}`}>
			{asker !== null && <p className="card-question-note">Asked by {asker}</p>}
			<div className="crew-question-text" tabIndex={0}>{question.text}</div>
			{question.waiting === false && <p className="card-question-note">{NOT_WAITING}</p>}
			<div className="crew-question-answer" ref={controls}>
				<div className="card-question-choices">
					{crewChoices(question.text).map((choice, index) => (
						<button key={`${index} ${choice}`} type="button" className="card-answer" disabled={sending} onClick={() => onPress(choice)}>
							<span className="card-answer-words">{choice}</span>
						</button>
					))}
				</div>
				<textarea className="field-input" rows={2} aria-label="Your answer" placeholder="Your answer" value={draft} disabled={sending} onChange={event => onDraft(event.target.value)} onKeyDown={typed} />
				<button type="button" className="button crew-question-send" disabled={sending || draft.trim() === ""} onClick={() => onPress(draft)}>Send</button>
			</div>
			{failure !== null && <p className="card-question-note" role="alert">{failure}</p>}
		</div>
	);
}
