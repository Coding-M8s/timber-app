import {
	type BotCheck, type BotIssue, type BotItem, type BotList, type BotSettings, type BotTake, type TakeBotOptions, botCheckArguments, botCommand, botTakeArguments,
} from "../../shared/bots";
import type { SlackItemState } from "../../shared/slack-items";
import type { BotStepEnd } from "./bots-state";

/**
 * The bot runner: checks each bot that is on and approved on this machine,
 * other than an answer bot, every `every`, and takes issues up to its cap (see docs/architecture.md,
 * "Bots", "The runner"). It decides when to run Timber and what to do with
 * each answer; ./bot-work.ts, which it is part of, does the rest (the log, the
 * skip list, the items, the setup and agent sessions). Every wait goes through
 * `schedule`, so tests move the clock by hand.
 *
 * An issue-mode bot also takes the issues Slack calls made (issue 673), from
 * its Slack queue, before each check and whenever a call or a freed slot asks
 * (`slack`), with `--slack`, within the same cap and never at the same time
 * as its check.
 *
 * Timber decides which issues match and takes them; nothing here repeats a
 * rule of Timber's. The runner runs only while the app is open, also while
 * the window is hidden, and never selects a worktree or takes the keyboard.
 */

/** Run `task` after `milliseconds`. Returns a function that calls it off. */
type RunnerSchedule = (task: () => void, milliseconds: number) => () => void;

/** How often the runner looks for repositories it has not read yet, and reads again a list that failed. */
const BOT_SWEEP_MS = 60_000;

/** The longest a failing bot waits before its next check. */
export const BOT_BACKOFF_LIMIT_MS = 60 * 60_000;

/** How the log line before each check starts, so one line is kept for checks that found nothing. */
export const BOT_CHECKING = "Checking: ";

/** How long a bot waits after `failures` checks in a row failed: its interval, doubled for each failure after the first, at most an hour. */
export function nextCheckDelay(everyMs: number, failures: number): number {
	if (failures <= 1) return everyMs;
	return Math.min(BOT_BACKOFF_LIMIT_MS, Math.max(everyMs, everyMs * 2 ** Math.min(failures - 1, 20)));
}

/** How many issues a bot may take now: its cap less the worktrees it has running, never below none. */
export function freeSlots(cap: number, running: number): number {
	return Math.max(0, cap - running);
}

/**
 * The matches of a notify bot that are new since its last check, and the
 * keys to remember. An issue alerts once, and again only after it left the
 * matches. A truncated check keeps the keys it remembered, since an issue
 * past the 100 Timber read has not left.
 */
export function newMatches(remembered: ReadonlySet<string>, check: Pick<Extract<BotCheck, { outcome: "found" | "none" }>, "matches" | "truncated">): { fresh: BotIssue[]; remember: Set<string> } {
	const fresh = check.matches.filter(issue => !remembered.has(issue.key));
	const keys = check.matches.map(issue => issue.key);
	return { fresh, remember: new Set(check.truncated ? [...remembered, ...keys] : keys) };
}

/** An issue a Slack call made, waiting to be taken: made (`new`), told it is queued, or left `taking` by a take that was asked again. */
export interface SlackWaiting extends BotIssue {
	state: Extract<SlackItemState, "new" | "queued" | "taking">;
}

/** A bot's Slack queue (./slack-items.ts). */
export interface SlackQueue {
	/** The bot's issues waiting to be taken, oldest first. */
	waiting(repository: string, bot: string): Promise<SlackWaiting[]>;
	/** A take is about to run: kept, so a restart meanwhile does not take it again blindly. */
	taking(repository: string, bot: string, issue: SlackWaiting): Promise<void>;
	/** No slot is free: say once that it is queued behind `ahead`. */
	queued(repository: string, bot: string, issue: SlackWaiting, ahead: number): Promise<void>;
	/** A take that neither took nor failed: claimed meanwhile, or refused until the bot is approved again. */
	untaken(repository: string, bot: string, issue: SlackWaiting, take: Exclude<BotTake, { outcome: "taken" | "failed" }>): Promise<void>;
}

export interface BotRunnerDependencies {
	schedule: RunnerSchedule;
	now: () => number;
	/** The primary checkouts of the repositories listed now. */
	repositories(): readonly string[];
	timberReady(): boolean;
	/** Read a repository's bots, through the store, so the Bots view shows the same list. Each answer is handed to `listed`. */
	readBots(repository: string): Promise<BotList>;
	checkBot(repository: string, name: string, skip: string[]): Promise<BotCheck>;
	takeBot(repository: string, name: string, key: string, options?: TakeBotOptions): Promise<BotTake>;
	slackQueue: SlackQueue;
	/** The bot's skip list now. */
	skip(repository: string, bot: string): string[];
	/** How many of the bot's worktrees still count against its cap. */
	running(repository: string, bot: string): number;
	log(repository: string, bot: string, text: string): void;
	/** Items that need the person, from one check: kept, and told about on the desktop. */
	items(repository: string, items: BotItem[]): void;
	/** A take worked: set the worktree up and start its agent, or stage it, as the bot's level says. */
	taken(repository: string, bot: BotSettings, take: Extract<BotTake, { outcome: "taken" }>, issue: BotIssue): Promise<void>;
	/** A take failed: the key goes on the skip list, and the step ends with a line, an item, and a Slack reply that say why. */
	failed(repository: string, bot: string, issue: BotIssue, end: BotStepEnd): void;
	/** Before each check: take the bot's finished worktrees further, such as opening a `pr` bot's pull request or marking its merged work done. Never throws. */
	advance(repository: string, bot: BotSettings): Promise<void>;
}

export interface BotRunner {
	/** A list of a repository's bots was read: start the bots that may run, and stop the others. */
	listed(repository: string, list: BotList): void;
	/** Read a repository's bots again, such as after one was turned on or off. */
	sync(repository: string): void;
	/**
	 * The repositories or Timber changed: read the bots of each repository not
	 * read yet, soon, once. With `again`, such as for another Timber, every
	 * repository is read again, also one whose Timber had no bots for apps.
	 */
	look(again?: boolean): void;
	/** Take a bot's waiting Slack issues now, as far as its cap allows: after a call, or once a slot may have freed. Waits for a check on its way. */
	slack(repository: string, bot: string): void;
	/** Stop every timer. A check or take on its way ends, and nothing follows it. */
	stop(): void;
}

interface Running {
	repository: string;
	name: string;
	settings: BotSettings;
	digest: string;
	workflowDigest: string;
	cancel: (() => void) | null;
	busy: boolean;
	failures: number;
	/** A notify bot's matches, so each alerts once. */
	matched: Set<string>;
	/** Whether the log already says the bot waits for Timber. */
	waiting: boolean;
	/** The check on its way, with its takes, or the Slack queue being taken, or null. */
	running: Promise<void> | null;
	/** The Slack queue was asked for while busy: taken once more before the bot rests. */
	slackAgain: boolean;
}

const entryKey = (repository: string, name: string) => `${repository}\0${name}`;

export function startBotRunner(deps: BotRunnerDependencies): BotRunner {
	const bots = new Map<string, Running>();
	/** Repositories whose list was read, listed or without bots for apps. One that failed is read again at the next sweep. */
	const known = new Set<string>();
	let stopped = false;
	let sweepCancel: (() => void) | null = null;
	let lookCancel: (() => void) | null = null;
	/** The run of a bot dropped while it ran, by bot, so the bot turned on again waits for it: never two at once. */
	const draining = new Map<string, Promise<void>>();

	const live = (entry: Running) => !stopped && bots.get(entryKey(entry.repository, entry.name)) === entry;
	const later = (entry: Running, milliseconds: number) => {
		entry.cancel?.();
		entry.cancel = deps.schedule(() => void tick(entry), Math.max(0, milliseconds));
	};
	const drop = (entry: Running) => {
		entry.cancel?.();
		entry.cancel = null;
		const key = entryKey(entry.repository, entry.name);
		bots.delete(key);
		if (entry.running !== null) {
			const running = entry.running;
			draining.set(key, running);
			void running.finally(() => {
				if (draining.get(key) === running) draining.delete(key);
			});
		}
	};

	function sweep(): void {
		sweepCancel = null;
		if (stopped) return;
		scan();
		sweepCancel = deps.schedule(sweep, BOT_SWEEP_MS);
	}

	/** Drop what belongs to repositories no longer listed, and read the bots of each one not read yet. */
	function scan(): void {
		const repositories = new Set(deps.repositories());
		for (const entry of [...bots.values()]) if (!repositories.has(entry.repository)) drop(entry);
		for (const repository of [...known]) if (!repositories.has(repository)) known.delete(repository);
		for (const repository of repositories) {
			if (!known.has(repository) && deps.timberReady()) {
				// Counted as read while the read is on its way, so a second look does not read it twice. A failure forgets it again.
				known.add(repository);
				void read(repository);
			}
		}
	}

	async function read(repository: string): Promise<void> {
		try {
			await deps.readBots(repository);
		} catch {
			// The store says why in the Bots view; the next sweep reads it again.
			known.delete(repository);
		}
	}

	function listed(repository: string, list: BotList): void {
		if (stopped) return;
		if (list.state === "failed") {
			known.delete(repository);
			return;
		}
		known.add(repository);
		// An answer bot (no level) watches no tracker: Timber refuses to check or take for it, so it never runs here.
		const runnable = new Map(list.state === "listed"
			? list.bots.flatMap(bot => bot.settings !== null && bot.settings.level !== null && bot.on && bot.approval === "approved" ? [[bot.name, bot] as const] : [])
			: []);
		for (const entry of [...bots.values()]) {
			if (entry.repository === repository && !runnable.has(entry.name)) drop(entry);
		}
		for (const [name, bot] of runnable) {
			const settings = bot.settings!;
			const entry = bots.get(entryKey(repository, name));
			if (entry !== undefined) {
				Object.assign(entry, { settings, digest: bot.digest, workflowDigest: bot.workflowDigest });
				continue;
			}
			const fresh: Running = { repository, name, settings, digest: bot.digest, workflowDigest: bot.workflowDigest, cancel: null, busy: false, failures: 0, matched: new Set(), waiting: false, running: null, slackAgain: false };
			bots.set(entryKey(repository, name), fresh);
			// A bot that may run checks at once, then every `every`; one turned off and on during a run waits for that run to end.
			const before = draining.get(entryKey(repository, name));
			if (before === undefined) later(fresh, 0);
			else void before.finally(() => {
				if (live(fresh) && fresh.cancel === null && !fresh.busy) later(fresh, 0);
			});
		}
	}

	async function tick(entry: Running): Promise<void> {
		entry.cancel = null;
		if (!live(entry)) return;
		// The Slack queue is being taken: the check runs once it ended.
		if (entry.busy) {
			void entry.running?.finally(() => {
				if (live(entry) && entry.cancel === null && !entry.busy) later(entry, 0);
			});
			return;
		}
		const { repository, name } = entry;
		if (!deps.timberReady()) {
			if (!entry.waiting) deps.log(repository, name, "Waiting for Timber to be ready before the next check.");
			entry.waiting = true;
			later(entry, entry.settings.everyMs);
			return;
		}
		entry.waiting = false;
		const started = deps.now();
		await busyWith(entry, async () => {
			try {
				await run(entry);
			} catch (error) {
				entry.failures += 1;
				deps.log(repository, name, `The check stopped: ${error instanceof Error ? error.message : String(error)}`);
			}
		});
		// Never two at once: the next check is set only once this one ended.
		if (!live(entry) || entry.cancel !== null) return;
		later(entry, entry.failures > 0 ? nextCheckDelay(entry.settings.everyMs, entry.failures) : started + entry.settings.everyMs - deps.now());
	}

	/** Run `work` as the bot's one thing at a time, then the Slack queue again if it was asked for meanwhile. */
	async function busyWith(entry: Running, work: () => Promise<void>): Promise<void> {
		entry.busy = true;
		const running = (async () => {
			await work();
			while (entry.slackAgain && live(entry)) {
				entry.slackAgain = false;
				if (!await takeSlackQueue(entry)) break;
			}
		})();
		entry.running = running;
		await running;
		entry.running = null;
		entry.busy = false;
	}

	/** Take the queue, saying why it stopped in the log; never throws. False when the bot must wait: it needs approval again. */
	async function takeSlackQueue(entry: Running): Promise<boolean> {
		try {
			return await drainSlack(entry);
		} catch (error) {
			deps.log(entry.repository, entry.name, `The Slack queue stopped: ${error instanceof Error ? error.message : String(error)}`);
			return true;
		}
	}

	/**
	 * Take the bot's waiting Slack issues, oldest first, while a slot is free
	 * (the cap less its running worktrees, counted again before each take);
	 * each one left is told once that it is queued, behind the running
	 * worktrees and the issues before it. A take the file or approval no
	 * longer allows stops the rest.
	 */
	async function drainSlack(entry: Running): Promise<boolean> {
		const { repository, name } = entry;
		const waiting = await deps.slackQueue.waiting(repository, name);
		let ahead = 0;
		for (const issue of waiting) {
			if (!live(entry)) return true;
			const running = deps.running(repository, name);
			if (freeSlots(entry.settings.cap, running) === 0) {
				if (issue.state === "new") {
					deps.log(repository, name, `Queued ${issue.key}: all ${entry.settings.cap} worktrees of the cap are running.`);
					await deps.slackQueue.queued(repository, name, issue, running + ahead);
				}
				ahead += 1;
				continue;
			}
			await deps.slackQueue.taking(repository, name, issue);
			deps.log(repository, name, `Taking ${issue.key}: ${botCommand(botTakeArguments(name, issue.key, entry, true))}`);
			const take = await deps.takeBot(repository, name, issue.key, { slack: true, issue: { title: issue.title, url: issue.url } });
			if (stopped) return true;
			const goOn = await tookOne(entry, issue, take);
			if (take.outcome !== "taken" && take.outcome !== "failed") await deps.slackQueue.untaken(repository, name, issue, take);
			if (!goOn) return false;
		}
		return true;
	}

	async function run(entry: Running): Promise<void> {
		const { repository, name } = entry;
		// Work already taken goes on first, at each check, so a step that failed is tried again at the bot's pace.
		await deps.advance(repository, entry.settings);
		if (!live(entry)) return;
		// Issues Slack calls made come before what the check finds: they were asked for by name.
		if (!await takeSlackQueue(entry) || !live(entry)) return;
		const skip = deps.skip(repository, name);
		deps.log(repository, name, `${BOT_CHECKING}${botCommand(botCheckArguments(name, skip))}`);
		const check = await deps.checkBot(repository, name, skip);
		if (!live(entry)) return;
		if (check.outcome === "failed") {
			entry.failures += 1;
			deps.log(repository, name, `The check failed: ${check.message}`);
			// A Timber without bots for apps answers so for the list too, which stops every bot of the repository.
			if (check.reason === "unsupported" || check.reason === "not-listed") void read(repository);
			return;
		}
		entry.failures = 0;
		if (!stillApproved(entry, check)) return;
		if (entry.settings.level === "notify") notifyMatches(entry, check);
		else await takeCandidates(entry, check.candidates);
	}

	/** Whether a check found the bot on and approved with the pair it was listed with; otherwise it stops, or the list is read again. */
	function stillApproved(entry: Running, check: Extract<BotCheck, { outcome: "found" | "none" }>): boolean {
		const { repository, name } = entry;
		if (!check.on || check.approval !== "approved") {
			deps.log(repository, name, check.on ? "Paused: the file or its workflow settings changed since they were approved. Approve it again to go on." : "Stopped: the bot is off on this machine.");
			drop(entry);
			void read(repository);
			return false;
		}
		if (check.digest !== entry.digest || check.workflowDigest !== entry.workflowDigest) {
			// Approved again since the list was read: read it again for the settings that go with the new pair.
			void read(repository);
			return false;
		}
		return true;
	}

	/** A notify bot's check: an item for each match that is new since the last one. */
	function notifyMatches(entry: Running, check: Extract<BotCheck, { outcome: "found" | "none" }>): void {
		const { repository, name } = entry;
		const { fresh, remember } = newMatches(entry.matched, check);
		entry.matched = remember;
		if (fresh.length === 0) return;
		deps.log(repository, name, `Matched ${fresh.map(issue => issue.key).join(", ")}.`);
		deps.items(repository, fresh.map(issue => ({ bot: name, key: issue.key, kind: "notify", detail: issue.title, worktree: null, url: issue.url })));
	}

	/** Take the candidates, newest first, up to the free slots. A take the file or approval no longer allows stops the rest. */
	async function takeCandidates(entry: Running, candidates: readonly BotIssue[]): Promise<void> {
		const { repository, name } = entry;
		if (candidates.length === 0) return;
		const slots = freeSlots(entry.settings.cap, deps.running(repository, name));
		if (slots === 0) {
			deps.log(repository, name, `Found ${candidates.length}, but all ${entry.settings.cap} worktrees of the cap are running.`);
			return;
		}
		for (const issue of candidates.slice(0, slots)) {
			if (!live(entry)) return;
			deps.log(repository, name, `Taking ${issue.key}: ${botCommand(botTakeArguments(name, issue.key, entry))}`);
			const take = await deps.takeBot(repository, name, issue.key);
			// What Timber did is kept even for a bot turned off meanwhile: a worktree it made gets its setup and agent, a failure its item.
			if (stopped || !await tookOne(entry, issue, take) || !live(entry)) return;
		}
	}

	/** What one take came to. False when the rest must wait: the bot needs approval again. */
	async function tookOne(entry: Running, issue: BotIssue, take: BotTake): Promise<boolean> {
		const { repository, name } = entry;
		switch (take.outcome) {
			case "taken":
				deps.log(repository, name, `Took ${take.key} into ${take.worktree.branch}.`);
				// A failed claimed event does not undo the take, but the column, fields, or comment may be missing.
				if (take.update?.outcome === "failed") deps.log(repository, name, `The claimed event of ${take.key} did not finish: ${take.update.message}`);
				await deps.taken(repository, entry.settings, take, issue);
				return true;
			case "already-claimed":
				deps.log(repository, name, `${take.key} was claimed meanwhile. Nothing was written.`);
				return true;
			case "failed":
				deps.failed(repository, name, issue, {
					log: `Could not take ${issue.key}: ${take.message}`,
					item: { bot: name, key: issue.key, kind: "take-failed", detail: take.message, worktree: take.worktree?.path ?? null, url: issue.url },
					slack: { kind: "failed", reason: take.message },
				});
				return true;
			default:
				deps.log(repository, name, take.message);
				void read(repository);
				return false;
		}
	}

	sweepCancel = deps.schedule(sweep, 0);
	return {
		listed,
		sync: repository => void read(repository),
		slack(repository, bot) {
			const entry = bots.get(entryKey(repository, bot));
			if (entry === undefined || !live(entry) || !deps.timberReady()) return;
			// A run of the bot turned off and on is still ending: its first check, once that run ended, takes the queue.
			if (entry.busy || draining.has(entryKey(repository, bot))) {
				entry.slackAgain = true;
				return;
			}
			void busyWith(entry, async () => void await takeSlackQueue(entry)).then(() => {
				// A check that came due meanwhile, or none set yet, runs now.
				if (live(entry) && entry.cancel === null && !entry.busy) later(entry, 0);
			});
		},
		look(again = false) {
			if (stopped) return;
			if (again) known.clear();
			if (lookCancel !== null) return;
			lookCancel = deps.schedule(() => {
				lookCancel = null;
				if (!stopped) scan();
			}, 0);
		},
		stop() {
			stopped = true;
			sweepCancel?.();
			lookCancel?.();
			for (const entry of [...bots.values()]) drop(entry);
		},
	};
}
