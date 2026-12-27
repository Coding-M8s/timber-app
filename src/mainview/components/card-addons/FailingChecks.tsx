import { type Ref, useId } from "react";
import type { CheckReturnView } from "../../../shared/check-return";
import { useAppState, useStore } from "../../store/react";
import type { CardAddOnProps } from "./card-addon";
import { useCardPress } from "./still";

export const FAILING_CHECKS_TEXT = {
	group: "Failing checks",
	send: "Send failing checks",
} as const;

/** What happens with a worker's failing checks, on its card, and the button to send them (issue 1246). */
export function FailingChecksAddOn({ repository, worker }: CardAddOnProps) {
	const view = useAppState().checkViews[repository]?.find(each => each.worktree === worker.worktree.path);
	if (view === undefined) return null;
	return <WorkerChecks repository={repository} view={view} session={worker.session?.id ?? null} />;
}

interface WorkerChecksProps {
	repository: string;
	view: CheckReturnView;
	session: string | null;
}

function WorkerChecks({ repository, view, session }: WorkerChecksProps) {
	const store = useStore();
	const { busy, failure, controls, press } = useCardPress();
	const send = () => press(() => store.changeFollowUp({ repository, change: { kind: "checks", worktree: view.worktree, session } }));
	return <FailingChecksView view={view} canPress={session !== null} busy={busy} failure={failure} controls={controls} onSend={() => void send()} />;
}

export interface FailingChecksViewProps {
	view: CheckReturnView;
	/** Whether the card has an agent session to send to. */
	canPress: boolean;
	busy: boolean;
	failure: string | null;
	controls?: Ref<HTMLDivElement>;
	onSend: () => void;
}

export function FailingChecksView({ view, canPress, busy, failure, controls, onSend }: FailingChecksViewProps) {
	const command = useId();
	const button = view.canSend && canPress;
	return (
		<div className="card-question" role="group" aria-label={FAILING_CHECKS_TEXT.group} ref={controls}>
			<p className="card-question-note" role="status">{view.words}</p>
			{button && <button type="button" className="button" disabled={busy} title={view.command} aria-describedby={command} onClick={onSend}>{FAILING_CHECKS_TEXT.send}</button>}
			{button && <span id={command} className="visually-hidden">{view.command === "" ? "" : `Runs: ${view.command}`}</span>}
			{failure !== null && <p className="card-question-note" role="alert">{failure}</p>}
		</div>
	);
}
