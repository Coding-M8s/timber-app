import type { BotItem, BotList, BotRecords, BotWorktree, ListedBot } from "../../shared/bots";
import type { SlackState } from "../../shared/slack";
import type { SlackItemStep } from "../../shared/slack-items";
import type { WatchJobs } from "../../shared/watch";

/**
 * What the window keeps about the bots of one repository: the list as last
 * read, and each bot's log, skip list, and the items that need the person
 * (see docs/architecture.md, "Bots"). Pure, so the store's changes to it can
 * be tested without a window.
 *
 * The bots that run by themselves (./bot-work.ts) fill the log, the skip
 * list, and the items. The skip list and the worktrees bots took are kept by
 * the engine (`botRecords`), so they outlive a restart; the log and the items
 * are window state, and a restart brings back a staged item for each worktree
 * whose agent never started.
 */

export type { BotItem, BotItemKind } from "../../shared/bots";

/** One line of a bot's log: when, in milliseconds since the epoch, and what happened, in words that hold no field value or issue body. */
export interface BotLogEntry {
	at: number;
	text: string;
}

/** What one step of a take came to, for the three places that hear of it (see ./bot-work.ts). */
export interface BotStepEnd {
	/** The bot's log line. */
	log?: string;
	/** The item to raise; null puts the issue's item away, and absent leaves it. */
	item?: BotItem | null;
	/** What the Slack thread hears, when Slack made the issue. */
	slack?: SlackItemStep;
}

export interface BotsView {
	/** Null until the first read answered. */
	list: BotList | null;
	/** Each bot's log by its name, oldest first, at most `BOT_LOG_LIMIT` entries. */
	log: Readonly<Record<string, readonly BotLogEntry[]>>;
	/** Each bot's skip list by its name: the issue keys its checks leave out until the person presses Retry. */
	skip: Readonly<Record<string, readonly string[]>>;
	/** The worktrees bots took on this machine, as last read, including ones removed since. */
	worktrees: readonly BotWorktree[];
	/** The items that need the person, oldest first. */
	needsYou: readonly BotItem[];
	/** Each Slack bot's state on this machine by its name, as last read (issue 672). */
	slack: Readonly<Record<string, SlackState>>;
	/** How each watch bot's jobs stand, by bot and job, as last read (issue 1553). */
	jobs: WatchJobs;
}

/** A bot's log keeps its latest 50 entries. */
export const BOT_LOG_LIMIT = 50;

export const emptyBotsView = (): BotsView => ({ list: null, log: {}, skip: {}, worktrees: [], needsYou: [], slack: {}, jobs: {} });

/** A bot of a list by its name, or null. */
export const listedBot = (list: BotList | null | undefined, name: string): ListedBot | null => list?.state === "listed" ? list.bots.find(bot => bot.name === name) ?? null : null;

/**
 * The view with Slack states read again for the bots named in `read`, each
 * replacing its old one; a bot no longer in `bots` loses its state. A bot
 * whose read failed keeps its old state, so the row does not flicker.
 */
export function withSlackStates(view: BotsView | undefined, bots: readonly string[], read: Readonly<Record<string, SlackState>>): BotsView {
	const now = view ?? emptyBotsView();
	return { ...now, slack: Object.fromEntries(bots.flatMap(bot => {
		const state = read[bot] ?? now.slack[bot];
		return state === undefined ? [] : [[bot, state] as const];
	})) };
}

/** The view with the engine's records read again: the worktrees bots took, and the skip lists, which replace the window's. */
export function withBotRecords(view: BotsView | undefined, records: BotRecords): BotsView {
	return { ...(view ?? emptyBotsView()), worktrees: records.worktrees, skip: records.skip };
}

/** The view with a list read again. The log, the skip list, and the items stay. */
export function withBotList(view: BotsView | undefined, list: BotList | null): BotsView {
	return { ...(view ?? emptyBotsView()), list };
}

/** The view with one more log entry for a bot, dropping its oldest past the limit. */
export function withBotLog(view: BotsView | undefined, bot: string, entry: BotLogEntry): BotsView {
	const now = view ?? emptyBotsView();
	return { ...now, log: { ...now.log, [bot]: [...(now.log[bot] ?? []), entry].slice(-BOT_LOG_LIMIT) } };
}

/** The view with an issue key on a bot's skip list, once. */
export function withSkippedKey(view: BotsView | undefined, bot: string, key: string): BotsView {
	const now = view ?? emptyBotsView();
	const keys = now.skip[bot] ?? [];
	return keys.includes(key) ? now : { ...now, skip: { ...now.skip, [bot]: [...keys, key] } };
}

/** The view with an issue key off a bot's skip list, as Retry does. A bot left with none has no entry. */
export function withoutSkippedKey(view: BotsView | undefined, bot: string, key: string): BotsView {
	const now = view ?? emptyBotsView();
	const keys = (now.skip[bot] ?? []).filter(candidate => candidate !== key);
	const { [bot]: _gone, ...others } = now.skip;
	return { ...now, skip: keys.length === 0 ? others : { ...others, [bot]: keys } };
}

const sameItem = (one: Pick<BotItem, "bot" | "key">, other: Pick<BotItem, "bot" | "key">) => one.bot === other.bot && one.key === other.key;

/** The view with an item that needs the person. A bot has at most one item per issue: a new one takes the old one's place, at the end. */
export function withBotItem(view: BotsView | undefined, item: BotItem): BotsView {
	const now = view ?? emptyBotsView();
	return { ...now, needsYou: [...now.needsYou.filter(other => !sameItem(other, item)), item] };
}

/** The view without a bot's item for an issue. */
export function withoutBotItem(view: BotsView | undefined, bot: string, key: string): BotsView {
	const now = view ?? emptyBotsView();
	return { ...now, needsYou: now.needsYou.filter(other => !sameItem(other, { bot, key })) };
}
