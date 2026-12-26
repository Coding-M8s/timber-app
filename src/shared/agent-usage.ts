import type { AgentSetting } from "./agent";
import { type AgentClientUsage, type AgentDefinition, type AgentId, agentById } from "./agent-registry";

/**
 * An agent's plan limits, as its own client reports them (issue 555), or,
 * for Cursor and OpenCode, as their vendor answers a key the person pasted
 * (issues 556 and 1062, see ./cursor-usage.ts and ./opencode-usage.ts).
 * Pure: the main process runs the client or makes the requests
 * (src/bun/agent-usage.ts), and only the windows read here, and the time a
 * client says they are from, leave it, never what the client printed or a
 * vendor answered.
 *
 * The app never reads an agent's credentials. It asks the agent's own
 * executable, which makes any request it needs; the only requests the app
 * makes itself are Cursor's and OpenCode Go's, with the key the person gave
 * in Settings. An
 * agent gets a usage recipe in the registry only when one of these gives the
 * numbers (see docs/architecture.md, "Plan limits").
 */

/** How often an agent may be asked, at most: once in this many milliseconds. */
export const USAGE_FLOOR_MILLISECONDS = 5 * 60_000;
/** How long the agent's client may take to answer before it is killed, in milliseconds. */
export const USAGE_MILLISECONDS = 20_000;
/** A reading this much older than the moment it was read says it is a client's last numbers (issue 677). */
export const USAGE_STALE_MILLISECONDS = 5 * 60_000;
/** At this percent used or more, a window warns. */
export const USAGE_WARNING_PERCENT = 80;

/** One limit window. */
export interface UsageWindow {
	/** What the window is called, such as "5-hour", "Weekly", or "Monthly". */
	label: string;
	/** How much of it is used, from 0 to 100. */
	percentUsed: number;
	/** When it resets, as an ISO time, or null when the client did not say. */
	resetsAt: string | null;
	/**
	 * The model a window holds for alone, such as "Fable", or the group of
	 * models, such as Antigravity's "Claude and GPT models", or null for the
	 * plan's main windows.
	 */
	model: string | null;
}

/**
 * Free resets of the limits an account holds, as Codex grants them: each
 * resets its windows now when used. Only those that can be used, soonest to
 * expire first; never their ids or the words Codex gives them beyond a title.
 */
export interface UsageResets {
	/** How many can be used now. */
	available: number;
	credits: { title: string | null; expiresAt: string | null }[];
}

/** What asking an agent's client came to. */
export type UsageReading =
	| {
		state: "read";
		windows: UsageWindow[];
		resets?: UsageResets;
		/**
		 * When the client's vendor gave these numbers, in milliseconds since
		 * the epoch, when the client says (Claude Code, issue 677). A client
		 * that could not ask may answer its last numbers, up to an hour old.
		 * The main process and the mock engine take it as the reading's time
		 * (`usageTime`); it stays on the reading.
		 */
		asOf?: number;
	}
	| { state: "not-signed-in" }
	/** An agent read with a key (./cursor-usage.ts, ./opencode-usage.ts) that has none in Settings. Nothing was asked. */
	| { state: "no-key" }
	/** An agent read with a key whose key its vendor refused. */
	| { state: "key-rejected" }
	/** It answered nothing that could be read, took too long, or could not start. */
	| { state: "unavailable" };

/** One saved row's plan limits, by the row as it was saved when it was asked. */
export interface AgentUsage {
	setting: AgentSetting;
	agent: AgentId;
	/**
	 * When its numbers are from, in milliseconds since the epoch: when the
	 * client says, if that is before it was read, else when it was read.
	 */
	readAt: number;
	reading: UsageReading;
	/**
	 * True when the client answered numbers 5 minutes old or more: it could
	 * not ask for newer ones and gave its last (issue 677).
	 */
	stale?: boolean;
}

/**
 * A reading's time, read at `at`: the client's own time for its numbers when
 * it gives one before `at`, else `at`. A time that is not before `at` is
 * ignored. Stale once its numbers were 5 minutes old or more when read.
 */
export function usageTime(reading: UsageReading, at: number): { readAt: number; stale: boolean } {
	const asOf = reading.state === "read" ? reading.asOf : undefined;
	const readAt = asOf !== undefined && Number.isFinite(asOf) && asOf < at ? asOf : at;
	return { readAt, stale: at - readAt >= USAGE_STALE_MILLISECONDS };
}

/**
 * Which agents have an API key saved for their plan limits (issue 556), and
 * why the keys cannot be used, if they cannot. Never the keys themselves.
 */
export interface AgentUsageKeys {
	agents: AgentId[];
	/** Why the keys file cannot be read or written, or why a key was not saved, or null. */
	problem: string | null;
}

/** One request of reading an agent's usage with a key (./cursor-usage.ts, ./opencode-usage.ts): how, where, and what is sent. */
export interface UsageRequest {
	method: "GET" | "POST";
	url: string;
	headers: Record<string, string>;
	/** What is sent, or null for a request that sends nothing. */
	body: string | null;
}

/** Why a pasted key cannot be kept: what the main process and the mock engine both say. */
export const NOT_A_KEY = "That is not a key: paste it as one line, without spaces.";

/** A key as it is kept: trimmed, one line without spaces, of 4096 characters at most. Null when it is not one. */
export function cleanAgentKey(key: string): string | null {
	const text = key.trim();
	return text !== "" && text.length <= 4096 && !/[\s\u0000-\u001f\u007f]/.test(text) ? text : null;
}

/**
 * What using a reset came to: the windows were reset, there was nothing to
 * reset yet, the account has none left, the same attempt had already reset
 * them, or no answer could be read (it may have reset them or not).
 */
export type UsageResetOutcome = "reset" | "nothing-to-reset" | "no-credit" | "already-redeemed" | "failed";

/** How a client is asked to use one of its resets, when it can. */
export interface UsageResetProtocol {
	/**
	 * Written to its standard input, with the attempt's key: the same key
	 * for the same attempt, so a retry never uses a second reset.
	 */
	input(attempt: string): string;
	answered(out: string): boolean;
	read(out: string): UsageResetOutcome;
}

/** How a protocol talks to a client: what it is sent, when it has answered, and how its answer is read. */
export interface UsageProtocol {
	/** Written to the client's standard input, as lines, or null when it reads none. */
	input: string | null;
	/**
	 * True once what it printed holds the answer: the client is then stopped.
	 * Its input stays open until then, since a client may end when its input
	 * closes, before it answers. Left out, the client runs until it ends, and
	 * an exit code other than 0 reads unavailable without reading its answer.
	 */
	answered?(out: string): boolean;
	read(out: string): UsageReading;
	/** How it uses a reset, for a client that has them. */
	reset?: UsageResetProtocol;
	/** A model with windows of its own is not held to the plan's main ones. */
	modelsApart?: true;
}

export const UNAVAILABLE: UsageReading = { state: "unavailable" };

type Json = Record<string, unknown>;

export const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

/** Each line of what a client printed that is a JSON object. Other lines, such as warnings, are skipped. */
function jsonLines(out: string): Json[] {
	return out.split("\n").flatMap(line => {
		const text = line.trim();
		if (!text.startsWith("{")) return [];
		try {
			const value: unknown = JSON.parse(text);
			return isRecord(value) ? [value] : [];
		} catch {
			return [];
		}
	});
}

export function percentOf(value: unknown): number | null {
	if (typeof value !== "number" || !Number.isFinite(value)) return null;
	return Math.min(100, Math.max(0, value));
}

function isoOf(value: unknown): string | null {
	if (typeof value === "string") {
		const time = Date.parse(value);
		return Number.isNaN(time) ? null : new Date(time).toISOString();
	}
	if (typeof value === "number" && Number.isFinite(value) && value > 0) return new Date(value * 1000).toISOString();
	return null;
}

const MINUTES_IN_DAY = 24 * 60;

/** A window's name from its length in minutes: 5-hour, Weekly, Monthly, or so many hours or days. */
export function windowLabel(minutes: number): string {
	if (minutes >= 28 * MINUTES_IN_DAY) return "Monthly";
	if (minutes === 7 * MINUTES_IN_DAY) return "Weekly";
	if (minutes % MINUTES_IN_DAY === 0) return `${minutes / MINUTES_IN_DAY}-day`;
	if (minutes % 60 === 0) return `${minutes / 60}-hour`;
	return `${minutes}-minute`;
}

/* Claude Code: `get_usage`, a control request of its stream-json input. */

const CLAUDE_REQUEST = "timber-usage";

function claudeAnswer(out: string): Json | null {
	return jsonLines(out).find(line => line.type === "control_response" && isRecord(line.response) && line.response.request_id === CLAUDE_REQUEST) ?? null;
}

function claudeWindow(value: unknown, label: string, model: string | null): UsageWindow[] {
	if (!isRecord(value)) return [];
	const percentUsed = percentOf(value.utilization);
	return percentUsed === null ? [] : [{ label, percentUsed, resetsAt: isoOf(value.resets_at), model }];
}

/**
 * When Claude Code's numbers are from: `seven_day_breakdown.as_of`, the
 * server's time for them, or undefined when it is missing or cannot be read.
 * When its usage request is refused (a 429), Claude Code answers the last
 * numbers it kept, as a success, and only this time says how old they are.
 */
function claudeAsOf(limits: Json): number | undefined {
	const breakdown = limits.seven_day_breakdown;
	// Only an ISO time with a date and a time of day: Date.parse would take "2026" or "1" too.
	if (!isRecord(breakdown) || typeof breakdown.as_of !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(breakdown.as_of)) return undefined;
	const time = Date.parse(breakdown.as_of);
	return Number.isFinite(time) ? time : undefined;
}

/** Claude Code's answer: the 5-hour and weekly windows, then each model's own weekly window, and when they are from. */
export function readClaudeUsage(out: string): UsageReading {
	const answer = claudeAnswer(out);
	const response = isRecord(answer?.response) ? answer.response : null;
	if (response?.subtype !== "success" || !isRecord(response.response)) return UNAVAILABLE;
	const { rate_limits_available: available, rate_limits: limits } = response.response;
	if (available !== true || !isRecord(limits)) return UNAVAILABLE;
	const scoped = Array.isArray(limits.model_scoped) ? limits.model_scoped : [];
	const windows = [
		...claudeWindow(limits.five_hour, "5-hour", null),
		...claudeWindow(limits.seven_day, "Weekly", null),
		...scoped.flatMap(entry => isRecord(entry) && typeof entry.display_name === "string" && entry.display_name.trim() !== "" ? claudeWindow(entry, "Weekly", entry.display_name.trim()) : []),
	];
	if (windows.length === 0) return UNAVAILABLE;
	const asOf = claudeAsOf(limits);
	return asOf === undefined ? { state: "read", windows } : { state: "read", windows, asOf };
}

/* Codex: `account/rateLimits/read` of `codex app-server`, over JSON-RPC lines. */

const CODEX_REQUEST = 2;
const CODEX_MAIN_LIMIT = "codex";

function codexAnswer(out: string): Json | null {
	return jsonLines(out).find(line => line.id === CODEX_REQUEST && ("result" in line || "error" in line)) ?? null;
}

/** A window of a snapshot: its length when given, else what its place means for the plan. */
function codexWindow(value: unknown, fallbackMinutes: number, model: string | null): UsageWindow[] {
	if (!isRecord(value)) return [];
	const percentUsed = percentOf(value.usedPercent);
	if (percentUsed === null) return [];
	const minutes = typeof value.windowDurationMins === "number" && value.windowDurationMins > 0 ? value.windowDurationMins : fallbackMinutes;
	return [{ label: windowLabel(minutes), percentUsed, resetsAt: isoOf(value.resetsAt), model }];
}

/** Paid plans have a 5-hour and a weekly window; Free and Go one monthly window, in the primary place. */
function codexSnapshotWindows(snapshot: Json, model: string | null): UsageWindow[] {
	const monthly = snapshot.planType === "free" || snapshot.planType === "go";
	return [
		...codexWindow(snapshot.primary, monthly ? 30 * MINUTES_IN_DAY : 5 * 60, model),
		...codexWindow(snapshot.secondary, 7 * MINUTES_IN_DAY, model),
	];
}

/** The resets Codex can use now, soonest to expire first, or none when it gives none. */
function codexResets(value: unknown): UsageResets | undefined {
	if (!isRecord(value) || !Array.isArray(value.credits)) return undefined;
	const credits = value.credits
		.filter((credit): credit is Json => isRecord(credit) && credit.status === "available")
		.map(credit => ({ title: typeof credit.title === "string" && credit.title.trim() !== "" ? credit.title.trim() : null, expiresAt: isoOf(credit.expiresAt) }))
		.sort((one, other) => (one.expiresAt ?? "\uffff").localeCompare(other.expiresAt ?? "\uffff"));
	const count = typeof value.availableCount === "number" && Number.isInteger(value.availableCount) && value.availableCount >= 0 ? value.availableCount : credits.length;
	return count === 0 ? undefined : { available: count, credits };
}

const modelOf = (id: string, snapshot: Json): string => typeof snapshot.limitName === "string" && snapshot.limitName.trim() !== "" ? snapshot.limitName.trim() : id;

/** The windows of Codex's answer: the plan's own, then each model's limits apart from them. */
function codexWindows(result: Json): UsageWindow[] {
	const byId = isRecord(result.rateLimitsByLimitId) ? result.rateLimitsByLimitId : {};
	const single = result.rateLimits;
	// Older clients give no limit ids: the one snapshot is the plan's.
	const main = isRecord(byId[CODEX_MAIN_LIMIT]) ? byId[CODEX_MAIN_LIMIT] : isRecord(single) && (single.limitId == null || single.limitId === CODEX_MAIN_LIMIT) ? single : null;
	const models = Object.entries(byId).flatMap(([id, snapshot]) => id !== CODEX_MAIN_LIMIT && isRecord(snapshot) ? codexSnapshotWindows(snapshot, modelOf(id, snapshot)) : []);
	return [...(main === null ? [] : codexSnapshotWindows(main, null)), ...models];
}

/** Codex's answer: its windows, and the resets it can use. */
export function readCodexUsage(out: string): UsageReading {
	const answer = codexAnswer(out);
	if (answer === null) return UNAVAILABLE;
	if (isRecord(answer.error)) {
		const message = typeof answer.error.message === "string" ? answer.error.message : "";
		return /\bauthentication required\b/i.test(message) ? { state: "not-signed-in" } : UNAVAILABLE;
	}
	if (!isRecord(answer.result)) return UNAVAILABLE;
	const windows = codexWindows(answer.result);
	if (windows.length === 0) return UNAVAILABLE;
	const resets = codexResets(answer.result.rateLimitResetCredits);
	return resets === undefined ? { state: "read", windows } : { state: "read", windows, resets };
}

/* Antigravity CLI: `agy usage --json`, one JSON line, after which it ends. */

/** The plan's own group of buckets: Gemini's. Every other group is a group of models apart from it. */
const AGY_MAIN_GROUP = /^gemini\b/i;
const AGY_WINDOWS: Record<string, string> = { "5h": "5-hour", weekly: "Weekly" };
const AGY_ORDER = ["5-hour", "Weekly"];

/** True when a group holds the plan's own windows: by its name, or every bucket's id starting with `gemini-`. */
function agyMain(name: string, buckets: readonly unknown[]): boolean {
	return AGY_MAIN_GROUP.test(name) || (buckets.length > 0 && buckets.every(bucket => isRecord(bucket) && typeof bucket.id === "string" && bucket.id.startsWith("gemini-")));
}

/** A bucket's window: used is what is not remaining, and a bucket not yet used has no reset time. Another window length is skipped. */
function agyWindow(bucket: unknown, model: string | null): UsageWindow[] {
	if (!isRecord(bucket) || typeof bucket.window !== "string" || typeof bucket.remaining_fraction !== "number") return [];
	const label = Object.hasOwn(AGY_WINDOWS, bucket.window) ? AGY_WINDOWS[bucket.window]! : null;
	const percentUsed = percentOf((1 - bucket.remaining_fraction) * 100);
	if (label === null || percentUsed === null) return [];
	return [{ label, percentUsed, resetsAt: typeof bucket.reset_time === "string" ? isoOf(bucket.reset_time) : null, model }];
}

/** A group's windows, 5-hour before Weekly, or none when it has no name. */
function agyGroup(group: unknown): { main: boolean; windows: UsageWindow[] } {
	if (!isRecord(group) || typeof group.name !== "string" || group.name.trim() === "" || !Array.isArray(group.buckets)) return { main: false, windows: [] };
	const name = group.name.trim();
	const main = agyMain(name, group.buckets);
	const windows = group.buckets.flatMap(bucket => agyWindow(bucket, main ? null : name));
	return { main, windows: windows.sort((one, other) => AGY_ORDER.indexOf(one.label) - AGY_ORDER.indexOf(other.label)) };
}

/**
 * Antigravity CLI's answer: Gemini's windows, the plan's own, then each other
 * group's as windows for those models. Only the windows are kept: the
 * envelope's conversation id, the descriptions, and the bucket ids are dropped.
 */
export function readAgyUsage(out: string): UsageReading {
	const answer = jsonLines(out).find(line => line.status === "SUCCESS" && isRecord(line.command) && line.command.name === "usage");
	const data = isRecord(answer?.command) ? answer.command.data : null;
	if (!isRecord(data) || !Array.isArray(data.groups)) return UNAVAILABLE;
	const groups = data.groups.map(agyGroup);
	const windows = [...groups.filter(group => group.main), ...groups.filter(group => !group.main)].flatMap(group => group.windows);
	return windows.length === 0 ? UNAVAILABLE : { state: "read", windows };
}

const CODEX_OUTCOMES: Record<string, UsageResetOutcome> = { reset: "reset", nothingToReset: "nothing-to-reset", noCredit: "no-credit", alreadyRedeemed: "already-redeemed" };

/** Codex's answer to `account/rateLimitResetCredit/consume`. */
export function readCodexReset(out: string): UsageResetOutcome {
	const answer = codexAnswer(out);
	const outcome = answer !== null && isRecord(answer.result) ? answer.result.outcome : null;
	return typeof outcome === "string" ? CODEX_OUTCOMES[outcome] ?? "failed" : "failed";
}

const CODEX_HELLO = [
	{ id: 1, method: "initialize", params: { clientInfo: { name: "timber_app", title: "Timber", version: "1" } } },
	{ method: "initialized" },
];

const jsonInput = (messages: readonly object[]): string => messages.map(message => `${JSON.stringify(message)}\n`).join("");

/** Each protocol a usage recipe can name. A new agent's client adds its own here. */
export const USAGE_PROTOCOLS: Record<AgentClientUsage["protocol"], UsageProtocol> = {
	"claude-control": {
		// `skip_behaviors` skips Claude Code's scan of a week of transcripts, which the app never reads; an older client ignores it.
		input: `${JSON.stringify({ type: "control_request", request_id: CLAUDE_REQUEST, request: { subtype: "get_usage", skip_behaviors: true } })}\n`,
		answered: out => claudeAnswer(out) !== null,
		read: readClaudeUsage,
	},
	"codex-app-server": {
		input: jsonInput([...CODEX_HELLO, { id: CODEX_REQUEST, method: "account/rateLimits/read" }]),
		answered: out => codexAnswer(out) !== null,
		read: readCodexUsage,
		modelsApart: true,
		// No credit id is sent: Codex picks which reset is used.
		reset: {
			input: attempt => jsonInput([...CODEX_HELLO, { id: CODEX_REQUEST, method: "account/rateLimitResetCredit/consume", params: { idempotencyKey: attempt } }]),
			answered: out => codexAnswer(out) !== null,
			read: readCodexReset,
		},
	},
	// Nothing is sent, and it runs until it ends, not stopped once it answered, since it may still be saving its own sign-in.
	"agy-usage": {
		input: null,
		read: readAgyUsage,
		modelsApart: true,
	},
};

/** Whether an agent's model windows are those models' alone (`UsageProtocol.modelsApart`). */
export function modelsApart(agent: AgentId): boolean {
	const usage = agentById(agent).usage;
	return usage?.source === "client" && USAGE_PROTOCOLS[usage.protocol].modelsApart === true;
}

/** The plan's own windows, without those of one model. */
export function mainWindows(reading: UsageReading): UsageWindow[] {
	return reading.state === "read" ? reading.windows.filter(window => window.model === null) : [];
}

/**
 * The row whose executable is asked for a saved row's plan limits, or null
 * when none is: its agent gives no limits, or the row runs a wrapper with no
 * config folder. An agent read with a key (Cursor, OpenCode) runs nothing,
 * so its row is the one, wrapper or not. A row that runs the agent's own executable is asked as it
 * is. A wrapper, such as a `claude-personal` script, is never run, since it
 * could start a session: with a config folder set, the agent's own
 * executable is asked with that folder instead, which is the account.
 */
export function usageSetting(setting: AgentSetting, agent: AgentDefinition, ownExecutable: boolean): AgentSetting | null {
	if (agent.usage === null) return null;
	// Read with a key, nothing runs: the row stands for its agent, wrapper or not.
	if (ownExecutable || agent.usage.source === "key") return setting;
	const folder = setting.configFolder?.trim();
	const own = agent.executables[0];
	if (folder === undefined || folder === "" || agent.resume?.conversations.folderVariable === undefined || own === undefined) return null;
	return { name: setting.name, command: own, configFolder: folder };
}
