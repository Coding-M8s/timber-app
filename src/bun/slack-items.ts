import type { BotSettingResult } from "../shared/bots";
import type { SlackCall } from "../shared/slack-events";
import { type SlackItem, readSlackItem, withSlackItem, withoutSlackItem } from "../shared/slack-items";
import type { Settings } from "../shared/settings";
import { isFields } from "../shared/timber-record";
import type { SettingsHolder } from "./settings";

/**
 * The issue-mode items part of the settings file (issue 673): each issue a
 * Slack call made, with the thread its replies go to, so a queue and its
 * threads survive a restart. The window decides what each item is; this
 * keeps them, one change at a time in the settings file's turn, and says
 * which threads the window may reply in: one a call was handed on for since
 * the app started, or one an item kept here holds. So the window cannot have
 * a bot post anywhere else.
 */
export interface SavedSlackItems {
	/** A call was handed to the window: its thread may be written to. */
	relayed(call: Pick<SlackCall, "repository" | "bot" | "channel" | "threadTs">): void;
	/** One repository's items, oldest first. */
	load(repository: string): Promise<SlackItem[]>;
	/** Keep an item, replacing the one for the same bot and issue. Refused for a thread no call was handed on for and no item holds. */
	put(repository: string, item: unknown): Promise<BotSettingResult>;
	/** Let one bot's issue go. */
	remove(repository: string, bot: string, key: string): Promise<BotSettingResult>;
	/** Whether someone other than the owner asked for a bot's issue (issue 1254), by what was put since the app started, saved or not, and by the items kept. */
	teammate(repository: string, bot: string, key: string): Promise<boolean>;
	/** Whether a bot may post `text` in a thread: text that is not blank, in a thread a call was handed on for or an item holds. */
	knows(repository: string, bot: string, thread: unknown, text?: unknown): Promise<boolean>;
}

/** Threads remembered as relayed, newest kept. */
const RELAYED_KEPT = 1000;

const filled = (value: unknown): value is string => typeof value === "string" && value !== "";
const threadKey = (repository: string, bot: string, channel: string, threadTs: string) => [repository, bot, channel, threadTs].join("\0");

export function createSavedSlackItems(settings: SettingsHolder): SavedSlackItems {
	const relayed = new Set<string>();
	/** Teammates' issues put since the app started: held though the save failed, so the bot still does not start for them. */
	const teammates = new Set<string>();
	const change = (next: (current: Settings) => Partial<Settings>) => settings.inTurn(async () => {
		const current = await settings.current();
		await settings.save({ ...current, ...next(current) });
	});
	const saved = async (repository: string) => (await settings.current()).slackItems?.[repository] ?? [];
	const holds = (items: readonly SlackItem[], bot: string, channel: string, threadTs: string) => items.some(item => item.bot === bot && item.channel === channel && item.threadTs === threadTs);
	const known = async (repository: string, bot: string, channel: string, threadTs: string) => relayed.has(threadKey(repository, bot, channel, threadTs)) || holds(await saved(repository), bot, channel, threadTs);
	const failed = (error: unknown): BotSettingResult => ({ ok: false, message: `The Slack item could not be saved: ${error instanceof Error ? error.message : String(error)}` });

	return {
		relayed(call) {
			relayed.add(threadKey(call.repository, call.bot, call.channel, call.threadTs));
			if (relayed.size > RELAYED_KEPT) relayed.delete(relayed.values().next().value as string);
		},
		async load(repository) {
			return structuredClone(await saved(repository));
		},
		async put(repository, value) {
			const item = readSlackItem(value);
			if (repository === "" || item === null) return { ok: false, message: "The Slack item is not complete. Nothing was saved." };
			if (!await known(repository, item.bot, item.channel, item.threadTs)) return { ok: false, message: `${item.bot} was not called in that Slack thread. Nothing was saved.` };
			if (item.teammate) teammates.add([repository, item.bot, item.key].join("\0"));
			try {
				await change(current => ({ slackItems: withSlackItem(current.slackItems ?? {}, repository, item) }));
				return { ok: true };
			} catch (error) {
				return failed(error);
			}
		},
		async remove(repository, bot, key) {
			try {
				await change(current => ({ slackItems: withoutSlackItem(current.slackItems ?? {}, repository, bot, key) }));
				return { ok: true };
			} catch (error) {
				return failed(error);
			}
		},
		async teammate(repository, bot, key) {
			return teammates.has([repository, bot, key].join("\0")) || (await saved(repository)).some(item => item.bot === bot && item.key === key && item.teammate);
		},
		async knows(repository, bot, thread, text = "-") {
			if (typeof text !== "string" || text.trim() === "" || !isFields(thread) || !filled(thread.channel) || !filled(thread.threadTs)) return false;
			return known(repository, bot, thread.channel, thread.threadTs);
		},
	};
}
