import type { ListedBot } from "../../shared/bots";
import { describeBotApproval, describeBotChangedWhileApproving } from "../bots-format";
import { useStore, useSubmission } from "../store/react";
import type { SubmissionOutcome, SubmissionState } from "../store/submission";
import { OperationDialog } from "./OperationDialog";

export interface ApproveBotViewProps {
	bot: ListedBot;
	/** The bot's file as read while the pair of digests held, or null when it could not be read. */
	text: string | null;
	/** Why the file could not be read; then it cannot be approved. */
	problem: string | null;
	submission: SubmissionState;
	onApprove: () => void;
	onClose: () => void;
}

/**
 * The question before a bot first runs on this machine, or after its file or
 * workflow settings changed: the file exactly as read, and what else the
 * approval covers. Approve is never the default: focus starts on Cancel, and
 * Enter does not approve. A file that could not be read cannot be approved.
 */
export function ApproveBotView({ bot, text, problem, submission, onApprove, onClose }: ApproveBotViewProps) {
	const words = describeBotApproval(bot);
	return (
		<OperationDialog
			kind="approve-bot"
			title={words.title}
			command={text ?? ""}
			commandLabel={bot.path}
			submission={submission}
			submitLabel={words.submit}
			runningLabel={`Approving ${bot.name}`}
			failureTitle={`${bot.name} was not approved and turned on`}
			canSubmit={text !== null}
			destructive
			onSubmit={onApprove}
			onClose={onClose}
		>
			<p className="dialog-note">{words.text}</p>
			<p className="field-hint">{words.covers}</p>
			{problem !== null && <p className="dialog-note" role="alert">{problem}</p>}
		</OperationDialog>
	);
}

/** The approval of one bot, with the pair of digests its file was read under. */
export function ApproveBotDialog({ request }: { request: { repository: string; bot: ListedBot; text: string | null; problem: string | null } }) {
	const store = useStore();
	// The store closes the dialog once the approval is saved.
	const { submission, state } = useSubmission(() => {});
	return (
		<ApproveBotView
			bot={request.bot}
			text={request.text}
			problem={request.problem}
			submission={state}
			onApprove={() => {
				if (request.text === null) return;
				void submission.submit(async (): Promise<SubmissionOutcome> => {
					const result = await store.approveAndTurnOnBot(request.repository, request.bot);
					if (!result.ok) return { ok: false, failure: { command: null, diagnostic: result.message, output: null } };
					if (result.changed) return { ok: true, toast: describeBotChangedWhileApproving(request.bot.name), problem: true };
					return { ok: true, toast: `${request.bot.name} is approved and on.` };
				});
			}}
			onClose={() => store.closeDialog()}
		/>
	);
}
