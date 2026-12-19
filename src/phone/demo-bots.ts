import type { BotWorktree } from "../shared/bots";
import type { Engine } from "../shared/engine";
import type { Worktree } from "../shared/model";
import { botOverview } from "../mainview/bot-overview-format";
import type { MockEngine } from "../mainview/engine/mock";
import { slackBotsOf } from "../mainview/slack-format";
import { type BotLogEntry, emptyBotsView, withBotList, withBotLog, withSlackStates } from "../mainview/store/bots-state";

/** What the demo needs of the mock engine to act out bots. */
type DemoBotsEngine = Pick<Engine, "listBots" | "approveBot" | "setBotEnabled" | "slackState"> & Pick<MockEngine, "announceBotsChange">;

/**
 * Bots in the demo (issue 917). On a desktop the window writes what a phone
 * shows; here there is no window, so it is written from the mock engine's own
 * list and Slack states, in the same words. `bug-fixer` is on and works in
 * `worktree`, whose sample agent stands for the one it started,
 * `review-watcher` is approved and off, and the others wait for approval, are
 * invalid, or stand in one of Slack's states.
 */
export async function demoBots(engine: DemoBotsEngine, repository: string, worktree: Pick<Worktree, "path" | "branch">): Promise<Pick<Engine, "readBotOverview" | "setBotEnabled">> {
	const { listBots, slackState, setBotEnabled } = engine;
	const work: BotWorktree = { worktree: worktree.path, branch: worktree.branch ?? "", bot: "bug-fixer", key: "128", title: "Rebase keeps the reflog of a removed worktree", url: "https://github.com/example/timber/issues/128", started: true };
	const lasts: Record<string, BotLogEntry> = {
		"bug-fixer": { at: Date.now() - 4 * 60_000, text: `Started the agent for ${work.key}.` },
		"review-watcher": { at: Date.now() - 26 * 60 * 60_000, text: "Checking: timber __app-bot check -- review-watcher" },
	};

	const list = await listBots(repository);
	if (list.state !== "listed") throw new Error("The sample repository has no bots to list.");
	for (const bot of list.bots.filter(each => Object.hasOwn(lasts, each.name))) await engine.approveBot(repository, bot.name, bot.digest, bot.workflowDigest);
	await setBotEnabled(repository, work.bot, true);

	return {
		async readBotOverview(path) {
			const bots = await listBots(path);
			const slack = bots.state === "listed" ? slackBotsOf(bots.bots) : [];
			const states = await Promise.all(slack.map(async bot => [bot.name, await slackState(path, bot.name, bot.slack.app, bot.slack.owner)] as const));
			const view = withSlackStates(withBotList(emptyBotsView(), bots), slack.map(bot => bot.name), Object.fromEntries(states));
			if (path !== repository) return botOverview(view, []);
			return botOverview(Object.entries(lasts).reduce((now, [bot, entry]) => withBotLog(now, bot, entry), view), [work]);
		},
		async setBotEnabled(path, name, on) {
			const result = await setBotEnabled(path, name, on);
			if (result.ok) engine.announceBotsChange(path);
			return result;
		},
	};
}
