import {
	BOT_LIST_ANSWER_ARGUMENTS, BOT_LIST_ANSWER_COMMAND, BOT_LIST_ARGUMENTS, BOT_LIST_COMMAND, BOT_LIST_WATCH_ARGUMENTS, BOT_LIST_WATCH_COMMAND, type BotApprovals, type BotCheck, type BotDigests, type BotFailureReason, type BotFinishResult, type BotList, type BotNewResult, type BotPullRequestResult, type BotSettingResult, type BotTake, type BotVerify,
	type BotIssue, type BotRecords, type BotSettings, type BotWorktree, type BotWorktreeRequest, type IssueUpdate, type IssueUpdateResult, type StartBotAgentRequest, type TakeBotOptions, UNSUPPORTED_BOTS_MESSAGE, UNSUPPORTED_SLACK_TAKE_MESSAGE, botAgent, botEventSent, botEventUpdate, botPrompt, botApproval, botCheckArguments, botCommand, botNewArguments,
	botPullRequestRequest, botTakeArguments, botVerifyArguments, isAnswerBotsUnknown, isWatchBotsUnknown, isBotDigest, isBotOperand, isTakeBotOptions, isTakeSlackUnknown, isIssueUpdate, issueUpdateArguments, issueUpdateCommand, readBotCheck, readBotList, readBotNew, readBotTake, readBotVerify, readIssueUpdate, savedBot, withApprovals,
} from "../shared/bots";
import type { CreatePullRequestRequest, CreatePullRequestResult } from "../shared/timber-pr";
import { type FindRepository, findListedWorktree } from "./listed-worktree";
import type { SavedBotRecords } from "./bot-worktrees";
import type { AgentSetting } from "../shared/agent";
import type { AgentRuleChoices } from "../shared/agent-rules";
import { type ProgramOf, whyAppStartsNoAgent } from "../shared/dispatch-offer";
import { readAgentChoice } from "./saved-agents";
import type { AgentLookup } from "../shared/agent-lookup";
import { messageOf } from "../shared/error-message";
import { type OpenTerminalRequest, type OpenTerminalResult, pasteProblem } from "../shared/terminal";
import type { TimberStatus } from "../shared/model";
import type { WhyNot } from "./repository-list";
import { type RepositoryTurns, createRepositoryTurns } from "./repository-turns";
import { describeTimberStatus } from "./timber";
import { type TimberRecordOutput, runTimberRecord } from "./timber-record";

/**
 * How long the app waits for each command. Each is longer than Timber's own
 * limit, so Timber ends by itself and prints its record rather than being
 * stopped in the middle of a write: check and an issue update share 30
 * seconds of tracker time, a take about two minutes, and a verify about four
 * and a half on Bitbucket, which may need two fetches (two and a half on
 * GitHub). Listing and New bot read and write one folder.
 */
export const BOT_TIMEOUTS_MS = { list: 30_000, new: 30_000, check: 45_000, update: 45_000, take: 180_000, verify: 300_000 } as const;

/** A repository holds at most 100 bot files of 64 KiB each, so a list stays under 16 MiB. The other records are small. */
const LIST_LIMIT_BYTES = 16 * 1024 * 1024;
const RECORD_LIMIT_BYTES = 1024 * 1024;

/** A terminal size from the window, or the given one when it is not a whole number above zero. */
const sizeOr = (value: unknown, otherwise: number) => typeof value === "number" && Number.isInteger(value) && value > 0 ? value : otherwise;

export interface BotCommandsOptions {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	/** The saved bot approvals now (see ./bot-approvals.ts). */
	approvals: () => Promise<BotApprovals>;
	approve: (repository: string, bot: string, digests: BotDigests) => Promise<void>;
	/** Answers why nothing was saved, when `whyNot` gave a reason right before the save, or null. */
	setEnabled: (repository: string, bot: string, on: boolean, whyNot?: WhyNot) => Promise<string | null>;
	/** The saved bot worktrees and skip lists (see ./bot-worktrees.ts). Without them, no take is kept and no agent starts. */
	records?: Omit<SavedBotRecords, "pulled" | "done"> & Partial<Pick<SavedBotRecords, "pulled" | "done">>;
	/** Run `timber pr` for a worktree, in the repository's turn (see ./worktree-commands.ts). Without it, no bot opens a pull request. */
	pullRequest?: (request: CreatePullRequestRequest) => Promise<CreatePullRequestResult>;
	/** The repository in the app's list read again, for the worktree's commits ahead of its base. */
	findRepository?: FindRepository;
	/** The host name, for `{machine}` in the `pr` and `done` events. */
	machine?: () => string;
	/** The agents saved in Settings. */
	agents?: () => Promise<readonly AgentSetting[]>;
	/** Where an agent's executable is, looked for as its session will look for it. */
	locate?: (agent: AgentSetting) => AgentLookup;
	/** The registry agent a command runs (`TerminalSessions.commandProgram`). */
	programOf?: ProgramOf;
	/** What the person chose in Settings, Orchestration, for the provider rules. */
	agentRules?: () => Promise<AgentRuleChoices>;
	/** Whether someone other than the bot's owner asked for an issue in Slack (see ./slack-items.ts). Without these three, no bot starts an agent by itself. */
	askedByTeammate?: (repository: string, bot: string, key: string) => Promise<boolean>;
	/** The agent a repository names as its default, or null. */
	repositoryAgent?: (checkout: string) => Promise<string | null>;
	/** Start an agent in a worktree with a prompt sent once it is ready, as a prompt chop is (see ./terminals.ts). */
	openTerminal?: (request: OpenTerminalRequest, chop: { kind: "prompt"; text: string }) => Promise<OpenTerminalResult>;
	/** Say what went wrong saving a record, which never stops a take. */
	warn?: (message: string) => void;
	/** The turns shared with the other commands that change a repository (see ./repository-turns.ts). */
	turns?: RepositoryTurns;
	environment?: Record<string, string | undefined>;
	timeouts?: Partial<Record<keyof typeof BOT_TIMEOUTS_MS, number>>;
}

/**
 * Bots of a repository in the app's list (see ../shared/bots.ts). Timber owns
 * every rule about them; nothing here repeats one. Each call runs Timber at
 * most once and never again by itself, except that a list Timber refuses for
 * `--with-watch-bots` or `--with-answer-bots` is run again without it. Records, instructions,
 * comments, and field values are never logged.
 */
export interface BotCommands {
	/**
	 * `timber __app-bot list --with-answer-bots --with-watch-bots`, with
	 * whether each bot is approved and on here; a Timber older than a flag
	 * lists again without it. Read-only.
	 */
	list(repository: string): Promise<BotList>;
	/** `timber __app-bot check <name> --skip <key>...`, with whether the bot is approved and on here. Reads the tracker only. */
	check(repository: string, name: string, skip: readonly string[]): Promise<BotCheck>;
	/**
	 * `timber __app-bot take <name> <key>` with the approved digests, in the
	 * repository's turn. A bot that is off here, or was never approved, runs
	 * nothing; both are read inside the turn, right before Timber runs. See
	 * `TakeBotOptions` for a Slack-made issue.
	 */
	take(repository: string, name: string, key: string, options?: TakeBotOptions): Promise<BotTake>;
	/** `timber __app-bot verify <name> <worktree>`. Reads GitHub or Bitbucket and fetches objects only. */
	verify(repository: string, name: string, worktree: string): Promise<BotVerify>;
	/** `timber __app-issue-update <key>`. Writes the tracker. */
	updateIssue(repository: string, key: string, update: IssueUpdate): Promise<IssueUpdateResult>;
	/** `timber __app-bot new <template> <name>`. Writes one new file in the primary checkout. */
	create(repository: string, template: string, name: string): Promise<BotNewResult>;
	/** Approve a pair of digests for a bot, kept app-side. */
	approve(repository: string, name: string, digest: string, workflowDigest: string): Promise<BotSettingResult>;
	/** Turn a bot on or off here, kept app-side. `whyNot` is asked right before the save, and its reason stops it. */
	setEnabled(repository: string, name: string, on: boolean, whyNot?: WhyNot): Promise<BotSettingResult>;
	/** The worktrees bots took here and their skip lists, read without Timber. */
	records(repository: string): Promise<BotRecords>;
	/** Take an issue off a bot's skip list, so its next check may offer it again. */
	retry(repository: string, name: string, key: string): Promise<BotSettingResult>;
	/**
	 * Start the agent of the bot that took a worktree, with the bot's prompt
	 * for the issue (`botPrompt`): its instructions as listed now, which must
	 * be approved, and the issue as the take's check read it. The agent is the
	 * one the bot names, never another, or the default agent. Unless the
	 * person pressed Start agent (`byPerson`), the bot starts it, only when
	 * its provider's rule and the asker allow it (`whyAppStartsNoAgent`).
	 */
	startAgent(request: StartBotAgentRequest): Promise<OpenTerminalResult>;
	/** Open a `pr` bot's pull request with `timber pr`, then send its `pr` event. Everything sent is read here. */
	openPullRequest(request: BotWorktreeRequest): Promise<BotPullRequestResult>;
	/** Verify a `pr` bot's merged pull request, then send its `done` event. A mismatch writes nothing. */
	finish(request: BotWorktreeRequest): Promise<BotFinishResult>;
}

type Gate = { ok: true; executable: string } | { ok: false; reason: BotFailureReason; message: string };

export function createBotCommands(options: BotCommandsOptions): BotCommands {
	const { timber, isListed, approvals, records, environment = process.env, warn = console.warn } = options;
	/** The issues each bot's last check offered, by repository and bot, so a take keeps the title and link Timber printed. */
	const offered = new Map<string, Map<string, BotIssue>>();
	const offeredKey = (repository: string, name: string) => `${repository}\0${name}`;
	const keep = async (what: string, act: () => Promise<void>) => {
		try {
			await act();
		} catch (error) {
			warn(`Could not save ${what}: ${messageOf(error)}`);
		}
	};
	const turns = options.turns ?? createRepositoryTurns();
	const timeouts = { ...BOT_TIMEOUTS_MS, ...options.timeouts };

	/** Only for a repository in the app's list, and only while Timber is ready. */
	async function gate(repository: string): Promise<Gate> {
		if (!await isListed(repository)) return { ok: false, reason: "not-listed", message: `${repository} is not a repository in the app's list.` };
		const status = await timber();
		if (status.state !== "ready") return { ok: false, reason: "timber-not-ready", message: `${describeTimberStatus(status)}.` };
		return { ok: true, executable: status.path };
	}

	const run = (executable: string, args: readonly string[], repository: string, timeoutMs: number, limitBytes = RECORD_LIMIT_BYTES): Promise<TimberRecordOutput> => runTimberRecord({
		executable, arguments: args, folder: repository, environment, timeoutMs, limitBytes,
		command: botCommand(args), where: `in ${repository}`, tooLong: "a bot record holds.", reportStopped: true,
	});

	/** Why the bot may not start the agent by itself (issue 1254), or null. What cannot be read starts nothing. */
	async function whyNotByItself(setting: AgentSetting, repository: string, bot: string, key: string): Promise<{ outcome: "failed" | "unsupported"; message: string } | null> {
		const { programOf, agentRules, askedByTeammate } = options;
		if (programOf === undefined || agentRules === undefined || askedByTeammate === undefined) return { outcome: "unsupported", message: "Bots cannot start agents by themselves here. Nothing was started." };
		try {
			const why = whyAppStartsNoAgent(setting, programOf, await agentRules(), await askedByTeammate(repository, bot, key));
			return why === null ? null : { outcome: "failed", message: why };
		} catch (error) {
			return { outcome: "failed", message: `Whether ${bot} may start an agent by itself could not be read: ${messageOf(error)}. Nothing was started.` };
		}
	}

	/** Gate, run, and read, turning anything thrown into a failure with its reason. */
	async function attempt<Result>(repository: string, couldNot: string, fail: (reason: BotFailureReason, message: string) => Result, act: (executable: string) => Promise<Result>): Promise<Result> {
		try {
			const opened = await gate(repository);
			if (!opened.ok) return fail(opened.reason, opened.message);
			return await act(opened.executable);
		} catch (error) {
			return fail("failed", `Could not ${couldNot}: ${messageOf(error)}.`);
		}
	}

	const notRun = (output: Extract<TimberRecordOutput, { ok: false }>): BotFailureReason => output.stopped ? "stopped" : "failed";

	/**
	 * The link of a worktree a bot took here and the bot's settings as listed
	 * now, approved: the instructions typed are the ones approved, so a file
	 * changed since the take waits for approval first.
	 */
	async function approvedBotOf(repository: string, worktree: string, then = "start its agent", consequence = "Nothing was started.", on = false): Promise<{ ok: true; link: BotWorktree; settings: BotSettings; digests: BotDigests } | { ok: false; message: string }> {
		const link = (await records!.load(repository)).worktrees.find(each => each.worktree === worktree);
		if (link === undefined) return { ok: false, message: `${worktree} is not a worktree a bot took here. ${consequence}` };
		const listed = await commands.list(repository);
		if (listed.state !== "listed") return { ok: false, message: listed.state === "failed" ? `${listed.message} ${consequence}` : UNSUPPORTED_BOTS_MESSAGE };
		const bot = listed.bots.find(each => each.name === link.bot);
		if (bot?.settings == null) return { ok: false, message: `${link.bot} is not a valid bot listed for this repository now. ${consequence}` };
		if (bot.approval !== "approved") return { ok: false, message: `${link.bot} changed since it was approved. Approve it again in the Bots view, then ${then}. ${consequence}` };
		// Work the app does on its own runs only for a bot that is on here; Start agent is the person's own press.
		if (on && !bot.on) return { ok: false, message: `${link.bot} is off on this machine. ${consequence}` };
		return { ok: true, link, settings: bot.settings, digests: { digest: bot.digest, workflowDigest: bot.workflowDigest } };
	}

	/** Whether the bot is still on with the pair it was listed with, read again after a wait, such as for the repository's turn. */
	async function stillApproved(repository: string, bot: string, digests: BotDigests): Promise<boolean> {
		const saved = savedBot(await approvals(), repository, bot);
		return saved !== null && saved.on && saved.approved?.digest === digests.digest && saved.approved.workflowDigest === digests.workflowDigest;
	}

	/** Pull requests whose done event was sent in this run, by worktree and link, so a record that could not be saved never sends it again; a new take at the path keeps another link. */
	const doneHere = new Set<string>();

	/** Worktrees whose pull request or done is on its way, so two calls never both pass the record's check. */
	const busy = new Set<string>();

	/**
	 * Run `act` for the `pr` bot that took a worktree, on and approved as
	 * listed now, while Timber is ready, never twice at once for one
	 * worktree. Anything thrown is a failure.
	 */
	async function withPrBot<Result>(request: unknown, consequence: string, doing: string, failed: (message: string) => Result, act: (found: { repository: string; link: BotWorktree; settings: BotSettings; digests: BotDigests }) => Promise<Result>): Promise<Result> {
		const { repository, worktree } = (typeof request === "object" && request !== null ? request : {}) as Partial<BotWorktreeRequest>;
		if (!isBotOperand(repository) || !isBotOperand(worktree)) return failed(`The request is not complete. ${consequence}`);
		const key = `${repository}\0${worktree}`;
		if (busy.has(key)) return failed(`${worktree} is already ${doing}. ${consequence}`);
		busy.add(key);
		try {
			const gated = await gate(repository);
			if (!gated.ok) return failed(`${gated.message} ${consequence}`);
			const found = await approvedBotOf(repository, worktree, "turn it on again", consequence, true);
			if (!found.ok) return failed(found.message);
			const { link, settings, digests } = found;
			if (settings.level !== "pr") return failed(`${link.bot} is ${settings.level === null ? settings.watch === undefined ? "an answer" : "a watch" : `a ${settings.level}`} bot, and only a pr bot opens pull requests and marks its issue done. ${consequence}`);
			return await act({ repository, link, settings, digests });
		} catch (error) {
			return failed(`Could not go on with ${worktree}: ${messageOf(error)}. ${consequence}`);
		} finally {
			busy.delete(key);
		}
	}

	/** Send a bot's `pr` or `done` event, or nothing when it changes nothing. */
	async function sendEvent(repository: string, link: BotWorktree, settings: BotSettings, event: "pr" | "done", prUrl: string): Promise<IssueUpdateResult | null> {
		const update = botEventUpdate(settings, link, event, { prUrl, machine: options.machine?.() ?? "" });
		return update === null ? null : commands.updateIssue(repository, link.key, update);
	}

	/**
	 * Keep what a take left: the worktree it made, linked to its bot and its
	 * issue as the check read it, and a failed issue on the bot's skip list.
	 * Inside the take's turn, so the link is there before anything else may
	 * use the worktree.
	 */
	async function kept(repository: string, name: string, key: string, took: BotTake, given?: TakeBotOptions["issue"]): Promise<void> {
		if (records === undefined) return;
		const worktree = took.outcome === "taken" || took.outcome === "failed" ? took.worktree : null;
		if (worktree !== null) {
			const issue = offered.get(offeredKey(repository, name))?.get(key) ?? given;
			const link: BotWorktree = { worktree: worktree.path, branch: worktree.branch, bot: name, key, title: issue?.title ?? "", url: issue?.url ?? "", started: false };
			await keep(`the worktree of ${key}`, () => records.link(repository, link));
		}
		if (took.outcome === "failed") await keep(`the skip list of ${name}`, () => records.skip(repository, { bot: name, key }, true));
	}

	const commands: BotCommands = {
		async list(repository) {
			if (!isBotOperand(repository)) return { state: "failed", message: "The request for bots names no repository." };
			return attempt<BotList>(repository, `read the bots of ${repository}`, (_, message) => ({ state: "failed", message }), async executable => {
				// The flags first: a Timber with `watch` blocks then runs once. One older than a flag refuses it, and lists again without.
				const listing = (args: readonly string[]) => run(executable, args, repository, timeouts.list, LIST_LIMIT_BYTES);
				let output = await listing(BOT_LIST_WATCH_ARGUMENTS);
				let command = BOT_LIST_WATCH_COMMAND;
				if (output.ok && isWatchBotsUnknown(output.record, output.diagnostic, output.exitCode)) {
					output = await listing(BOT_LIST_ANSWER_ARGUMENTS);
					command = BOT_LIST_ANSWER_COMMAND;
				}
				if (output.ok && isAnswerBotsUnknown(output.record, output.diagnostic, output.exitCode)) {
					output = await listing(BOT_LIST_ARGUMENTS);
					command = BOT_LIST_COMMAND;
				}
				if (!output.ok) return { state: "failed", message: output.message };
				const listed = readBotList(output.record, output.diagnostic, output.exitCode, command);
				if (listed.state !== "listed") return listed;
				return { state: "listed", bots: withApprovals(listed.bots, await approvals(), repository), slack: listed.slack };
			});
		},

		async check(repository, name, skip) {
			if (!isBotOperand(repository) || !isBotOperand(name) || !Array.isArray(skip) || !skip.every(isBotOperand)) {
				return { outcome: "failed", reason: "refused", message: "The request to check a bot is not complete. Nothing was read." };
			}
			return attempt<BotCheck>(repository, `check the bot ${name}`, (reason, message) => ({ outcome: "failed", reason, message }), async executable => {
				// The saved skip list counts too, so an issue that failed is never offered again before Retry.
				const skipped = records === undefined ? [] : (await records.load(repository)).skip[name] ?? [];
				const keys = [...new Set([...skip, ...skipped])].slice(-100);
				const output = await run(executable, botCheckArguments(name, keys), repository, timeouts.check);
				if (!output.ok) return { outcome: "failed", reason: notRun(output), message: output.message };
				const checked = readBotCheck(output.record, output.diagnostic, output.exitCode, name);
				if (checked.outcome === "failed") return checked;
				offered.set(offeredKey(repository, name), new Map([...checked.candidates, ...checked.matches].map(issue => [issue.key, issue])));
				const saved = await approvals();
				return { ...checked, approval: botApproval(saved, repository, name, checked.digest, checked.workflowDigest), on: savedBot(saved, repository, name)?.on ?? false };
			});
		},

		async take(repository, name, key, options = {}) {
			const failed = (reason: BotFailureReason, message: string): BotTake => ({ outcome: "failed", reason, message, worktree: null, released: false, update: null });
			if (!isBotOperand(repository) || !isBotOperand(name) || !isBotOperand(key) || !isTakeBotOptions(options)) return failed("refused", "The request to take an issue is not complete. Nothing was run.");
			const slack = options.slack === true;
			return turns.inTurn(repository, () => attempt<BotTake>(repository, `take ${key} for the bot ${name}`, failed, async executable => {
				// Read here, in the turn: the person may have turned the bot off while the take waited.
				const saved = savedBot(await approvals(), repository, name);
				if (saved === null || !saved.on || saved.approved === null) {
					return { outcome: "not-approved", message: `${name} is ${saved?.on ? "not approved" : "off"} on this machine. Nothing was run.` };
				}
				const output = await run(executable, botTakeArguments(name, key, saved.approved, slack), repository, timeouts.take);
				// Commander refused before any request, so nothing is claimed and nothing goes on the skip list.
				if (slack && output.ok && isTakeSlackUnknown(output.record, output.diagnostic, output.exitCode)) return failed("unsupported", UNSUPPORTED_SLACK_TAKE_MESSAGE);
				let took: BotTake;
				if (!output.ok) {
					const reason = notRun(output);
					took = failed(reason, reason === "stopped" ? `${output.message} The issue may be claimed, so it is on the skip list.` : output.message);
				} else took = readBotTake(output.record, output.diagnostic, output.exitCode, name, key);
				await kept(repository, name, key, took, options.issue);
				return took;
			}));
		},

		async verify(repository, name, worktree) {
			if (!isBotOperand(repository) || !isBotOperand(name) || !isBotOperand(worktree)) {
				return { outcome: "failed", reason: "refused", message: "The request to verify a pull request is not complete. Nothing was read.", pullRequest: null };
			}
			return attempt<BotVerify>(repository, `verify the pull request of ${worktree}`, (reason, message) => ({ outcome: "failed", reason, message, pullRequest: null }), async executable => {
				const output = await run(executable, botVerifyArguments(name, worktree), repository, timeouts.verify);
				if (!output.ok) return { outcome: "failed", reason: notRun(output), message: output.message, pullRequest: null };
				return readBotVerify(output.record, output.diagnostic, output.exitCode, name, worktree);
			});
		},

		async updateIssue(repository, key, update) {
			const failed = (reason: BotFailureReason, message: string): IssueUpdateResult => ({ outcome: "failed", reason, message, detail: null });
			if (!isBotOperand(repository) || !isBotOperand(key) || !isIssueUpdate(update)) return failed("refused", "The request to update an issue is not complete. Nothing was written.");
			const command = issueUpdateCommand(key, update);
			return attempt<IssueUpdateResult>(repository, `update the issue ${key}`, failed, async executable => {
				const output = await runTimberRecord({
					executable, arguments: issueUpdateArguments(key, update), folder: repository, environment, timeoutMs: timeouts.update, limitBytes: RECORD_LIMIT_BYTES,
					// Comment and field values are never shown or logged.
					command, where: `in ${repository}`, tooLong: "an issue update record holds.", reportStopped: true,
				});
				if (!output.ok) {
					const reason = notRun(output);
					return failed(reason, reason === "stopped" ? `${output.message} What it changed is unknown.` : output.message);
				}
				return readIssueUpdate(output.record, output.diagnostic, output.exitCode, command);
			});
		},

		async create(repository, template, name) {
			if (!isBotOperand(repository) || !isBotOperand(template) || !isBotOperand(name)) return { ok: false, message: "The request for a new bot is not complete. No bot was written." };
			return attempt<BotNewResult>(repository, `write the bot ${name}`, (reason, message) => ({ ok: false, message: reason === "unsupported" ? UNSUPPORTED_BOTS_MESSAGE : message }), async executable => {
				const output = await run(executable, botNewArguments(template, name), repository, timeouts.new);
				if (!output.ok) return { ok: false, message: output.message };
				return readBotNew(output.record, output.diagnostic, output.exitCode, template, name);
			});
		},

		async approve(repository, name, digest, workflowDigest) {
			if (!isBotOperand(repository) || !isBotOperand(name)) return { ok: false, message: "The request to approve a bot is not complete. Nothing was saved." };
			if (!isBotDigest(digest) || !isBotDigest(workflowDigest)) return { ok: false, message: `Timber gave no digest to approve for ${name}. Nothing was saved.` };
			try {
				if (!await isListed(repository)) return { ok: false, message: `${repository} is not a repository in the app's list.` };
				await options.approve(repository, name, { digest, workflowDigest });
				return { ok: true };
			} catch (error) {
				return { ok: false, message: `Could not save the approval of ${name}: ${messageOf(error)}.` };
			}
		},

		async records(repository) {
			if (!isBotOperand(repository) || records === undefined) return { worktrees: [], skip: {} };
			try {
				if (!await isListed(repository)) return { worktrees: [], skip: {} };
				return await records.load(repository);
			} catch (error) {
				warn(`Could not read the bot records of ${repository}: ${messageOf(error)}`);
				return { worktrees: [], skip: {} };
			}
		},

		async retry(repository, name, key) {
			if (!isBotOperand(repository) || !isBotOperand(name) || !isBotOperand(key) || records === undefined) return { ok: false, message: "The request to retry an issue is not complete. Nothing was saved." };
			try {
				if (!await isListed(repository)) return { ok: false, message: `${repository} is not a repository in the app's list.` };
				await records.skip(repository, { bot: name, key }, false);
				return { ok: true };
			} catch (error) {
				return { ok: false, message: `Could not take ${key} off the skip list of ${name}: ${messageOf(error)}.` };
			}
		},

		async startAgent(request) {
			const { openTerminal, agents, locate, repositoryAgent = async () => null } = options;
			if (records === undefined || openTerminal === undefined || agents === undefined || locate === undefined) return { outcome: "unsupported", message: "Bot agents cannot start here. Nothing was started." };
			if (typeof request !== "object" || request === null || !isBotOperand(request.repository) || !isBotOperand(request.worktree)) return { outcome: "failed", message: "The request to start a bot's agent is not complete. Nothing was started." };
			const { repository, worktree } = request;
			const found = await approvedBotOf(repository, worktree);
			if (!found.ok) return { outcome: "failed", message: found.message };
			const { link, settings } = found;
			const choice = await readAgentChoice(agents, repositoryAgent, locate, repository);
			if (!choice.ok) return { outcome: "failed", message: choice.message };
			const agent = botAgent(link.bot, settings.agent, choice.saved, choice.locations, choice.pick);
			if (!agent.ok) return { outcome: "not-configured", message: agent.message };
			const refused = request.byPerson === true ? null : await whyNotByItself(agent.agent, repository, link.bot, link.key);
			if (refused !== null) return refused;
			const text = botPrompt(settings, { key: link.key, title: link.title, url: link.url });
			const problem = pasteProblem(text);
			if (problem !== null) return { outcome: "failed", message: `The prompt of ${link.bot} cannot be sent to an agent: ${problem} Nothing was started.` };
			const opened = await openTerminal({ repository, worktree, cols: sizeOr(request.cols, 80), rows: sizeOr(request.rows, 24), agent: agent.agent.name }, { kind: "prompt", text });
			if (opened.outcome === "opened") await keep(`that the agent of ${link.key} started`, () => records.started(repository, worktree));
			return opened;
		},

		async openPullRequest(request) {
			const failed = (message: string): BotPullRequestResult => ({ outcome: "failed", message });
			const consequence = "No pull request was opened.";
			const { pullRequest, findRepository } = options;
			const pulled = records?.pulled;
			if (pulled === undefined || pullRequest === undefined || findRepository === undefined) return failed(`Bots cannot open pull requests here. ${consequence}`);
			return withPrBot(request, consequence, "having its pull request opened", failed, async ({ repository, link, settings, digests }) => {
				if (link.pullRequest !== undefined) return failed(`${link.worktree} already has the pull request ${link.pullRequest}. ${consequence}`);
				// Counted from Git; only a counted none is no commits. Anything else is Timber's to judge.
				const listed = await findListedWorktree(findRepository, repository, link.worktree, consequence);
				if (!listed.ok) return failed(listed.message);
				const counts = listed.worktree.baseCounts;
				if (counts?.kind === "counted" && counts.ahead === 0) return { outcome: "no-commits", message: `${link.branch} has no commits ahead of its base, so no pull request was opened.` };
				const opened = await pullRequest(botPullRequestRequest(repository, link, settings));
				if (opened.outcome !== "created" && opened.outcome !== "exists") return failed(opened.failure.diagnostic);
				const pullRequestOf = { number: opened.number, url: opened.url };
				try {
					await pulled(repository, link.worktree, opened.url);
				} catch (error) {
					// Not kept: the next try finds it open (exists) and sends the event then, once.
					return failed(`The pull request ${opened.url} opened, but could not be saved: ${messageOf(error)}. The pr event was not sent.`);
				}
				// `timber pr` waited for the repository's turn: the event goes only from a bot still on and approved as listed.
				if (!await stillApproved(repository, link.bot, digests)) {
					const message = `${link.bot} was turned off or changed while its pull request opened, so its pr event was not sent.`;
					return { outcome: "opened", pullRequest: pullRequestOf, created: opened.outcome === "created", update: { outcome: "failed", reason: "refused", message, detail: null } };
				}
				const update = await sendEvent(repository, link, settings, "pr", opened.url);
				return { outcome: "opened", pullRequest: pullRequestOf, created: opened.outcome === "created", update };
			});
		},

		async finish(request) {
			const failed = (message: string): BotFinishResult => ({ outcome: "failed", message });
			const consequence = "Nothing was written.";
			const done = records?.done;
			if (done === undefined) return failed(`Bots cannot mark work done here. ${consequence}`);
			return withPrBot(request, consequence, "having its merge checked", failed, async ({ repository, link, settings }) => {
				if (link.done === true || doneHere.has(`${repository}\0${link.worktree}\0${link.pullRequest}`)) return failed(`${link.key} is already done. ${consequence}`);
				// Only the pull request opened, or found open, for this worktree: a branch used again can find an older one.
				if (link.pullRequest === undefined) return failed(`${link.worktree} has no pull request kept for ${link.bot}. ${consequence}`);
				const verified = await commands.verify(repository, link.bot, link.worktree);
				if (verified.outcome === "not-merged") return { outcome: "not-merged" };
				if (verified.outcome === "failed") return failed(verified.message);
				if (verified.pullRequest.url !== link.pullRequest) {
					return failed(`Timber found the pull request ${verified.pullRequest.url}, not ${link.pullRequest} that ${link.bot} opened. ${consequence}`);
				}
				if (verified.outcome === "mismatch") return { outcome: "mismatch", pullRequest: verified.pullRequest, mismatched: verified.mismatched };
				const update = await sendEvent(repository, link, settings, "done", verified.pullRequest.url);
				if (botEventSent(update)) {
					doneHere.add(`${repository}\0${link.worktree}\0${link.pullRequest}`);
					await keep(`that ${link.key} is done`, () => done(repository, link.worktree));
				}
				return { outcome: "done", pullRequest: verified.pullRequest, update };
			});
		},

		async setEnabled(repository, name, on, whyNot) {
			if (!isBotOperand(repository) || !isBotOperand(name) || typeof on !== "boolean") return { ok: false, message: "The request to turn a bot on or off is not complete. Nothing was saved." };
			try {
				if (!await isListed(repository)) return { ok: false, message: `${repository} is not a repository in the app's list.` };
				const refused = await options.setEnabled(repository, name, on, whyNot);
				return refused === null ? { ok: true } : { ok: false, message: refused };
			} catch (error) {
				return { ok: false, message: `Could not turn ${name} ${on ? "on" : "off"}: ${messageOf(error)}.` };
			}
		},
	};
	return commands;
}
