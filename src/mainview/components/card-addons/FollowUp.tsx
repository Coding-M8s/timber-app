import { type KeyboardEvent, type Ref, useEffect, useRef, useState } from "react";
import type { FollowUpAnswer, FollowUpChange, FollowUpSend, FollowUpView } from "../../../shared/follow-up";
import { resetText } from "../../agent-usage-format";
import { useAppState, useStore } from "../../store/react";
import type { CardAddOnProps } from "./card-addon";
import { useStill } from "./still";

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

/** The follow-ups that wait for a worker, on its card, and the field to write one (issue 1239). */
export function FollowUpAddOn({ repository, worker }: CardAddOnProps) {
	const store = useStore();
	const state = useAppState();
	useEffect(() => {
		void store.readFollowUps(repository);
	}, [store, repository]);
	const worktree = worker.worktree.path;
	const waiting = (state.followUps[repository] ?? []).filter(each => each.worktree === worktree);
	const session = worker.session?.id ?? null;
	if (session === null && waiting.length === 0) return null;
	return <WorkerFollowUps repository={repository} worktree={worktree} session={session} waiting={waiting} />;
}

interface WorkerFollowUpsProps {
	repository: string;
	worktree: string;
	session: string | null;
	waiting: readonly FollowUpView[];
}

/** The draft and what was last refused, over the changes the card asks for. */
function useFollowUps({ repository, worktree, session }: WorkerFollowUpsProps) {
	const store = useStore();
	const [draft, setDraft] = useState(() => store.followUpDraft(worktree));
	// A card with words in hand is open, as after another session started there.
	const [open, setOpen] = useState(() => draft !== "");
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const write = (text: string) => {
		setDraft(text);
		store.keepFollowUpDraft(worktree, text);
	};
	const change = async (one: FollowUpChange): Promise<FollowUpAnswer> => {
		setBusy(true);
		setFailure(null);
		const answer = await store.changeFollowUp({ repository, change: one });
		setBusy(false);
		if (answer.outcome === "refused") setFailure(answer.message);
		return answer;
	};
	const add = async () => {
		if (busy || draft.trim() === "") return;
		const answer = await change({ kind: "add", worktree, session, text: draft });
		if (answer.outcome !== "done") return;
		write("");
		setOpen(false);
	};
	return { draft, open, busy, failure, write, setOpen, change, add };
}

function WorkerFollowUps(props: WorkerFollowUpsProps) {
	const { draft, open, busy, failure, write, setOpen, change, add } = useFollowUps(props);
	const controls = useRef<HTMLDivElement>(null);
	// As for a question's choices: a press on a card that just slid under the pointer sends nothing.
	const still = useStill(controls, true);
	return (
		<FollowUpsView
			waiting={props.waiting} canWrite={props.session !== null} open={open} draft={draft} busy={busy} failure={failure} controls={controls}
			onOpen={setOpen} onDraft={write} onAdd={() => void add()}
			onChange={one => one.kind !== "send" || still() ? change(one) : Promise.resolve({ outcome: "done" })}
		/>
	);
}

export interface FollowUpsViewProps {
	waiting: readonly FollowUpView[];
	/** Whether the card has an agent session to write to. */
	canWrite: boolean;
	open: boolean;
	draft: string;
	busy: boolean;
	failure: string | null;
	controls?: Ref<HTMLDivElement>;
	onOpen: (open: boolean) => void;
	onDraft: (text: string) => void;
	onAdd: () => void;
	onChange: (change: WaitingChange) => Promise<FollowUpAnswer>;
}

/** A change to a message that waits. */
type WaitingChange = Exclude<FollowUpChange, { kind: "add" }>;

/** Enter sends; Shift+Enter, and an Enter that ends an input method's composing, are typing. */
const onEnter = (run: () => void) => (event: KeyboardEvent<HTMLTextAreaElement>) => {
	if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
	event.preventDefault();
	run();
};

export function FollowUpsView({ waiting, canWrite, open, draft, busy, failure, controls, onOpen, onDraft, onAdd, onChange }: FollowUpsViewProps) {
	return (
		<div className="card-question follow-ups" role="group" aria-label={FOLLOW_UP_TEXT.group} ref={controls}>
			{waiting.map(followUp => <WaitingFollowUp key={followUp.id} followUp={followUp} busy={busy} onChange={onChange} />)}
			{open && (
				<div className="follow-up-write">
					<textarea className="field-input" rows={3} autoFocus aria-label={FOLLOW_UP_TEXT.field} placeholder={FOLLOW_UP_TEXT.placeholder} value={draft} disabled={busy} onChange={event => onDraft(event.target.value)} onKeyDown={onEnter(onAdd)} />
					<div className="follow-up-buttons">
						<button type="button" className="button" onClick={() => onOpen(false)}>{FOLLOW_UP_TEXT.cancel}</button>
						<button type="button" className="button primary" disabled={busy || draft.trim() === ""} onClick={onAdd}>{FOLLOW_UP_TEXT.send}</button>
					</div>
				</div>
			)}
			{!open && canWrite && <button type="button" className="button follow-up-open" onClick={() => onOpen(true)}>{FOLLOW_UP_TEXT.open}</button>}
			{failure !== null && <p className="card-question-note" role="alert">{failure}</p>}
		</div>
	);
}

interface WaitingFollowUpProps {
	followUp: FollowUpView;
	busy: boolean;
	onChange: FollowUpsViewProps["onChange"];
}

/**
 * Leave a message's field: save the new words, if any, and only then hold it
 * no longer than before, so words that were refused never let the old ones
 * go. Answers whether the field may close.
 */
export async function saveEdit(id: string, before: { text: string; held: boolean }, next: string | null, change: FollowUpsViewProps["onChange"]): Promise<boolean> {
	if (next !== null && next !== before.text && (await change({ kind: "edit", id, text: next })).outcome !== "done") return false;
	if (!before.held) await change({ kind: "hold", id, held: false });
	return true;
}

/** What says who a waiting message is from, before why it waits. */
const FROM_WORDS: Record<FollowUpView["from"], string> = { person: "", orchestrator: `${FOLLOW_UP_TEXT.fromOrchestrator} `, checks: `${FOLLOW_UP_TEXT.fromChecks} `, review: `${FOLLOW_UP_TEXT.fromReview} ` };

/** One message that waits: its words, why it waits, and what can be done with it. Editing one holds it. */
function WaitingFollowUp({ followUp, busy, onChange }: WaitingFollowUpProps) {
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
						<button type="button" className="button" disabled={off} onClick={startEdit}>{FOLLOW_UP_TEXT.edit}</button>
						{!held && <button type="button" className="button" disabled={off} onClick={() => void onChange({ kind: "hold", id, held: true })}>{FOLLOW_UP_TEXT.hold}</button>}
						{send !== null && <button type="button" className="button primary" disabled={off} onClick={() => void onChange({ kind: "send", id, paste: send === "paste" })}>{SEND_WORDS[send]}</button>}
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
