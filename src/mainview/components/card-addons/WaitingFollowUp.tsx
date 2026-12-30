import { type KeyboardEvent, useState } from "react";
import type { FollowUpAnswer, FollowUpChange, FollowUpSend, FollowUpView } from "../../../shared/follow-up";
import { resetText } from "../../agent-usage-format";

/** One waiting message, as the desktop's card and the phone's (issue 1529) both show it. No store here: the phone has none. */

export const FOLLOW_UP_TEXT = {
	group: "Follow-ups",
	open: "Follow up",
	field: "Follow-up",
	placeholder: "What should this worker do next?",
	fromOrchestrator: "From the orchestrator.",
	fromChecks: "About a failing check.",
	fromReview: "From the review.",
	send: "Send",
	cancel: "Cancel",
	edit: "Edit",
	save: "Save",
	hold: "Hold",
	remove: "Remove",
} as const;

/** What Send is called on a message that waits. */
export const SEND_WORDS: Record<Exclude<FollowUpSend, null>, string> = { send: "Send now", paste: "Type without Enter", again: "Send again" };

/** A change to a message that waits. */
export type WaitingChange = Exclude<FollowUpChange, { kind: "add" }>;

/** Enter sends; Shift+Enter, and an Enter that ends an input method's composing, are typing. */
export const onEnter = (run: () => void) => (event: KeyboardEvent<HTMLTextAreaElement>) => {
	if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
	event.preventDefault();
	run();
};

type ChangeWaiting = (change: WaitingChange) => Promise<FollowUpAnswer>;

interface WaitingFollowUpProps {
	followUp: FollowUpView;
	busy: boolean;
	/** Whether it can be edited and held: not on the phone, which offers Send and Remove. */
	editable?: boolean;
	onChange: ChangeWaiting;
}

/**
 * Leave a message's field: save the new words, if any, and only then hold it
 * no longer than before, so words that were refused never let the old ones
 * go. Answers whether the field may close.
 */
export async function saveEdit(id: string, before: { text: string; held: boolean }, next: string | null, change: ChangeWaiting): Promise<boolean> {
	if (next !== null && next !== before.text && (await change({ kind: "edit", id, text: next })).outcome !== "done") return false;
	if (!before.held) await change({ kind: "hold", id, held: false });
	return true;
}

/** What a press of the Send button asks for, by what it is called. */
const sendChange = (id: string, send: Exclude<FollowUpSend, null>): WaitingChange =>
	({ kind: "send", id, paste: send === "paste", ...(send === "again" ? { again: true } : {}) });

/** What says who a waiting message is from, before why it waits. */
const FROM_WORDS: Record<FollowUpView["from"], string> = { person: "", orchestrator: `${FOLLOW_UP_TEXT.fromOrchestrator} `, checks: `${FOLLOW_UP_TEXT.fromChecks} `, review: `${FOLLOW_UP_TEXT.fromReview} ` };

/** One message that waits: its words, why it waits, and what can be done with it. Editing one holds it. */
export function WaitingFollowUp({ followUp, busy, editable = true, onChange }: WaitingFollowUpProps) {
	const { id, text, reason, send, held, sending, from } = followUp;
	const [edit, setEdit] = useState<{ text: string; held: boolean } | null>(null);
	const off = busy || sending;
	const startEdit = () => {
		setEdit({ text, held });
		if (!held) void onChange({ kind: "hold", id, held: true });
	};
	const endEdit = async (next: string | null) => {
		if (await saveEdit(id, { text, held: edit?.held ?? held }, next, onChange)) setEdit(null);
	};
	return (
		<div className="follow-up">
			{edit === null
				? <div className="follow-up-text" tabIndex={0}>{text}</div>
				: <textarea className="field-input" rows={3} autoFocus aria-label={FOLLOW_UP_TEXT.field} value={edit.text} onChange={event => setEdit({ ...edit, text: event.target.value })} onKeyDown={onEnter(() => void endEdit(edit.text))} />}
			<p className="card-question-note" role="status">{FROM_WORDS[from]}{reason}{followUp.notBefore === undefined ? "" : ` ${resetText(followUp.notBefore, Date.now())}.`}</p>
			<div className="follow-up-buttons">
				{edit === null ? (
					<>
						<button type="button" className="button" disabled={off} onClick={() => void onChange({ kind: "remove", id })}>{FOLLOW_UP_TEXT.remove}</button>
						{editable && <button type="button" className="button" disabled={off} onClick={startEdit}>{FOLLOW_UP_TEXT.edit}</button>}
						{editable && !held && <button type="button" className="button" disabled={off} onClick={() => void onChange({ kind: "hold", id, held: true })}>{FOLLOW_UP_TEXT.hold}</button>}
						{send !== null && <button type="button" className="button primary" disabled={off} onClick={() => void onChange(sendChange(id, send))}>{SEND_WORDS[send]}</button>}
					</>
				) : (
					<>
						<button type="button" className="button" onClick={() => void endEdit(null)}>{FOLLOW_UP_TEXT.cancel}</button>
						<button type="button" className="button primary" disabled={edit.text.trim() === ""} onClick={() => void endEdit(edit.text)}>{FOLLOW_UP_TEXT.save}</button>
					</>
				)}
			</div>
		</div>
	);
}
