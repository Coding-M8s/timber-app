import { type BotApprovals, type BotDigests, withBotApproval, withBotEnabled } from "../shared/bots";
import type { SettingsHolder } from "./settings";

/** The bot approvals part of the settings file: which bots are on here, and the digests the person approved. */
export interface SavedBotApprovals {
	/** The saved approvals, or none when nothing was saved. */
	load(): Promise<BotApprovals>;
	/** Approve a pair of digests for a bot, keeping whether it is on. Throws when it could not be saved. */
	approve(repository: string, bot: string, digests: BotDigests): Promise<void>;
	/** Turn a bot on or off, keeping its approval. Throws when it could not be saved. */
	setEnabled(repository: string, bot: string, on: boolean): Promise<void>;
}

export function createSavedBotApprovals(settings: SettingsHolder): SavedBotApprovals {
	const change = (next: (approvals: BotApprovals) => BotApprovals) => settings.inTurn(async () => {
		const current = await settings.current();
		await settings.save({ ...current, botApprovals: next(current.botApprovals ?? {}) });
	});
	return {
		async load() {
			return structuredClone((await settings.current()).botApprovals ?? {});
		},
		approve: (repository, bot, digests) => change(approvals => withBotApproval(approvals, repository, bot, digests)),
		setEnabled: (repository, bot, on) => change(approvals => withBotEnabled(approvals, repository, bot, on)),
	};
}
