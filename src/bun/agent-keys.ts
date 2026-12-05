import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { AGENTS, type AgentId } from "../shared/agent-registry";
import { NOT_A_KEY, cleanAgentKey } from "../shared/agent-usage";

/**
 * The API keys a person pastes in Settings, Agents for an agent whose plan
 * limits are read with a key rather than through its own client (issue 556):
 * agent-keys.json beside the settings file, made for this user only and
 * written to a temporary file that is then renamed over it, as phone.json is
 * (./phone-pairing.ts). One key for each agent. A key never leaves the main
 * process: the window learns only which agents have one, and it is never
 * logged. It imports nothing of Electrobun.
 */

export const AGENT_KEYS_FILE = "agent-keys.json";

export function agentKeysFilePath(settingsFile: string): string {
	return join(dirname(settingsFile), AGENT_KEYS_FILE);
}

export interface AgentKeys {
	/**
	 * Why the file cannot be used, or null. While it cannot, no key is read;
	 * saving or removing a key writes a new file in its place.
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

/** A file only its owner may read, as text: a looser mode is tightened first (not on Windows, which has no such modes). */
export function readPrivateFile(file: string): string {
	if (process.platform !== "win32" && (statSync(file).mode & 0o077) !== 0) chmodSync(file, 0o600);
	return readFileSync(file, "utf8");
}

export function createAgentKeys(file: string): AgentKeys {
	let keys = new Map<AgentId, string>();
	let problem: string | null = null;

	if (existsSync(file)) {
		try {
			const read = parseFile(readPrivateFile(file));
			if (read === null) problem = `${AGENT_KEYS_FILE} is not one this version of Timber can read. Saving or removing a key replaces it.`;
			else keys = read;
		} catch (error) {
			problem = `${AGENT_KEYS_FILE} cannot be read: ${error instanceof Error ? error.message : String(error)}`;
		}
	}

	function save(next: Map<AgentId, string>): boolean {
		const temporary = `${file}.${randomBytes(6).toString("hex")}.tmp`;
		try {
			// A key may be saved before the settings file was ever written.
			mkdirSync(dirname(file), { recursive: true });
			const descriptor = openSync(temporary, "wx", 0o600);
			try {
				writeSync(descriptor, `${JSON.stringify({ v: 1, keys: Object.fromEntries(next) }, null, "\t")}\n`);
				fsyncSync(descriptor);
			} finally {
				closeSync(descriptor);
			}
			renameSync(temporary, file);
			return true;
		} catch {
			rmSync(temporary, { force: true });
			return false;
		}
	}

	return {
		problem: () => problem,
		key: agent => problem === null ? keys.get(agent) ?? null : null,
		agents: () => problem === null ? AGENTS.flatMap(agent => keys.has(agent.id) ? [agent.id] : []) : [],
		set(agent, key) {
			if (!KEYED.has(agent)) return "That agent's plan limits are not read with a key.";
			const clean = key === null ? null : cleanAgentKey(key);
			if (key !== null && clean === null) return NOT_A_KEY;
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
