import type { BotSettings, BotWorktree } from "../../shared/bots";
import type { Engine } from "../../shared/engine";
import { issueCreateCommand } from "../../shared/issue-create";
import type { SlackCall } from "../../shared/slack-events";
import { type SlackItem, type SlackItemStep, slackIssueRequest, slackReplies, slackStepped } from "../../shared/slack-items";
import type { SlackQueue, SlackWaiting } from "./bot-runner";

/**
 * Issue mode in the window (issue 673): a Slack call to an `issue` bot makes
 * a tracker issue of the message, replies with its key, and hands it to the
 * runner (./bot-runner.ts), which takes it with `--slack` within the bot's
 * cap, or queues it. As the item moves (staged, agent started, pull request,
 * done, needs a person, failed) the bot says so in the call's thread, each
 * step once. The items are kept by the main process (`putSlackItem`), so the
 * queue and each thread survive a restart; every change is kept before its
 * line is posted, one at a time per repository, so a restart never says a
 * line twice nor loses an issue it made. Of the message only the issue's
 * title, as Timber made it, is kept; no message text is logged.
 */

export interface SlackItemsDependencies {
	engine: Pick<Engine, "createIssue" | "slackReply" | "slackItems" | "putSlackItem" | "removeSlackItem">;
	/** The settings of a bot that may run now: listed valid, on, and approved here; or null. */
	bot(repository: string, name: string): BotSettings | null;
	/** A bot's worktrees as the records keep them. */
	links(repository: string, bot: string): BotWorktree[];
	/** A bot's skip list now. */
	skipped(repository: string, bot: string): readonly string[];
	log(repository: string, bot: string, text: string): void;
	/** Ask the runner to take the bot's Slack queue now. */
	drain(repository: string, bot: string): void;
}

/** The runner's queue (`SlackQueue` in ./bot-runner.ts), and what ./bot-work.ts tells it. */
export interface SlackItems extends SlackQueue {
	/** A Slack message called an issue-mode bot. Never throws. */
	called(call: SlackCall): Promise<void>;
	/** A taken issue went a step further, or needs the person: said in its thread once, when Slack made it. Never throws. */
	step(repository: string, bot: string, key: string, step: SlackItemStep): Promise<void>;
	/** Retry of a failed issue: it goes back to the queue, and its outcome is said again. */
	retry(repository: string, bot: string, key: string): void;
	/** A failed issue's item was dismissed: let it go. */
	dismiss(repository: string, bot: string, key: string): void;
}

/** What the thread hears when a take was asked while the app stopped: Timber's records hold the outcome, not the app. */
const stoppedWhileTaking = (key: string) => `The app stopped while it was taking ${key}. Look at its worktree, or Retry it in the Bots view.`;

export function createSlackItems(deps: SlackItemsDependencies): SlackItems {
	const { engine } = deps;
	/** Each repository's items, read once from the main process. */
	const loaded = new Map<string, SlackItem[]>();
	/** Changes, one at a time per repository, so the main process keeps them in order. */
	const turns = new Map<string, Promise<unknown>>();

	function inTurn<Result>(repository: string, task: () => Promise<Result>): Promise<Result> {
		const result = (turns.get(repository) ?? Promise.resolve()).then(task);
		turns.set(repository, result.catch(() => undefined));
		return result;
	}

	async function itemsOf(repository: string): Promise<SlackItem[]> {
		const known = loaded.get(repository);
		if (known !== undefined) return known;
		// A read that fails is tried again with the next change.
		const read = await engine.slackItems(repository);
		loaded.set(repository, read);
		return read;
	}

	const say = async (repository: string, item: Pick<SlackItem, "bot" | "key" | "channel" | "threadTs">, text: string) => {
		let result: Awaited<ReturnType<Engine["slackReply"]>>;
		try {
			result = await engine.slackReply(repository, item.bot, { channel: item.channel, threadTs: item.threadTs }, text);
		} catch (error) {
			result = { outcome: "failed", message: error instanceof Error ? error.message : String(error) };
		}
		// A line that did not go is not tried again: the next step says where the issue is.
		if (result.outcome === "failed") deps.log(repository, item.bot, `Could not reply in Slack about ${item.key}: ${result.message}`);
		else if (result.outcome === "stopped") deps.log(repository, item.bot, `The Slack thread of ${item.key} reached its bot limit, so nothing more is said there.`);
	};

	/** Keep an item, or let it go (null), before anything is said about it. */
	async function keep(repository: string, bot: string, key: string, item: SlackItem | null): Promise<void> {
		const items = await itemsOf(repository);
		const at = items.findIndex(other => other.bot === bot && other.key === key);
		const next = item === null ? items.filter((_, index) => index !== at) : at === -1 ? [...items, item] : items.map((other, index) => index === at ? item : other);
		loaded.set(repository, next);
		const saved = item === null ? await engine.removeSlackItem(repository, bot, key) : await engine.putSlackItem(repository, item);
		if (!saved.ok) deps.log(repository, bot, `The Slack item of ${key} was not kept: ${saved.message}`);
	}

	/** Change one item in its repository's turn: `change` answers the line to say and the item after, or null to let it go. Nothing for an item not kept. */
	function change(repository: string, bot: string, key: string, edit: (item: SlackItem) => { line: string | null; item: SlackItem | null }): Promise<void> {
		return inTurn(repository, async () => {
			const item = (await itemsOf(repository)).find(other => other.bot === bot && other.key === key);
			if (item === undefined) return;
			const after = edit(item);
			if (after.item !== item) await keep(repository, bot, key, after.item);
			if (after.line !== null) await say(repository, item, after.line);
		}).catch(error => deps.log(repository, bot, `The Slack item of ${key} did not go on: ${error instanceof Error ? error.message : String(error)}`));
	}

	/** Why a bot makes no issue from a call, or null when it does. The main process checked it was on and approved before handing the call on. */
	function refusal(settings: BotSettings | null, name: string): string | null {
		if (settings === null) return `${name} is not on and approved on this machine now, so no issue was made.`;
		if (settings.level === null || settings.level === "notify") return `${name} only notifies, so it makes no issue.`;
		return null;
	}

	async function make(call: SlackCall): Promise<void> {
		const { repository, bot } = call;
		const thread = { bot, key: "the call", channel: call.channel, threadTs: call.threadTs };
		const settings = deps.bot(repository, bot);
		const refused = refusal(settings, bot);
		if (refused !== null) {
			await say(repository, thread, slackReplies.failed(refused));
			return;
		}
		const request = slackIssueRequest(call.text, call.permalink, settings!.tracker);
		if (request === null) {
			await say(repository, thread, slackReplies.blank(bot));
			return;
		}
		deps.log(repository, bot, `Making an issue from a Slack call: ${issueCreateCommand(request)}`);
		let made: Awaited<ReturnType<Engine["createIssue"]>>;
		try {
			made = await engine.createIssue(repository, request);
		} catch (error) {
			made = { outcome: "failed", reason: "stopped", message: `No answer came back about the issue: ${error instanceof Error ? error.message : String(error)}. It may have been made; look in the tracker before asking again.` };
		}
		if (made.outcome !== "created") {
			const reason = made.outcome === "unsupported" ? "the Timber found cannot make issues. Update Timber." : made.message;
			deps.log(repository, bot, `No issue was made from the Slack call: ${reason}`);
			await say(repository, thread, slackReplies.failed(reason));
			return;
		}
		const item: SlackItem = { bot, key: made.key, url: made.url, title: made.title, channel: call.channel, threadTs: call.threadTs, state: "new", note: null, teammate: call.teammate };
		// Kept before the reply, so a restart between the two still takes it.
		await inTurn(repository, () => keep(repository, bot, made.key, item));
		deps.log(repository, bot, `Made ${made.key} from a Slack call.`);
		await say(repository, item, slackReplies.made(made.key, made.url));
		deps.drain(repository, bot);
	}

	/**
	 * Settle an item a take was asked for before the app stopped: when
	 * Timber's records hold a worktree or a skip for it, the take ran, and
	 * the person is asked to look; it is not taken again. True when it is
	 * settled so.
	 */
	async function settledTaking(repository: string, item: SlackItem): Promise<boolean> {
		if (item.state !== "taking") return false;
		const ran = deps.links(repository, item.bot).some(link => link.key === item.key) || deps.skipped(repository, item.bot).includes(item.key);
		if (!ran) return false;
		// Kept as failed, so Retry takes it again and dismissing its item lets it go.
		await change(repository, item.bot, item.key, current => ({ line: slackReplies.needsPerson(stoppedWhileTaking(item.key)), item: { ...current, state: "failed", note: stoppedWhileTaking(item.key) } }));
		return true;
	}

	return {
		called: call => make(call).catch(error => deps.log(call.repository, call.bot, `The Slack call did not go on: ${error instanceof Error ? error.message : String(error)}`)),
		async waiting(repository, bot) {
			const items = await inTurn(repository, () => itemsOf(repository));
			const waiting: SlackWaiting[] = [];
			for (const item of items) {
				if (item.bot !== bot || (item.state !== "new" && item.state !== "queued" && item.state !== "taking")) continue;
				if (await settledTaking(repository, item)) continue;
				waiting.push({ key: item.key, title: item.title, url: item.url, state: item.state });
			}
			return waiting;
		},
		taking: (repository, bot, issue) => change(repository, bot, issue.key, item => ({ line: null, item: { ...item, state: "taking" } })),
		queued: (repository, bot, issue, ahead) => change(repository, bot, issue.key, item => item.state === "new"
			? { line: slackReplies.queued(ahead), item: { ...item, state: "queued" } }
			: { line: null, item }),
		untaken: (repository, bot, issue, take) => change(repository, bot, issue.key, item => take.outcome === "already-claimed"
			? { line: slackReplies.needsPerson(`${item.key} was claimed by someone else meanwhile, so it was not taken.`), item: null }
			// Refused until the bot is approved again: back where it was, to be taken then.
			: { line: null, item: { ...item, state: issue.state === "taking" ? "queued" : issue.state } }),
		step: (repository, bot, key, step) => change(repository, bot, key, item => slackStepped(item, step, deps.bot(repository, bot)?.level ?? null)),
		retry(repository, bot, key) {
			void change(repository, bot, key, item => ({ line: null, item: item.state === "failed" ? { ...item, state: "new", note: null } : item }))
				.then(() => deps.drain(repository, bot));
		},
		dismiss(repository, bot, key) {
			void change(repository, bot, key, item => ({ line: null, item: item.state === "failed" ? null : item }));
		},
	};
}
