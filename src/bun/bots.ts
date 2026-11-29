import {
	BOT_LIST_ARGUMENTS, type BotApprovals, type BotCheck, type BotDigests, type BotFailureReason, type BotList, type BotNewResult, type BotSettingResult, type BotTake, type BotVerify,
	type IssueUpdate, type IssueUpdateResult, UNSUPPORTED_BOTS_MESSAGE, botApproval, botCheckArguments, botCommand, botNewArguments, botTakeArguments, botVerifyArguments, isBotDigest, isBotOperand,
	isIssueUpdate, issueUpdateArguments, issueUpdateCommand, readBotCheck, readBotList, readBotNew, readBotTake, readBotVerify, readIssueUpdate, savedBot, withApprovals,
} from "../shared/bots";
import { messageOf } from "../shared/error-message";
import type { TimberStatus } from "../shared/model";
import { type RepositoryTurns, createRepositoryTurns } from "./repository-turns";
import { describeTimberStatus } from "./timber";
import { type TimberRecordOutput, runTimberRecord } from "./timber-record";

/**
 * How long the app waits for each command. Each is longer than Timber's own
 * limit, so Timber ends by itself and prints its record rather than being
 * stopped in the middle of a write: check and an issue update share 30
 * seconds of tracker time, a take about two minutes, and a verify about two
 * and a half. Listing and New bot read and write one folder.
 */
export const BOT_TIMEOUTS_MS = { list: 30_000, new: 30_000, check: 45_000, update: 45_000, take: 180_000, verify: 180_000 } as const;

/** A repository holds at most 100 bot files of 64 KiB each, so a list stays under 16 MiB. The other records are small. */
const LIST_LIMIT_BYTES = 16 * 1024 * 1024;
const RECORD_LIMIT_BYTES = 1024 * 1024;

export interface BotCommandsOptions {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	/** The saved bot approvals now (see ./bot-approvals.ts). */
	approvals: () => Promise<BotApprovals>;
	approve: (repository: string, bot: string, digests: BotDigests) => Promise<void>;
	setEnabled: (repository: string, bot: string, on: boolean) => Promise<void>;
	/** The turns shared with the other commands that change a repository (see ./repository-turns.ts). */
	turns?: RepositoryTurns;
	environment?: Record<string, string | undefined>;
	timeouts?: Partial<Record<keyof typeof BOT_TIMEOUTS_MS, number>>;
}

/**
 * Bots of a repository in the app's list (see ../shared/bots.ts). Timber owns
 * every rule about them; nothing here repeats one. Each call runs Timber at
 * most once and never again by itself. Records, instructions, comments, and
 * field values are never logged.
 */
export interface BotCommands {
	/** `timber __app-bot list`, with whether each bot is approved and on here. Read-only. */
	list(repository: string): Promise<BotList>;
	/** `timber __app-bot check <name> --skip <key>...`, with whether the bot is approved and on here. Reads the tracker only. */
	check(repository: string, name: string, skip: readonly string[]): Promise<BotCheck>;
	/**
	 * `timber __app-bot take <name> <key>` with the approved digests, in the
	 * repository's turn. A bot that is off here, or was never approved, runs
	 * nothing; both are read inside the turn, right before Timber runs.
	 */
	take(repository: string, name: string, key: string): Promise<BotTake>;
	/** `timber __app-bot verify <name> <worktree>`. Reads GitHub and fetches objects only. */
	verify(repository: string, name: string, worktree: string): Promise<BotVerify>;
	/** `timber __app-issue-update <key>`. Writes the tracker. */
	updateIssue(repository: string, key: string, update: IssueUpdate): Promise<IssueUpdateResult>;
	/** `timber __app-bot new <template> <name>`. Writes one new file in the primary checkout. */
	create(repository: string, template: string, name: string): Promise<BotNewResult>;
	/** Approve a pair of digests for a bot, kept app-side. */
	approve(repository: string, name: string, digest: string, workflowDigest: string): Promise<BotSettingResult>;
	/** Turn a bot on or off here, kept app-side. */
	setEnabled(repository: string, name: string, on: boolean): Promise<BotSettingResult>;
}

type Gate = { ok: true; executable: string } | { ok: false; reason: BotFailureReason; message: string };

export function createBotCommands(options: BotCommandsOptions): BotCommands {
	const { timber, isListed, approvals, environment = process.env } = options;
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

	return {
		async list(repository) {
			if (!isBotOperand(repository)) return { state: "failed", message: "The request for bots names no repository." };
			return attempt<BotList>(repository, `read the bots of ${repository}`, (_, message) => ({ state: "failed", message }), async executable => {
				const output = await run(executable, BOT_LIST_ARGUMENTS, repository, timeouts.list, LIST_LIMIT_BYTES);
				if (!output.ok) return { state: "failed", message: output.message };
				const listed = readBotList(output.record, output.diagnostic, output.exitCode);
				if (listed.state !== "listed") return listed;
				return { state: "listed", bots: withApprovals(listed.bots, await approvals(), repository) };
			});
		},

		async check(repository, name, skip) {
			if (!isBotOperand(repository) || !isBotOperand(name) || !Array.isArray(skip) || !skip.every(isBotOperand)) {
				return { outcome: "failed", reason: "refused", message: "The request to check a bot is not complete. Nothing was read." };
			}
			return attempt<BotCheck>(repository, `check the bot ${name}`, (reason, message) => ({ outcome: "failed", reason, message }), async executable => {
				const output = await run(executable, botCheckArguments(name, skip), repository, timeouts.check);
				if (!output.ok) return { outcome: "failed", reason: notRun(output), message: output.message };
				const checked = readBotCheck(output.record, output.diagnostic, output.exitCode, name);
				if (checked.outcome === "failed") return checked;
				const saved = await approvals();
				return { ...checked, approval: botApproval(saved, repository, name, checked.digest, checked.workflowDigest), on: savedBot(saved, repository, name)?.on ?? false };
			});
		},

		async take(repository, name, key) {
			const failed = (reason: BotFailureReason, message: string): BotTake => ({ outcome: "failed", reason, message, worktree: null, released: false, update: null });
			if (!isBotOperand(repository) || !isBotOperand(name) || !isBotOperand(key)) return failed("refused", "The request to take an issue is not complete. Nothing was run.");
			return turns.inTurn(repository, () => attempt<BotTake>(repository, `take ${key} for the bot ${name}`, failed, async executable => {
				// Read here, in the turn: the person may have turned the bot off while the take waited.
				const saved = savedBot(await approvals(), repository, name);
				if (saved === null || !saved.on || saved.approved === null) {
					return { outcome: "not-approved", message: `${name} is ${saved?.on ? "not approved" : "off"} on this machine. Nothing was run.` };
				}
				const output = await run(executable, botTakeArguments(name, key, saved.approved), repository, timeouts.take);
				if (!output.ok) {
					const reason = notRun(output);
					return failed(reason, reason === "stopped" ? `${output.message} The issue may be claimed; put it on the skip list.` : output.message);
				}
				return readBotTake(output.record, output.diagnostic, output.exitCode, name, key);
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

		async setEnabled(repository, name, on) {
			if (!isBotOperand(repository) || !isBotOperand(name) || typeof on !== "boolean") return { ok: false, message: "The request to turn a bot on or off is not complete. Nothing was saved." };
			try {
				if (!await isListed(repository)) return { ok: false, message: `${repository} is not a repository in the app's list.` };
				await options.setEnabled(repository, name, on);
				return { ok: true };
			} catch (error) {
				return { ok: false, message: `Could not turn ${name} ${on ? "on" : "off"}: ${messageOf(error)}.` };
			}
		},
	};
}
