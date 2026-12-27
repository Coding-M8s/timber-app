import { tmpdir } from "node:os";
import { cappedText } from "./capped-text";
import type { AgentSetting } from "../shared/agent";
import type { AgentLookup } from "../shared/agent-lookup";
import type { AgentClientUsage, AgentId, AgentKeyUsage } from "../shared/agent-registry";
import type { PlanReading } from "../shared/plan-hold";
import type { AgentSignIn } from "../shared/agent-sign-in";
import { type AgentUsage, UNAVAILABLE, USAGE_FLOOR_MILLISECONDS, USAGE_MILLISECONDS, USAGE_PROTOCOLS, type UsageReading, type UsageRequest, type UsageResetOutcome, usageSetting, usageTime } from "../shared/agent-usage";
import { cursorExchangeRequest, cursorUsageRequest, readCursorExchange, readCursorUsage } from "../shared/cursor-usage";
import { openCodeUsageRequest, readOpenCodeUsage } from "../shared/opencode-usage";
import { type RowAgent, findRowAgent, inEmptyFolder } from "./agent-ask";
import { agentRunEnvironment, runOnce } from "./run-agent";

/** An answer is far shorter than this; what is printed past it is not kept. */
const OUTPUT_BYTES = 256 * 1024;
const ERROR_BYTES = 16 * 1024;


export interface UsageReaderDependencies {
	/** The agents as saved in Settings, in their order. */
	agents: () => Promise<readonly AgentSetting[]>;
	/** Where a saved agent's executable is, as its session looks for it. */
	locate: (agent: AgentSetting) => AgentLookup;
	/** Whether a saved row is signed in, by its own status command (./agent-sign-in.ts). */
	signIn: (agent: AgentSetting) => Promise<AgentSignIn | null>;
	/** The API key the person saved for an agent read with a key (./agent-keys.ts), or null. */
	key?: (agent: AgentId) => string | null;
	/** How a request to a vendor is made. The global fetch by default; tests stand in for it. */
	fetch?: (url: string, init: RequestInit) => Promise<Response>;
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
	 * answered. With `fresh`, as on Refresh, every account is asked now
	 * whatever its last question; one being asked shares that question. With
	 * `fresh` and `name`, as on a section's own Refresh, only the account
	 * whose first saved row is named `name` is asked now, and none when no
	 * account's is; the others are read as without `fresh`. A reading's time
	 * is when the client says its numbers are from, when earlier
	 * (`usageTime`). Rejects only when the saved agents cannot be read.
	 */
	read(request?: { fresh?: boolean; name?: string }): Promise<AgentUsage[]>;
	/**
	 * The agent's key was saved or removed in Settings: its last reading is
	 * dropped, and a question under way is stopped and keeps nothing. A new
	 * key, unlike the same one saved again or a key removed, is asked at the
	 * next read without waiting the 5 minutes, since it may be another
	 * account's.
	 */
	keyChanged(agent: AgentId, keyIsNew: boolean): void;
	/**
	 * Use one of the account's free resets (Codex): the account the saved row
	 * named `name` reads, whose client has resets. Its own executable is run
	 * as for a read, sent `attempt` as the attempt's key, and killed once it
	 * answered. A reset under way for the account is shared. While one of the
	 * account got no answer, the next is sent its key, and an attempt asked
	 * again is sent what it was sent before, so no press uses a second reset
	 * (in memory: the app's next start knows none of them). Once the windows
	 * were reset, the next read asks at once. "failed" when the row reads no
	 * such account, or nothing could be read.
	 */
	useReset(name: string, attempt: string): Promise<UsageResetOutcome>;
	/**
	 * The plan limits of the account a saved row, or a workflow's command as a
	 * row, runs on (issue 1230), asked as `read` asks. Only an account a saved
	 * row has on: null for any other, and for a row whose limits are off. While
	 * it answers nothing readable, its last numbers, as stale.
	 */
	planFor(row: AgentSetting): Promise<PlanReading | null>;
	/** The account a row runs on, also with its limits off, or null when it cannot be told. */
	accountFor(row: AgentSetting): string | null;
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

/**
 * The row to ask for a saved row and where its executable is, or null: not
 * found, limits off, no limits, or a wrapper without a config folder. An
 * agent read with a key runs nothing, so a wrapper is its row too.
 */
function askedFor(setting: AgentSetting, locate: (agent: AgentSetting) => AgentLookup): { asked: AgentSetting; row: RowAgent } | null {
	const saved = findRowAgent(setting, locate);
	if (saved === null || setting.planLimits === false) return null;
	const asked = usageSetting(setting, saved.agent, saved.own);
	if (asked === null) return null;
	if (saved.agent.usage?.source === "key") return { asked, row: saved };
	const row = asked === setting ? saved : findRowAgent(asked, locate);
	return row !== null && row.own && row.agent.id === saved.agent.id ? { asked, row } : null;
}

/**
 * The accounts to ask, by key: the executable and the config folder it runs
 * with, or for an agent read with a key the agent alone, since it has one
 * key. Rows whose agent gives no limits, a wrapper without a config folder,
 * and rows with their limits off are left out.
 */
function accountsOf(saved: readonly AgentSetting[], locate: (agent: AgentSetting) => AgentLookup, environment: Record<string, string | undefined>): Map<string, Asked> {
	const wanted = new Map<string, Asked>();
	for (const setting of saved) {
		const found = askedFor(setting, locate);
		if (found === null) continue;
		const { asked, row } = found;
		const { key, env } = accountFrom(asked, row, environment);
		if (!wanted.has(key)) wanted.set(key, { setting, asked, row, env });
	}
	return wanted;
}

/** The account a row to ask is, and the environment it is asked in. */
function accountFrom(asked: AgentSetting, row: RowAgent, environment: Record<string, string | undefined>): { key: string; env: Record<string, string | undefined> } {
	const env = agentRunEnvironment(environment, row.agent, asked.configFolder);
	const variable = row.agent.resume?.conversations.folderVariable;
	const key = row.agent.usage?.source === "key" ? keyAccount(row.agent.id) : JSON.stringify([row.path, variable === undefined ? null : env[variable] ?? null]);
	return { key, env };
}

const keyAccount = (agent: AgentId): string => JSON.stringify(["key", agent]);

/** How many attempts' keys an account keeps, the oldest going first. */
const KEPT_ATTEMPTS = 50;

/**
 * The key to send for an ask (issue 1357), so that one press never uses two resets: the one this attempt was sent
 * before, else the one of the reset under way, else the one still unanswered, else the attempt's own.
 */
function keyFor(account: Account, attempt: string): string {
	const sent = account.sentAs.get(attempt);
	if (sent !== undefined) return sent;
	const key = account.resetting?.key ?? account.unanswered ?? attempt;
	account.sentAs.set(attempt, key);
	if (account.sentAs.size > KEPT_ATTEMPTS) account.sentAs.delete(account.sentAs.keys().next().value!);
	return key;
}

/**
 * What a reset changes of what is known. A question begun before it may answer the numbers from before, so it is
 * stopped and keeps nothing, and the next read asks at once. One that got no answer may have reset them too.
 */
function afterReset(account: Account, key: string, outcome: UsageResetOutcome): void {
	if (outcome === "failed") account.unanswered = key;
	else if (account.unanswered === key) account.unanswered = null;
	if (outcome === "nothing-to-reset" || outcome === "no-credit") return;
	if (account.running !== null) {
		account.generation += 1;
		account.running = null;
		account.askedAt = null;
		account.kill?.();
	}
	if (outcome === "failed") return;
	// Its windows changed: the next read asks at once, whatever the 5 minutes.
	account.askedAt = null;
	account.lastRead = null;
}

/** What is read of a vendor's answer at most; an answer is far shorter. */
const ANSWER_BYTES = 64 * 1024;

/**
 * Make one request and read its answer as JSON, or null as its body when it
 * is not JSON or is too long. A redirect is refused, so the key or token is
 * never sent on to another host.
 */
async function requestJson(fetcher: NonNullable<UsageReaderDependencies["fetch"]>, request: UsageRequest, signal: AbortSignal): Promise<{ status: number; body: unknown }> {
	const response = await fetcher(request.url, { method: request.method, headers: request.headers, ...(request.body === null ? {} : { body: request.body }), redirect: "error", signal });
	const text = await cappedText(response, ANSWER_BYTES);
	if (text === null) return { status: response.status, body: null };
	try {
		return { status: response.status, body: JSON.parse(text) as unknown };
	} catch {
		return { status: response.status, body: null };
	}
}

/**
 * Cursor's limits with the person's key (../shared/cursor-usage.ts): the key
 * is exchanged for a token, and the token asks for the usage. The token is
 * used once and dropped. Nothing of either answer but the windows is kept,
 * and neither is logged.
 */
async function askCursor(fetcher: NonNullable<UsageReaderDependencies["fetch"]>, key: string, signal: AbortSignal): Promise<UsageReading> {
	const exchanged = await requestJson(fetcher, cursorExchangeRequest(key), signal);
	const exchange = readCursorExchange(exchanged.status, exchanged.body);
	if (!("token" in exchange)) return exchange;
	const answered = await requestJson(fetcher, cursorUsageRequest(exchange.token), signal);
	return answered.status >= 200 && answered.status < 300 ? readCursorUsage(answered.body) : UNAVAILABLE;
}

/**
 * OpenCode Go's limits with the person's key (../shared/opencode-usage.ts):
 * one request to its documented usage endpoint. Nothing of the answer but
 * the windows is kept, and it is not logged.
 */
async function askOpenCode(fetcher: NonNullable<UsageReaderDependencies["fetch"]>, key: string, signal: AbortSignal): Promise<UsageReading> {
	const answered = await requestJson(fetcher, openCodeUsageRequest(key), signal);
	return readOpenCodeUsage(answered.status, answered.body);
}

/** How each vendor is asked with a key, by the protocol its recipe names. */
const KEY_PROTOCOLS: Record<AgentKeyUsage["protocol"], (fetcher: NonNullable<UsageReaderDependencies["fetch"]>, key: string, signal: AbortSignal) => Promise<UsageReading>> = {
	"cursor-dashboard": askCursor,
	"opencode-go": askOpenCode,
};

/** What is known of one account: when it was last asked, what it said, and a question under way. */
interface Account {
	askedAt: number | null;
	reading: { readAt: number; reading: UsageReading; stale: boolean } | null;
	/** The last numbers it gave, kept while it answers nothing readable (`planFor`). */
	lastRead: Account["reading"];
	running: Promise<void> | null;
	/** A reset under way, which a second ask shares, and the key it was sent. */
	resetting: { key: string; done: Promise<UsageResetOutcome> } | null;
	/** The key of a reset that got no readable answer: the next reset of the account sends it again, whoever asks. */
	unanswered: string | null;
	/** The key sent for each attempt asked, so an ask that shared a reset, or was sent an unanswered key, is sent it again. */
	sentAs: Map<string, string>;
	/** Stops the question under way: kills the client, or aborts the requests. */
	kill: (() => void) | null;
	/** Bumped when its limits are turned off or its key changes, so a question under way then keeps nothing. */
	generation: number;
}

/**
 * Asks each saved agent's own client for its plan limits, with the usage
 * recipe of the registry, or for Cursor and OpenCode asks their vendor with
 * the key the person saved (see docs/architecture.md, "Plan limits").
 *
 * - A client asks its vendor: the app reads none of the agent's files. What
 *   the client prints can hold an account's id: it stays here, is read for
 *   its windows, and is dropped. It is never logged or kept.
 * - Only the executable found for the saved row, named as the agent's own,
 *   with the registry's arguments; the row's other words are never used. A
 *   wrapper is never run: with a config folder, the agent's own executable
 *   is asked with that folder in its place. Run
 *   as an executable plus arguments, without a shell or a terminal, in a new
 *   empty folder only this user can open, and killed with all it started
 *   once it answered or its time is up. A client whose protocol says when it
 *   answered (Claude Code, Codex) is stopped then; one that ends on its own
 *   (Antigravity CLI) gets no input and is waited for, and an exit code
 *   other than 0 reads unavailable.
 * - An agent read with a key (Cursor, OpenCode) runs nothing and gets no
 *   status command: with no key saved it reads "no-key" without a request,
 *   and with one the main process makes the requests of its protocol
 *   (`KEY_PROTOCOLS`: Cursor's two, OpenCode Go's one) itself, with no
 *   redirect followed, in the same time a client gets.
 * - At most once in 5 minutes for each account, whatever happened: an
 *   answer, a failure, a timeout, or the limits turned off and on again.
 *   Only a new key is asked at once (`keyChanged`), and Refresh asks every
 *   account at once (`fresh`).
 * - A row that is signed out, as its status command says, is not asked.
 * - Off in Settings: a question under way is killed, and the last reading
 *   is dropped.
 */
export function createUsageReader(dependencies: UsageReaderDependencies): UsageReader {
	const { agents, locate, signIn, key = () => null, fetch: fetcher = fetch, environment = process.env, platform = process.platform, temporaryRoot = tmpdir(), timeoutMilliseconds = USAGE_MILLISECONDS, now = Date.now } = dependencies;
	const accounts = new Map<string, Account>();
	/** The clients running to use a reset, killed as the app quits. A change of key or limits leaves them: a reset once sent is the person's. */
	const resetKills = new Set<() => void>();
	let stopped = false;

	function accountOf(name: string): Account {
		const known = accounts.get(name);
		if (known !== undefined) return known;
		const account: Account = { askedAt: null, reading: null, lastRead: null, running: null, resetting: null, unanswered: null, sentAs: new Map(), kill: null, generation: 0 };
		accounts.set(name, account);
		return account;
	}

	async function probeClient(setting: AgentSetting, row: RowAgent, recipe: AgentClientUsage, env: Record<string, string | undefined>, account: Account): Promise<UsageReading> {
		const protocol = USAGE_PROTOCOLS[recipe.protocol];
		const generation = account.generation;
		if ((await signIn(setting))?.signIn.state === "signed-out") return { state: "not-signed-in" };
		// Turned off while its status command ran: the client is never started.
		const off = () => stopped || account.generation !== generation;
		if (off()) return UNAVAILABLE;
		let own: (() => void) | null = null;
		return inEmptyFolder(temporaryRoot, "timber-app-usage-", { notStarted: UNAVAILABLE, failed: UNAVAILABLE }, async folder => {
			if (off()) return UNAVAILABLE;
			try {
				const ran = await runOnce({
					command: [row.path, ...recipe.arguments], cwd: folder, env, input: protocol.input, ...(protocol.answered === undefined ? {} : { stopWhen: protocol.answered }),
					outputBytes: OUTPUT_BYTES, errorBytes: ERROR_BYTES, timeoutMilliseconds, platform,
					onStart: kill => {
						own = kill;
						account.kill = kill;
					},
				});
				if (!ran.started || ran.late) return UNAVAILABLE;
				// A client that runs until it ends answered nothing to read when it failed.
				return protocol.answered === undefined && ran.exitCode !== 0 ? UNAVAILABLE : protocol.read(ran.out.text);
			} finally {
				// A question stopped by a change of key may already have a successor: its kill stays.
				if (account.kill === own) account.kill = null;
			}
		});
	}

	/** Run the account's client once to use a reset, in its own empty folder, as a read runs it. */
	async function resetClient(entry: Asked, attempt: string): Promise<UsageResetOutcome> {
		const recipe = entry.row.agent.usage;
		const reset = recipe?.source === "client" ? USAGE_PROTOCOLS[recipe.protocol].reset : undefined;
		if (recipe?.source !== "client" || reset === undefined || stopped) return "failed";
		return inEmptyFolder(temporaryRoot, "timber-app-usage-", { notStarted: "failed", failed: "failed" }, async folder => {
			if (stopped) return "failed";
			let own: (() => void) | null = null;
			try {
				const ran = await runOnce({
					command: [entry.row.path, ...recipe.arguments], cwd: folder, env: entry.env, input: reset.input(attempt), stopWhen: reset.answered,
					outputBytes: OUTPUT_BYTES, errorBytes: ERROR_BYTES, timeoutMilliseconds, platform,
					onStart: kill => {
						own = kill;
						resetKills.add(kill);
					},
				});
				return !ran.started || ran.late ? "failed" : reset.read(ran.out.text);
			} finally {
				if (own !== null) resetKills.delete(own);
			}
		});
	}

	async function probeKey(recipe: AgentKeyUsage, saved: string, account: Account): Promise<UsageReading> {
		const stop = new AbortController();
		const own = () => stop.abort();
		account.kill = own;
		try {
			return await KEY_PROTOCOLS[recipe.protocol](fetcher, saved, AbortSignal.any([stop.signal, AbortSignal.timeout(timeoutMilliseconds)]));
		} catch {
			return UNAVAILABLE;
		} finally {
			// A question stopped by a change of key may already have a successor: its kill stays.
			if (account.kill === own) account.kill = null;
		}
	}

	/** Ask the account now, unless it is being asked, or, without `fresh`, was asked less than 5 minutes ago. */
	function refresh(entry: Asked, account: Account, fresh: boolean): Promise<void> {
		const recipe = entry.row.agent.usage!;
		const saved = recipe.source === "key" ? key(entry.row.agent.id) : null;
		if (recipe.source === "key" && saved === null) {
			// Nothing to ask with: said at once, without a request, and the 5 minutes do not start.
			account.reading = { readAt: now(), reading: { state: "no-key" }, stale: false };
			account.lastRead = null;
			return Promise.resolve();
		}
		if (account.running !== null) return account.running;
		const time = now();
		if (!fresh && account.askedAt !== null && time >= account.askedAt && time - account.askedAt < USAGE_FLOOR_MILLISECONDS) return Promise.resolve();
		account.askedAt = time;
		const generation = account.generation;
		const asking = recipe.source === "key" ? probeKey(recipe, saved!, account) : probeClient(entry.asked, entry.row, recipe, entry.env, account);
		const running: Promise<void> = asking
			.then(reading => {
				if (account.generation !== generation || stopped) return;
				account.reading = { ...usageTime(reading, now()), reading };
				if (reading.state !== "unavailable") account.lastRead = reading.state === "read" ? account.reading : null;
			})
			.finally(() => {
				// A question stopped by a change of key is no longer the account's.
				if (account.running === running) account.running = null;
			});
		account.running = running;
		return running;
	}

	/** Drop what the account knows and stop its question, which keeps nothing. */
	function reset(account: Account): void {
		account.generation += 1;
		account.reading = null;
		account.lastRead = null;
		account.running = null;
		account.kill?.();
	}

	return {
		async read({ fresh = false, name } = {}) {
			if (stopped) return [];
			const wanted = accountsOf(await agents(), locate, environment);
			// An account no row wants on, because its limits are off or its rows are gone, keeps nothing and asks nothing.
			for (const [name, account] of accounts) if (!wanted.has(name)) reset(account);
			const entries = [...wanted].map(([name, entry]) => ({ ...entry, account: accountOf(name) }));
			await Promise.all(entries.map(entry => refresh(entry, entry.account, fresh && (name === undefined || entry.setting.name === name))));
			return entries.flatMap(({ setting, row, account }) => {
				if (account.reading === null) return [];
				const { readAt, reading, stale } = account.reading;
				return [{ setting: { ...setting }, agent: row.agent.id, readAt, reading, ...(stale ? { stale } : {}) }];
			});
		},
		async useReset(name, attempt) {
			if (stopped) return "failed";
			const found = [...accountsOf(await agents(), locate, environment)].find(([, entry]) => entry.setting.name === name);
			if (found === undefined) return "failed";
			const [accountName, entry] = found;
			const account = accountOf(accountName);
			const key = keyFor(account, attempt);
			if (account.resetting !== null) return account.resetting.done;
			const done = resetClient(entry, key).then(outcome => {
				afterReset(account, key, outcome);
				return outcome;
			}).finally(() => {
				account.resetting = null;
			});
			account.resetting = { key, done };
			return done;
		},
		async planFor(row) {
			if (stopped) return null;
			const found = askedFor(row, locate);
			if (found === null) return null;
			const { key: name } = accountFrom(found.asked, found.row, environment);
			const entry = accountsOf(await agents(), locate, environment).get(name);
			if (entry === undefined) return null;
			const account = accountOf(name);
			await refresh(entry, account, false);
			const known = account.reading?.reading.state === "unavailable" ? account.lastRead ?? account.reading : account.reading;
			if (known === null) return null;
			const { reading, readAt, stale } = known;
			return { account: name, name: entry.setting.name, agent: entry.row.agent.id, reading, readAt, stale: stale || known !== account.reading };
		},
		accountFor(row) {
			const { planLimits: _off, ...on } = row;
			const found = askedFor(on, locate);
			return found === null ? null : accountFrom(found.asked, found.row, environment).key;
		},
		keyChanged(agent, keyIsNew) {
			const account = accounts.get(keyAccount(agent));
			if (account === undefined) return;
			reset(account);
			if (keyIsNew) account.askedAt = null;
		},
		stopAll() {
			stopped = true;
			for (const account of accounts.values()) account.kill?.();
			for (const kill of resetKills) kill();
		},
	};
}
