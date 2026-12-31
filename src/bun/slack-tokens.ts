import { dirname, join } from "node:path";
import { type SlackBotHeld, cleanSlackToken, isSlackAppId, isSlackMemberId, isSlackTeamId } from "../shared/slack";
import { isRecord } from "../shared/agent-usage";
import { messageOf } from "../shared/error-message";
import { type SecretFile, type SecretKeeper, type SecretSlot, createSecretKeeper } from "./secret-store";

/**
 * The Slack tokens of this machine (issue 669): in the system keyring, or in
 * slack-tokens.json beside the settings file when there is no usable keyring
 * (./secret-store.ts). The file also holds what is not secret, is made for
 * this user only, and is written to a temporary file that is then renamed over
 * it.
 *
 * - Per workspace, the person's App Configuration access and refresh tokens,
 *   with when the access token expires and the person's member ID.
 * - Per repository (by primary checkout) and bot, its Slack app: the app ID,
 *   the workspace, the owner's member ID once connected, and the bot token
 *   and app-level token while connected.
 *
 * A token never leaves the main process: never sent to the window, never put
 * in an agent's environment, never logged. It imports nothing of Electrobun.
 */

export const SLACK_TOKENS_FILE = "slack-tokens.json";

export function slackTokensFilePath(settingsFile: string): string {
	return join(dirname(settingsFile), SLACK_TOKENS_FILE);
}

/** One workspace's configuration tokens, renewed with `tooling.tokens.rotate`. */
export interface SlackWorkspace {
	team: string;
	/** The member ID of the person the configuration token belongs to. */
	user: string;
	configToken: string;
	refreshToken: string;
	/** When the access token expires, in milliseconds since 1970. */
	expiresAt: number;
	/** When it was saved, in milliseconds since 1970: the latest is used when no workspace is named. */
	savedAt: number;
}

/** One bot's Slack app on this machine. Both tokens are null while the app waits for them, and after Disconnect. A watch bot's app has no app-level token. */
export interface SlackBotTokens {
	app: string;
	team: string;
	/** The member ID of the person whose configuration token made or took the app here: the owner once connected. */
	user: string;
	/** The owner's member ID, null until Connect Slack finished. */
	owner: string | null;
	botToken: string | null;
	appToken: string | null;
}

export interface SlackTokens {
	/** The file's tokens in the keyring: loaded at start, forgotten on uninstall. */
	readonly secrets: SecretFile;
	/** Why the file cannot be used, or null. While it cannot, nothing is read; saving writes a new file in its place, except while blocked. */
	problem(): string | null;
	/** Why the tokens are in a keyring that does not give them, or null. While set, nothing is saved and no bot can be connected or disconnected. */
	blocked(): string | null;
	workspace(team: string): SlackWorkspace | null;
	/** The workspace saved last, or null. */
	latestWorkspace(): SlackWorkspace | null;
	/** Whether a member ID is the person of a workspace saved here. */
	isMe(member: string): boolean;
	/** Save a workspace's tokens, or forget them with null. A reason when nothing was saved. */
	setWorkspace(team: string, workspace: SlackWorkspace | null): string | null;
	bot(repository: string, name: string): SlackBotTokens | null;
	/** What the window may learn of a bot's app: no token. */
	held(repository: string, name: string): SlackBotHeld | null;
	/** Save a bot's app, or forget it with null. A reason when nothing was saved. */
	setBot(repository: string, name: string, bot: SlackBotTokens | null): string | null;
}

interface StoredFile {
	workspaces: Map<string, SlackWorkspace>;
	bots: Map<string, Map<string, SlackBotTokens>>;
}

const tokenOrNull = (value: unknown) => value === null ? null : cleanSlackToken(value) ?? undefined;
const isTime = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function readWorkspace(team: string, value: unknown): SlackWorkspace | null {
	if (!isTeam(team) || !isRecord(value)) return null;
	const { user, configToken, refreshToken, expiresAt, savedAt } = value;
	const access = cleanSlackToken(configToken);
	const refresh = cleanSlackToken(refreshToken);
	if (!isSlackMemberId(user) || access === null || refresh === null || !isTime(expiresAt) || !isTime(savedAt)) return null;
	return { team, user, configToken: access, refreshToken: refresh, expiresAt, savedAt };
}

const isTeam = (value: string) => isSlackTeamId(value);

function readBot(value: unknown): SlackBotTokens | null {
	if (!isRecord(value)) return null;
	const { app, team, user, owner } = value;
	const botToken = tokenOrNull(value.botToken);
	const appToken = tokenOrNull(value.appToken);
	if (!isSlackAppId(app) || typeof team !== "string" || !isTeam(team) || !isSlackMemberId(user) || !(owner === null || isSlackMemberId(owner)) || botToken === undefined || appToken === undefined) return null;
	return { app, team, user, owner, botToken, appToken };
}

function parseFile(text: string): StoredFile | null {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return null;
	}
	if (!isRecord(value) || value.v !== 1 || !isRecord(value.workspaces) || !isRecord(value.bots)) return null;
	const read: StoredFile = { workspaces: new Map(), bots: new Map() };
	for (const [team, entry] of Object.entries(value.workspaces)) {
		const workspace = readWorkspace(team, entry);
		if (workspace === null) return null;
		read.workspaces.set(team, workspace);
	}
	for (const [repository, entries] of Object.entries(value.bots)) {
		if (!isRecord(entries)) return null;
		const bots = new Map<string, SlackBotTokens>();
		for (const [name, entry] of Object.entries(entries)) {
			const bot = readBot(entry);
			if (bot === null) return null;
			bots.set(name, bot);
		}
		read.bots.set(repository, bots);
	}
	return read;
}

function serialize(file: StoredFile): string {
	const workspaces = Object.fromEntries([...file.workspaces].map(([team, { team: _team, ...entry }]) => [team, entry]));
	const bots = Object.fromEntries([...file.bots].map(([repository, entries]) => [repository, Object.fromEntries(entries)]));
	return `${JSON.stringify({ v: 1, workspaces, bots }, null, "\t")}\n`;
}

/** Where the file holds tokens: each workspace's, and each bot's. An id is its path in the file, as JSON, so no name can stand for another's. */
function slackTokenSlots(file: Record<string, unknown>): SecretSlot[] {
	const slots: SecretSlot[] = [];
	const add = (holder: unknown, path: string[], fields: string[]) => {
		if (isRecord(holder)) slots.push(...fields.map(field => ({ id: JSON.stringify([...path, field]), holder, field })));
	};
	const entries = (value: unknown) => isRecord(value) ? Object.entries(value) : [];
	for (const [team, workspace] of entries(file.workspaces)) add(workspace, ["workspaces", team], ["configToken", "refreshToken"]);
	for (const [repository, bots] of entries(file.bots)) {
		for (const [name, bot] of entries(bots)) add(bot, ["bots", repository, name], ["botToken", "appToken"]);
	}
	return slots;
}

export function createSlackTokens(file: string, keeper: SecretKeeper = createSecretKeeper(null)): SlackTokens {
	const secrets = keeper.file(file, { slots: slackTokenSlots, accepts: text => parseFile(text) !== null, again: "connect the bots to Slack again" });
	let stored: StoredFile = { workspaces: new Map(), bots: new Map() };
	let problem: string | null = null;

	function readTokens(): void {
		stored = { workspaces: new Map(), bots: new Map() };
		problem = null;
		try {
			const text = secrets.read();
			const read = text === null ? stored : parseFile(text);
			if (read === null) problem = `${SLACK_TOKENS_FILE} is not one this version of Timber can read. Connecting a bot to Slack replaces it.`;
			else stored = read;
		} catch (error) {
			problem = secrets.blocked() ?? `${SLACK_TOKENS_FILE} cannot be read: ${messageOf(error)}`;
		}
	}
	readTokens();
	secrets.onLoad(readTokens);

	const readable = (): StoredFile => problem === null ? stored : { workspaces: new Map(), bots: new Map() };

	/** Save a change to a copy; a file that cannot be read is replaced by one with only this change. */
	function change(edit: (next: StoredFile) => void): string | null {
		const blocked = secrets.blocked();
		if (blocked !== null) return blocked;
		const base = readable();
		const next: StoredFile = { workspaces: new Map(base.workspaces), bots: new Map([...base.bots].map(([repository, entries]) => [repository, new Map(entries)])) };
		edit(next);
		try {
			secrets.write(serialize(next));
		} catch {
			return `${SLACK_TOKENS_FILE} cannot be written.`;
		}
		stored = next;
		problem = null;
		return null;
	}

	const bot = (repository: string, name: string) => readable().bots.get(repository)?.get(name) ?? null;

	return {
		secrets,
		blocked: secrets.blocked,
		problem: () => problem,
		workspace: team => readable().workspaces.get(team) ?? null,
		latestWorkspace: () => [...readable().workspaces.values()].reduce<SlackWorkspace | null>((latest, entry) => latest === null || entry.savedAt > latest.savedAt ? entry : latest, null),
		isMe: member => [...readable().workspaces.values()].some(entry => entry.user === member),
		setWorkspace(team, workspace) {
			if (!isTeam(team) || (workspace !== null && readWorkspace(team, { ...workspace }) === null)) return "Slack gave a workspace this version of Timber cannot keep.";
			return change(next => {
				if (workspace === null) next.workspaces.delete(team);
				else next.workspaces.set(team, { ...workspace, team });
			});
		},
		bot,
		held(repository, name) {
			const entry = bot(repository, name);
			return entry === null ? null : { app: entry.app, owner: entry.owner, connected: entry.botToken !== null && entry.appToken !== null, posts: entry.botToken !== null };
		},
		setBot(repository, name, entry) {
			if (entry !== null && readBot(entry) === null) return "Slack gave an app this version of Timber cannot keep.";
			return change(next => {
				const entries = next.bots.get(repository) ?? new Map<string, SlackBotTokens>();
				if (entry === null) entries.delete(name);
				else entries.set(name, { ...entry });
				if (entries.size === 0) next.bots.delete(repository);
				else next.bots.set(repository, entries);
			});
		},
	};
}
