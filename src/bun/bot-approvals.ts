import { type BotApprovals, type BotDigests, withBotApproval, withBotEnabled } from "../shared/bots";
import type { WhyNot } from "./repository-list";
import type { SettingsHolder } from "./settings";

/** The bot approvals part of the settings file: which bots are on here, and the digests the person approved. */
export interface SavedBotApprovals {
	/** The saved approvals, or none when nothing was saved. */
	load(): Promise<BotApprovals>;
	/** Approve a pair of digests for a bot, keeping whether it is on. Throws when it could not be saved. */
	approve(repository: string, bot: string, digests: BotDigests): Promise<void>;
	/**
	 * Turn a bot on or off, keeping its approval. Throws when it could not be saved. `whyNot` is asked in the settings'
	 * own turn, right before the save: its reason stops it, and is the answer. Null once saved.
	 */
	setEnabled(repository: string, bot: string, on: boolean, whyNot?: WhyNot): Promise<string | null>;
}

export function createSavedBotApprovals(settings: SettingsHolder): SavedBotApprovals {
	const change = (next: (approvals: BotApprovals) => BotApprovals, whyNot: WhyNot = () => null) => settings.inTurn(async () => {
		const current = await settings.current();
		// Asked in this turn, with nothing awaited from here to the save.
		const refused = whyNot();
		if (refused !== null) return refused;
		await settings.save({ ...current, botApprovals: next(current.botApprovals ?? {}) });
		return null;
	});
	return {
		async load() {
			return structuredClone((await settings.current()).botApprovals ?? {});
		},
		approve: async (repository, bot, digests) => void await change(approvals => withBotApproval(approvals, repository, bot, digests)),
		setEnabled: (repository, bot, on, whyNot) => change(approvals => withBotEnabled(approvals, repository, bot, on), whyNot),
	};
}
