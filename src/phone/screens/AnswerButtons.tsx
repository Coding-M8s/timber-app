import { useState } from "react";
import { type AgentQuestionProps, useAgentQuestion } from "../../mainview/use-agent-question";
import type { AgentQuestion } from "../../shared/agent-question";
import type { TextSizeStore } from "../platform";
import { readSwitch } from "../terminal-switches";
import { keepFocus } from "./KeyBar";

/** The choices of the question an agent waits on, over the key row (issue 1163, see docs/phone.md). Nothing while the switch in Settings is off. */
export function AnswerButtons({ store, ...props }: AgentQuestionProps & { store: TextSizeStore | undefined }) {
	const [on] = useState(() => readSwitch(store?.get()));
	return on ? <Answers {...props} /> : null;
}

function Answers(props: AgentQuestionProps) {
	const { question, sending, note, answer } = useAgentQuestion(props);
	return <AnswerList question={question} disabled={sending} note={note} answer={answer} />;
}

export function AnswerList({ question, disabled, note, answer }: { question: AgentQuestion | null; disabled: boolean; note: string | null; answer: (key: string) => void }) {
	return (
		<>
			{note !== null && <p className="answer-note" role="status">{note}</p>}
			{question !== null && (
				// Drawn anew for each question, so a finger that went down on one never picks from the next.
				<div key={question.id} className="answers" role="group" aria-label="Answers">
					{question.choices.map(({ key, label, detail }) => (
						<button key={key} type="button" className="answer" data-answer={key} disabled={disabled} onPointerDown={keepFocus} onClick={() => answer(key)}>
							<span className="answer-key" aria-hidden="true">{key}</span>
							<span className="answer-words">
								<span>{label}</span>
								{detail !== "" && <span className="answer-detail">{detail}</span>}
							</span>
						</button>
					))}
				</div>
			)}
		</>
	);
}
