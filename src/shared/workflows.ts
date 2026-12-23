import { describeFailedRun, displayText, isFields, readEnvelope } from "./timber-record";

/**
 * Reading a repository's named workflows from `timber __app-config read
 * --scope repository`, version 1 of Timber's settings record
 * (docs/ide-contract.md in the Timber repository). Pure: the main process
 * runs Timber and hands the output here (see src/bun/workflows.ts).
 *
 * Only `effective.workflows` is kept. Everything else in the record,
 * including whether credentials are saved, is dropped here and never logged.
 */
export const APP_CONFIG_READ_ARGUMENTS = ["__app-config", "read", "--scope", "repository"] as const;
export const APP_CONFIG_READ_COMMAND = `timber ${APP_CONFIG_READ_ARGUMENTS.join(" ")}`;
export const SUPPORTED_APP_CONFIG_SCHEMA_VERSION = 1;

/** Timber's rule for workflow names. A name becomes `--workflow <name>`, so nothing else may pass. */
const WORKFLOW_NAME = /^[a-z][a-z0-9_-]*$/;

/** Whether a value is text in the form of a workflow name, so it can follow `--workflow` and never read as an option. */
export function isWorkflowName(value: unknown): value is string {
	return typeof value === "string" && WORKFLOW_NAME.test(value);
}

/**
 * The agent a workflow starts. `command` is the executable and its
 * arguments exactly as Timber reports them; the arguments can hold tokens,
 * so they are never logged. `none` is a workflow that turns the agent off
 * (`agent = false`). `not-set` leaves the choice to the ordinary settings.
 */
export type WorkflowAgent =
	| { kind: "command"; command: string; args: string[] }
	| { kind: "none" }
	| { kind: "not-set" };

/** What a workflow's agent is called while it starts, or when it did not, before Timber has said what it runs. */
export function workflowAgentLabel(workflow: string): string {
	return `the ${workflow} workflow's agent`;
}

/**
 * The prompt in a workflow's agent arguments, as the Prompt field starts
 * with (issues 769 and 1202): the last
 * argument, unless it is an option, or the value of the option before it,
 * such as `plan` in `--permission-mode plan`. Empty when there is none. A
 * guess, since Timber keeps the prompt among the arguments: the person
 * can edit it.
 */
export function workflowPromptOf(args: readonly string[]): string {
	const last = args.at(-1);
	if (last === undefined || last.startsWith("-")) return "";
	const before = args.at(-2);
	if (before !== undefined && before.startsWith("-") && !before.includes("=")) return "";
	return last;
}

/**
 * A workflow's agent arguments with the prompt `workflowPromptOf` finds in
 * them replaced by `prompt`, as the person edited it for one run (issue
 * 1202), or taken out when `prompt` is empty. Null when they hold no prompt,
 * so there is nothing to replace.
 */
export function withWorkflowPrompt(args: readonly string[], prompt: string): string[] | null {
	if (workflowPromptOf(args) === "") return null;
	return prompt === "" ? args.slice(0, -1) : [...args.slice(0, -1), prompt];
}

/** One named workflow, as it applies to the repository after Timber merged the machine defaults in. */
export interface Workflow {
	name: string;
	/** Made safe to show, or null when it has none. */
	description: string | null;
	agent: WorkflowAgent;
}

/** Every workflow in Timber's order, or the reason there is no list. Never part of a list. */
export type WorkflowList =
	| { ok: true; workflows: Workflow[] }
	| { ok: false; message: string };

const failed = (message: string): WorkflowList => ({ ok: false, message });
const unreadable = (detail: string) => failed(`${APP_CONFIG_READ_COMMAND} did not answer with a record this app can read: ${detail}.`);

function readAgent(value: unknown): WorkflowAgent | null {
	if (value === undefined) return { kind: "not-set" };
	if (value === false) return { kind: "none" };
	if (!isFields(value)) return null;
	const { command, args } = value;
	if (typeof command !== "string" || command.trim() === "") return null;
	if (!Array.isArray(args) || !args.every(argument => typeof argument === "string")) return null;
	return { kind: "command", command, args: [...args] };
}

/** Null when the value is not one workflow table. Fields this app does not use are ignored. */
function readWorkflow(name: string, value: unknown): Workflow | null {
	if (!WORKFLOW_NAME.test(name) || !isFields(value)) return null;
	const { description } = value;
	if (description !== undefined && typeof description !== "string") return null;
	const agent = readAgent(value.agent);
	if (!agent) return null;
	const shown = description === undefined || description.trim() === "" ? null : displayText(description.trim());
	return { name, description: shown, agent };
}

/**
 * Read what one run of `timber __app-config read --scope repository` printed.
 * `exitCode` is the exit code of that process, or null when it did not exit
 * by itself.
 *
 * A list is accepted only as a whole: Timber must have exited with 0 and
 * printed one version 1 record for the repository scope, and every workflow
 * in it must be readable. Anything else is a failure with a message for the
 * person, never a shorter or empty list. A repository with no workflows is an
 * empty list.
 */
export function readWorkflowList(stdout: string, stderr: string, exitCode: number | null): WorkflowList {
	if (exitCode !== 0) return failed(describeFailedRun(APP_CONFIG_READ_COMMAND, stderr, exitCode));

	const envelope = readEnvelope(stdout, APP_CONFIG_READ_COMMAND, SUPPORTED_APP_CONFIG_SCHEMA_VERSION);
	if (!envelope.ok) return envelope.problem === "version" ? failed(envelope.message) : unreadable(envelope.detail);
	const { record } = envelope;
	if (record.scope !== "repository") return unreadable("it is not a record for the repository scope");
	const { effective } = record;
	if (!isFields(effective)) return unreadable("it has no effective settings");

	const workflows = readEffectiveWorkflows(effective.workflows);
	return typeof workflows === "string" ? unreadable(workflows) : { ok: true, workflows };
}

/**
 * The workflows of an `effective.workflows` table, in its order, or what is
 * wrong with it. Absent is none. The mock engine reads its own settings with
 * it, as the main process reads Timber's.
 */
export function readEffectiveWorkflows(workflows: unknown): Workflow[] | string {
	if (workflows === undefined) return [];
	if (!isFields(workflows)) return "its workflows are not a table";
	const entries = Object.entries(workflows);
	const listed: Workflow[] = [];
	for (const [index, [name, value]] of entries.entries()) {
		const workflow = readWorkflow(name, value);
		if (!workflow) return `workflow ${index + 1} of ${entries.length} is not a workflow this app can read`;
		listed.push(workflow);
	}
	return listed;
}

/** The failed answer that says `message`, for a read the app did not hear back about too. */
export { failed as workflowListFailed };
