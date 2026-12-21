import { useState } from "react";
import type { BotTemplate } from "../../shared/bots";
import { BOT_TEMPLATE_WORDS, NEW_BOT_TEMPLATES, newBotCommand, newBotNameProblem } from "../bots-format";
import { useAppState, useStore, useSubmission } from "../store/react";
import type { SubmissionOutcome } from "../store/submission";
import { OperationDialog } from "./OperationDialog";

/**
 * New bot: one of Timber's templates and a name. Timber writes
 * `.timber/bots/<name>.md` in the primary checkout (`timber __app-bot new`),
 * shown before it runs; then the file opens in the primary checkout's File
 * tab, to change it there. A new bot is off until the person turns it on.
 */
export function NewBotDialog({ repository }: { repository: string }) {
	const store = useStore();
	const state = useAppState();
	const name = state.repositories.find(candidate => candidate.path === repository)?.name ?? repository;
	const [template, setTemplate] = useState<BotTemplate>(NEW_BOT_TEMPLATES[0]!);
	const [botName, setBotName] = useState("");
	// The store closes the dialog itself once the file is written, before it opens the file, which may ask about unsaved edits.
	const { submission, state: submissionState } = useSubmission(() => {});
	const problem = newBotNameProblem(botName);

	const run = () => {
		if (problem !== null) return;
		const typed = botName.trim();
		void submission.submit(async (): Promise<SubmissionOutcome> => {
			const result = await store.createBot(repository, template, typed);
			if (!result.ok) return { ok: false, failure: { command: newBotCommand(template, typed), diagnostic: result.message, output: null } };
			return { ok: true, toast: `${typed} written to .timber/bots. It is off until you turn it on.` };
		});
	};

	return (
		<OperationDialog
			kind="new-bot"
			title={`New bot in ${name}`}
			command={newBotCommand(template, botName.trim())}
			commandLabel="Timber command"
			submission={submissionState}
			submitLabel="Write bot"
			runningLabel="Writing the bot"
			failureTitle="The bot was not written"
			canSubmit={problem === null}
			onSubmit={run}
			onClose={() => store.closeDialog()}
		>
			<fieldset className="review-agents bots-templates">
				<legend className="field-label">Template</legend>
				{NEW_BOT_TEMPLATES.map(option => (
					<label key={option} className="review-agent bots-template">
						<input
							type="radio"
							name="bot-template"
							value={option}
							checked={option === template}
							onChange={() => {
								setTemplate(option);
								submission.clearFailure();
							}}
						/>
						<span className="review-agent-name">{BOT_TEMPLATE_WORDS[option].label}</span>
						<span className="review-agent-state">{BOT_TEMPLATE_WORDS[option].description}</span>
					</label>
				))}
			</fieldset>
			<label className="field">
				<span className="field-label">Name</span>
				<input
					className="field-input"
					name="bot-name"
					value={botName}
					spellCheck={false}
					autoComplete="off"
					maxLength={40}
					onChange={event => {
						setBotName(event.target.value);
						submission.clearFailure();
					}}
				/>
				<span className="field-hint">Timber writes .timber/bots/&lt;name&gt;.md. Commit it to share the bot with the team.</span>
			</label>
		</OperationDialog>
	);
}
