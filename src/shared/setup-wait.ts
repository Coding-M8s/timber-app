import type { TerminalSession } from "./terminal";
import type { TimberSettingsReadResult, TimberSettingsRequest, TimberValues } from "./timber-config";

/**
 * Setup, then the agent: the order the app starts them in (issue 1406), and
 * whether an agent the app starts in a new worktree waits for that
 * worktree's setup session (issue 527). Timber's agent tables take
 * `wait_for_setup`, default false; `timber setup` asks for it with an Orca or VS Code editor. Pure: the
 * store reads the repository's settings through Timber
 * (`readTimberSettings`) and hands what applies after inheritance
 * (`effective`) here, so the app never merges the scopes itself.
 */

/**
 * What a repository's settings say about waiting: for its own `[agent]`,
 * and for each named workflow whose agent table says so. A workflow left out
 * of `workflows`, or null there, has no agent table and uses `agent`.
 */
export interface SetupWait {
	agent: boolean;
	workflows: Record<string, boolean | null>;
}

/** Timber's own default: the agent starts beside setup. */
export const STARTS_BESIDE: SetupWait = { agent: false, workflows: {} };

const waits = (table: unknown): boolean =>
	typeof table === "object" && table !== null && (table as { wait_for_setup?: unknown }).wait_for_setup === true;

/**
 * The wait rule of the settings that apply to a repository. A table replaces
 * a table whole in Timber, so a workflow's agent table that leaves
 * `wait_for_setup` out does not wait, whatever `[agent]` says. An ordinary
 * table switched off (`false`) starts no agent, so it waits for nothing. A
 * workflow's switched off is no table of its own: an agent picked in its
 * place (issue 769) follows `[agent]`, as a workflow without one does.
 */
export function setupWaitOf(effective: TimberValues): SetupWait {
	const workflows: Record<string, boolean | null> = {};
	const named = effective.workflows;
	if (typeof named === "object" && named !== null) {
		for (const [name, workflow] of Object.entries(named as Record<string, unknown>)) {
			const agent = typeof workflow === "object" && workflow !== null ? (workflow as { agent?: unknown }).agent : undefined;
			workflows[name] = agent === undefined || agent === false ? null : waits(agent);
		}
	}
	return { agent: waits(effective.agent), workflows };
}

/** Whether the agent of a run with this workflow, or with none, waits for setup to succeed before it starts. */
export function waitsForSetup(rule: SetupWait, workflow: string | null = null): boolean {
	const own = workflow === null ? null : rule.workflows[workflow] ?? null;
	return own ?? rule.agent;
}

/** Whether one agent location has an executable to start, as `locateAgents` found it. */
export const foundNames = (locations: ReadonlyArray<{ name: string; lookup: { state: string } }>): string[] =>
	locations.filter(location => location.lookup.state === "found").map(location => location.name);

/**
 * What the settings that apply to a repository say about waiting, read
 * through Timber with `read` (the window's `readTimberSettings`). Null when
 * the read fails or throws, so a repository not in the list is null too. The
 * window's store, the main process's phone handler, and the mock engine read
 * it this one way.
 */
export async function readSetupWaitWith(read: (request: TimberSettingsRequest) => Promise<TimberSettingsReadResult>, repository: string): Promise<SetupWait | null> {
	const effective = await readEffectiveWith(read, repository);
	return effective === null ? null : setupWaitOf(effective);
}

/**
 * The settings that apply to a repository after inheritance, read through
 * Timber with `read`, or null when the read fails or throws.
 */
export async function readEffectiveWith(read: (request: TimberSettingsRequest) => Promise<TimberSettingsReadResult>, repository: string): Promise<TimberValues | null> {
	try {
		const result = await read({ scope: "repository", repository });
		return result.outcome === "read" ? result.settings.effective : null;
	} catch {
		return null;
	}
}

/**
 * Whether the repository's agent starts by itself (issue 781): `[agent]
 * enabled`, "Start it by itself when opening a workspace" in Settings,
 * Repository, Agent. False only when the settings say so, with
 * `enabled = false` or the table switched off (`agent = false`); a
 * repository with no `[agent]` starts its agents as before.
 */
export function agentStartsByItself(effective: TimberValues): boolean {
	const agent = effective.agent;
	if (agent === false) return false;
	return !(typeof agent === "object" && agent !== null && (agent as { enabled?: unknown }).enabled === false);
}

/**
 * Runs setup, then the agent, for the window, Dispatch, and both phone paths
 * (issue 1406). The callers open the sessions, hear setup end, and say what
 * happened in their own words. Setup that does not start holds nothing back:
 * `start` runs. Setup that started holds the agent back when `hold.waits`
 * says so, and `hold.until` takes the wait from there, ending it with
 * `afterSetup`.
 */
export async function setupThenAgent<Setup>(run: {
	/** Opens setup's session, or answers null when it did not start, having told the person. Null when there is no setup to run. */
	openSetup: (() => Promise<Setup | null>) | null;
	/** Null when nothing is held back: no agent, or only a shell. `waits` never rejects, and is asked beside setup's start. */
	hold: { waits: () => Promise<boolean>; until: (setup: Setup) => void | Promise<void> } | null;
	/** Starts what follows setup at once. */
	start: () => void | Promise<void>;
}): Promise<void> {
	const { openSetup, hold, start } = run;
	const waits = openSetup !== null && hold !== null ? hold.waits() : null;
	const setup = openSetup === null ? null : await openSetup();
	if (setup !== null && hold !== null && await waits) await hold.until(setup);
	else await start();
}

/** How a wait for setup ends: exit code 0 starts the agent, and anything else holds it back, with why. `ended` is read as `setupWaitReason` reads it. */
export function afterSetup<Result>(ended: number | null, agent: { start: () => Result; heldBack: (reason: string) => Result }): Result {
	const reason = setupWaitReason(ended);
	return reason === null ? agent.start() : agent.heldBack(reason);
}

/**
 * Why an agent that waits for setup does not start, as the end of a
 * sentence, or null when setup succeeded. `ended` is the setup session's exit
 * code, or null when it was closed or a signal stopped it.
 */
export function setupWaitReason(ended: number | null): string | null {
	if (ended === 0) return null;
	if (ended === null) return "setup was closed or stopped before it finished";
	return `setup ended with exit code ${ended}`;
}

/**
 * How a setup session stands, as `setupWaitReason` reads it: its exit code
 * once setup ended, null when a signal stopped it, and undefined while setup
 * runs. Setup that went on as a shell (`endedSetup`, issue 885) ended, and
 * how it did wins over how that shell later exits. A session that is gone
 * is each caller's to read.
 */
export function setupExitOf(session: Pick<TerminalSession, "state"> & Partial<Pick<TerminalSession, "endedSetup">>): number | null | undefined {
	if (session.endedSetup !== undefined) return session.endedSetup.exitCode;
	return session.state.kind === "exited" ? session.state.exitCode : undefined;
}
