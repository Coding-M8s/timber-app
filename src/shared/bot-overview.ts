import { isFields } from "./timber-ls";

/**
 * What a phone is shown of a repository's bots (issue 917): the rows of the
 * window's Bots view in their finished words, and nothing else of a bot. The
 * window writes it from its own Bots view (src/mainview/bot-overview-format.ts)
 * and shares it with the main process, which keeps the latest one and answers
 * a phone from it, so a phone's read runs no Timber and its rows never differ
 * from the window's. A bot's file, path, digests, instructions, events, and
 * Slack app and callers have no field here, so they cannot be sent.
 */

/** What a bot's row says it is. */
export const BOT_ROW_STATES = ["off", "on", "needs-approval", "invalid", "cannot-approve"] as const;
export type BotRowState = typeof BOT_ROW_STATES[number];

/** The colors a bot's Slack line has, as in the window. */
export const BOT_SLACK_TONES = ["not-connected", "connecting", "connected", "owned-elsewhere", "lost", "reading", "unsupported"] as const;
export type BotSlackTone = typeof BOT_SLACK_TONES[number];

export interface BotOverviewRow {
	name: string;
	/** Whether its switch is on, which a bot that waits for approval can be too. */
	on: boolean;
	state: BotRowState;
	/** The state in the window's words, such as "Needs approval". */
	stateWords: string;
	/** "Start · label bot:bug · cap 2 · every 5m", or null for an invalid file. */
	summary: string | null;
	/** Timber's error for an invalid file, or why a valid one cannot run. */
	problem: string | null;
	/** Its newest log line and when it was written, in milliseconds since the epoch. Null before it did anything since the app opened. */
	last: { at: number; text: string } | null;
	/** Its Slack line, or null for a bot without one. */
	slack: { text: string; reason: string | null; tone: BotSlackTone } | null;
	/** Whether the window offers its switch. */
	canSwitch: boolean;
	/** What pressing the switch does now, in the window's words, or null without a switch. */
	switchHint: string | null;
	/** Whether the person approved the file as it is now, so turning it on needs no approval. */
	approved: boolean;
	/** The listed worktrees it took and started its agent in, oldest first. */
	worktrees: BotOverviewWorktree[];
}

/** A worktree a bot works in: its absolute path, and its issue. */
export interface BotOverviewWorktree {
	path: string;
	key: string;
	title: string;
}

/** A repository's bots as the window shows them: its rows, or the one line in their place. */
export type BotOverview =
	| { state: "listed"; bots: BotOverviewRow[] }
	| { state: "reading" | "unsupported" | "failed" | "empty"; message: string };

/** The longest free text an overview carries, in UTF-16 code units. */
export const MAX_BOT_TEXT = 300;
/** The most bots and worktrees of one bot an overview carries: more than Timber lists, and well inside one bridge message. */
export const MAX_OVERVIEW_BOTS = 100;
export const MAX_OVERVIEW_WORKTREES = 20;
/** A path is never cut, only refused. */
const MAX_PATH = 4096;

/**
 * The shapes of a secret that Timber, Slack, or a tracker may quote in an
 * error, each with what is kept of it. A token that stands alone is hidden at
 * any length, as a cut may have left only its start. One with something right
 * before it (a percent code, a color code, a name) is hidden when enough
 * follows its prefix to make it no word. No shape repeats a repetition, so a
 * long text costs no more than its length.
 */
const SECRETS: readonly (readonly [RegExp, string])[] = [
	// Slack's tokens: bot, user, app, refresh, and configuration ones.
	[/x(?:ox[a-z](?:\.xox[a-z])?-|wfp-|app-\d)[\w.%-]{16,}/giu, "[hidden]"],
	[/\bx(?:ox[a-z](?:\.xox[a-z])?|app|wfp)-[\w.%-]+/giu, "[hidden]"],
	// A socket address: its query holds the ticket that opens it.
	[/\bwss?:\/\/\S+/giu, "[hidden]"],
	[/\b(?:gh[a-z]_|github_pat_|lin_api_|lin_oauth_|ATATT|ATCTT)[\w=.-]+/gu, "[hidden]"],
	[/(?:github_pat_|ATATT|ATCTT)[\w=.-]{16,}/gu, "[hidden]"],
	// Sixteen letters and digits in a row, which "laughs_and_..." and "berlin_api_..." do not have.
	[/(?:gh[oprsu]_(?:\d+_)?|lin_api_|lin_oauth_)[A-Za-z\d]{16}[\w=.-]*/gu, "[hidden]"],
	// The keys of model providers, and the access key ids of AWS. Not after a letter ("task-..."), unless it ends a percent code, a color code, or a line break written out.
	[/(^|[^A-Za-z]|%[\dA-Fa-f]{2}|\[[\d;]{0,9}m|\\[nrt])(?:sk-[\w-]{16,}|(?:AKIA|ASIA)[A-Z\d]{16})/gu, "$1[hidden]"],
	// A Slack address that posts to a channel for whoever holds it, also percent-encoded or without its scheme.
	[/(?:https?(?::|%3A)(?:\/|%2F){2})?hooks\.slack(?:-gov)?\.com(?:\/|%2F)\S+/giu, "[hidden]"],
	[/\b(Authorization["']?\s*[=:]\s*["']?\w+)\s+[^\s"']+/giu, "$1 [hidden]"],
	[/\b(Bearer|Basic)\s+[\w.~+/=-]+/giu, "$1 [hidden]"],
	// A value named as one, such as SLACK_BOT_TOKEN=, "client_secret":, or ?ticket=.
	[/([\w-]{0,60}(?:token|ticket|secret|password|key))(["']?\s*[=:]\s*["']?)[^\s"'&,;]{8,}/giu, "$1$2[hidden]"],
	// What a bot was approved as: the line that says it takes an issue names both.
	[/(--(?:workflow-)?digest=)[^\s"']+/gu, "$1[hidden]"],
];

const ADDRESS = /([a-z][a-z\d+.-]{0,30}:\/\/)(\S+)/giu;

/**
 * What follows an address's scheme, with its name and password hidden: all up
 * to the last `@`, as a password may hold one. An address cut where its
 * password may still go on is hidden up to the cut. A port and a path, or a
 * path after the `@`, show that it does not.
 */
function withoutLogin(rest: string): string {
	const at = rest.lastIndexOf("@");
	const cut = rest.lastIndexOf("…");
	const open = cut > at && (at > 0 ? !rest.slice(at, cut).includes("/") : /^[^/:]*:(?!\d{1,5}\/)/u.test(rest.slice(0, cut)));
	if (open) return `[hidden]${rest.slice(cut)}`;
	return at > 0 ? `[hidden]${rest.slice(at)}` : rest;
}

/** A text with every known shape of a secret hidden, cut to `MAX_BOT_TEXT`. Hidden before it is cut, so a cut never leaves half a token. */
export function withoutSecrets(text: string): string {
	const hidden = SECRETS.reduce((now, [shape, kept]) => now.replace(shape, kept), text)
		.replace(ADDRESS, (_address, scheme: string, rest: string) => `${scheme}${withoutLogin(rest)}`);
	return hidden.length <= MAX_BOT_TEXT ? hidden : `${hidden.slice(0, MAX_BOT_TEXT - 1)}…`;
}

const isOneOf = <Value extends string>(values: readonly Value[], value: unknown): value is Value => typeof value === "string" && (values as readonly string[]).includes(value);
const textOrNull = (value: unknown): string | null => typeof value === "string" ? withoutSecrets(value) : null;
const isPath = (value: unknown): value is string => typeof value === "string" && value !== "" && value.length <= MAX_PATH;

function readLast(value: unknown): BotOverviewRow["last"] {
	if (!isFields(value) || typeof value.at !== "number" || !Number.isFinite(value.at) || typeof value.text !== "string") return null;
	return { at: value.at, text: withoutSecrets(value.text) };
}

function readSlack(value: unknown): BotOverviewRow["slack"] {
	if (!isFields(value) || typeof value.text !== "string" || !isOneOf(BOT_SLACK_TONES, value.tone)) return null;
	return { text: withoutSecrets(value.text), reason: textOrNull(value.reason), tone: value.tone };
}

function readWorktree(value: unknown): BotOverviewWorktree[] {
	if (!isFields(value) || !isPath(value.path) || typeof value.key !== "string" || typeof value.title !== "string") return [];
	return [{ path: value.path, key: withoutSecrets(value.key), title: withoutSecrets(value.title) }];
}

function readRow(value: unknown): BotOverviewRow[] {
	if (!isFields(value) || typeof value.name !== "string" || value.name === "" || !isOneOf(BOT_ROW_STATES, value.state) || typeof value.stateWords !== "string") return [];
	return [{
		// Never changed: the switch names the bot with it.
		name: value.name,
		on: value.on === true,
		state: value.state,
		stateWords: withoutSecrets(value.stateWords),
		summary: textOrNull(value.summary),
		problem: textOrNull(value.problem),
		last: readLast(value.last),
		slack: readSlack(value.slack),
		canSwitch: value.canSwitch === true,
		switchHint: textOrNull(value.switchHint),
		approved: value.approved === true,
		worktrees: (Array.isArray(value.worktrees) ? value.worktrees : []).flatMap(readWorktree).slice(-MAX_OVERVIEW_WORKTREES),
	}];
}

/**
 * An overview read field by field, with secrets hidden in every text: only
 * the fields named above are kept, so one added to a bot later never goes to
 * a phone by itself. Null for anything that is not an overview. The window
 * builds its overview through this, and the main process reads it again.
 */
export function readBotOverview(value: unknown): BotOverview | null {
	if (!isFields(value)) return null;
	if (value.state === "listed") return Array.isArray(value.bots) ? { state: "listed", bots: value.bots.flatMap(readRow).slice(0, MAX_OVERVIEW_BOTS) } : null;
	if (!isOneOf(["reading", "unsupported", "failed", "empty"] as const, value.state) || typeof value.message !== "string") return null;
	return { state: value.state, message: withoutSecrets(value.message) };
}

/** What a phone is told before the window shared a repository's bots. */
export const BOTS_NOT_READ = "Reading the bots.";
export const UNREAD_BOTS: BotOverview = { state: "reading", message: BOTS_NOT_READ };

/** What a phone is told of a repository that is not in the app's list. */
export const botsNotListed = (repository: string): BotOverview => ({ state: "failed", message: `${repository} is not a repository in this app's list.` });
