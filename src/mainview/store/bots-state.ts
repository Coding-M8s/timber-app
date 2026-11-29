import type { BotList } from "../../shared/bots";

/**
 * What the window keeps about the bots of one repository: the list as last
 * read, and each bot's log, skip list, and the items that need the person
 * (see docs/architecture.md, "Bots"). Pure, so the store's changes to it can
 * be tested without a window.
 *
 * The log, the skip list, and the items are kept in the window only for now:
 * the bot runner (#375) fills them and decides what outlives a restart.
 */

/** Why a bot item needs the person. */
export const BOT_ITEM_KINDS = ["staged", "notify", "no-commits", "mismatch", "pr-closed", "take-failed"] as const;
export type BotItemKind = typeof BOT_ITEM_KINDS[number];

/**
 * One thing a bot did that needs the person and has no session to show it:
 * a staged worktree waiting for its agent, a notify match, a pull request
 * with no commits, a merge that does not hold what it should, a pull request
 * closed without merging, or a take that failed. `key` is the issue's key,
 * `url` its link, and `worktree` the worktree's registered path, when there
 * is one. `detail` is said under the item, such as the issue's title or the
 * paths that differ.
 */
export interface BotItem {
	bot: string;
	key: string;
	kind: BotItemKind;
	detail: string;
	worktree: string | null;
	url: string;
}

/** One line of a bot's log: when, in milliseconds since the epoch, and what happened, in words that hold no field value or issue body. */
export interface BotLogEntry {
	at: number;
	text: string;
}

export interface BotsView {
	/** Null until the first read answered. */
	list: BotList | null;
	/** Each bot's log by its name, oldest first, at most `BOT_LOG_LIMIT` entries. */
	log: Readonly<Record<string, readonly BotLogEntry[]>>;
	/** Each bot's skip list by its name: the issue keys its checks leave out until the person presses Retry. */
	skip: Readonly<Record<string, readonly string[]>>;
	/** The items that need the person, oldest first. */
	needsYou: readonly BotItem[];
}

/** A bot's log keeps its latest 50 entries. */
export const BOT_LOG_LIMIT = 50;

export const emptyBotsView = (): BotsView => ({ list: null, log: {}, skip: {}, needsYou: [] });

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
