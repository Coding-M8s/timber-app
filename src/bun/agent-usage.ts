import { tmpdir } from "node:os";
import type { AgentSetting } from "../shared/agent";
import type { AgentLookup } from "../shared/agent-lookup";
import type { AgentSignIn } from "../shared/agent-sign-in";
import { type AgentUsage, USAGE_FLOOR_MILLISECONDS, USAGE_MILLISECONDS, USAGE_PROTOCOLS, type UsageReading, usageSetting } from "../shared/agent-usage";
import { type RowAgent, findRowAgent, inEmptyFolder } from "./agent-ask";
import { agentRunEnvironment, runOnce } from "./run-agent";

/** An answer is far shorter than this; what is printed past it is not kept. */
const OUTPUT_BYTES = 256 * 1024;
const ERROR_BYTES = 16 * 1024;

const UNAVAILABLE: UsageReading = { state: "unavailable" };

export interface UsageReaderDependencies {
	/** The agents as saved in Settings, in their order. */
	agents: () => Promise<readonly AgentSetting[]>;
	/** Where a saved agent's executable is, as its session looks for it. */
	locate: (agent: AgentSetting) => AgentLookup;
	/** Whether a saved row is signed in, by its own status command (./agent-sign-in.ts). */
	signIn: (agent: AgentSetting) => Promise<AgentSignIn | null>;
	/** The app's environment, which the client gets. */
	environment?: Record<string, string | undefined>;
	platform?: NodeJS.Platform;
	/** Where the empty folder is made. The system's temporary folder by default. */
	temporaryRoot?: string;
	/** How long a client may take. Tests shorten it. */
	timeoutMilliseconds?: number;
	/** The time now, in milliseconds. Tests set it. */
	now?: () => number;
}

export interface UsageReader {
	/**
	 * The plan limits of each saved row whose agent gives them and whose limits
	 * are on, one for each account: rows that run the same executable with the
	 * same config folder share one. A client is asked only when its last
	 * question is 5 minutes old or more; otherwise the last reading is
	 * answered. Rejects only when the saved agents cannot be read.
	 */
	read(): Promise<AgentUsage[]>;
	/** End every client, as the app quits. Nothing runs afterwards. */
	stopAll(): void;
}

/** An account to ask: the first saved row of it, the row whose executable is asked (./agent-ask.ts), where that is, and its environment. */
interface Asked {
	setting: AgentSetting;
	asked: AgentSetting;
	row: RowAgent;
	env: Record<string, string | undefined>;
}

/** The row to ask for a saved row and where its executable is, or null: not found, limits off, no limits, or a wrapper without a config folder. */
function askedFor(setting: AgentSetting, locate: (agent: AgentSetting) => AgentLookup): { asked: AgentSetting; row: RowAgent } | null {
	const saved = findRowAgent(setting, locate);
	if (saved === null || setting.planLimits === false) return null;
	const asked = usageSetting(setting, saved.agent, saved.own);
	if (asked === null) return null;
	const row = asked === setting ? saved : findRowAgent(asked, locate);
	return row !== null && row.own && row.agent.id === saved.agent.id ? { asked, row } : null;
}

/**
 * The accounts to ask, by key: the executable and the config folder it runs
 * with. Rows whose agent gives no limits, a wrapper without a config folder,
 * and rows with their limits off are left out.
 */
function accountsOf(saved: readonly AgentSetting[], locate: (agent: AgentSetting) => AgentLookup, environment: Record<string, string | undefined>): Map<string, Asked> {
	const wanted = new Map<string, Asked>();
	for (const setting of saved) {
		const found = askedFor(setting, locate);
		if (found === null) continue;
		const { asked, row } = found;
		const env = agentRunEnvironment(environment, row.agent, asked.configFolder);
		const variable = row.agent.resume?.conversations.folderVariable;
		const key = JSON.stringify([row.path, variable === undefined ? null : env[variable] ?? null]);
		if (!wanted.has(key)) wanted.set(key, { setting, asked, row, env });
	}
	return wanted;
}

/** What is known of one account: when its client was last asked, what it said, and a question under way. */
interface Account {
	askedAt: number | null;
	reading: { readAt: number; reading: UsageReading } | null;
	running: Promise<void> | null;
	kill: (() => void) | null;
	/** Bumped when its limits are turned off, so a question under way then keeps nothing. */
	generation: number;
}

/**
 * Asks each saved agent's own client for its plan limits, with the usage
 * recipe of the registry (see docs/architecture.md, "Plan limits").
 *
 * - The client asks its vendor, never the app: the app reads none of the
 *   agent's files and calls no usage service of its own. What the client
 *   prints can hold an account's id: it stays here, is read for its windows,
 *   and is dropped. It is never logged or kept.
 * - Only the executable found for the saved row, named as the agent's own,
 *   with the registry's arguments; the row's other words are never used. A
 *   wrapper is never run: with a config folder, the agent's own executable
 *   is asked with that folder in its place. Run
 *   as an executable plus arguments, without a shell or a terminal, in a new
 *   empty folder only this user can open, and killed with all it started
 *   once it answered or its time is up.
 * - At most once in 5 minutes for each account, whatever happened: an
 *   answer, a failure, a timeout, or the limits turned off and on again.
 * - A row that is signed out, as its status command says, is not asked.
 * - Off in Settings: a question under way is killed, and the last reading
 *   is dropped.
 */
export function createUsageReader(dependencies: UsageReaderDependencies): UsageReader {
	const { agents, locate, signIn, environment = process.env, platform = process.platform, temporaryRoot = tmpdir(), timeoutMilliseconds = USAGE_MILLISECONDS, now = Date.now } = dependencies;
	const accounts = new Map<string, Account>();
	let stopped = false;

	function accountOf(key: string): Account {
		const known = accounts.get(key);
		if (known !== undefined) return known;
		const account: Account = { askedAt: null, reading: null, running: null, kill: null, generation: 0 };
		accounts.set(key, account);
		return account;
	}

	async function probe(setting: AgentSetting, row: RowAgent, env: Record<string, string | undefined>, account: Account): Promise<UsageReading> {
		const recipe = row.agent.usage!;
		const protocol = USAGE_PROTOCOLS[recipe.protocol];
		const generation = account.generation;
		if ((await signIn(setting))?.signIn.state === "signed-out") return { state: "not-signed-in" };
		// Turned off while its status command ran: the client is never started.
		const off = () => stopped || account.generation !== generation;
		if (off()) return UNAVAILABLE;
		return inEmptyFolder(temporaryRoot, "timber-app-usage-", { notStarted: UNAVAILABLE, failed: UNAVAILABLE }, async folder => {
			if (off()) return UNAVAILABLE;
			try {
				const ran = await runOnce({
					command: [row.path, ...recipe.arguments], cwd: folder, env, input: protocol.input, stopWhen: protocol.answered,
					outputBytes: OUTPUT_BYTES, errorBytes: ERROR_BYTES, timeoutMilliseconds, platform,
					onStart: kill => {
						account.kill = kill;
					},
				});
				return !ran.started || ran.late ? UNAVAILABLE : protocol.read(ran.out.text);
			} finally {
				account.kill = null;
			}
		});
	}

	/** Ask the account's client now, unless it was asked less than 5 minutes ago or is being asked. */
	function refresh(setting: AgentSetting, row: RowAgent, env: Record<string, string | undefined>, account: Account): Promise<void> {
		if (account.running !== null) return account.running;
		const time = now();
		if (account.askedAt !== null && time >= account.askedAt && time - account.askedAt < USAGE_FLOOR_MILLISECONDS) return Promise.resolve();
		account.askedAt = time;
		const generation = account.generation;
		account.running = probe(setting, row, env, account)
			.then(reading => {
				if (account.generation === generation && !stopped) account.reading = { readAt: now(), reading };
			})
			.finally(() => {
				account.running = null;
			});
		return account.running;
	}

	function turnOff(account: Account): void {
		account.generation += 1;
		account.reading = null;
		account.kill?.();
	}

	return {
		async read() {
			if (stopped) return [];
			const wanted = accountsOf(await agents(), locate, environment);
			// An account no row wants on, because its limits are off or its rows are gone, keeps nothing and asks nothing.
			for (const [key, account] of accounts) if (!wanted.has(key)) turnOff(account);
			const entries = [...wanted].map(([key, entry]) => ({ key, ...entry, account: accountOf(key) }));
			await Promise.all(entries.map(entry => refresh(entry.asked, entry.row, entry.env, entry.account)));
			return entries.flatMap(({ setting, row, account }) => account.reading === null ? [] : [{ setting: { ...setting }, agent: row.agent.id, ...account.reading }]);
		},
		stopAll() {
			stopped = true;
			for (const account of accounts.values()) account.kill?.();
		},
	};
}
