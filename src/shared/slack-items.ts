import type { IssueCreateRequest } from "./issue-create";
import { type BotTracker, readByRepository } from "./bots";
import { isFields } from "./timber-record";

/**
 * Issue mode (issue 673), the pure part: what a Slack call to an `issue` bot
 * becomes, the words the bot replies in the thread, and the items kept so a
 * queue and each item's thread survive a restart. The window makes the issue
 * and takes it (src/mainview/store/slack-items.ts); the main process keeps the
 * items in the settings file (src/bun/slack-items.ts) and posts the replies.
 * Of the message only the issue's title, as Timber made it, is kept, with
 * the issue and where the thread is.
 */

/**
 * How far an item went, in order: made (`new`), told it is queued
 * (`queued`), being taken (`taking`), then `staged` or `started`, `pr`, and
 * `done`. `failed` is apart: the take failed, or the app stopped during it,
 * until Retry. A create that failed keeps no item.
 */
export type SlackItemState = "new" | "queued" | "taking" | "staged" | "started" | "pr" | "done" | "failed";

/** One issue a Slack call made, with the thread its replies go to. `note`: the last "Needs a person" reason posted, so the same one is said once. */
export interface SlackItem {
	bot: string;
	key: string;
	url: string;
	/** The issue's title as Timber made it, kept with the worktree when the item is taken. */
	title: string;
	channel: string;
	threadTs: string;
	state: SlackItemState;
	note: string | null;
	/** Someone other than the bot's owner asked: no agent starts by itself for it (issue 1254). */
	teammate: boolean;
}

/** The items saved on this machine, by the repository's primary checkout, oldest first. */
export type SlackItemsByRepository = Record<string, SlackItem[]>;

/** Items kept per repository, oldest dropped first: far more than any queue. */
export const SLACK_ITEM_LIMIT = 200;

const SLACK_ITEM_STATES: readonly SlackItemState[] = ["new", "queued", "taking", "staged", "started", "pr", "done", "failed"];
const filled = (value: unknown): value is string => typeof value === "string" && value !== "" && !value.includes("\0");

/** One item as read from the settings file, or null when it is not one. */
export function readSlackItem(value: unknown): SlackItem | null {
	if (!isFields(value)) return null;
	const { bot, key, url, title, channel, threadTs, state, note, teammate } = value;
	if (!filled(bot) || !filled(key) || !filled(url) || typeof title !== "string" || !filled(channel) || !filled(threadTs)) return null;
	if (!(SLACK_ITEM_STATES as readonly unknown[]).includes(state) || !(note === null || typeof note === "string")) return null;
	// An item saved before the field, whoever asked, is not known to be the owner's.
	return { bot, key, url, title, channel, threadTs, state: state as SlackItemState, note, teammate: teammate !== false };
}

/** The items from a settings file. An entry that cannot be read is dropped on its own; one bot and key kept twice keeps the later one. */
export function readSlackItems(value: unknown): SlackItemsByRepository {
	return readByRepository(value, readSlackItem, sameItem, SLACK_ITEM_LIMIT);
}

const sameItem = (one: Pick<SlackItem, "bot" | "key">, other: Pick<SlackItem, "bot" | "key">) => one.bot === other.bot && one.key === other.key;

/** A list with an item put in: one for the same bot and key is replaced where it stands, a new one goes last. */
function withItem(items: readonly SlackItem[], item: SlackItem): SlackItem[] {
	const at = items.findIndex(other => sameItem(other, item));
	return at === -1 ? [...items, item] : items.map((other, index) => index === at ? item : other);
}

/** The saved items with one put in for a repository. */
export function withSlackItem(saved: SlackItemsByRepository, repository: string, item: SlackItem): SlackItemsByRepository {
	return { ...saved, [repository]: withItem(saved[repository] ?? [], item).slice(-SLACK_ITEM_LIMIT) };
}

/** The saved items without one bot's issue. A repository left with none has no entry. */
export function withoutSlackItem(saved: SlackItemsByRepository, repository: string, bot: string, key: string): SlackItemsByRepository {
	const left = (saved[repository] ?? []).filter(item => !sameItem(item, { bot, key }));
	const { [repository]: _gone, ...rest } = saved;
	return left.length > 0 ? { ...rest, [repository]: left } : rest;
}

/** The issue a call makes: its first line that is not blank as the title, which Timber cleans and cuts, and the message and its link as the body. Null for a message with nothing in it. */
export function slackIssueRequest(text: string, permalink: string | null, tracker: BotTracker | null): IssueCreateRequest | null {
	const title = text.split(/\r?\n/u).map(line => line.trim()).find(line => line !== "");
	if (title === undefined) return null;
	return { tracker, title, body: permalink === null ? text.trim() : `${text.trim()}\n\nFrom Slack: ${permalink}` };
}

/** What the bot replies in the thread, word for word. */
export const slackReplies = {
	blank: (bot: string) => `Say what you need after @${bot}.`,
	made: (key: string, url: string) => `Made ${key}: ${url}`,
	queued: (ahead: number) => `Queued behind ${ahead}.`,
	staged: (key: string) => `Worktree ready for ${key}; it waits for someone to start the agent.`,
	started: (key: string) => `Agent started on ${key}.`,
	pullRequest: (url: string) => `Pull request: ${url}`,
	done: (key: string) => `Done: ${key} merged and checked.`,
	needsPerson: (reason: string) => `Needs a person: ${reason}`,
	failed: (reason: string) => `Failed: ${reason}`,
};

/** What one reply in a thread came to. */
export type SlackReplyResult =
	| { outcome: "posted"; ts: string }
	/** The thread reached its bot limit: the stop message was posted now, or before. */
	| { outcome: "stopped" }
	| { outcome: "failed"; message: string };

/** A step an item takes once it was taken, as the runner, the store, and the lifecycle see it. */
export type SlackItemStep =
	| { kind: "staged" }
	| { kind: "started" }
	| { kind: "pr"; url: string }
	| { kind: "done" }
	| { kind: "needs-person"; reason: string }
	| { kind: "failed"; reason: string };

const RANK: Record<SlackItemState, number> = { new: 0, queued: 1, taking: 2, staged: 3, started: 4, pr: 5, done: 6, failed: -1 };

/** The last step of a level: an item that reached it has nothing more to say, and is let go. */
const LAST: Record<"stage" | "start" | "pr", SlackItemState> = { stage: "staged", start: "started", pr: "done" };

/**
 * What one step does to an item: the line to post, if any, and the item
 * after it, or null when it is let go. A step further along posts once; one
 * not further along posts nothing. "Needs a person" posts when its reason is
 * new, and keeps how far the item went, except that one being taken was
 * taken, so it waits as staged and is not taken again. `level`: the bot's, or null when not
 * known, which lets nothing go.
 */
export function slackStepped(item: SlackItem, step: SlackItemStep, level: string | null): { line: string | null; item: SlackItem | null } {
	if (step.kind === "needs-person") {
		const taken: SlackItem = item.state === "taking" ? { ...item, state: "staged" } : item;
		if (item.note === step.reason) return { line: null, item: taken };
		return { line: slackReplies.needsPerson(step.reason), item: { ...taken, note: step.reason } };
	}
	if (step.kind === "failed") {
		if (item.state === "failed") return { line: null, item };
		return { line: slackReplies.failed(step.reason), item: { ...item, state: "failed", note: null } };
	}
	return furtherStep(item, step, level);
}

/** The line of a step further along, said once. */
const STEP_LINES: { [Kind in "staged" | "started" | "pr" | "done"]: (item: SlackItem, step: Extract<SlackItemStep, { kind: Kind }>) => string } = {
	staged: item => slackReplies.staged(item.key),
	started: item => slackReplies.started(item.key),
	pr: (_item, step) => slackReplies.pullRequest(step.url),
	done: item => slackReplies.done(item.key),
};

function furtherStep(item: SlackItem, step: Extract<SlackItemStep, { kind: "staged" | "started" | "pr" | "done" }>, level: string | null): { line: string | null; item: SlackItem | null } {
	const state: SlackItemState = step.kind;
	if (item.state !== "failed" && RANK[state] <= RANK[item.state]) return { line: null, item };
	const line = (STEP_LINES[step.kind] as (item: SlackItem, step: SlackItemStep) => string)(item, step);
	const last = (LAST as Record<string, SlackItemState | undefined>)[level ?? ""] === state;
	return { line, item: last ? null : { ...item, state } };
}
