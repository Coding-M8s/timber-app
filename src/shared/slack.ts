/**
 * Slack bots (issue 669): the pure part. Each bot that Slack may call gets its
 * own Slack app, made from the app with `apps.manifest.create` and owned by one
 * person; only the owner's machine holds its tokens and talks to Slack. There
 * is no relay. The tokens stay in the main process (src/bun/slack-tokens.ts):
 * the window learns only a bot's `SlackState`, and no message here ever holds
 * a token.
 */

/** The bot events a bot's Slack app listens to: a mention in a channel, and a direct message. */
export const SLACK_BOT_EVENTS = ["app_mention", "message.im"] as const;

/** The bot token scopes a bot's Slack app asks for, and no other. */
export const SLACK_BOT_SCOPES = ["app_mentions:read", "im:history", "channels:history", "groups:history", "chat:write", "reactions:write", "users:read"] as const;

/** The longest name Slack takes for an app. A bot's name may be longer (40), so it is cut. */
const SLACK_APP_NAME_LIMIT = 35;

/**
 * The manifest of a bot's Slack app (`apps.manifest.create`): named after the
 * bot, on Socket Mode (Slack makes no request to this machine), with a
 * messages tab so people can write to it directly.
 */
export function slackManifest(botName: string) {
	const name = botName.slice(0, SLACK_APP_NAME_LIMIT);
	return {
		display_information: { name },
		features: {
			app_home: { home_tab_enabled: false, messages_tab_enabled: true, messages_tab_read_only_enabled: false },
			bot_user: { display_name: name, always_online: false },
		},
		oauth_config: { scopes: { bot: [...SLACK_BOT_SCOPES] } },
		settings: {
			event_subscriptions: { bot_events: [...SLACK_BOT_EVENTS] },
			interactivity: { is_enabled: false },
			org_deploy_enabled: false,
			socket_mode_enabled: true,
			token_rotation_enabled: false,
		},
	};
}

/**
 * A bot file's `slack` block, as Timber reads it (Coding-M8s/timber#282):
 * `issue` makes a tracker issue of a message, `answer` answers in the thread.
 * `channels` null takes a mention in any channel the bot is in; `direct`
 * takes direct messages; `callers` are member IDs (people) and bot IDs
 * (other apps) who may call it, besides its owner. The app never reads the
 * file for it: Timber's list carries it (issue 670).
 */
export interface BotSlack {
	mode: "issue" | "answer";
	app: string | null;
	owner: string | null;
	channels: readonly string[] | null;
	direct: boolean;
	callers: readonly string[];
}

/** The page of a Slack app's settings, where it is installed and its tokens are made. */
export const slackAppSettingsUrl = (app: string) => `https://api.slack.com/apps/${encodeURIComponent(app)}`;

/** Slack IDs as Timber reads them in a bot file: a prefix letter, then 8 to 11 uppercase letters or digits. */
export const isSlackAppId = (value: unknown): value is string => typeof value === "string" && /^A[A-Z0-9]{8,11}$/u.test(value);
export const isSlackMemberId = (value: unknown): value is string => typeof value === "string" && /^[UW][A-Z0-9]{8,11}$/u.test(value);
export const isSlackTeamId = (value: unknown): value is string => typeof value === "string" && /^[TE][A-Z0-9]{8,11}$/u.test(value);

/**
 * Where a bot's Slack app stands on this machine:
 * - `not-connected`: no app, or this machine holds the app but not its tokens;
 * - `connecting`: the app was made here and waits for its tokens;
 * - `connected`: this machine holds the app's tokens;
 * - `owned-elsewhere`: the bot file names an app whose tokens are on another machine;
 * - `lost`: the connection to Slack failed (Socket Mode, issue 671), with the reason.
 */
export type SlackStateName = "not-connected" | "connecting" | "connected" | "owned-elsewhere" | "lost";

export interface SlackState {
	state: SlackStateName;
	/** Why, for `lost`; otherwise null. */
	reason: string | null;
	/**
	 * The owner's display name, read with this machine's bot token, so only
	 * for a bot connected here; null otherwise (a teammate's machine holds no
	 * token for the workspace).
	 */
	ownerName: string | null;
}

/**
 * What this machine keeps about one bot's Slack app, without its tokens:
 * `owner` is null until Connect Slack finished (the app waits for its
 * tokens), and `connected` says whether the tokens are held now (Disconnect
 * forgets them and keeps the app, so Connect uses it again).
 */
export interface SlackBotHeld {
	app: string;
	owner: string | null;
	connected: boolean;
}

/**
 * A bot's state from what this machine holds and what its file names: pure,
 * no file read. `fileApp` is the file's `slack.app` as listed, or null (also
 * while the list does not carry it). `mine` says the file's owner is the
 * person of a workspace saved here, so their second machine may connect too.
 * `lost` is why the bot's socket cannot reach Slack, for a connected bot.
 */
export function slackStateOf(held: SlackBotHeld | null, fileApp: string | null, options: { mine?: boolean; ownerName?: string | null; lost?: string | null } = {}): SlackState {
	const state = (name: SlackStateName): SlackState => ({ state: name, reason: null, ownerName: name === "connected" ? options.ownerName ?? null : null });
	if (held !== null && (fileApp === null || fileApp === held.app)) {
		// The socket's failure, for a bot connected here (./slack-socket.ts).
		if (held.connected && options.lost) return { state: "lost", reason: options.lost, ownerName: options.ownerName ?? null };
		if (held.connected) return state("connected");
		return state(held.owner === null ? "connecting" : "not-connected");
	}
	return state(fileApp === null || options.mine === true ? "not-connected" : "owned-elsewhere");
}

/** The configuration tokens a person pastes from their workspace's app settings page: both made together. */
export interface SlackConfigTokens {
	configToken: string;
	refreshToken: string;
}

export type SlackConnectStartResult =
	/** No configuration token is saved for a workspace: ask for one, then start again with it. */
	| { outcome: "needs-config" }
	/** The app is made (or was made before, and is used again): open its settings page to install it and make its tokens. */
	| { outcome: "created"; app: string; settingsUrl: string }
	| { outcome: "failed"; message: string };

export type SlackConnectFinishResult =
	| { outcome: "connected"; state: SlackState }
	| { outcome: "failed"; message: string };

export type SlackDisconnectResult = { outcome: "disconnected" } | { outcome: "failed"; message: string };

/** A token as pasted: one line without spaces, or null. */
export function cleanSlackToken(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const token = value.trim();
	return token.length > 0 && token.length <= 512 && /^[\x21-\x7e]+$/u.test(token) ? token : null;
}

// Prefixes are built so this file's text never names a token kind literally: no message here holds one.
const BOT_PREFIX = ["xo", "xb-"].join("");
const APP_PREFIX = ["xa", "pp-"].join("");

export const isSlackBotToken = (token: string) => token.startsWith(BOT_PREFIX);
export const isSlackAppToken = (token: string) => token.startsWith(APP_PREFIX);

/** The app ID an app-level token names (its second part), or null. */
export function appOfAppToken(token: string): string | null {
	const app = token.split("-")[2];
	return isSlackAppId(app) ? app : null;
}

export const SLACK_CONFIG_REFUSED = "The configuration token was refused. Make a new one.";
export const SLACK_BOT_TOKEN_WRONG = "The Bot User OAuth Token is not a bot token. Copy it from the app's Install App page.";
export const SLACK_APP_TOKEN_WRONG = "The app-level token is not an app-level token. Make one with connections:write on the app's Basic Information page.";
export const SLACK_CONFIG_WRONG = "Paste both the access token and the refresh token from Your App Configuration Tokens.";

/** Slack's answers that mean a configuration token, or its refresh token, can no longer be used. */
const DEAD_TOKEN_CODES = new Set(["invalid_auth", "invalid_refresh_token", "token_expired", "token_revoked", "not_authed", "account_inactive"]);
export const isDeadTokenCode = (code: string) => DEAD_TOKEN_CODES.has(code);

/** What one failed Slack call says to the person: Slack's method and its error code, never the request. */
export function describeSlackError(method: string, code: string, details: readonly string[] = []): string {
	if ((method === "apps.manifest.create" || method === "tooling.tokens.rotate") && isDeadTokenCode(code)) return SLACK_CONFIG_REFUSED;
	if (code === "offline") return `Slack could not be reached for ${method}. Check the connection and try again.`;
	if (code === "ratelimited") return `Slack asked to wait before ${method} again. Try again in a minute.`;
	const more = details.length === 0 ? "" : ` ${details.join(" ").slice(0, 300)}`;
	return `Slack refused ${method}: ${code}.${more}`;
}

/** The front matter of a bot file: the line index of each `---`, or null without one. */
function frontMatter(lines: readonly string[]): { start: number; end: number } | null {
	if (lines[0]?.replace(/\r$/u, "").trimEnd() !== "---") return null;
	const end = lines.findIndex((line, index) => index > 0 && line.replace(/\r$/u, "").trimEnd() === "---");
	return end === -1 ? null : { start: 0, end };
}

/** The lines of the top-level `slack:` block of a bot file, with its children's indent, or why there is none to edit. */
function slackBlock(lines: readonly string[]): { header: number; end: number; indent: string } | string {
	const front = frontMatter(lines);
	if (front === null) return "The bot file has no settings between --- lines.";
	const header = lines.findIndex((line, index) => index > front.start && index < front.end && /^slack:/u.test(line));
	if (header === -1) return "The bot file has no slack block. Add one with mode and callers first.";
	if (!/^slack:[ \t]*(#.*)?\r?$/u.test(lines[header] ?? "")) return "The bot file's slack block is written on one line. Write it as one key per line to connect.";
	let end = header + 1;
	while (end < front.end && /^([ \t#]|\r?$)/u.test(lines[end] ?? "")) end += 1;
	const first = lines.slice(header + 1, end).find(line => /^[ \t]+[^\s#]/u.test(line));
	if (first === undefined) return "The bot file's slack block is empty.";
	return { header, end, indent: /^[ \t]+/u.exec(first)?.[0] ?? "  " };
}

const keyLine = (key: string, indent: string) => new RegExp(`^${indent}${key}:(?=[ \\t]|\\r?$)`, "u");

/** The `app` and `owner` the bot file's slack block names, read from its text, or null for each it lacks. */
export function readSlackIds(text: string): { app: string | null; owner: string | null } {
	const lines = text.split("\n");
	const block = slackBlock(lines);
	if (typeof block === "string") return { app: null, owner: null };
	const value = (key: string) => {
		const line = lines.slice(block.header + 1, block.end).find(entry => keyLine(key, block.indent).test(entry));
		const match = line === undefined ? null : /:[ \t]*["']?([A-Z0-9]+)["']?[ \t]*(#.*)?\r?$/u.exec(line);
		return match?.[1] ?? null;
	};
	return { app: value("app"), owner: value("owner") };
}

/**
 * The bot file with `app` and `owner` set in its slack block, every other byte
 * kept: a line already there keeps its trailing comment, and a missing one goes
 * after `mode:` (or first) at the block's indent. Or why it cannot be edited.
 * Timber reads the result again, so a mistake here never runs.
 */
export function withSlackIds(text: string, ids: { app: string; owner: string }): { text: string } | { problem: string } {
	if (!isSlackAppId(ids.app) || !isSlackMemberId(ids.owner)) return { problem: "Slack gave an app or member ID Timber would not read." };
	const lines = text.split("\n");
	const block = slackBlock(lines);
	if (typeof block === "string") return { problem: block };
	const crlf = (lines[block.header] ?? "").endsWith("\r") ? "\r" : "";
	const inserts: string[] = [];
	for (const key of ["app", "owner"] as const) {
		const at = lines.findIndex((line, index) => index > block.header && index < block.end && keyLine(key, block.indent).test(line));
		if (at === -1) {
			inserts.push(`${block.indent}${key}: ${ids[key]}${crlf}`);
			continue;
		}
		const comment = /([ \t]+#.*?)?(\r?)$/u.exec((lines[at] ?? "").slice(block.indent.length + key.length + 1));
		lines[at] = `${block.indent}${key}: ${ids[key]}${comment?.[1] ?? ""}${comment?.[2] ?? ""}`;
	}
	const mode = lines.findIndex((line, index) => index > block.header && index < block.end && keyLine("mode", block.indent).test(line));
	lines.splice((mode === -1 ? block.header : mode) + 1, 0, ...inserts);
	return { text: lines.join("\n") };
}

/** Why Connect Slack cannot write into a bot file's text, or null when it can. */
export function slackBlockProblem(text: string): string | null {
	const block = slackBlock(text.split("\n"));
	return typeof block === "string" ? block : null;
}
