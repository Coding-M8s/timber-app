import type { BotIssue, BotItem, BotList, BotSettingResult, BotSettings, BotTake, BotWorktree } from "../../shared/bots";
import type { Engine } from "../../shared/engine";
import { shownStatus } from "../../shared/session-status";
import type { SlackCall } from "../../shared/slack-events";
import { BOT_NOTICE_LIMIT, describeBotNotice, describeBotNoticeRest } from "../../shared/status-notices";
import type { OpenTerminalRequest, OpenTerminalResult, TerminalSession } from "../../shared/terminal";
import { botWorktreeCounts, createBotLifecycle } from "./bot-lifecycle";
import { BOT_CHECKING, type BotRunner, type BotRunnerDependencies, startBotRunner } from "./bot-runner";
import { type BotStepEnd, type BotsView, listedBot, withBotItem, withBotList, withBotLog, withBotRecords, withSkippedKey, withoutBotItem, withoutSkippedKey } from "./bots-state";
import { type SlackItemsDependencies, createSlackItems } from "./slack-items";
import { type AppState, listedBotWorktreesOf, timberReady } from "./state";

/**
 * The bots that run by themselves (see docs/architecture.md, "Bots"):
 * checking, taking, staging, starting, finishing, and telling Slack. The
 * runner (./bot-runner.ts), what follows a `pr` bot's agent
 * (./bot-lifecycle.ts), and the issues Slack calls made (./slack-items.ts)
 * are its insides, and nothing else uses them. It remembers what the window
 * knows of each bot worktree's agent, and every end of a take's step goes
 * through one function, so the log, the item, and the Slack thread agree.
 *
 * What needs a dialog, a toast, or a tab stays in the store: the list read
 * for the Bots view (which calls `readRecords` and `listed` here), the
 * approval dialog, connecting Slack, and opening a bot's file.
 */

export interface BotWorkDependencies {
	engine: SlackItemsDependencies["engine"] & Pick<Engine, "checkBot" | "takeBot" | "startBotAgent" | "openBotPullRequest" | "finishBot" | "botRecords" | "retryBotKey" | "notifyBot">;
	schedule: BotRunnerDependencies["schedule"];
	/** The window's state now. */
	state(): Pick<AppState, "repositories" | "bots" | "terminals" | "pullRequests" | "timber">;
	/** Change what the window keeps about a repository's bots. */
	change(repository: string, change: (view: BotsView | undefined) => BotsView): void;
	/** Read a repository's bots into the Bots view, which hands the answer to `listed`. */
	readBots(repository: string): Promise<BotList>;
	reloadRepository(repository: string): Promise<void>;
	refreshPullRequests(repository: string): Promise<void>;
	/** Open a session once nothing else is being asked for in its worktree; `ask` starts it in place of `openTerminal`. */
	openSession(request: OpenTerminalRequest, ask?: () => Promise<OpenTerminalResult>): Promise<unknown>;
}

type Started = { ok: true; session: string } | { ok: false; message: string };

export interface BotWork {
	/** Run the bots, until `stop`. */
	start(): void;
	stop(): void;
	/** The repositories or Timber changed (see `BotRunner.look`). */
	look(again: boolean): void;
	/** A list of a repository's bots was read (see `BotRunner.listed`). */
	listed(repository: string, list: BotList): void;
	/**
	 * Read the worktrees bots took and their skip lists. The first read of a
	 * repository with its worktrees listed brings back a staged item for each
	 * worktree whose agent never started, such as after a restart. Never
	 * throws.
	 */
	readRecords(repository: string): Promise<void>;
	/** Add a line to a bot's log. A check that found nothing to do replaces the check line before it, so idle checks do not push out what happened. */
	note(repository: string, bot: string, text: string): void;
	/** A terminal session changed: an agent that finished frees its bot's slot, and takes a `pr` bot's worktree further. */
	sessionChanged(session: TerminalSession | undefined): void;
	/** A Slack message called an issue-mode bot: make its issue and take it. Never throws. */
	slackCall(call: SlackCall): Promise<void>;
	/** The person pressed Start agent on an item: start it in the worktree, and put the item away once it started. */
	startAgent(repository: string, item: BotItem, worktree: string, agent: string | null): Promise<Started>;
	/** Take an issue key off a bot's skip list, so it may be taken again. Answers what the engine said. */
	retry(repository: string, bot: string, key: string): Promise<BotSettingResult>;
	/** Put away a bot's item that needs the person. */
	dismiss(repository: string, bot: string, key: string): void;
}

export function createBotWork(deps: BotWorkDependencies): BotWork {
	const { engine } = deps;
	/** The runner while the bots run. */
	let runner: BotRunner | null = null;
	/** Repositories whose staged items were brought back from the records, once for the window's life. */
	const stagedRestored = new Set<string>();
	/** Bot worktrees whose agent is finished, which count against no cap from then on, even if the person talks to it again. */
	const finishedWorktrees = new Set<string>();
	/** The agent session each bot worktree's agent started in, while the window knows it. */
	const agentSessions = new Map<string, string>();
	/** Bot worktrees whose finished agent already took them a step further, so later session changes leave retries to the checks. */
	const finishSeen = new Set<string>();

	const repositoryAt = (path: string) => deps.state().repositories.find(candidate => candidate.path === path);
	const listedWorktrees = (repository: string, links?: readonly BotWorktree[]) => listedBotWorktreesOf(deps.state(), repository, links);
	const skipped = (repository: string, bot: string): readonly string[] => deps.state().bots[repository]?.skip[bot] ?? [];

	function note(repository: string, bot: string, text: string): void {
		deps.change(repository, view => {
			const last = view?.log[bot]?.at(-1);
			const idle = last !== undefined && text.startsWith(BOT_CHECKING) && last.text.startsWith(BOT_CHECKING);
			const kept = idle ? { ...view!, log: { ...view!.log, [bot]: view!.log[bot]!.slice(0, -1) } } : view;
			return withBotLog(kept, bot, { at: Date.now(), text });
		});
	}

	/** Keep items that need the person and tell about them on the desktop: the first few one by one, then one notice for the rest. */
	function addItems(repository: string, items: readonly BotItem[]): void {
		if (items.length === 0) return;
		deps.change(repository, view => items.reduce((next, item) => withBotItem(next, item), view ?? withBotList(undefined, null)));
		const notices = items.slice(0, BOT_NOTICE_LIMIT).map(item => describeBotNotice(repository, item));
		if (items.length > BOT_NOTICE_LIMIT) notices.push(describeBotNoticeRest(repository, items[0]!.bot, items.length - BOT_NOTICE_LIMIT));
		for (const notice of notices) {
			engine.notifyBot(notice).catch(() => {
				// The item is in the Bots view either way.
			});
		}
	}

	/**
	 * A step of a take ended: its log line, its item, and its Slack thread's
	 * line. Every take that worked or failed, and all that follows it, ends
	 * here; one that neither took nor failed leaves only the Slack queue to
	 * settle (`untaken`). The log and the item change before this returns;
	 * the promise ends once the thread was told.
	 */
	function endStep(repository: string, of: Pick<BotItem, "bot" | "key">, end: BotStepEnd): Promise<void> {
		if (end.log !== undefined) note(repository, of.bot, end.log);
		if (end.item === null) deps.change(repository, view => withoutBotItem(view, of.bot, of.key));
		else if (end.item !== undefined) addItems(repository, [end.item]);
		if (end.slack === undefined) return Promise.resolve();
		const told = slackItems.step(repository, of.bot, of.key, end.slack);
		// An opened pull request frees its worktree's slot: the Slack queue need not wait for the next check.
		if (end.slack.kind === "pr") runner?.slack(repository, of.bot);
		return told;
	}

	async function readRecords(repository: string): Promise<void> {
		let records: Awaited<ReturnType<Engine["botRecords"]>>;
		try {
			records = await engine.botRecords(repository);
		} catch {
			return;
		}
		const restore = !stagedRestored.has(repository) && deps.state().repositories.some(candidate => candidate.path === repository && candidate.worktrees.length > 0);
		if (restore) stagedRestored.add(repository);
		deps.change(repository, view => {
			let next = withBotRecords(view, records);
			if (!restore) return next;
			// A worktree left by a failed take, whose key is skipped, gets no staged item.
			for (const link of listedWorktrees(repository, records.worktrees)) {
				if (link.started || (records.skip[link.bot] ?? []).includes(link.key) || next.needsYou.some(item => item.bot === link.bot && item.key === link.key)) continue;
				next = withBotItem(next, { bot: link.bot, key: link.key, kind: "staged", detail: link.title, worktree: link.worktree, url: link.url });
			}
			return next;
		});
	}

	/**
	 * Whether a bot worktree's agent is finished: its status turned done, or
	 * the agent ended or was closed, whichever came first. A worktree whose
	 * agent never started, or whose session was not seen since a restart,
	 * counts until it is removed.
	 */
	function worktreeFinished(repository: string, link: BotWorktree): boolean {
		if (finishedWorktrees.has(link.worktree)) return true;
		const id = repositoryAt(repository)?.worktrees.find(worktree => worktree.path === link.worktree)?.id;
		const sessions = deps.state().terminals.filter(session => session.worktree === id);
		const tracked = agentSessions.get(link.worktree);
		const gone = tracked !== undefined && !sessions.some(session => session.id === tracked);
		const ended = sessions.some(session => (session.kind === "agent" || session.endedAgent !== undefined) && (session.state.kind === "exited" || session.endedAgent !== undefined || shownStatus(session).kind === "done"));
		if (gone || ended) finishedWorktrees.add(link.worktree);
		return gone || ended;
	}

	/**
	 * How many of a bot's worktrees count against its cap: listed, their agent
	 * not finished, no pull request opened or open for them, and not left by a
	 * failed take (whose claim Timber released).
	 */
	function running(repository: string, bot: string): number {
		const skip = skipped(repository, bot);
		return listedWorktrees(repository).filter(link => link.bot === bot && !skip.includes(link.key)
			&& botWorktreeCounts(link, worktreeFinished(repository, link), deps.state().pullRequests[repository])).length;
	}

	/** The settings of a bot that may run now: listed valid, on, and approved here. */
	function runnable(repository: string, name: string): BotSettings | null {
		const bot = listedBot(deps.state().bots[repository]?.list, name);
		return bot?.settings != null && bot.on && bot.approval === "approved" ? bot.settings : null;
	}

	/** A `pr` bot's worktrees after the agent: the pull request, the merge check, and done. */
	const lifecycle = createBotLifecycle({
		openBotPullRequest: request => engine.openBotPullRequest(request),
		finishBot: request => engine.finishBot(request),
		links: (repository, bot) => listedWorktrees(repository).filter(link => link.bot === bot),
		agent: (repository, link) => worktreeFinished(repository, link) ? "finished" : agentSessions.has(link.worktree) ? "running" : "unknown",
		pullRequests: repository => deps.state().pullRequests[repository],
		head: (repository, path) => repositoryAt(repository)?.worktrees.find(worktree => worktree.path === path)?.head ?? null,
		refreshPullRequests: repository => deps.refreshPullRequests(repository),
		readRecords,
		log: note,
		end: (repository, link, end) => void endStep(repository, link, end),
	});

	/** Issue mode: the issues Slack calls made, their queue, and what their threads hear. */
	const slackItems = createSlackItems({
		engine,
		bot: runnable,
		// Every recorded worktree, also one removed since: it still shows that a take ran, so it is not taken again.
		links: (repository, bot) => (deps.state().bots[repository]?.worktrees ?? []).filter(link => link.bot === bot),
		skipped,
		log: note,
		drain: (repository, bot) => runner?.slack(repository, bot),
	});

	/**
	 * Start the agent of the bot that took a worktree, with its prompt, as
	 * `openTerminal` starts a session: after any request already being
	 * answered there. Answers the session that started, or why none did.
	 */
	async function startAgentIn(repository: string, worktree: string, agent: string | null, byPerson = false): Promise<Started> {
		const request: OpenTerminalRequest = { repository, worktree, cols: 80, rows: 24, ...(agent === null ? {} : { agent }) };
		let answer: OpenTerminalResult | null = null;
		await deps.openSession(request, async () => answer = await engine.startBotAgent({ repository, worktree, cols: 80, rows: 24, ...(byPerson ? { byPerson } : {}) }));
		const result = answer as OpenTerminalResult | null;
		if (result?.outcome === "opened") {
			agentSessions.set(worktree, result.session.id);
			// The engine kept that the agent started, which a phone shows the session by (issue 917).
			void readRecords(repository);
			return { ok: true, session: result.session.id };
		}
		return { ok: false, message: result === null ? "Another session was starting there, so no agent started." : result.message };
	}

	/** A bot took an issue: the repository is read again, setup runs when Timber skipped it, and the agent starts, or the worktree is staged. */
	async function taken(repository: string, bot: BotSettings, take: Extract<BotTake, { outcome: "taken" }>, issue: BotIssue): Promise<void> {
		const path = take.worktree.path;
		// A worktree at this path before, such as one removed and taken again, was another run: its agent is not this one's.
		finishedWorktrees.delete(path);
		finishSeen.delete(path);
		agentSessions.delete(path);
		await deps.reloadRepository(repository);
		await readRecords(repository);
		const of = { bot: bot.name, key: take.key };
		const staged = (detail: string): BotItem => ({ ...of, kind: "staged", detail, worktree: path, url: issue.url });
		if (!(repositoryAt(repository)?.worktrees.some(worktree => worktree.path === path) ?? false)) {
			const reason = `${take.worktree.branch} is not listed after the take, so nothing started in it.`;
			return endStep(repository, of, { log: reason, slack: { kind: "needs-person", reason } });
		}
		// Setup runs first, in a session the person can see, as New worktree runs it; the agent is asked for once it is there.
		if (take.setupSkipped) await deps.openSession({ repository, worktree: path, cols: 80, rows: 24, timberWorktreeSetup: bot.workflow === null ? {} : { workflow: bot.workflow } });
		if (bot.level === "stage") return endStep(repository, of, { item: staged(issue.title), slack: { kind: "staged" } });
		const started = await startAgentIn(repository, path, bot.agent);
		if (started.ok) return endStep(repository, of, { log: `Started the agent for ${take.key}.`, item: null, slack: { kind: "started" } });
		const reason = `No agent started for ${take.key}: ${started.message}`;
		return endStep(repository, of, { log: reason, item: staged(started.message), slack: { kind: "needs-person", reason } });
	}

	/** The listed bot worktree a session is in, with its repository, or null. */
	function botWorktreeOf(session: TerminalSession): { repository: string; link: BotWorktree } | null {
		const repository = deps.state().repositories.find(candidate => candidate.worktrees.some(worktree => worktree.id === session.worktree));
		const path = repository?.worktrees.find(worktree => worktree.id === session.worktree)?.path;
		if (repository === undefined || path === undefined) return null;
		const link = listedWorktrees(repository.path).find(each => each.worktree === path);
		return link === undefined ? null : { repository: repository.path, link };
	}

	function sessionChanged(session: TerminalSession | undefined): void {
		const found = session === undefined ? null : botWorktreeOf(session);
		if (found === null || !worktreeFinished(found.repository, found.link)) return;
		const { repository, link } = found;
		// A bot's agent that finished frees a slot for its Slack queue at once, not at the next check.
		runner?.slack(repository, link.bot);
		const bot = runnable(repository, link.bot);
		// Once its agent finished, a `pr` bot's pull request opens without waiting for the next check.
		if (bot?.level !== "pr" || finishSeen.has(link.worktree)) return;
		finishSeen.add(link.worktree);
		void lifecycle.advance(repository, bot, link.worktree);
	}

	function startRunner(): BotRunner {
		return startBotRunner({
			schedule: deps.schedule,
			now: Date.now,
			repositories: () => deps.state().repositories.filter(repository => repository.available).map(repository => repository.path),
			timberReady: () => timberReady(deps.state()),
			readBots: deps.readBots,
			checkBot: (repository, name, skip) => engine.checkBot(repository, name, skip),
			takeBot: (repository, name, key, options) => options === undefined ? engine.takeBot(repository, name, key) : engine.takeBot(repository, name, key, options),
			slackQueue: slackItems,
			skip: (repository, bot) => [...skipped(repository, bot)],
			running,
			log: note,
			items: addItems,
			taken,
			failed(repository, bot, issue, end) {
				deps.change(repository, view => withSkippedKey(view, bot, issue.key));
				void endStep(repository, { bot, key: issue.key }, end);
				// The engine kept the skip list, and the worktree a failed take left: read them again.
				void readRecords(repository);
			},
			advance: (repository, bot) => lifecycle.advance(repository, bot),
		});
	}

	return {
		start() {
			runner = startRunner();
		},
		stop() {
			runner?.stop();
			runner = null;
		},
		look: again => runner?.look(again),
		listed: (repository, list) => runner?.listed(repository, list),
		readRecords,
		note,
		sessionChanged,
		slackCall: call => slackItems.called(call),
		async startAgent(repository, item, worktree, agent) {
			const started = await startAgentIn(repository, worktree, agent, true);
			if (!started.ok) return started;
			// A start or pr bot's Slack thread hears it; a stage bot's item was let go once its worktree was ready.
			void endStep(repository, item, { log: `Started the agent for ${item.key}.`, item: null, slack: { kind: "started" } });
			void readRecords(repository);
			return started;
		},
		retry(repository, bot, key) {
			deps.change(repository, view => withoutSkippedKey(view, bot, key));
			// An issue a Slack call made matches no check, so its take is asked for again here, and its thread hears how it went.
			slackItems.retry(repository, bot, key);
			// The engine keeps the skip list, so a restart does not bring the key back.
			return engine.retryBotKey(repository, bot, key);
		},
		dismiss(repository, bot, key) {
			deps.change(repository, view => withoutBotItem(view, bot, key));
			slackItems.dismiss(repository, bot, key);
		},
	};
}
