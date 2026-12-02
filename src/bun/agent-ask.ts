import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { type AgentSetting, agentCommand, rowAgent } from "../shared/agent";
import type { AgentLookup } from "../shared/agent-lookup";
import { type AgentDefinition, type AgentId, agentByExecutable } from "../shared/agent-registry";

/*
 * What asking a saved agent's own executable something has in common, for
 * whether it is signed in (./agent-sign-in.ts) and for its plan limits
 * (./agent-usage.ts): which agent a row runs and where, and running the
 * executable in a new empty folder that is removed after.
 */

/** A saved row whose executable was found and whose agent the registry knows. */
export interface RowAgent {
	/** The executable that starts, found as a session looks for it. */
	path: string;
	/** The executable as typed in the row. */
	executable: string;
	agent: AgentDefinition & { id: AgentId };
	/**
	 * Whether the executable is named as the agent's own. A wrapper picked as
	 * the agent could start a session of it, so it is never asked anything.
	 */
	own: boolean;
}

/** The agent a saved row runs and where, or null when its command cannot be read, its executable was not found, or the registry does not know its agent. */
export function findRowAgent(setting: AgentSetting, locate: (agent: AgentSetting) => AgentLookup): RowAgent | null {
	const built = agentCommand(setting);
	const lookup = locate(setting);
	if (!built.ok || lookup.state !== "found") return null;
	const real = realPathOf(lookup.path);
	const agent = rowAgent(setting, built.executable, real);
	if (agent === null) return null;
	return { path: lookup.path, executable: built.executable, agent, own: agentByExecutable(lookup.path, real)?.id === agent.id };
}

function realPathOf(path: string): string | null {
	try {
		return realpathSync(path);
	} catch {
		return null;
	}
}

/**
 * Run `work` in a new empty folder only this user can open (mkdtemp makes
 * it with mode 0700), and remove the folder after. `notStarted` when the
 * folder cannot be made, `failed` when `work` throws.
 */
export async function inEmptyFolder<Result>(root: string, prefix: string, outcomes: { notStarted: Result; failed: Result }, work: (folder: string) => Promise<Result>): Promise<Result> {
	let folder: string;
	try {
		folder = await mkdtemp(join(root, prefix));
	} catch {
		return outcomes.notStarted;
	}
	try {
		return await work(folder);
	} catch {
		return outcomes.failed;
	} finally {
		await rm(folder, { recursive: true, force: true }).catch(() => {});
	}
}
