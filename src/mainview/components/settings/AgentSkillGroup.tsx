import { useContext, useId, useState } from "react";
import type { AgentSkillAction, AgentSkillResult, AgentSkillView } from "../../../shared/agent-skill";
import { AGENT_SKILL_DESCRIPTION, describeAgentSkill } from "../../agent-skill-format";
import { TimberFailureDetails } from "../TimberFailureDetails";
import { SettingsGroup, SettingsRows } from "./SettingsSection";
import { SettingsSavingContext } from "./settings-saving";

/** What ran last, and how it went. */
interface RunResult {
	action: AgentSkillAction;
	result: AgentSkillResult;
}

export interface AgentSkillGroupProps {
	/** The skill as last read (`AppState.agentSkill`). Nothing is drawn while it is null or unsupported. */
	view: AgentSkillView | null;
	/** Run the command shown, and answer how it went. */
	onRun: (action: AgentSkillAction) => Promise<AgentSkillResult>;
	/** How the last run went and what it ran, for tests to draw a state. Kept by the group otherwise. */
	initialResult?: RunResult | null;
}

/**
 * "Agent skill" in Settings, Agents (issue 687): each target's state as
 * `timber skills status --json` says it, one line per Claude Code Config
 * folder (issue 776), and Install, Update, or Remove, each with the
 * commands it runs shown above it. Timber writes the files.
 */
export function AgentSkillGroup({ view, onRun, initialResult = null }: AgentSkillGroupProps) {
	const { reportSaving } = useContext(SettingsSavingContext);
	const [running, setRunning] = useState<AgentSkillAction | null>(null);
	const [last, setLast] = useState<RunResult | null>(initialResult);
	const idPrefix = useId();
	const model = describeAgentSkill(view);
	if (model === null) return null;

	const run = async (action: AgentSkillAction) => {
		setRunning(action);
		setLast(null);
		// Settings stays open while Timber writes.
		reportSaving(true);
		try {
			setLast({ action, result: await onRun(action) });
		} finally {
			reportSaving(false);
			setRunning(null);
		}
	};

	return (
		<SettingsGroup title="Agent skill" description={AGENT_SKILL_DESCRIPTION}>
			<SettingsRows>
				{model.failure !== null && <TimberFailureDetails title="Could not read the agent skill" failure={model.failure} />}
				{model.notice !== null && <p className="dialog-note" role="note">{model.notice}</p>}
				{model.lines.length > 0 && (
					<ul className="agent-skill-targets" aria-label="Agent skill folders">
						{model.lines.map(line => (
							<li key={line.path}>
								<p className={line.tone === "warning" ? "field-error" : "field-hint"}><span className="agent-status-label">{line.label}</span> {line.text}</p>
								<p className="field-hint"><code>{line.path}</code></p>
							</li>
						))}
					</ul>
				)}
				{model.buttons.map(({ action, label, command }) => {
					const commandId = `${idPrefix}-${action}`;
					return (
						<div key={action} className="agent-skill-action">
							<pre id={commandId} className="dialog-command" aria-label={command.includes("\n") ? `Commands ${label} runs` : `Command ${label} runs`}>{command}</pre>
							<button type="button" className="button quiet" aria-describedby={commandId} disabled={running !== null} onClick={() => void run(action)}>
								{running === action ? `${label === "Remove" ? "Removing" : label === "Update" ? "Updating" : "Installing"}…` : label}
							</button>
						</div>
					);
				})}
				{last !== null && last.result.said.length > 0 && (
					<div role="status" className="field-hint">{last.result.said.map((line, index) => <p key={index}>{line}</p>)}</div>
				)}
				{last?.result.failure && <TimberFailureDetails title={last.action === "remove" ? "Could not remove the agent skill" : "Could not install the agent skill"} failure={last.result.failure} />}
			</SettingsRows>
		</SettingsGroup>
	);
}
