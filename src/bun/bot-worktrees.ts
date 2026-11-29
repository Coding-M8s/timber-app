import {
	type BotRecords, type BotSkip, type BotWorktree, botRecordsOf, withBotSkip, withBotWorktree, withBotWorktreeDone, withBotWorktreePullRequest, withBotWorktreeStarted, withoutBotSkip,
} from "../shared/bots";
import type { Settings } from "../shared/settings";
import type { SettingsHolder } from "./settings";

/**
 * The bot records part of the settings file: which worktree each bot took an
 * issue into on this machine, and each bot's skip list (see `BotWorktrees`
 * and `BotSkips` in ../shared/bots.ts).
 */
export interface SavedBotRecords {
	/** One repository's links and skip lists, or none when nothing was saved. */
	load(repository: string): Promise<BotRecords>;
	/** Keep that a bot took an issue into a worktree. Throws when it could not be saved. */
	link(repository: string, link: BotWorktree): Promise<void>;
	/** Keep that a worktree's bot agent was started. Throws when it could not be saved. */
	started(repository: string, worktree: string): Promise<void>;
	/** Put an issue on a bot's skip list, or take it off (Retry). Throws when it could not be saved. */
	skip(repository: string, skip: BotSkip, skipped: boolean): Promise<void>;
	/** Keep the pull request a worktree's bot opened, or found open. Throws when it could not be saved. */
	pulled(repository: string, worktree: string, url: string): Promise<void>;
	/** Keep that a worktree's work is done. Throws when it could not be saved. */
	done(repository: string, worktree: string): Promise<void>;
}

export function createSavedBotRecords(settings: SettingsHolder): SavedBotRecords {
	const change = (next: (current: Settings) => Partial<Settings>) => settings.inTurn(async () => {
		const current = await settings.current();
		await settings.save({ ...current, ...next(current) });
	});
	return {
		async load(repository) {
			const current = await settings.current();
			return structuredClone(botRecordsOf(current.botWorktrees ?? {}, current.botSkips ?? {}, repository));
		},
		link: (repository, link) => change(current => ({ botWorktrees: withBotWorktree(current.botWorktrees ?? {}, repository, link) })),
		started: (repository, worktree) => change(current => ({ botWorktrees: withBotWorktreeStarted(current.botWorktrees ?? {}, repository, worktree) })),
		pulled: (repository, worktree, url) => change(current => ({ botWorktrees: withBotWorktreePullRequest(current.botWorktrees ?? {}, repository, worktree, url) })),
		done: (repository, worktree) => change(current => ({ botWorktrees: withBotWorktreeDone(current.botWorktrees ?? {}, repository, worktree) })),
		skip: (repository, skip, skipped) => change(current => ({
			botSkips: skipped ? withBotSkip(current.botSkips ?? {}, repository, skip) : withoutBotSkip(current.botSkips ?? {}, repository, skip),
		})),
	};
}
