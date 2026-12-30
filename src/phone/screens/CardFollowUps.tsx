import { useRef, useState } from "react";
import { useStill } from "../../mainview/components/card-addons/still";
import { FOLLOW_UP_TEXT, type WaitingChange, WaitingFollowUp } from "../../mainview/components/card-addons/WaitingFollowUp";
import type { FollowUpAnswer, FollowUpView } from "../../shared/follow-up";
import { pressFollowUp } from "../follow-up-send";
import type { CardAsking } from "./CardQuestions";

/** The messages that wait for a repository's workers (issue 1529). */
export interface WaitingMessages {
	repository: string;
	followUps: readonly FollowUpView[];
}

/** Said in place of an answer: what went wrong is told over the cards, so the message only has to stay as it is. */
const TOLD: FollowUpAnswer = { outcome: "done" };

/**
 * A worker's waiting messages on its card: the desktop's own, with Send and Remove, each sent once. A press on a
 * card that just slid under the finger does nothing, since either button loses or types something.
 */
export function CardFollowUps({ waiting: { repository, followUps }, issue, asking }: { waiting: WaitingMessages; issue: string; asking: CardAsking }) {
	const { engine, board, crewFailed } = asking;
	const [busy, setBusy] = useState(false);
	const controls = useRef<HTMLDivElement>(null);
	const still = useStill(controls, true);
	const change = async (one: WaitingChange): Promise<FollowUpAnswer> => {
		// With no engine the buttons are off.
		if (engine === null || busy || !still()) return TOLD;
		setBusy(true);
		await pressFollowUp({ engine, board, failed: problem => crewFailed(issue, problem) }, repository, one);
		setBusy(false);
		return TOLD;
	};
	return (
		<div className="follow-ups" role="group" aria-label={FOLLOW_UP_TEXT.group} ref={controls}>
			{followUps.map(followUp => <WaitingFollowUp key={followUp.id} followUp={followUp} busy={busy || engine === null} editable={false} onChange={change} />)}
		</div>
	);
}
