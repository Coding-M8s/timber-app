import { BOT_TEMPLATES, type BotList, type BotSettings, type BotTemplate, type ListedBot, UNSUPPORTED_BOTS_MESSAGE, botCommand, botNewArguments } from "../shared/bots";
import { BOTS_NOT_READ, type BotRowState } from "../shared/bot-overview";
import { type BotWatch, type WatchJobState, named } from "../shared/watch";
import { type SlackLine, slackLine } from "./slack-format";
import type { BotItem, BotItemKind, BotLogEntry, BotsView } from "./store/bots-state";

/**
 * Words and the row model of the side panel's Bots view (see
 * docs/design.md, "Bots"). Pure, so they can be tested without a window.
 */

export const BOTS_CLOSE_LABEL = "Hide the bots panel";
export const BOTS_NEW_LABEL = "New bot";
export const BOTS_NEEDS_YOU_HEADING = "Needs you";
export const BOTS_NO_WORKTREE = "Select a worktree to see its repository's bots.";
export const BOTS_EMPTY = "No bots in .timber/bots yet. New bot writes one from a template.";
export const BOTS_SKIP_HEADING = "Skipped";
export const BOTS_LOG_EMPTY = "Nothing yet.";

export const BOT_STATE_WORDS: Readonly<Record<BotRowState, string>> = {
	off: "Off",
	on: "On",
	"needs-approval": "Needs approval",
	invalid: "Invalid",
	"cannot-approve": "Cannot run",
};

/**
 * What a bot's row says it is, in this order: invalid when Timber refused
 * its file; cannot run when Timber gave nothing to approve (a workflow
 * `.timber.toml` lacks); needs approval when it is on but the pair approved
 * last is not the pair it has now (its file or workflow settings changed, or
 * it was never approved); on; and off. A bot that is off reads "off" however
 * its approval stands: turning it on asks.
 */
export function botRowState(bot: ListedBot): BotRowState {
	if (bot.settings === null) return "invalid";
	if (bot.approval === "cannot-approve") return "cannot-approve";
	if (!bot.on) return "off";
	return bot.approval === "approved" ? "on" : "needs-approval";
}

/** The level as the row says it. A bot that has none answers in Slack, or runs a watch bot's jobs. */
export function describeBotLevel(settings: Pick<BotSettings, "level" | "draft" | "watch">): string {
	switch (settings.level) {
		case null: return settings.watch === undefined ? "Answers in Slack" : "Runs on a schedule";
		case "notify": return "Notify";
		case "stage": return "Stage";
		case "start": return "Start";
		case "pr": return settings.draft ? "PR (draft)" : "PR";
	}
}

/** What a bot watches for: its label, its status, or both, and the person field it narrows by. */
export function describeBotTrigger(trigger: NonNullable<BotSettings["trigger"]>): string {
	const parts = [trigger.label === null ? null : `label ${trigger.label}`, trigger.status === null ? null : `status ${trigger.status}`].filter(part => part !== null);
	const field = trigger.personField === null ? "" : `, ${trigger.personField.name}: me`;
	return `${parts.join(" and ")}${field}`;
}

/** What a valid bot's row says it does. An answer or watch bot watches no tracker, so it has no trigger, cap, or interval. */
function describeBotSummary(settings: BotSettings): string {
	if (settings.watch !== undefined) {
		const jobs = Object.keys(settings.watch.jobs).length;
		return `${describeBotLevel(settings)} · ${jobs === 1 ? "1 job" : `${jobs} jobs`}`;
	}
	if (settings.trigger === null) return describeBotLevel(settings);
	return `${describeBotLevel(settings)} · ${describeBotTrigger(settings.trigger)} · cap ${settings.cap} · ${describeBotInterval(settings.everyMs)}`;
}

/** How often a bot checks, as short as it can say it: "every 5m", "every 1h", or "every 90s". */
export function describeBotInterval(everyMs: number): string {
	if (everyMs % 3_600_000 === 0) return `every ${everyMs / 3_600_000}h`;
	if (everyMs % 60_000 === 0) return `every ${everyMs / 60_000}m`;
	return `every ${Math.round(everyMs / 1000)}s`;
}

/** An issue key as people read it: a GitHub number with `#`, a Jira or Linear key as it is. */
export function describeIssueKey(key: string): string {
	return /^\d+$/.test(key) ? `#${key}` : key;
}

/** Why a valid bot cannot run: Timber gave it no workflow digest, for a workflow `.timber.toml` does not define. */
export function describeCannotApprove(settings: Pick<BotSettings, "workflow" | "watch">): string {
	if (settings.watch !== undefined) return "Timber gave nothing to approve for this bot. Check that each file in watch.files is in this checkout, is no link, and is at most 1 MiB.";
	return settings.workflow === null
		? "Timber gave nothing to approve for this bot. Check its file and .timber.toml."
		: `Its workflow ${settings.workflow} is not in .timber.toml, so there is nothing to approve. Add the workflow or change the bot.`;
}

/** A time a job ran or runs, with its day, since a schedule may be days away. */
export function describeWatchTime(at: number): string {
	return new Date(at).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** One job of a watch bot, as its row lists it. */
export interface WatchJobRow {
	name: string;
	/** The schedule as the file writes it, and its time zone. */
	schedule: string;
	run: readonly string[];
	/** "Running now", "Next run …", or that it is not scheduled. */
	next: string;
	last: string;
	/** Why the last run failed, or null. */
	failure: string | null;
	/** The sources the last run could not read, or null. */
	sources: string | null;
	running: boolean;
}

export function watchJobRows(watch: BotWatch, states: Readonly<Record<string, WatchJobState>>): WatchJobRow[] {
	return Object.entries(watch.jobs).map(([name, job]) => {
		const state = named(states, name);
		const next = state?.running ? "Running now" : state?.nextRunAt == null ? "Not scheduled" : `Next run ${describeWatchTime(state.nextRunAt)}`;
		return {
			name, schedule: `${job.cron}, ${watch.timezone}`, run: job.run, next,
			last: state?.lastRunAt == null ? "Not run yet" : `Last run ${describeWatchTime(state.lastRunAt)}`,
			failure: state?.failure == null ? null : `Last run failed. ${state.failure}`,
			sources: state === undefined || state.failedSources.length === 0 ? null : `Could not read: ${state.failedSources.join(", ")}`,
			running: state?.running === true,
		};
	});
}

export const WATCH_RUN_NOW_LABEL = "Run now";

/** The question before one job runs at once: its command is shown with it. */
export function describeWatchRun(bot: string, job: string): { title: string; text: string; submit: string; done: string } {
	return {
		title: `Run ${job} now?`,
		text: `Runs this command of ${bot} in the repository's primary checkout, as its schedule would, and posts what is new to Slack.`,
		submit: WATCH_RUN_NOW_LABEL,
		done: `${job} of ${bot} was started.`,
	};
}

/** One row of the Bots view. */
export interface BotRow {
	bot: ListedBot;
	state: BotRowState;
	stateWords: string;
	/** "Start · label bot:bug · cap 2 · every 5m", or null for an invalid file. */
	summary: string | null;
	/** Timber's error for an invalid file, or why a valid one cannot run. Null otherwise. */
	problem: string | null;
	/** The latest log entry's words, or null with none. */
	last: string | null;
	/** Whether the on switch is offered: not for a bot that is off and can never run as it is. */
	canSwitch: boolean;
	/** Whether Approve is offered beside the switch: on, but its file or workflow settings changed. */
	canApprove: boolean;
	log: readonly BotLogEntry[];
	skip: readonly string[];
	/** The bot's Slack line (issue 672), or null for a bot without a `slack` block. */
	slack: SlackLine | null;
	/** A watch bot's jobs; empty for any other bot. */
	jobs: readonly WatchJobRow[];
}

export function botRow(bot: ListedBot, log: readonly BotLogEntry[] = [], skip: readonly string[] = [], slack: SlackLine | null = null, jobs: Readonly<Record<string, WatchJobState>> = {}): BotRow {
	const state = botRowState(bot);
	const settings = bot.settings;
	return {
		bot,
		state,
		stateWords: BOT_STATE_WORDS[state],
		summary: settings === null ? null : describeBotSummary(settings),
		problem: settings === null ? bot.error : state === "cannot-approve" ? describeCannotApprove(settings) : null,
		last: log.at(-1)?.text ?? null,
		// A bot left on when its file turned invalid, or its workflow went, can still be turned off.
		canSwitch: bot.on || (state !== "invalid" && state !== "cannot-approve"),
		canApprove: state === "needs-approval",
		log,
		skip,
		slack,
		jobs: settings?.watch === undefined ? [] : watchJobRows(settings.watch, jobs),
	};
}

/** What the Bots view shows for one repository: its rows, or one line in their place. */
export type BotsPanelModel =
	| { kind: "message"; text: string; state: "reading" | "unsupported" | "failed" | "empty" }
	| { kind: "listed"; rows: BotRow[] };

export function botsPanelModel(list: BotList | null, view: BotsView | undefined): BotsPanelModel {
	if (list === null) return { kind: "message", text: BOTS_NOT_READ, state: "reading" };
	if (list.state === "unsupported") return { kind: "message", text: UNSUPPORTED_BOTS_MESSAGE, state: "unsupported" };
	if (list.state === "failed") return { kind: "message", text: list.message, state: "failed" };
	if (list.bots.length === 0) return { kind: "message", text: BOTS_EMPTY, state: "empty" };
	return { kind: "listed", rows: list.bots.map(bot => botRow(bot, view?.log[bot.name] ?? [], view?.skip[bot.name] ?? [], slackLine(bot, list.slack, view?.slack[bot.name] ?? null), named(view?.jobs, bot.name))) };
}

/** Whether New bot can write a file now, or why not: Timber has no bots for apps, or the list could not be read. */
export function newBotBlockedReason(list: BotList | null): string | null {
	if (list === null) return BOTS_NOT_READ;
	if (list.state === "unsupported") return UNSUPPORTED_BOTS_MESSAGE;
	if (list.state === "failed") return list.message;
	return null;
}

/** The switch's words: on or off, for one bot. */
export function botSwitchLabel(name: string): string {
	return `Run ${name} on this machine`;
}

/** The switch's tooltip: what pressing it does now. */
export function botSwitchHint(row: Pick<BotRow, "state" | "bot">): string {
	if (row.state === "off") return row.bot.approval === "approved" ? `Turn ${row.bot.name} on.` : `Show ${row.bot.name}'s file, then approve it and turn it on.`;
	return `Turn ${row.bot.name} off. Its approval stays.`;
}

// ---------------------------------------------------------------------------
// Needs you

export interface BotItemWords {
	title: string;
	/** Whether Start agent is offered: only for a staged worktree. */
	startAgent: boolean;
}

const ITEM_TITLES: Readonly<Record<BotItemKind, (bot: string, key: string) => string>> = {
	staged: (bot, key) => `${bot} staged ${key}`,
	notify: (bot, key) => `${key} matches ${bot}`,
	"no-commits": (bot, key) => `${bot}: ${key} has no commits for a pull request`,
	mismatch: (bot, key) => `${bot}: the merge of ${key} does not hold every change`,
	"pr-closed": (bot, key) => `${bot}: the pull request for ${key} closed without merging`,
	"take-failed": (bot, key) => `${bot} could not take ${key}`,
};

export function describeBotItem(item: Pick<BotItem, "bot" | "key" | "kind">): BotItemWords {
	return { title: ITEM_TITLES[item.kind](item.bot, describeIssueKey(item.key)), startAgent: item.kind === "staged" };
}

// ---------------------------------------------------------------------------
// New bot

/** What each template is, in the words of New bot. Timber writes the file. */
export const BOT_TEMPLATE_WORDS: Readonly<Record<BotTemplate, { label: string; description: string }>> = {
	"bug-fixer": { label: "Bug fixer", description: "Label bot:bug. Starts an agent: a failing test first, then the smallest fix." },
	"security-fixer": { label: "Security fixer", description: "Label bot:security. Starts an agent: patch or bump to a safe version, and cite the CVE." },
	"dependency-bump": { label: "Dependency bump", description: "Label bot:deps. Opens a draft pull request: bump, fix what breaks, run the tests." },
	"docs-fixer": { label: "Docs fixer", description: "Label bot:docs. Opens a draft pull request: docs only, no code." },
	planner: { label: "Planner", description: "Label bot:plan. Stages a worktree: write PLAN.md, no code." },
	"review-watcher": { label: "Review watcher", description: "Status In Review, Initial Reviewer: me. Only tells you; no agent." },
	"column-picker": { label: "Column picker", description: "Status Ready for dev. Starts an agent, as Bug fixer." },
};

/** The templates in the order Timber lists them. */
export const NEW_BOT_TEMPLATES: readonly BotTemplate[] = BOT_TEMPLATES;

/** The Timber command New bot runs, shown before it runs. */
export function newBotCommand(template: string, name: string): string {
	return botCommand(botNewArguments(template, name === "" ? "<name>" : name));
}

/** Why the name cannot be sent yet, or null. Whether Timber takes the name is Timber's to say. */
export function newBotNameProblem(name: string): string | null {
	if (name.trim() === "") return "Name the bot.";
	if (name.includes("\0")) return "A bot's name cannot hold a NUL character.";
	return null;
}

// ---------------------------------------------------------------------------
// Approval

/**
 * The path of a bot's file relative to the primary checkout, with `/`
 * between folders, or null when Timber gave a path that is not a file right
 * in `.timber/bots/` of it, which the app then neither reads nor approves.
 */
export function botFileInCheckout(repository: string, path: string): string | null {
	const base = repository.replace(/[\\/]+$/, "");
	if (!path.startsWith(base)) return null;
	const match = /^[\\/]\.timber[\\/]bots[\\/]([^\\/]+)$/.exec(path.slice(base.length));
	if (match === null || match[1] === "." || match[1] === "..") return null;
	return `.timber/bots/${match[1]}`;
}

export interface BotApprovalWords {
	title: string;
	text: string;
	covers: string;
	submit: string;
}

export function describeBotApproval(bot: ListedBot): BotApprovalWords {
	const settings = bot.settings;
	if (settings?.watch !== undefined) {
		return {
			title: `Approve ${bot.name}?`,
			text: `${bot.name} comes from the repository. Once approved and on, it runs the commands below on this machine by itself, on their schedules, while the app is open, and posts what they find to Slack. Read its file and every file it runs before you approve it.`,
			covers: "Approving covers this file, the files shown below, and what .timber.toml adds. A change to any of them asks again.",
			submit: "Approve and turn on",
		};
	}
	const every = settings === null ? "" : ` ${describeBotInterval(settings.everyMs)}`;
	const workflow = settings?.workflow ?? null;
	return {
		title: `Approve ${bot.name}?`,
		text: `${bot.name} comes from the repository. Once approved and on, it runs on this machine by itself while the app is open: it checks the tracker${every} and, at its level, takes issues, makes worktrees, and starts agents. Read its file before you approve it.`,
		covers: `Approving covers this file and what .timber.toml adds when it runs: ${workflow === null ? "the default workflow" : `the workflow ${workflow}`}, the agent it falls back to with its command and arguments, the setup hooks, and the list of copied ignored files while copying is on. A change to any of these asks again.`,
		submit: `Approve and turn on`,
	};
}

/** What approving says when the file or its workflow settings changed while the dialog was open. */
export function describeBotChangedWhileApproving(name: string): string {
	return `${name} changed while you read it, so it needs approval again before it runs.`;
}

/** What the approval says when the file could not be read for it: nothing unread is approved. */
export function describeBotFileUnread(path: string, why: string): string {
	return `${path} could not be shown, so it cannot be approved: ${why}`;
}

/** What a worktree row's bot badge says, in its tooltip and its description, or null for a worktree no bot took. */
export function describeBotBadge(bot: string | null): string | null {
	return bot === null ? null : `Taken by the bot ${bot} on this machine.`;
}

/** At most this many items that need the person show as cards; the rest wait behind "and N more". */
export const NEEDS_YOU_SHOWN = 3;

/** The filter shows only with more bots than this, so a short list has nothing to narrow. */
export const BOTS_FILTER_FROM = 6;

/** The bots whose name holds the filter's text, case ignored. */
export function filterBotRows<Row extends { bot: { name: string } }>(rows: readonly Row[], text: string): Row[] {
	const query = text.trim().toLowerCase();
	return query === "" ? [...rows] : rows.filter(row => row.bot.name.toLowerCase().includes(query));
}

/** What a bot's ⋯ menu offers (issue 757): Edit, and Callers… and Disconnect Slack when its Slack line allows them. */
export function botMenuEntries(slack: { canPickCallers: boolean; canDisconnect: boolean } | null): { id: "edit" | "callers" | "disconnect"; label: string }[] {
	return [
		{ id: "edit", label: "Edit" },
		...(slack?.canPickCallers ? [{ id: "callers" as const, label: "Callers…" }] : []),
		...(slack?.canDisconnect ? [{ id: "disconnect" as const, label: "Disconnect Slack" }] : []),
	];
}
