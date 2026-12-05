import { dirname, join } from "node:path";
import { type SlackBotHeld, cleanSlackToken, isSlackAppId, isSlackMemberId, isSlackTeamId } from "../shared/slack";
import { readPrivateFile, writePrivateFile } from "./private-file";

/**
 * The Slack tokens of this machine (issue 669): slack-tokens.json beside the
 * settings file, made for this user only and written to a temporary file that
 * is then renamed over it, as agent-keys.json is (./agent-keys.ts).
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

/** One bot's Slack app on this machine. Both tokens are null while the app waits for them, and after Disconnect. */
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
	/** Why the file cannot be used, or null. While it cannot, nothing is read; saving writes a new file in its place. */
	problem(): string | null;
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

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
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

export function createSlackTokens(file: string): SlackTokens {
	let stored: StoredFile = { workspaces: new Map(), bots: new Map() };
	let problem: string | null = null;
	try {
		const text = readPrivateFile(file);
		const read = text === null ? stored : parseFile(text);
		if (read === null) problem = `${SLACK_TOKENS_FILE} is not one this version of Timber can read. Connecting a bot to Slack replaces it.`;
		else stored = read;
	} catch (error) {
		problem = `${SLACK_TOKENS_FILE} cannot be read: ${error instanceof Error ? error.message : String(error)}`;
	}

	const readable = (): StoredFile => problem === null ? stored : { workspaces: new Map(), bots: new Map() };

	/** Save a change to a copy; a file that cannot be read is replaced by one with only this change. */
	function change(edit: (next: StoredFile) => void): string | null {
		const base = readable();
		const next: StoredFile = { workspaces: new Map(base.workspaces), bots: new Map([...base.bots].map(([repository, entries]) => [repository, new Map(entries)])) };
		edit(next);
		if (!writePrivateFile(file, serialize(next))) return `${SLACK_TOKENS_FILE} cannot be written.`;
		stored = next;
		problem = null;
		return null;
	}

	const bot = (repository: string, name: string) => readable().bots.get(repository)?.get(name) ?? null;

	return {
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
			return entry === null ? null : { app: entry.app, owner: entry.owner, connected: entry.botToken !== null && entry.appToken !== null };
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
