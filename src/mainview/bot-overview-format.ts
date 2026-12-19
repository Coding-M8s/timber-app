import type { BotWorktree } from "../shared/bots";
import { type BotOverview, type BotOverviewRow, UNREAD_BOTS, readBotOverview } from "../shared/bot-overview";
import { type BotRow, botSwitchHint, botsPanelModel } from "./bots-format";
import type { BotsView } from "./store/bots-state";

/**
 * The window's Bots view as a phone shows it (issue 917; see
 * src/shared/bot-overview.ts): the rows of `botsPanelModel`, so the phone's
 * words are the window's. Pure.
 */

function overviewRow(row: BotRow, worktrees: readonly BotWorktree[]): BotOverviewRow {
	const last = row.log.at(-1);
	return {
		name: row.bot.name,
		on: row.bot.on,
		state: row.state,
		stateWords: row.stateWords,
		summary: row.summary,
		problem: row.problem,
		last: last === undefined ? null : { at: last.at, text: last.text },
		slack: row.slack === null ? null : { text: row.slack.text, reason: row.slack.reason, tone: row.slack.tone },
		canSwitch: row.canSwitch,
		switchHint: row.canSwitch ? botSwitchHint(row) : null,
		approved: row.bot.approval === "approved",
		worktrees: worktrees.filter(link => link.bot === row.bot.name && link.started).map(({ worktree, key, title }) => ({ path: worktree, key, title })),
	};
}

/** A repository's overview from its Bots view and the worktrees its bots took that are still listed. */
export function botOverview(view: BotsView | undefined, worktrees: readonly BotWorktree[]): BotOverview {
	const model = botsPanelModel(view?.list ?? null, view);
	const overview = model.kind === "message" ? { state: model.state, message: model.text } : { state: "listed", bots: model.rows.map(row => overviewRow(row, worktrees)) };
	return readBotOverview(overview) ?? UNREAD_BOTS;
}
