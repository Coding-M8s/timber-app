import {
	type BotFinishResult, type BotItem, type BotPullRequestResult, type BotSettings, type BotWorktree, type BotWorktreeRequest, type IssueUpdateResult, botCommand, botEventUpdate,
	botPullRequestRequest, botVerifyArguments, issueUpdateCommand,
} from "../../shared/bots";
import type { PullRequest, PullRequestEntry, PullRequestList } from "../../shared/pull-requests";
import type { SlackItemStep } from "../../shared/slack-items";
import { prResultArguments } from "../../shared/timber-pr";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../../shared/timber-result";

/**
 * What a `pr` bot does with a worktree after its agent finished (see
 * docs/architecture.md, "Bots", "Pull requests and done"): open the pull
 * request, then once it merged check the merge and mark the issue done, or
 * say that it needs the person. The main process sends everything Timber
 * writes (`openBotPullRequest`, `finishBot`); this decides when, shows each
 * command before it runs, and turns the answers into the log and items.
 */

/** What a bot worktree needs next. */
type BotStep = "open-pr" | "verify" | "pr-closed";

/** What the window knows of a bot worktree's agent: finished, running in a session it saw start, or not known, as after a restart. */
export type BotAgentState = "finished" | "running" | "unknown";

/** The pull request Timber lists for a bot worktree: the same path and branch, so a new worktree at an old path is not taken for it. */
function pullRequestOf(list: PullRequestList | undefined, link: BotWorktree): PullRequest | null {
	if (list?.ok !== true) return null;
	const entry: PullRequestEntry | undefined = list.worktrees.find(each => each.path === link.worktree && each.branch === link.branch);
	return entry?.outcome === "found" ? entry.pullRequest : null;
}

/**
 * The next step of a `pr` bot's worktree. Its pull request is opened once
 * the agent finished, or, when no agent is known (after a restart), once
 * one is open for it, such as one the person opened (Timber then answers
 * `exists`, and the `pr` event still goes out). A running agent is never
 * hurried by a pull request listed for its branch. After
 * that, only the pull request kept for the worktree counts: a branch used
 * again can show an older pull request, merged or closed, which must not
 * mark the new work done.
 */
export function nextBotStep(link: BotWorktree, agent: BotAgentState, list: PullRequestList | undefined): BotStep | null {
	if (link.done === true) return null;
	const found = pullRequestOf(list, link);
	if (link.pullRequest === undefined) return agent === "finished" || (agent === "unknown" && (found?.state === "open" || found?.state === "draft")) ? "open-pr" : null;
	if (found?.url !== link.pullRequest) return null;
	if (found.state === "merged") return "verify";
	return found.state === "closed" ? "pr-closed" : null;
}

/**
 * Whether a bot worktree counts against its bot's cap: until its agent
 * finished, its pull request was opened, or one is open for it. After a
 * restart no agent is known, so it counts until it is removed or has an
 * open pull request; a merged or closed one found for its branch may be
 * older than the work, and does not free it.
 */
export function botWorktreeCounts(link: BotWorktree, finished: boolean, list: PullRequestList | undefined): boolean {
	if (finished || link.pullRequest !== undefined) return false;
	const found = pullRequestOf(list, link);
	return found === null || (found.state !== "open" && found.state !== "draft");
}

/** The paths a merge does not hold, as an item says them. */
export function describeMismatch(mismatched: readonly { path: string; expected: "content" | "deleted" }[]): string {
	const paths = mismatched.map(each => each.expected === "deleted" ? `${each.path} (should be deleted)` : each.path);
	return `The merge does not hold every change: ${paths.join(", ")}. Nothing was written.`;
}

/** The log line for how a `pr` or `done` event went, or null when there was none. A status already further along is said, never raised as an item. */
export function describeEventUpdate(key: string, event: "pr" | "done", update: IssueUpdateResult | null): string | null {
	if (update === null) return null;
	const status = update.outcome === "updated" ? update.status : update.detail?.status;
	const further = status?.outcome === "already-further" ? ` ${key} is already further along than ${status.name ?? "that status"}, so it was not moved back.` : "";
	if (update.outcome === "updated") return `Sent the ${event} event of ${key}.${further}`;
	return `The ${event} event of ${key} did not finish: ${update.message}${further}`;
}

export interface BotLifecycleDependencies {
	openBotPullRequest(request: BotWorktreeRequest): Promise<BotPullRequestResult>;
	finishBot(request: BotWorktreeRequest): Promise<BotFinishResult>;
	/** A bot's worktrees listed now, with what the records keep. */
	links(repository: string, bot: string): BotWorktree[];
	/** What the window knows of a bot worktree's agent. */
	agent(repository: string, link: BotWorktree): BotAgentState;
	pullRequests(repository: string): PullRequestList | undefined;
	/** A worktree's commit now, so a worktree with no commits is looked at again once it has one. */
	head(repository: string, worktree: string): string | null;
	refreshPullRequests(repository: string): Promise<void>;
	readRecords(repository: string): Promise<void>;
	log(repository: string, bot: string, text: string): void;
	items(repository: string, items: BotItem[]): void;
	/** The items of a bot's issue are settled, such as a no-commits item once its pull request opened. */
	settled(repository: string, bot: string, key: string): void;
	/** A worktree went a step further, or needs the person: for the Slack thread of an issue a Slack call made (issue 673). Never throws. */
	stepped(repository: string, link: BotWorktree, step: Extract<SlackItemStep, { kind: "pr" | "done" | "needs-person" }>): void;
}

export interface BotLifecycle {
	/**
	 * Take each of a `pr` bot's worktrees one step further, as far as it can
	 * go now. With `worktree`, only that one, without reading the pull
	 * requests again first.
	 */
	advance(repository: string, bot: BotSettings, worktree?: string): Promise<void>;
}

export function createBotLifecycle(deps: BotLifecycleDependencies): BotLifecycle {
	/** Worktrees with a step on its way, so two never run at once. */
	const busy = new Set<string>();
	/** What each item was raised for, by worktree and kind, so it is raised once: the commit for no commits, the link for a closed pull request, the merge for a mismatch. */
	const raised = new Map<string, string>();
	/** The last failure logged for each worktree, so one that keeps failing at every check is said once. */
	const failures = new Map<string, string>();
	/**
	 * Worktrees whose last step failed: how many times in a row, and how many
	 * checks to let pass before the next try, twice as many after each
	 * failure up to 32, so a step that keeps failing neither fills the log
	 * nor runs Timber at every check.
	 */
	const waits = new Map<string, { failures: number; skip: number }>();
	const BACKOFF_LIMIT = 32;

	const once = (link: BotWorktree, kind: string, mark: string) => {
		const key = `${link.worktree}\0${kind}`;
		if (raised.get(key) === mark) return false;
		raised.set(key, mark);
		return true;
	};
	const failed = (repository: string, link: BotWorktree, message: string) => {
		const failuresBefore = waits.get(link.worktree)?.failures ?? 0;
		waits.set(link.worktree, { failures: failuresBefore + 1, skip: Math.min(BACKOFF_LIMIT, 2 ** failuresBefore) - 1 });
		if (failures.get(link.worktree) === message) return;
		failures.set(link.worktree, message);
		deps.log(repository, link.bot, message);
	};
	const item = (link: BotWorktree, kind: BotItem["kind"], detail: string): BotItem => ({ bot: link.bot, key: link.key, kind, detail, worktree: link.worktree, url: link.url });
	const noteEvent = (repository: string, link: BotWorktree, event: "pr" | "done", update: IssueUpdateResult | null) => {
		const line = describeEventUpdate(link.key, event, update);
		if (line !== null) deps.log(repository, link.bot, line);
	};
	/** The event's command as shown before it runs: comment and field values are left out, so the host name and link do not matter here. */
	const eventCommand = (bot: BotSettings, link: BotWorktree, event: "pr" | "done") => {
		const update = botEventUpdate(bot, link, event, { prUrl: null, machine: "" });
		return update === null ? "" : `, then ${issueUpdateCommand(link.key, update)}`;
	};

	async function openPullRequest(repository: string, bot: BotSettings, link: BotWorktree): Promise<void> {
		const head = deps.head(repository, link.worktree) ?? "";
		// A worktree found without commits waits for one, then is looked at again.
		if (raised.get(`${link.worktree}\0no-commits`) === head) return;
		const request = botPullRequestRequest(repository, link, bot);
		deps.log(repository, link.bot, `Opening a pull request for ${link.key}: ${describeTimberCommand(prResultArguments(request, RESULT_FILE_PLACEHOLDER))}${eventCommand(bot, link, "pr")}`);
		const result = await deps.openBotPullRequest({ repository, worktree: link.worktree });
		switch (result.outcome) {
			case "opened":
				went(link);
				raised.delete(`${link.worktree}\0no-commits`);
				deps.log(repository, link.bot, `${result.created ? "Opened" : "Took the open"} pull request #${result.pullRequest.number} for ${link.key}: ${result.pullRequest.url}`);
				deps.settled(repository, link.bot, link.key);
				deps.stepped(repository, link, { kind: "pr", url: result.pullRequest.url });
				noteEvent(repository, link, "pr", result.update);
				await deps.readRecords(repository);
				await deps.refreshPullRequests(repository);
				return;
			case "no-commits":
				once(link, "no-commits", head);
				deps.log(repository, link.bot, result.message);
				deps.items(repository, [item(link, "no-commits", result.message)]);
				deps.stepped(repository, link, { kind: "needs-person", reason: result.message });
				return;
			default:
				failed(repository, link, `The pull request of ${link.key} did not go through: ${result.message}`);
		}
	}

	async function finish(repository: string, bot: BotSettings, link: BotWorktree): Promise<void> {
		const list = deps.pullRequests(repository);
		if (list?.ok === true && list.host === "bitbucket") {
			failed(repository, link, `The pull request of ${link.key} merged, but Timber checks merges on GitHub only, so ${link.key} is not marked done.`);
			return;
		}
		// A merge found not to hold every change stays so: it is checked once per pull request.
		if (raised.get(`${link.worktree}\0mismatch`) === link.pullRequest) return;
		deps.log(repository, link.bot, `Checking the merge of ${link.key}: ${botCommand(botVerifyArguments(link.bot, link.worktree))}${eventCommand(bot, link, "done")}`);
		const result = await deps.finishBot({ repository, worktree: link.worktree });
		switch (result.outcome) {
			case "done":
				went(link);
				deps.log(repository, link.bot, `The merge of ${link.key} (#${result.pullRequest.number}) holds every change.`);
				deps.settled(repository, link.bot, link.key);
				deps.stepped(repository, link, { kind: "done" });
				noteEvent(repository, link, "done", result.update);
				await deps.readRecords(repository);
				return;
			case "mismatch": {
				went(link);
				if (!once(link, "mismatch", link.pullRequest ?? "")) return;
				const detail = describeMismatch(result.mismatched);
				deps.log(repository, link.bot, `${link.key}: ${detail}`);
				deps.items(repository, [item(link, "mismatch", detail)]);
				deps.stepped(repository, link, { kind: "needs-person", reason: detail });
				return;
			}
			case "not-merged":
				return;
			default:
				failed(repository, link, `Could not mark ${link.key} done: ${result.message}`);
		}
	}

	function closed(repository: string, link: BotWorktree): void {
		if (!once(link, "pr-closed", link.pullRequest ?? "")) return;
		const detail = `${link.pullRequest} closed without merging, so ${link.key} is not marked done.`;
		deps.log(repository, link.bot, detail);
		deps.items(repository, [item(link, "pr-closed", detail)]);
		deps.stepped(repository, link, { kind: "needs-person", reason: detail });
	}

	/** A step went through: the failures before it are forgotten. */
	function went(link: BotWorktree): void {
		failures.delete(link.worktree);
		waits.delete(link.worktree);
	}

	/** Whether a check lets a worktree whose steps keep failing wait, counting the check. */
	function waiting(worktree: string): boolean {
		const wait = waits.get(worktree);
		if (wait === undefined || wait.skip === 0) return false;
		wait.skip -= 1;
		return true;
	}

	async function step(repository: string, bot: BotSettings, worktree: string): Promise<void> {
		// Read again here: an earlier step, or one from a session change, may have kept a pull request meanwhile.
		const link = deps.links(repository, bot.name).find(each => each.worktree === worktree);
		if (link === undefined) return;
		const next = nextBotStep(link, deps.agent(repository, link), deps.pullRequests(repository));
		if (next === null || busy.has(link.worktree)) return;
		busy.add(link.worktree);
		try {
			if (next === "open-pr") await openPullRequest(repository, bot, link);
			else if (next === "verify") await finish(repository, bot, link);
			else closed(repository, link);
		} finally {
			busy.delete(link.worktree);
		}
	}

	return {
		async advance(repository, bot, worktree) {
			if (bot.level !== "pr") return;
			const links = deps.links(repository, bot.name).filter(link => link.done !== true && (worktree === undefined || link.worktree === worktree));
			if (links.length === 0) return;
			// Merges are seen in the pull request state, read here when a pull request waits for its merge, since fetches may be off.
			if (worktree === undefined && links.some(link => link.pullRequest !== undefined)) {
				try {
					await deps.refreshPullRequests(repository);
				} catch {
					// The last pull requests read stand; the next check reads them again.
				}
			}
			for (const link of links) {
				if (worktree === undefined && waiting(link.worktree)) continue;
				try {
					await step(repository, bot, link.worktree);
				} catch (error) {
					failed(repository, link, `${link.key} did not go on: ${error instanceof Error ? error.message : String(error)}`);
				}
			}
		},
	};
}
