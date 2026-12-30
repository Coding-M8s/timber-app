import { type Ref, useEffect, useRef, useState } from "react";
import type { FollowUpAnswer, FollowUpChange, FollowUpView } from "../../../shared/follow-up";
import { useAppState, useStore } from "../../store/react";
import type { CardAddOnProps } from "./card-addon";
import { useStill } from "./still";
import { FOLLOW_UP_TEXT, type WaitingChange, WaitingFollowUp, onEnter } from "./WaitingFollowUp";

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
