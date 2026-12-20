import type { BotList, BotSettingResult } from "../shared/bots";
import type { WhyNot } from "./repository-list";
import { type BotOverview, UNREAD_BOTS, botsNotListed, readBotOverview, withoutSecrets } from "../shared/bot-overview";

/** A phone that reads a repository's bots has the window read them again, at most this often. */
export const BOTS_READ_AGAIN_MS = 10_000;

export interface BotOverviewsOptions {
	/** Whether `path` is the primary checkout of a repository in the app's list. */
	includes(path: string): Promise<boolean>;
	/** Tell every paired phone that a repository's bots changed. */
	tellPhones(repository: string): void;
	/** Have the window read a repository's bots again. */
	tellWindow(repository: string): void;
	now?: () => number;
}

/**
 * The bots of each repository as the window last shared them, for the phones
 * (issue 917; see src/shared/bot-overview.ts). In memory only. A read is
 * answered from here at once, and has the window read again, since a list the
 * window read a while ago may be older than the files: what it finds comes
 * back as a change.
 */
export type BotOverviews = ReturnType<typeof createBotOverviews>;

export function createBotOverviews({ includes, tellPhones, tellWindow, now = Date.now }: BotOverviewsOptions) {
	const overviews = new Map<string, BotOverview>();
	const asked = new Map<string, number>();
	/** The newest share of each repository. Looking in the list takes a moment, and an older share that comes out of it last is not kept. */
	const newest = new Map<string, object>();
	return {
		/** Keep what the window shows now. Anything that is not an overview, or of a repository not in the list, is dropped. */
		async share(repository: string, value: unknown): Promise<void> {
			const overview = readBotOverview(value);
			if (overview === null || typeof repository !== "string") return;
			const share = {};
			newest.set(repository, share);
			const listed = await includes(repository);
			if (newest.get(repository) !== share) return;
			newest.delete(repository);
			if (!listed) return;
			overviews.set(repository, overview);
			tellPhones(repository);
		},
		/** What a phone shows for a repository. */
		async read(repository: string): Promise<BotOverview> {
			if (!await includes(repository)) return botsNotListed(repository);
			const time = now();
			if (time - (asked.get(repository) ?? -Infinity) >= BOTS_READ_AGAIN_MS) {
				asked.set(repository, time);
				tellWindow(repository);
			}
			return overviews.get(repository) ?? UNREAD_BOTS;
		},
		/** A repository left the list. */
		forget(repository: string): void {
			overviews.delete(repository);
			newest.delete(repository);
			asked.delete(repository);
		},
	};
}

export interface BotSwitchOptions {
	/** Whether `path` is a repository in the app's list. */
	includes(path: string): Promise<boolean>;
	/** Timber's list of the repository's bots as it is now, with the approvals saved here. */
	listBots(repository: string): Promise<BotList>;
	/** Save it. `whyNot` is asked right before the save, and its reason stops it. */
	setEnabled(repository: string, name: string, on: boolean, whyNot?: WhyNot): Promise<BotSettingResult>;
	/** Close a bot's Slack socket. */
	dropSlack(repository: string, name: string): void;
	/** Have the window read the repository's bots again, so its row and its runner follow. */
	tellWindow(repository: string): void;
}

/**
 * Turning a bot on or off, from the window and from a phone. A phone turns on
 * only a bot that Timber lists now and that the person approved as it is:
 * approving means reading its file, which is the window's. So a phone never
 * adds a name to the saved approvals either. Listing takes a moment, so right
 * before the save that turns one on, `whyGone` is asked whether the phone is
 * still there. It may always turn one off, with no such question. What
 * it is told is Timber's or Git's words too, so no secret in them goes out.
 */
export function createBotSwitch({ includes, listBots, setEnabled, dropSlack, tellWindow }: BotSwitchOptions) {
	async function set(repository: string, name: string, on: boolean, whyNot?: WhyNot): Promise<BotSettingResult> {
		const result = await setEnabled(repository, name, on, whyNot);
		// A bot turned off stops listening to Slack at once; one turned on starts with the window's next list.
		if (result.ok && !on) dropSlack(repository, name);
		return result;
	}
	async function refusal(repository: string, name: string): Promise<string | null> {
		const list = await listBots(repository);
		if (list.state === "failed") return list.message;
		const bot = list.state === "listed" ? list.bots.find(each => each.name === name) : undefined;
		if (bot === undefined) return `No bot called ${name} is listed for this repository now. Nothing was changed.`;
		// First, as a bot approved earlier may have become one that cannot run.
		if (bot.settings === null) return `${name}'s file is not valid: ${bot.error} Nothing was changed.`;
		if (bot.approval === "approved") return null;
		if (bot.approval === "cannot-approve") return `${name} cannot run as it is, so there is nothing to approve. The desktop's Bots view says why. Nothing was changed.`;
		return `${name} needs approval before it runs. Approve it on the desktop. Nothing was changed.`;
	}
	return {
		byWindow: (repository: string, name: string, on: boolean): Promise<BotSettingResult> => set(repository, name, on),
		async byPhone(repository: string, name: string, on: boolean, whyGone: WhyNot): Promise<BotSettingResult> {
			// Nothing is read, and the window is not told, for a repository that is not in the list.
			if (!await includes(repository)) return { ok: false, message: `${repository} is not a repository in this app's list.` };
			const refused = on ? await refusal(repository, name) : null;
			const result: BotSettingResult = refused === null ? await set(repository, name, on, on ? whyGone : undefined) : { ok: false, message: refused };
			// Told when refused too: the phone showed the bot as something it is not now.
			tellWindow(repository);
			return result.ok ? result : { ...result, message: withoutSecrets(result.message) };
		},
	};
}
