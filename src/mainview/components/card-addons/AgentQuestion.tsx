import { type Ref, useRef } from "react";
import type { AgentQuestion } from "../../../shared/agent-question";
import type { TerminalSession } from "../../../shared/terminal";
import { useStore } from "../../store/react";
import { useAgentQuestion } from "../../use-agent-question";
import type { CardAddOnProps, CardScreen } from "./card-addon";
import { useStill } from "./still";

/** Said when no word came back after a press: the answer may have gone in. */
const LOST = "Timber did not hear whether the answer arrived. Open the session to check.";

/**
 * Whether the session takes an answer: it runs, and the app has no prompt of
 * its own still to type into it, while which the main process refuses one
 * (`whyNoAnswer` in ../../../shared/terminal-answer.ts).
 */
export const takesAnswers = (session: Pick<TerminalSession, "state" | "prompt">) => session.state.kind === "running" && session.prompt?.state !== "pending";

/** The question a worker's agent waits on, on its card, with a button for each choice (issue 1228). */
export function AgentQuestionAddOn({ worker, screen }: CardAddOnProps) {
	return worker.session === null ? null : <WorkerQuestion session={worker.session} screen={screen} />;
}

function WorkerQuestion({ session, screen }: { session: TerminalSession; screen: CardScreen | null }) {
	const store = useStore();
	const { question, sending, note, answer } = useAgentQuestion({
		engine: store, session, takes: takesAnswers(session), drawing: screen, seq: () => screen?.seq() ?? null, lost: LOST,
	});
	const choices = useRef<HTMLDivElement>(null);
	const still = useStill(choices, question !== null);
	const press = (key: string) => {
		if (still()) answer(key);
	};
	return <CardQuestion question={question} disabled={sending} note={note} choices={choices} answer={press} />;
}

export interface CardQuestionProps {
	question: AgentQuestion | null;
	/** An answer is on its way. */
	disabled: boolean;
	/** Why the last press sent nothing, or null. */
	note: string | null;
	/** The element the buttons are in. */
	choices?: Ref<HTMLDivElement>;
	answer: (key: string) => void;
}

export function CardQuestion({ question, disabled, note, choices, answer }: CardQuestionProps) {
	if (question === null && note === null) return null;
	return (
		<div className="card-question">
			{note !== null && <p className="card-question-note" role="status">{note}</p>}
			{question !== null && (
				// Drawn anew for each question, so a press that began on one never picks from the next.
				<div key={question.id} className="card-question-shown" role="group" aria-label="Answers">
					<p className="card-question-asked">{question.asked}</p>
					<div className="card-question-choices" ref={choices}>
						{question.choices.map(({ key, label, detail }) => (
							<button key={key} type="button" className="card-answer" data-answer={key} disabled={disabled} onClick={() => answer(key)}>
								<span className="card-answer-key" aria-hidden="true">{key}</span>
								<span className="card-answer-words">
									<span>{label}</span>
									{detail !== "" && <span className="card-answer-detail">{detail}</span>}
								</span>
							</button>
						))}
					</div>
				</div>
			)}
		</div>
	);
}
