import { describeSlackError } from "../shared/slack";
import { cappedText } from "./capped-text";

/**
 * Slack's Web API, over plain `fetch` (no Slack SDK), for the main process
 * only (issue 669). Every token goes in the Authorization header, never in a
 * URL, and in a body only for `tooling.tokens.rotate`, whose refresh token
 * Slack takes as a form field; a redirect is refused, so a token is never sent on to another
 * host; each call gives up after `timeoutMs`. A failure throws `SlackError`
 * with Slack's method and error code, and nothing of the request. Message
 * text is never logged here or by callers.
 */

const SLACK_API = "https://slack.com/api/";
/** The longest answer read: a page of members or replies is far smaller. */
const ANSWER_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 15_000;

export class SlackError extends Error {
	readonly method: string;
	/** Slack's `error`, or the app's: `offline` (no answer), `http_<status>` (not a Slack answer), `unreadable`. */
	readonly code: string;
	constructor(method: string, code: string, details: readonly string[] = []) {
		super(describeSlackError(method, code, details));
		this.name = "SlackError";
		this.method = method;
		this.code = code;
	}
}

export type SlackFetch = (url: string, init: RequestInit) => Promise<Response>;

export interface SlackMember {
	id: string;
	name: string;
	realName: string | null;
	displayName: string | null;
	deleted: boolean;
	isBot: boolean;
}

export interface SlackMessage {
	ts: string;
	user: string | null;
	botId: string | null;
	text: string;
}

export interface SlackApi {
	/** `tooling.tokens.rotate`: a new configuration access and refresh token; the old refresh token is spent. */
	rotate(refreshToken: string): Promise<{ configToken: string; refreshToken: string; team: string; user: string; expiresAt: number }>;
	/** `apps.manifest.create` with a configuration access token. */
	createApp(configToken: string, manifest: object): Promise<{ app: string }>;
	/** `auth.test`: who a token belongs to. `botId` only for a bot token. */
	authTest(token: string): Promise<{ team: string; teamName: string | null; user: string; botId: string | null }>;
	/** `bots.info`: the app a bot user belongs to. */
	botInfo(botToken: string, bot: string): Promise<{ app: string | null }>;
	/** `chat.postMessage`. */
	post(botToken: string, message: { channel: string; text: string; threadTs?: string }): Promise<{ ts: string }>;
	/** `chat.postEphemeral`: seen only by one person. */
	postEphemeral(botToken: string, message: { channel: string; user: string; text: string; threadTs?: string }): Promise<void>;
	/** `chat.getPermalink`: a message's link. */
	permalink(botToken: string, message: { channel: string; ts: string }): Promise<string>;
	/** `reactions.add`. */
	react(botToken: string, reaction: { channel: string; ts: string; name: string }): Promise<void>;
	/** `conversations.replies`, one page. */
	replies(botToken: string, thread: { channel: string; ts: string; cursor?: string }): Promise<{ messages: SlackMessage[]; next: string | null }>;
	/** `users.list`, one page. */
	users(botToken: string, cursor?: string): Promise<{ members: SlackMember[]; next: string | null }>;
	/** `users.info`. */
	user(botToken: string, id: string): Promise<SlackMember>;
	/** `apps.connections.open`: a Socket Mode address, with an app-level token. */
	openConnection(appToken: string): Promise<{ url: string }>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => typeof value === "string" && value.length > 0 ? value : null;

function member(value: unknown): SlackMember | null {
	if (!isRecord(value) || text(value.id) === null) return null;
	const profile = isRecord(value.profile) ? value.profile : {};
	return {
		id: value.id as string, name: text(value.name) ?? (value.id as string),
		realName: text(value.real_name) ?? text(profile.real_name), displayName: text(profile.display_name),
		deleted: value.deleted === true, isBot: value.is_bot === true,
	};
}

const nextCursor = (answer: Record<string, unknown>) => isRecord(answer.response_metadata) ? text(answer.response_metadata.next_cursor) : null;

export function createSlackApi(options: { fetch?: SlackFetch; timeoutMs?: number } = {}): SlackApi {
	const fetcher: SlackFetch = options.fetch ?? ((url, init) => fetch(url, init));
	const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;

	/** Ask Slack once; a request that got no answer is `offline`. GET methods take their arguments in the address. */
	async function send(method: string, token: string | null, form: URLSearchParams, get: boolean): Promise<Response> {
		const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
		if (token !== null) headers.authorization = `Bearer ${token}`;
		const query = get && form.size > 0 ? `?${form}` : "";
		try {
			return await fetcher(`${SLACK_API}${method}${query}`, { method: get ? "GET" : "POST", headers, body: get ? null : form.toString(), redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
		} catch {
			throw new SlackError(method, "offline");
		}
	}

	/** An answer as JSON, or null when it is not, or too long. */
	async function answerOf(method: string, response: Response): Promise<unknown> {
		let body: string | null;
		try {
			body = await cappedText(response, ANSWER_BYTES);
		} catch {
			throw new SlackError(method, "offline");
		}
		try {
			return body === null ? null : JSON.parse(body);
		} catch {
			return null;
		}
	}

	/** Slack's refusal: its error code, and for a manifest its errors' messages. */
	function refusal(method: string, answer: Record<string, unknown>): SlackError {
		const details = Array.isArray(answer.errors) ? answer.errors.flatMap(entry => isRecord(entry) && typeof entry.message === "string" ? [entry.message.slice(0, 200)] : []) : [];
		return new SlackError(method, typeof answer.error === "string" ? answer.error.slice(0, 100) : "unreadable", details);
	}

	/** Call one method and give its answer when `ok`; throw `SlackError` otherwise. */
	async function call(method: string, token: string | null, args: Record<string, string | undefined>, get = false): Promise<Record<string, unknown>> {
		const form = new URLSearchParams(Object.entries(args).flatMap(([key, value]) => value === undefined ? [] : [[key, value]]));
		const response = await send(method, token, form, get);
		if (response.status === 429) throw new SlackError(method, "ratelimited");
		const answer = await answerOf(method, response);
		if (!isRecord(answer)) throw new SlackError(method, response.ok ? "unreadable" : `http_${response.status}`);
		if (answer.ok !== true) throw refusal(method, answer);
		return answer;
	}

	const need = <Value>(method: string, value: Value | null): Value => {
		if (value === null) throw new SlackError(method, "unreadable");
		return value;
	};

	return {
		async rotate(refreshToken) {
			const answer = await call("tooling.tokens.rotate", null, { refresh_token: refreshToken });
			const exp = answer.exp;
			if (typeof exp !== "number") throw new SlackError("tooling.tokens.rotate", "unreadable");
			return {
				configToken: need("tooling.tokens.rotate", text(answer.token)), refreshToken: need("tooling.tokens.rotate", text(answer.refresh_token)),
				team: need("tooling.tokens.rotate", text(answer.team_id)), user: need("tooling.tokens.rotate", text(answer.user_id)), expiresAt: exp * 1000,
			};
		},
		async createApp(configToken, manifest) {
			const answer = await call("apps.manifest.create", configToken, { manifest: JSON.stringify(manifest) });
			return { app: need("apps.manifest.create", text(answer.app_id)) };
		},
		async authTest(token) {
			const answer = await call("auth.test", token, {});
			return { team: need("auth.test", text(answer.team_id)), teamName: text(answer.team), user: need("auth.test", text(answer.user_id)), botId: text(answer.bot_id) };
		},
		async botInfo(botToken, bot) {
			const answer = await call("bots.info", botToken, { bot }, true);
			return { app: isRecord(answer.bot) ? text(answer.bot.app_id) : null };
		},
		async post(botToken, { channel, text: message, threadTs }) {
			const answer = await call("chat.postMessage", botToken, { channel, text: message, thread_ts: threadTs });
			return { ts: need("chat.postMessage", text(answer.ts)) };
		},
		async postEphemeral(botToken, { channel, user, text: message, threadTs }) {
			await call("chat.postEphemeral", botToken, { channel, user, text: message, thread_ts: threadTs });
		},
		async permalink(botToken, { channel, ts }) {
			const answer = await call("chat.getPermalink", botToken, { channel, message_ts: ts }, true);
			return need("chat.getPermalink", text(answer.permalink));
		},
		async react(botToken, { channel, ts, name }) {
			await call("reactions.add", botToken, { channel, timestamp: ts, name });
		},
		async replies(botToken, { channel, ts, cursor }) {
			const answer = await call("conversations.replies", botToken, { channel, ts, cursor, limit: "200" }, true);
			const messages = (Array.isArray(answer.messages) ? answer.messages : []).flatMap(entry => isRecord(entry) && text(entry.ts) !== null
				? [{ ts: entry.ts as string, user: text(entry.user), botId: text(entry.bot_id), text: typeof entry.text === "string" ? entry.text : "" }]
				: []);
			return { messages, next: nextCursor(answer) };
		},
		async users(botToken, cursor) {
			const answer = await call("users.list", botToken, { cursor, limit: "200" }, true);
			const members = (Array.isArray(answer.members) ? answer.members : []).flatMap(entry => member(entry) ?? []);
			return { members, next: nextCursor(answer) };
		},
		async user(botToken, id) {
			const answer = await call("users.info", botToken, { user: id }, true);
			return need("users.info", member(answer.user));
		},
		async openConnection(appToken) {
			const answer = await call("apps.connections.open", appToken, {});
			return { url: need("apps.connections.open", text(answer.url)) };
		},
	};
}
