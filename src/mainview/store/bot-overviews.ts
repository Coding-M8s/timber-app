import type { BotOverview } from "../../shared/bot-overview";
import { botOverview } from "../bot-overview-format";
import { type AppState, listedBotWorktreesOf } from "./state";

/**
 * Shares each listed repository's bots with the main process for the phones
 * (issue 917), whenever what a phone would show differs from what was shared
 * last. A repository whose bots were not read yet is not shared: the main
 * process says they are being read. A share that failed is made again with
 * the next change. Called after every change of the store, so it does nothing
 * unless the bots or the repositories are new ones.
 */
export function createBotOverviewShares(share: (repository: string, overview: BotOverview) => Promise<void>) {
	const shared = new Map<string, string>();
	let last: Pick<AppState, "repositories" | "bots"> | null = null;
	return (state: Pick<AppState, "repositories" | "bots">): void => {
		if (last?.bots === state.bots && last.repositories === state.repositories) return;
		last = { bots: state.bots, repositories: state.repositories };
		const listed = new Set(state.repositories.map(repository => repository.path));
		for (const path of [...shared.keys()]) if (!listed.has(path)) shared.delete(path);
		for (const path of listed) {
			const view = state.bots[path];
			if (view === undefined || view.list === null) continue;
			const overview = botOverview(view, listedBotWorktreesOf(state, path));
			const text = JSON.stringify(overview);
			if (shared.get(path) === text) continue;
			shared.set(path, text);
			share(path, overview).catch(() => {
				if (shared.get(path) === text) shared.delete(path);
			});
		}
	};
}
