import type { Engine } from "../../shared/engine";
import type { TimberStatus } from "../../shared/model";
import { REPOSITORY_CONFIG_FILE } from "../../shared/timber-config";
import { APP_CONFIG_READ_COMMAND, type Workflow, type WorkflowList, readEffectiveWorkflows } from "../../shared/workflows";

/** The part of the engine about named workflows. */
export type WorkflowCapabilities = Pick<Engine, "listWorkflows">;

export interface WorkflowControls {
	/**
	 * Decide what the workflows of one repository, named by its primary
	 * checkout, answer from now on: a list, a failure, or null for the sample.
	 */
	setWorkflows(repository: string, list: WorkflowList | null): void;
}

/** What the pretend `timber new` and `timber open` know of, for refusing a workflow as Timber does. */
export interface WorkflowNames {
	/** The names of the workflows a repository has now. None when its list is a failure, as Timber then cannot read its settings. */
	workflowNames(repository: string): string[];
}

/** Sample workflows, one for each kind of agent: a command, none, and not set. */
export const sampleWorkflows: Workflow[] = [
	{ name: "review", description: "Check out a pull request to review", agent: { kind: "command", command: "claude", args: ["--permission-mode", "plan"] } },
	{ name: "triage", description: "Look at a bug report", agent: { kind: "none" } },
	{ name: "explore", description: null, agent: { kind: "not-set" } },
];

/**
 * Sample answers by primary checkout, for `createMockWorkflows` called
 * without settings, as some tests do. The mock engine reads its own settings
 * instead, which hold the same workflows. A listed repository not here has
 * no workflows.
 */
export const sampleWorkflowLists: Readonly<Record<string, WorkflowList>> = {
	"/work/timber": { ok: true, workflows: sampleWorkflows },
	// As its sample `.timber.toml` is malformed (see ./mock-timber-config.ts).
	"/work/billing": { ok: false, message: `${APP_CONFIG_READ_COMMAND} exited with code 1: Invalid TOML in /work/billing/${REPOSITORY_CONFIG_FILE}` },
};

/** A repository's `effective.workflows` as the mock's settings resolve them (see ./mock-timber-config.ts), or why they cannot be read. */
export type EffectiveWorkflows = (repository: string) => { ok: true; workflows: unknown } | { ok: false; diagnostic: string };

/**
 * Named workflows acted out, for the browser build and tests. As the main
 * process does, a repository must be in the list and Timber must be ready,
 * with the main process's words for when it is not. With `settings`, the
 * list is read from the mock's Timber settings, so a workflow saved in
 * Settings is offered at once; without, it is the sample. A list chosen with
 * `setWorkflows` wins over both.
 */
export function createMockWorkflows(isListed: (path: string) => boolean, timber: () => TimberStatus, settings?: EffectiveWorkflows): WorkflowCapabilities & WorkflowControls & WorkflowNames {
	const chosen = new Map<string, WorkflowList>();
	const fromSettings = (repository: string): WorkflowList => {
		const read = settings!(repository);
		if (!read.ok) return { ok: false, message: `${APP_CONFIG_READ_COMMAND} exited with code 1: ${read.diagnostic}` };
		const workflows = readEffectiveWorkflows(read.workflows);
		return typeof workflows === "string" ? { ok: false, message: `${APP_CONFIG_READ_COMMAND} did not answer with a record this app can read: ${workflows}.` } : { ok: true, workflows };
	};
	const answer = (repository: string): WorkflowList => chosen.get(repository)
		?? (settings ? fromSettings(repository) : sampleWorkflowLists[repository] ?? { ok: true, workflows: [] });
	return {
		async listWorkflows(repository) {
			if (!isListed(repository)) return { ok: false, message: `${repository} is not a repository in the app's list.` };
			const status = timber();
			if (status.state === "not-found") return { ok: false, message: "Timber was not found on PATH." };
			if (status.state === "too-old") return { ok: false, message: `Timber ${status.found} at ${status.path} is older than the required ${status.required}.` };
			return structuredClone(answer(repository));
		},
		setWorkflows(repository, list) {
			if (list === null) chosen.delete(repository);
			else chosen.set(repository, structuredClone(list));
		},
		workflowNames(repository) {
			const list = answer(repository);
			return list.ok ? list.workflows.map(workflow => workflow.name) : [];
		},
	};
}
