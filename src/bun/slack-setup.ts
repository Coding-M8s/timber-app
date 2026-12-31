import { createHash, randomBytes } from "node:crypto";
import { chmodSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { type BotApprovals, type BotDigests, type BotList, type ListedBot, botApproval, isBotOperand } from "../shared/bots";
import { messageOf } from "../shared/error-message";
import {
	SLACK_APP_TOKEN_WRONG, SLACK_BOT_TOKEN_WRONG, SLACK_CONFIG_REFUSED, SLACK_CONFIG_WRONG, type SlackConfigTokens, type SlackConnectFinishResult, type SlackConnectStartResult,
	type SlackAddCallersResult, type SlackDisconnectResult, type SlackMembersResult, type SlackPerson, type SlackState, appOfAppToken, cleanSlackToken, isDeadTokenCode, isSlackAppToken, isSlackBotToken, readSlackIds, slackAppSettingsUrl,
	slackBlockProblem, slackManifest, slackStateOf, type SlackMode, withSlackCallers, withSlackIds,
} from "../shared/slack";
import { type RepositoryTurns, createRepositoryTurns } from "./repository-turns";
import { type SlackApi, SlackError, type SlackMember } from "./slack-api";
import type { SlackTokens, SlackWorkspace } from "./slack-tokens";

/**
 * Connect Slack (issue 669): make a bot's Slack app from its manifest with the
 * person's App Configuration token, then take the bot token and app-level token
 * they copied from the app's pages, and write the app and its owner into the
 * bot file. Every token stays in the main process (./slack-tokens.ts); what
 * the window learns is a `SlackState` and messages that never hold a token.
 * Nothing here logs.
 *
 * The bot is found through Timber's list, which owns the file's rules: a bot
 * Timber cannot read gets no Slack app, and the file Connect Slack edits is
 * read again by Timber before it is kept.
 */

/** Pages of 200 members the Callers picker reads at most. */
const SLACK_MEMBER_PAGES = 10;

/** The people among a page of members: not deleted, not a bot, not Slackbot. */
function slackPeople(members: readonly SlackMember[]): SlackPerson[] {
	return members.filter(member => !member.deleted && !member.isBot && member.id !== "USLACKBOT").map(member => {
		const name = member.displayName ?? member.realName ?? member.name;
		return { id: member.id, name, realName: member.realName !== null && member.realName !== name ? member.realName : null };
	});
}

const sortedPeople = (people: SlackPerson[]) => people.sort((one, other) => one.name.localeCompare(other.name));

/** A configuration token that expires within this long is renewed first. */
export const SLACK_ROTATE_BEFORE_MS = 10 * 60_000;

export interface SlackSetupOptions {
	tokens: SlackTokens;
	api: SlackApi;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	/** `timber __app-bot list`, with approvals (see ./bots.ts). */
	listBots: (repository: string) => Promise<BotList>;
	approvals: () => Promise<BotApprovals>;
	approve: (repository: string, bot: string, digests: BotDigests) => Promise<void>;
	/** The turns shared with the other commands that change a repository, so a take never reads a bot file half changed. */
	turns: RepositoryTurns;
	/** Why a bot's socket cannot reach Slack, or null (./slack-bots.ts). */
	lost?: (repository: string, bot: string) => string | null;
	now?: () => number;
}

export interface SlackSetup {
	/** Make the bot's Slack app, or use the one made before; `needs-config` with no configuration token saved. */
	start(repository: string, bot: string, config?: SlackConfigTokens): Promise<SlackConnectStartResult>;
	/** Check the two tokens, write `app` and `owner` into the bot file, and keep the tokens. */
	finish(repository: string, bot: string, botToken: string, appToken: string): Promise<SlackConnectFinishResult>;
	/** Forget the bot's tokens on this machine, keeping its app so Connect uses it again; when they are gone already, forget the app too. Deleting the app is the person's, in Slack. */
	disconnect(repository: string, bot: string): Promise<SlackDisconnectResult>;
	/** The bot's state, from what this machine holds and the file's `slack.app` and `slack.owner` as listed (null when unknown). `watch` for a watch bot, which needs no app-level token. */
	state(repository: string, bot: string, fileApp: string | null, fileOwner: string | null, watch?: boolean): Promise<SlackState>;
	/** The owner's display name, read once with the bot's own token; null when it cannot be read. */
	ownerName(repository: string, bot: string): Promise<string | null>;
	/** The people of the bot's workspace, read with its own token: only for a bot connected here. */
	members(repository: string, bot: string): Promise<SlackMembersResult>;
	/** Add member IDs to the callers of the bot file's `slack` block: only for a bot connected here. */
	addCallers(repository: string, bot: string, ids: readonly string[]): Promise<SlackAddCallersResult>;
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

class Refused extends Error {}
const refuse = (message: string): never => {
	throw new Refused(message);
};

/** Write a bot file by temporary file and rename, keeping its mode. The temporary name does not end in `.md`, so Timber never lists it. */
function replaceFile(path: string, text: string | Uint8Array): void {
	const mode = statSync(path).mode & 0o777;
	const temporary = `${path}.${randomBytes(6).toString("hex")}.tmp`;
	try {
		writeFileSync(temporary, text, { flag: "wx", mode });
		if (process.platform !== "win32") chmodSync(temporary, mode);
		renameSync(temporary, path);
	} catch (error) {
		rmSync(temporary, { force: true });
		throw error;
	}
}

export function createSlackSetup(options: SlackSetupOptions): SlackSetup {
	const { tokens, api, isListed, listBots, approvals, approve, turns, lost = () => null, now = Date.now } = options;
	/** Owners' display names, by repository and bot, read once with this machine's bot token; null when it could not be read. */
	const ownerNames = new Map<string, string | null>();
	/**
	 * Connect Slack's steps run one at a time on this machine: two starts at
	 * once would make two apps, or spend one refresh token twice.
	 */
	const steps = createRepositoryTurns();
	const oneAtATime = <Result>(task: () => Promise<Result>) => steps.inTurn("slack", task);

	async function listedBot(repository: string, bot: string): Promise<Extract<ListedBot, { error: null }>> {
		if (!isBotOperand(bot) || !await isListed(repository)) refuse(`${repository} is not a repository in the app's list.`);
		const list = await listBots(repository);
		if (list.state === "unsupported") refuse("The Timber found has no bots for apps.");
		if (list.state === "failed") refuse(list.message);
		const entry = list.state === "listed" ? list.bots.find(candidate => candidate.name === bot) : undefined;
		if (entry === undefined) refuse(`Timber lists no bot named ${bot}.`);
		if (entry!.settings === null) refuse(`${bot} cannot be used: ${entry!.error}`);
		return entry as Extract<ListedBot, { error: null }>;
	}

	/** The kind of Slack app the bot's file asks for. */
	const modeOf = (entry: ListedBot): SlackMode => entry.settings?.slack?.mode ?? "issue";

	/** A Slack call whose dead configuration token is forgotten, so the next Connect asks for a new one. */
	async function withConfig<Result>(workspace: SlackWorkspace, act: () => Promise<Result>): Promise<Result> {
		try {
			return await act();
		} catch (error) {
			if (error instanceof SlackError && isDeadTokenCode(error.code)) {
				tokens.setWorkspace(workspace.team, null);
				refuse(SLACK_CONFIG_REFUSED);
			}
			throw error;
		}
	}

	/** Renew a workspace's configuration token and save it. The old refresh token is spent, so a save that fails asks for new ones. */
	async function rotated(refreshToken: string): Promise<SlackWorkspace> {
		const renewed = await api.rotate(refreshToken);
		const workspace: SlackWorkspace = { team: renewed.team, user: renewed.user, configToken: renewed.configToken, refreshToken: renewed.refreshToken, expiresAt: renewed.expiresAt, savedAt: now() };
		const problem = tokens.setWorkspace(workspace.team, workspace);
		if (problem !== null) refuse(`${problem} Make a new configuration token.`);
		return workspace;
	}

	/** The workspace to make the app in, with a token that does not expire soon, or null when none is saved. */
	async function configured(team: string | null, config: SlackConfigTokens | undefined): Promise<SlackWorkspace | null> {
		if (config !== undefined) {
			const access = cleanSlackToken(config.configToken);
			const refresh = cleanSlackToken(config.refreshToken);
			if (access === null || refresh === null) refuse(SLACK_CONFIG_WRONG);
			try {
				return await rotated(refresh!);
			} catch (error) {
				if (error instanceof SlackError && isDeadTokenCode(error.code)) refuse(SLACK_CONFIG_REFUSED);
				throw error;
			}
		}
		const saved = team === null ? tokens.latestWorkspace() : tokens.workspace(team);
		if (saved === null || saved.expiresAt - now() > SLACK_ROTATE_BEFORE_MS) return saved;
		return withConfig(saved, () => rotated(saved.refreshToken));
	}

	/** The app the bot file names, refused when it is another person's and not this machine's. */
	async function fileApp(repository: string, bot: string): Promise<{ app: string | null; mine: boolean; mode: SlackMode }> {
		const entry = await listedBot(repository, bot);
		const text = readFileSync(entry.path, "utf8");
		const problem = slackBlockProblem(text);
		if (problem !== null) refuse(problem);
		const file = readSlackIds(text);
		const mine = file.owner !== null && tokens.isMe(file.owner);
		if (file.app !== null && file.app !== tokens.bot(repository, bot)?.app && !mine) refuse(`${bot}'s Slack app is connected on its owner's machine. Ask its owner to change it.`);
		return { app: file.app, mine, mode: modeOf(entry) };
	}

	/** Keep an app for a bot, waiting for its tokens. */
	function keepApp(repository: string, bot: string, app: string, workspace: SlackWorkspace, couldNot: (problem: string) => string): void {
		const saved = tokens.setBot(repository, bot, { app, team: workspace.team, user: workspace.user, owner: null, botToken: null, appToken: null });
		if (saved !== null) refuse(couldNot(saved));
	}

	/**
	 * Refused while the tokens are in a keyring that does not give them: no app
	 * is made whose tokens could not be saved, and nothing is said to be
	 * disconnected while its token is still kept.
	 */
	function refuseWhileBlocked(): void {
		const blocked = tokens.blocked();
		if (blocked !== null) refuse(blocked);
	}

	async function start(repository: string, bot: string, config?: SlackConfigTokens): Promise<SlackConnectStartResult> {
		refuseWhileBlocked();
		// A file that cannot be read is replaced only by pasting configuration tokens, which start over.
		const unreadable = tokens.problem();
		if (unreadable !== null && config === undefined) refuse(`${unreadable} Paste the configuration tokens to start over.`);
		const file = await fileApp(repository, bot);
		const held = tokens.bot(repository, bot);
		const created = (app: string): SlackConnectStartResult => ({ outcome: "created", app, settingsUrl: slackAppSettingsUrl(app) });
		// Pasted tokens are always saved. Once connected, the owner is known and no configuration token is needed.
		if (held?.owner && config === undefined) return created(held.app);
		const workspace = await configured(held?.team ?? null, config);
		// An app made here before is used again, never made twice (Disconnect twice forgets it).
		if (held !== null && (held.owner !== null || workspace !== null)) return created(held.app);
		if (workspace === null) return { outcome: "needs-config" };
		// The file names this person's app, connected on their other machine: this one takes its tokens too.
		const reused = file.mine ? file.app : null;
		const app = reused ?? (await withConfig(workspace, () => api.createApp(workspace.configToken, slackManifest(bot, file.mode)))).app;
		keepApp(repository, bot, app, workspace, problem => reused === null ? `The Slack app ${app} was made, but ${problem} Delete it in Slack and connect again.` : problem);
		return created(app);
	}

	/** Check that the tokens belong to the bot's app in its workspace. A watch bot has no app-level token (null). */
	async function checkTokens(held: { app: string; team: string }, botToken: string, appToken: string | null): Promise<void> {
		if (appToken !== null && appOfAppToken(appToken) !== held.app) refuse("The app-level token belongs to another Slack app. Make one on this app's Basic Information page.");
		const who = await api.authTest(botToken);
		if (who.team !== held.team || who.botId === null) refuse("The Bot User OAuth Token belongs to another workspace or is not a bot's. Copy it from this app's Install App page.");
		const info = await api.botInfo(botToken, who.botId!);
		if (info.app !== held.app) refuse("The Bot User OAuth Token belongs to another Slack app. Copy it from this app's Install App page.");
		if (appToken !== null) await api.openConnection(appToken);
	}

	/**
	 * Edit the bot file's text, have Timber read it again, and approve the new
	 * digest when the old one was approved. `edit` refuses with a problem, and
	 * `what` names the change in the message when Timber cannot read the result.
	 */
	async function writeSlackBlock(repository: string, bot: string, what: string, edit: (text: string) => { text: string } | { problem: string }): Promise<void> {
		const before = await listedBot(repository, bot);
		const bytes = readFileSync(before.path);
		if (sha256(bytes) !== before.digest) refuse(`${bot}'s file changed while it was read. Try again.`);
		const old = bytes.toString("utf8");
		if (!Buffer.from(old, "utf8").equals(bytes)) refuse(`${bot}'s file is not UTF-8 text, so the app cannot write into it.`);
		const edited = edit(old);
		if ("problem" in edited) refuse(edited.problem);
		const wasApproved = botApproval(await approvals(), repository, bot, before.digest, before.workflowDigest) === "approved";
		replaceFile(before.path, (edited as { text: string }).text);
		let after: Extract<ListedBot, { error: null }>;
		try {
			after = await listedBot(repository, bot);
		} catch (error) {
			replaceFile(before.path, bytes);
			refuse(`Timber could not read ${bot} with ${what} written in, so the file was put back: ${messageOf(error)}`);
		}
		const written = sha256(readFileSync(after!.path));
		if (wasApproved && written === after!.digest && after!.workflowDigest === before.workflowDigest) {
			await approve(repository, bot, { digest: after!.digest, workflowDigest: after!.workflowDigest });
		}
	}

	/** Write `app` and `owner` into the bot file, refused when it names another app now. */
	function writeIds(repository: string, bot: string, ids: { app: string; owner: string }): Promise<void> {
		return writeSlackBlock(repository, bot, "its Slack app", old => {
			const named = readSlackIds(old);
			if (named.app !== null && named.app !== ids.app) return { problem: `${bot}'s file now names another Slack app. Pull or ask its owner before connecting.` };
			return withSlackIds(old, ids);
		});
	}

	/** The bot's tokens when it is connected on this machine, or a refusal. */
	function connectedHere(repository: string, bot: string): { app: string; botToken: string } {
		const held = tokens.bot(repository, bot);
		if (held === null || held.botToken === null || held.appToken === null) refuse(`${bot} is not connected to Slack on this machine. Only its owner's machine can do this.`);
		return { app: held!.app, botToken: held!.botToken! };
	}

	async function members(repository: string, bot: string): Promise<SlackMembersResult> {
		if (!isBotOperand(bot) || !await isListed(repository)) refuse(`${repository} is not a repository in the app's list.`);
		const { botToken } = connectedHere(repository, bot);
		const people: SlackPerson[] = [];
		let cursor: string | undefined;
		for (let page = 0; page < SLACK_MEMBER_PAGES; page += 1) {
			const read = await api.users(botToken, cursor);
			people.push(...slackPeople(read.members));
			if (read.next === null) return { outcome: "listed", people: sortedPeople(people), cut: false };
			cursor = read.next;
		}
		return { outcome: "listed", people: sortedPeople(people), cut: true };
	}

	async function addCallers(repository: string, bot: string, ids: readonly string[]): Promise<SlackAddCallersResult> {
		if (!isBotOperand(bot) || !await isListed(repository)) refuse(`${repository} is not a repository in the app's list.`);
		const { app } = connectedHere(repository, bot);
		await turns.inTurn(repository, () => writeSlackBlock(repository, bot, "its callers", old => {
			const named = readSlackIds(old);
			if (named.app !== app) return { problem: `${bot}'s file names another Slack app than the one connected here. Pull, or connect again.` };
			return withSlackCallers(old, ids);
		}));
		return { outcome: "added" };
	}

	async function finish(repository: string, bot: string, botTokenText: string, appTokenText: string): Promise<SlackConnectFinishResult> {
		const botToken = cleanSlackToken(botTokenText);
		if (botToken === null || !isSlackBotToken(botToken)) refuse(SLACK_BOT_TOKEN_WRONG);
		if (!await isListed(repository)) refuse(`${repository} is not a repository in the app's list.`);
		refuseWhileBlocked();
		// Whether an app-level token is needed is the file's to say, as Timber lists it, never an empty field's.
		const posting = modeOf(await listedBot(repository, bot)) === "watch";
		const appToken = posting ? null : cleanSlackToken(appTokenText);
		if (!posting && (appToken === null || !isSlackAppToken(appToken))) refuse(SLACK_APP_TOKEN_WRONG);
		const held = tokens.bot(repository, bot);
		if (held === null) refuse(`No Slack app was made for ${bot} on this machine. Connect Slack first.`);
		const owner = held!.owner ?? held!.user;
		await checkTokens(held!, botToken!, appToken);
		await turns.inTurn(repository, () => writeIds(repository, bot, { app: held!.app, owner }));
		const saved = tokens.setBot(repository, bot, { ...held!, owner, botToken, appToken });
		if (saved !== null) refuse(`The bot file names the app, but ${saved}`);
		ownerNames.delete(`${repository}\0${bot}`);
		return { outcome: "connected", state: await state(repository, bot, held!.app, owner, posting) };
	}

	async function disconnect(repository: string, bot: string): Promise<SlackDisconnectResult> {
		refuseWhileBlocked();
		const held = tokens.bot(repository, bot);
		if (held === null) return { outcome: "disconnected" };
		// Once its tokens are gone, Disconnect forgets the app too, so the next Connect makes a new one (after it was deleted in Slack, or made in the wrong workspace).
		const connected = held.botToken !== null || held.appToken !== null;
		const problem = tokens.setBot(repository, bot, connected ? { ...held, botToken: null, appToken: null } : null);
		ownerNames.delete(`${repository}\0${bot}`);
		return problem === null ? { outcome: "disconnected" } : { outcome: "failed", message: problem };
	}

	/** The owner's display name, read once with the bot's own token; null when it cannot be read. */
	async function ownerName(repository: string, bot: string): Promise<string | null> {
		const key = `${repository}\0${bot}`;
		if (ownerNames.has(key)) return ownerNames.get(key) ?? null;
		const entry = tokens.bot(repository, bot);
		if (entry?.botToken === null || entry?.botToken === undefined || entry.owner === null) return null;
		try {
			const member = await api.user(entry.botToken, entry.owner);
			const name = member.displayName ?? member.realName ?? member.name;
			ownerNames.set(key, name);
			return name;
		} catch {
			// Not asked again until the bot connects again, so reading the state never waits on Slack twice.
			ownerNames.set(key, null);
			return null;
		}
	}

	async function state(repository: string, bot: string, fileApp: string | null, fileOwner: string | null, watch = false): Promise<SlackState> {
		const held = tokens.held(repository, bot);
		const mine = fileOwner !== null && tokens.isMe(fileOwner);
		const named = (watch ? held?.posts : held?.connected) === true ? await ownerName(repository, bot) : null;
		return slackStateOf(held, fileApp, { mine, ownerName: named, lost: lost(repository, bot), watch });
	}

	/** Turn a refusal or a Slack error into a failure with its message, which never holds a token. */
	async function failing<Result>(act: () => Promise<Result>): Promise<Result | { outcome: "failed"; message: string }> {
		try {
			return await act();
		} catch (error) {
			if (error instanceof Refused || error instanceof SlackError) return { outcome: "failed", message: error.message };
			return { outcome: "failed", message: `Could not connect to Slack: ${messageOf(error)}` };
		}
	}

	return {
		members: (repository, bot) => failing(() => members(repository, bot)),
		addCallers: (repository, bot, ids) => failing(() => addCallers(repository, bot, ids)),
		start: (repository, bot, config) => oneAtATime(() => failing(() => start(repository, bot, config))),
		finish: (repository, bot, botToken, appToken) => oneAtATime(() => failing(() => finish(repository, bot, botToken, appToken))),
		disconnect: (repository, bot) => oneAtATime(() => failing(() => disconnect(repository, bot))),
		state,
		ownerName,
	};
}
