import { useEffect, useState } from "react";
import type { Repository } from "../../shared/model";
import { PICKER_TEXT } from "../orchestrator-pick-format";
import { type Plan, type Planned, askedOf, dialogWords, planned } from "../orchestrator-pick-plan";
import { useAppState, useStore, useSubmission } from "../store/react";
import type { SubmissionOutcome } from "../store/submission";
import { OperationDialog } from "./OperationDialog";
import { pickerOf } from "./OrchestratorPicker";
import { useSleepingSessions } from "./use-sleeping-sessions";

/** `planned` over what the store holds now, with the command of a sleeping chat once it is read. */
function usePlanned(repository: Repository, chat: string | null): Planned & { planWaits: boolean } {
	const state = useAppState();
	const store = useStore();
	const list = pickerOf(state, repository.path);
	const { old, asleep } = askedOf(list, chat);
	const sleeping = useSleepingSessions(store, repository.path, list.primary?.path ?? repository.path, asleep);
	return { ...planned(repository, chat, { ...list, old }, index => sleeping.get(index)), planWaits: list.view?.proposed != null };
}

/** What happens: who leads, what waits, and the message that is sent. */
function PlanBody({ plan, planWaits, why }: { plan: Plan | null; planWaits: boolean; why: string | null }) {
	return (
		<>
			{plan !== null && (
				<>
					<p className="dialog-note">{plan.leads}</p>
					{planWaits && <p className="dialog-note">{PICKER_TEXT.planWaits}</p>}
					<SentMessage heading={plan.heading} message={plan.message} />
				</>
			)}
			{why !== null && <p className="dialog-note" role="status">{why}</p>}
		</>
	);
}

function SentMessage({ heading, message }: { heading: string; message: string | null }) {
	return message !== null && (
		<div>
			<p className="dialog-note">{heading}</p>
			<pre className="dialog-command plan-message" aria-label="Message that will be sent">{message}</pre>
		</div>
	);
}

/** Carries out the plan pressed, keeping it shown meanwhile, though the list moves on with it. */
function usePick(repository: Repository, current: Planned) {
	const store = useStore();
	const { submission, state } = useSubmission(() => store.closeDialog());
	const [sent, setSent] = useState<Plan | null>(null);
	const { plan, why } = sent === null ? current : { plan: sent, why: null };
	const submit = () => {
		if (plan === null) return;
		setSent(plan);
		void submission.submit(async (): Promise<SubmissionOutcome> => {
			const failed = await store.pickOrchestrator(repository.path, plan.choice, plan.message);
			if (failed === null) return { ok: true, toast: PICKER_TEXT.done(plan.name, repository.name) };
			setSent(null);
			return { ok: false, failure: { command: null, diagnostic: failed, output: null } };
		});
	};
	return { plan, why, submission: state, submit, ready: plan !== null && why === null && plan.command !== null };
}

/**
 * Pick a chat as the orchestrator, or start a new one (issue 1557): what
 * happens, the message the chat is sent and the command that runs are shown
 * before the press.
 */
export function PickOrchestratorDialog({ repository, chat }: { repository: Repository; chat: string | null }) {
	const store = useStore();
	const current = usePlanned(repository, chat);
	const { plan, why, submission, submit, ready } = usePick(repository, current);
	useEffect(() => {
		void store.locateAgents();
	}, [store]);
	return (
		<OperationDialog
			kind="pick-orchestrator"
			{...dialogWords(chat, plan)}
			submission={submission}
			runningLabel={PICKER_TEXT.make}
			failureTitle={PICKER_TEXT.failed}
			canSubmit={ready}
			onSubmit={submit}
			onClose={() => store.closeDialog()}
		>
			<PlanBody plan={plan} planWaits={current.planWaits} why={why} />
		</OperationDialog>
	);
}
