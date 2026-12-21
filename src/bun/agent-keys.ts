import { dirname, join } from "node:path";
import { AGENTS, type AgentId } from "../shared/agent-registry";
import { NOT_A_KEY, cleanAgentKey, isRecord } from "../shared/agent-usage";
import { messageOf } from "../shared/error-message";
import { type SecretFile, type SecretKeeper, type SecretSlot, createSecretKeeper } from "./secret-store";

/**
 * The API keys a person pastes in Settings, Agents for an agent whose plan
 * limits are read with a key rather than through its own client (issue 556):
 * the system keyring, or agent-keys.json beside the settings file when there
 * is no usable keyring (./secret-store.ts). The file is made for this user
 * only and written to a temporary file that is then renamed over it. One key
 * for each agent. A key never leaves the main process: the window learns only
 * which agents have one, and it is never logged. It imports nothing of
 * Electrobun.
 */

export const AGENT_KEYS_FILE = "agent-keys.json";

export function agentKeysFilePath(settingsFile: string): string {
	return join(dirname(settingsFile), AGENT_KEYS_FILE);
}

export interface AgentKeys {
	/** The file's keys in the keyring: loaded at start, forgotten on uninstall. */
	readonly secrets: SecretFile;
	/**
	 * Why the file cannot be used, or null. While it cannot, no key is read;
	 * saving or removing a key writes a new file in its place, except while the
	 * keys are in a keyring that does not give them, when nothing changes.
	 */
	problem(): string | null;
	/** The agent's key, or null when none is saved. */
	key(agent: AgentId): string | null;
	/** The agents with a key, in the registry's order. */
	agents(): AgentId[];
	/**
	 * Save the agent's key, or remove it with null. A reason when nothing
	 * changed: the agent's limits are not read with a key, the key is not
	 * one, or the file cannot be written.
	 */
	set(agent: AgentId, key: string | null): string | null;
}

/** The agents whose plan limits are read with a key: only they may have one. */
const KEYED = new Set<string>(AGENTS.flatMap(agent => agent.usage?.source === "key" ? [agent.id] : []));

function parseFile(text: string): Map<AgentId, string> | null {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return null;
	}
	if (typeof value !== "object" || value === null) return null;
	const { v, keys } = value as Record<string, unknown>;
	if (v !== 1 || typeof keys !== "object" || keys === null || Array.isArray(keys)) return null;
	const read = new Map<AgentId, string>();
	for (const [agent, key] of Object.entries(keys)) {
		const clean = typeof key === "string" ? cleanAgentKey(key) : null;
		if (!KEYED.has(agent) || clean === null) return null;
		read.set(agent as AgentId, clean);
	}
	return read;
}

/** Where the file holds keys: each agent's. */
const agentKeySlots = (file: Record<string, unknown>): SecretSlot[] => {
	const { keys } = file;
	return isRecord(keys) ? Object.keys(keys).map(agent => ({ id: agent, holder: keys, field: agent })) : [];
};

export function createAgentKeys(file: string, keeper: SecretKeeper = createSecretKeeper(null)): AgentKeys {
	const secrets = keeper.file(file, { slots: agentKeySlots, accepts: text => parseFile(text) !== null, again: "save the keys again" });
	let keys = new Map<AgentId, string>();
	let problem: string | null = null;

	function readKeys(): void {
		keys = new Map();
		problem = null;
		try {
			const text = secrets.read();
			const read = text === null ? new Map<AgentId, string>() : parseFile(text);
			if (read === null) problem = `${AGENT_KEYS_FILE} is not one this version of Timber can read. Saving or removing a key replaces it.`;
			else keys = read;
		} catch (error) {
			problem = secrets.blocked() ?? `${AGENT_KEYS_FILE} cannot be read: ${messageOf(error)}`;
		}
	}
	readKeys();
	secrets.onLoad(readKeys);

	function save(next: Map<AgentId, string>): boolean {
		try {
			secrets.write(`${JSON.stringify({ v: 1, keys: Object.fromEntries(next) }, null, "\t")}\n`);
			return true;
		} catch {
			return false;
		}
	}

	return {
		secrets,
		problem: () => problem,
		key: agent => problem === null ? keys.get(agent) ?? null : null,
		agents: () => problem === null ? AGENTS.flatMap(agent => keys.has(agent.id) ? [agent.id] : []) : [],
		set(agent, key) {
			if (!KEYED.has(agent)) return "That agent's plan limits are not read with a key.";
			const clean = key === null ? null : cleanAgentKey(key);
			if (key !== null && clean === null) return NOT_A_KEY;
			const blocked = secrets.blocked();
			if (blocked !== null) return blocked;
			// A file that cannot be read is replaced by one with only this change.
			const next = new Map(problem === null ? keys : []);
			if (clean === null) next.delete(agent);
			else next.set(agent, clean);
			if (!save(next)) return `${AGENT_KEYS_FILE} cannot be written.`;
			keys = next;
			problem = null;
			return null;
		},
	};
}
