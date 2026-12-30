import type { WaitingChange } from "../mainview/components/card-addons/WaitingFollowUp";
import type { PhoneEngine } from "../shared/phone/methods";
import { sent } from "./dispatch-send";
import type { PhoneOrchestration } from "./orchestration-reads";

/** Said when no word came back after Send or Remove: it may have been done. A second press finds the message gone, or being typed, so nothing is typed twice. */
export const FOLLOW_UP_LOST = "The phone did not hear whether the message went. Look at the card before you try again.";

/** Where a press on a waiting message goes, and where it is said that it was not done. */
export interface FollowUpPress {
	engine: Pick<PhoneEngine, "changeFollowUp">;
	board: Pick<PhoneOrchestration, "tell" | "rereadFollowUps">;
	/** Say over the cards why. */
	failed: (problem: string) => void;
}

/**
 * Sends a waiting message, or removes it (issue 1529), once, as a dispatch is
 * sent (./dispatch-send.ts). Where that was not done, or nobody said, it is
 * told over the cards and the list is read again.
 */
export async function pressFollowUp({ engine, board, failed }: FollowUpPress, repository: string, change: WaitingChange): Promise<void> {
	// The phone's card offers these two alone.
	if (change.kind !== "send" && change.kind !== "remove") return;
	board.tell(null);
	const result = await sent(engine.changeFollowUp({ repository, change }));
	if (result.outcome === "done") return;
	failed(result.outcome === "unknown" ? FOLLOW_UP_LOST : result.message);
	void board.rereadFollowUps();
}
