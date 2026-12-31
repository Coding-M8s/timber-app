import { describePlainCommand } from "./command-line";
import { type Fields, isFields, isTextOrNull } from "./timber-ls";
import { describeFailedRun, displayText, readEnvelope } from "./timber-record";
import { type AgentSetting, findAgent } from "./agent";
import type { CreatePullRequestRequest } from "./timber-pr";
import { type AgentLocation, type NoDefaultAgent, type RepositoryPick, defaultAgent, describeMissingPick, whyNoDefaultAgent } from "./agent-lookup";
import { type BotSlack, SLACK_MODES } from "./slack";
import { type BotWatch, readWatch } from "./watch";

/**
 * Bots: files in `.timber/bots/` of a repository that watch its tracker and
 * take issues. Version 1 of Timber's bot and issue update records ("Bots for
 * app consumers" and "Issue updates for app consumers" in
 * docs/ide-contract.md in the Timber repository). Pure: the main process runs
 * Timber and hands what it printed here (see src/bun/bots.ts).
 *
 * Timber owns the file format and every rule in it: which keys a file may
 * hold, the ranges of `cap` and `every`, which issues match, what a claim is.
 * Nothing here repeats those rules. The readers only check that a record has
 * the shape the contract gives, so the app never acts on one it misread.
 *
 * A bot runs on a machine only once the person turned it on there and
 * approved the pair of digests Timber reports for it: the file's bytes and
 * what `.timber.toml` adds when it runs (see `BotApprovals`). Records,
 * instructions, comments, and field values are never logged.
 */
export const SUPPORTED_BOT_SCHEMA_VERSION = 1;

export const BOT_LIST_ARGUMENTS = ["__app-bot", "list"] as const;
export const BOT_LIST_COMMAND = `timber ${BOT_LIST_ARGUMENTS.join(" ")}`;

/** The list with answer bots too, for a Timber that reads `slack` blocks (Coding-M8s/timber#282). */
export const BOT_LIST_ANSWER_ARGUMENTS = [...BOT_LIST_ARGUMENTS, "--with-answer-bots"] as const;
export const BOT_LIST_ANSWER_COMMAND = `timber ${BOT_LIST_ANSWER_ARGUMENTS.join(" ")}`;

/** And with watch bots, for a Timber that reads `watch` blocks (Coding-M8s/timber#372). */
export const BOT_LIST_WATCH_ARGUMENTS = [...BOT_LIST_ANSWER_ARGUMENTS, "--with-watch-bots"] as const;
export const BOT_LIST_WATCH_COMMAND = `timber ${BOT_LIST_WATCH_ARGUMENTS.join(" ")}`;

export const BOT_LEVELS = ["notify", "stage", "start", "pr"] as const;
export type BotLevel = typeof BOT_LEVELS[number];

export const BOT_EVENTS = ["claimed", "pr", "done"] as const;
export type BotEventName = typeof BOT_EVENTS[number];

export const BOT_TRACKERS = ["github", "jira", "linear"] as const;
export type BotTracker = typeof BOT_TRACKERS[number];

/** The templates `timber __app-bot new` writes from, in the order Timber lists them. */
export const BOT_TEMPLATES = ["bug-fixer", "security-fixer", "dependency-bump", "docs-fixer", "planner", "review-watcher", "column-picker"] as const;
export type BotTemplate = typeof BOT_TEMPLATES[number];

/** The column, fields, and comment a bot writes on one event. Text keeps its placeholders (see `fillPlaceholders`). */
export interface BotEvent {
	status: string | null;
	fields: Record<string, string>;
	comment: string | null;
}

export type BotClaim =
	| { kind: "assignee" }
	| { kind: "label"; label: string }
	| { kind: "field"; field: string }
	| { kind: "none" };

/**
 * A valid bot's settings, as Timber read them from its file. An answer bot
 * (`slack.mode` `answer`) answers in a Slack thread: no issue, no worktree.
 * Its `level` and `trigger` are null and its other settings are Timber's
 * defaults; only `agent`, `slack`, and `instructions` come from its file.
 * A watch bot (`slack.mode` `watch`) is the same, with `watch` too.
 * Every other bot has both.
 */
export interface BotSettings {
	name: string;
	level: BotLevel | null;
	trigger: { label: string | null; status: string | null; personField: { name: string } | null } | null;
	claim: BotClaim;
	/** An agent name from the app's settings, or null for the default agent rule. */
	agent: string | null;
	workflow: string | null;
	/** Worktrees running at once. */
	cap: number;
	/** How often to check, in milliseconds. */
	everyMs: number;
	draft: boolean;
	/** Null: the repository's default tracker. */
	tracker: BotTracker | null;
	events: Record<BotEventName, BotEvent>;
	/** The file's `slack` block, or null with none, and always null from a Timber older than it. */
	slack: BotSlack | null;
	/** A watch bot's time zone, files, and jobs (issue 1553); absent on every other bot. */
	watch?: BotWatch;
	/** The standing instructions sent to the bot's agent, exactly as Timber gave them. */
	instructions: string;
}

/** One bot file as `timber __app-bot list` reports it: valid with its settings, or invalid with Timber's error. */
export type BotEntry =
	| { name: string; path: string; digest: string; workflowDigest: string; settings: BotSettings; error: null }
	| { name: string; path: string; digest: string; workflowDigest: string; settings: null; error: string };

/**
 * Whether a bot may run on this machine as it is now:
 * - `approved`: the person approved this exact pair of digests;
 * - `needs-approval`: never approved, or the file or its workflow settings changed since;
 * - `cannot-approve`: invalid, or Timber gave no digest to approve (a workflow
 *   `.timber.toml` does not define), so it can never run as it is.
 */
export type BotApprovalState = "approved" | "needs-approval" | "cannot-approve";

/** A bot as the app lists it: Timber's entry, with whether it is approved and turned on here. */
export type ListedBot = BotEntry & { approval: BotApprovalState; on: boolean };

/**
 * The bots of a repository, or why there is no list. `unsupported` means the
 * Timber found has no bots for apps: nothing to show and nothing wrong.
 * `slack` says whether the Timber found reads `slack` blocks: without it, no
 * bot has one and answer bots are not listed.
 */
export type BotList =
	| { state: "listed"; bots: ListedBot[]; slack: boolean }
	| { state: "unsupported" }
	| { state: "failed"; message: string };

/** The bots Timber listed, before the app adds its approvals. */
export type BotRecordList =
	| { state: "listed"; bots: BotEntry[]; slack: boolean }
	| { state: "unsupported" }
	| { state: "failed"; message: string };

/** Why a tracker call failed, in Timber's words. */
export const TRACKER_REASONS = ["offline", "sign-in-needed", "not-configured", "not-found", "forbidden", "failed"] as const;
export type TrackerReason = typeof TRACKER_REASONS[number];

/**
 * Why a bot command gave no answer to act on: Timber's own reason, or one of
 * the app's: `timber-not-ready` (Timber missing or too old to start),
 * `unsupported` (the Timber found has no such command), `not-listed` (the
 * repository is not in the app's list), `refused` (the request was not
 * complete), `unreadable` (Timber's record could not be read), and `stopped`
 * (the app stopped Timber before it finished, so a write may have landed).
 */
export type BotFailureReason = TrackerReason | "timber-not-ready" | "unsupported" | "not-listed" | "refused" | "unreadable" | "stopped";

/** An issue a bot may take or that matches it. `key` is a GitHub number without `#`, or a Jira or Linear key. */
export interface BotIssue {
	key: string;
	title: string;
	url: string;
}

export const BOT_SKIP_REASONS = ["claimed", "skip-list", "closed"] as const;
export type BotSkipReason = typeof BOT_SKIP_REASONS[number];

/** What `timber __app-bot check` found for one bot, with whether the bot is approved and on here. */
export type BotCheck =
	| {
		outcome: "found" | "none";
		bot: string;
		digest: string;
		workflowDigest: string;
		/** Issues a take may claim, newest first. Empty for a notify bot. */
		candidates: BotIssue[];
		/** A notify bot's matching issues, newest first. */
		matches: BotIssue[];
		skipped: { key: string; reason: BotSkipReason }[];
		/** More issues matched than the 100 Timber read. */
		truncated: boolean;
		approval: BotApprovalState;
		on: boolean;
	}
	| { outcome: "failed"; reason: BotFailureReason; message: string };

/** How one issue update went, part by part, as Timber reports it. No comment or field value is in it. */
export interface IssueUpdateDetail {
	key: string;
	tracker: BotTracker | null;
	status: { outcome: "moved" | "already-there" | "already-further" | "no-transition" | "not-asked" | "not-attempted"; name: string | null };
	labels: { added: string[]; removed: string[] };
	comment: "added" | "not-asked" | "not-attempted";
	fields: { name: string; outcome: "set" | "unknown-field" | "unsupported-type" | "unknown-user" | "not-attempted" }[];
	/**
	 * How `--assignee` went. `id` is the person asked for, `me` resolved once
	 * read, and null for `none` or when not asked. A Timber older than the
	 * option prints no such part, which reads as `not-asked`.
	 */
	assignee: { outcome: "set" | "unknown-person" | "not-asked" | "not-attempted"; id: string | null };
	/** How `--priority` went: `name` is the tracker's spelling when known, else as asked; null when not asked. */
	priority: { outcome: "set" | "unknown-priority" | "not-asked" | "not-attempted"; name: string | null };
	/** How `--sprint` went: `name` is the current sprint's once read; null for `none`, before the read, or when not asked. */
	sprint: { outcome: "set" | "no-sprint" | "not-asked" | "not-attempted"; name: string | null };
	/** How `--milestone` went: the ID as asked (null for `none` or when not asked), and the milestone's name once read. */
	milestone: { outcome: "set" | "unknown-milestone" | "not-asked" | "not-attempted"; id: string | null; name: string | null };
}

/** What one `timber __app-issue-update` did. A failed update may have written the parts `detail` says ran. */
export type IssueUpdateResult =
	| ({ outcome: "updated" } & IssueUpdateDetail)
	| { outcome: "failed"; reason: BotFailureReason; message: string; detail: IssueUpdateDetail | null };

/**
 * A change to one tracker issue. Leave a part out to leave it as it is.
 * `close` closes a GitHub issue before setting its status, for the done
 * event; it needs `status`. `anyDirection` lets the status move backward,
 * for the issues board, which has no Undo; bots never set it, so their
 * moves never go backward. Field values may be Markdown (Jira rich text) or
 * a person (`me` or a display name).
 */
export interface IssueUpdate {
	tracker?: BotTracker | null;
	status?: string | null;
	close?: boolean;
	anyDirection?: boolean;
	addLabels?: readonly string[];
	removeLabels?: readonly string[];
	fields?: Readonly<Record<string, string>>;
	comment?: string | null;
	/**
	 * Who the issue is assigned to after the update, replacing everyone
	 * assigned: `me`, `none`, or a person's ID from `listIssuePeople`.
	 * Timber checks its shape for the tracker.
	 */
	assignee?: string;
	/** A priority name, as `__app-issue --details` reports one. Timber has no `none`. */
	priority?: string;
	/** `current` puts the issue in the current sprint; `none` takes it out of every sprint. */
	sprint?: IssueSprintChange;
	/** A milestone ID from `listMilestones`, or `none` to remove it. */
	milestone?: string;
}

/** The priority, sprint, and milestone parts of an update that asked for none of them, as Timber reports such an update. */
export const FIELD_PARTS_NOT_ASKED: Pick<IssueUpdateDetail, "priority" | "sprint" | "milestone"> = {
	priority: { outcome: "not-asked", name: null },
	sprint: { outcome: "not-asked", name: null },
	milestone: { outcome: "not-asked", id: null, name: null },
};

/** What `--sprint` takes. */
export const SPRINT_CHANGES = ["current", "none"] as const;
export type IssueSprintChange = typeof SPRINT_CHANGES[number];

/** What one `timber __app-bot take` did. */
export type BotTake =
	| { outcome: "taken"; bot: string; key: string; worktree: { path: string; branch: string }; setupSkipped: boolean; update: IssueUpdateResult | null }
	| { outcome: "already-claimed"; bot: string; key: string }
	/** The file or its workflow settings changed since they were approved. Nothing was read or written. */
	| { outcome: "stale-digest"; bot: string; key: string; message: string }
	/** The bot is off here, or was never approved. Timber was not run. */
	| { outcome: "not-approved"; message: string }
	/**
	 * `worktree` is the worktree take created and kept, if any. `released`:
	 * take removed its own claim. A `stopped` take may have left its claim, so
	 * put the issue on the skip list.
	 */
	| { outcome: "failed"; reason: BotFailureReason; message: string; worktree: { path: string; branch: string } | null; released: boolean; update: IssueUpdateResult | null };

/**
 * How to take one issue. `slack`: take it with `--slack`, though it does not
 * match the bot's trigger, as for an issue made from a Slack message; Timber
 * allows it only for a bot whose `slack.mode` is `issue`. `issue`: its title
 * and link, kept with the worktree when no check offered the issue, as none
 * does for a Slack-made one.
 */
export interface TakeBotOptions {
	slack?: boolean;
	issue?: { title: string; url: string };
}

/** Whether a value has the shape of take options. */
export function isTakeBotOptions(value: unknown): value is TakeBotOptions {
	if (!isFields(value)) return false;
	const { slack, issue } = value;
	if (!(slack === undefined || typeof slack === "boolean")) return false;
	return issue === undefined || (isFields(issue) && typeof issue.title === "string" && typeof issue.url === "string");
}

export interface BotPullRequest {
	number: number;
	url: string;
	mergeCommit: string | null;
}

/** Whether a bot's merged pull request holds what it changed, as `timber __app-bot verify` says. */
export type BotVerify =
	| { outcome: "verified"; pullRequest: BotPullRequest & { mergeCommit: string } }
	| { outcome: "mismatch"; pullRequest: BotPullRequest & { mergeCommit: string }; mismatched: { path: string; expected: "content" | "deleted" }[] }
	/** No pull request yet (`pullRequest` null), or it is open or closed without merging. Ask again later. */
	| { outcome: "not-merged"; pullRequest: BotPullRequest | null }
	| { outcome: "failed"; reason: BotFailureReason; message: string; pullRequest: BotPullRequest | null };

/** What New bot answers: the new file's absolute path, or why there is none. */
export type BotNewResult = { ok: true; path: string } | { ok: false; message: string };

/** What saving an approval or the on switch answers. */
export type BotSettingResult = { ok: true } | { ok: false; message: string };

// ---------------------------------------------------------------------------
// Arguments

const isFilled = (value: unknown): value is string => typeof value === "string" && value !== "";
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isOneOf = <Value extends string>(values: readonly Value[], value: unknown): value is Value => typeof value === "string" && (values as readonly string[]).includes(value);
const DIGEST = /^[0-9a-f]{64}$/;

/** Whether a value is a digest as Timber prints one: 64 lowercase hex characters. */
export const isBotDigest = (value: unknown): value is string => typeof value === "string" && DIGEST.test(value);

/**
 * Whether a value can be passed as an operand: text with no NUL. Operands
 * always follow `--`, so one starting with `-` never reads as an option;
 * whether it is a valid name or key is Timber's to say.
 */
export const isBotOperand = (value: unknown): value is string => isFilled(value) && !value.includes("\0");

/** Everything after `timber` that writes a bot file from a template. */
export function botNewArguments(template: string, name: string): string[] {
	return ["__app-bot", "new", "--", template, name];
}

/** Everything after `timber` that checks a bot, leaving out the keys in `skip`. */
export function botCheckArguments(name: string, skip: readonly string[]): string[] {
	return ["__app-bot", "check", ...skip.map(key => `--skip=${key}`), "--", name];
}

/**
 * Everything after `timber` that takes one issue for a bot with the approved
 * pair of digests. With `slack`, an issue that does not match the bot's
 * trigger, such as one made from a Slack message, is taken too; Timber
 * allows it only for a bot whose `slack.mode` is `issue`.
 */
export function botTakeArguments(name: string, key: string, approved: { digest: string; workflowDigest: string }, slack = false): string[] {
	return ["__app-bot", "take", `--digest=${approved.digest}`, `--workflow-digest=${approved.workflowDigest}`, ...(slack ? ["--slack"] : []), "--", name, key];
}

/** Everything after `timber` that verifies the merged pull request of a bot's worktree. */
export function botVerifyArguments(name: string, worktree: string): string[] {
	return ["__app-bot", "verify", "--", name, worktree];
}

/**
 * Everything after `timber` that changes one issue. Each value is joined to
 * its option with `=`, and the key follows `--`, so no value reads as an
 * option. Fields keep their order.
 */
export function issueUpdateArguments(key: string, update: IssueUpdate): string[] {
	return ["__app-issue-update", ...issueUpdateOptions(update, false), "--", key];
}

/** The status options of an update: the status, then `--close` and `--any-direction`, which go with it. */
function statusOptions(update: IssueUpdate): string[] {
	const options = typeof update.status === "string" ? [`--status=${update.status}`] : [];
	if (update.close === true) options.push("--close");
	if (update.anyDirection === true) options.push("--any-direction");
	return options;
}

/** The options the issues board sets, in the order Timber writes them: assignee, priority, sprint, then milestone. */
const BOARD_OPTIONS = ["assignee", "priority", "sprint", "milestone"] as const;

/** The board's options of an update, each value as given. */
const boardOptions = (update: IssueUpdate) => BOARD_OPTIONS.flatMap(name => typeof update[name] === "string" ? [`--${name}=${update[name]}`] : []);

/** The options of an update; with `hidden`, comment and field values are left out, for the command shown. */
function issueUpdateOptions(update: IssueUpdate, hidden: boolean): string[] {
	const options: string[] = [];
	if (update.tracker) options.push(`--tracker=${update.tracker}`);
	options.push(...statusOptions(update));
	for (const label of update.addLabels ?? []) options.push(`--add-label=${label}`);
	for (const label of update.removeLabels ?? []) options.push(`--remove-label=${label}`);
	options.push(...boardOptions(update));
	for (const [name, value] of Object.entries(update.fields ?? {})) options.push(hidden ? `--field=${name}=<value>` : `--field=${name}=${value}`);
	if (typeof update.comment === "string") options.push(hidden ? "--comment=<comment>" : `--comment=${update.comment}`);
	return options;
}

/**
 * The command an update runs, as it is shown before it runs: comment and
 * field values are left out, since they can be long and are never shown or
 * logged by the app.
 */
export function issueUpdateCommand(key: string, update: IssueUpdate): string {
	const hidden = [...Object.keys(update.fields ?? {}).map(name => `--field=${name}=<value>`), "--comment=<comment>"];
	return describePlainCommand(["timber", "__app-issue-update", ...issueUpdateOptions(update, true), "--", key], hidden);
}

/** The command a bot action runs, as it is shown. */
export const botCommand = (args: readonly string[]) => describePlainCommand(["timber", ...args], ["<name>"]);

/** Whether an optional text of an update is left out, null, or text. */
const isAbsentOrText = (value: unknown) => value === undefined || value === null || typeof value === "string";

/** Whether an update's fields are left out, or text under names that are not empty and hold no `=`. */
function isUpdateFields(fields: unknown): boolean {
	if (fields === undefined) return true;
	if (!isFields(fields) || !Object.values(fields).every(text => typeof text === "string")) return false;
	return !Object.keys(fields).some(name => name === "" || name.includes("="));
}

/**
 * Whether a value has the shape of an update, with no NUL anywhere and no
 * `=` in a field name, since the name ends at the first `=`. Whether it asks
 * for anything, and `close` without `status`, are Timber's to refuse.
 */
export function isIssueUpdate(value: unknown): value is IssueUpdate {
	if (!isFields(value)) return false;
	const { tracker, status, close, anyDirection, addLabels, removeLabels, fields, comment, assignee, priority, sprint, milestone } = value;
	const labels = (list: unknown) => list === undefined || (Array.isArray(list) && list.every(isBotOperand));
	if (!(tracker === undefined || tracker === null || isOneOf(BOT_TRACKERS, tracker))) return false;
	if (!isAbsentOrText(status)) return false;
	const isFlag = (flag: unknown) => flag === undefined || typeof flag === "boolean";
	if (!isFlag(close) || !isFlag(anyDirection) || !labels(addLabels) || !labels(removeLabels)) return false;
	if (!isUpdateFields(fields) || !isAbsentOrText(comment)) return false;
	if (![assignee, priority, milestone].every(text => text === undefined || isBotOperand(text))) return false;
	if (!(sprint === undefined || isOneOf(SPRINT_CHANGES, sprint))) return false;
	const texts = [status, comment, ...Object.keys(fields ?? {}), ...Object.values((fields ?? {}) as Fields)].filter((text): text is string => typeof text === "string");
	return !texts.some(text => text.includes("\0"));
}

// ---------------------------------------------------------------------------
// Placeholders

/** Timber's pattern for a placeholder: braces around anything but braces and line breaks. */
const PLACEHOLDER = /\{[^{}\n]*\}/gu;

/** The values an event fills in. Null is a value not known yet, such as the pull request on `claimed`. */
export interface PlaceholderValues {
	bot: string;
	issueKey: string;
	branch: string | null;
	prUrl: string | null;
	machine: string;
}

/**
 * Fill the placeholders of a comment or field value, as Timber does: in one
 * pass, so a value that holds `{machine}` is never filled again. A
 * placeholder with no value, or one Timber does not know (a valid file has
 * none), becomes empty. For the `pr` and `done` events the app sends; Timber
 * fills `claimed` itself.
 */
export function fillPlaceholders(text: string, values: PlaceholderValues): string {
	const known: Record<string, string | null> = {
		"{bot}": values.bot,
		"{issue.key}": values.issueKey,
		"{worktree.branch}": values.branch,
		"{pr.url}": values.prUrl,
		"{machine}": values.machine,
	};
	return text.replace(PLACEHOLDER, match => (Object.hasOwn(known, match) ? known[match] : null) ?? "");
}

// ---------------------------------------------------------------------------
// The prompt

/** The line a `pr` bot's prompt ends with, so the agent leaves commits for the pull request. */
export const BOT_COMMIT_LINE = "Commit your work when you are finished.";

/**
 * What a bot's agent is sent for an issue: the bot's instructions, a blank
 * line, the issue's key and title, its link, and at the `pr` level a line
 * asking the agent to commit. Instructions that are empty (a notify bot's)
 * leave only the issue.
 */
export function botPrompt(settings: Pick<BotSettings, "level" | "instructions">, issue: BotIssue): string {
	const parts = [`${issue.key}: ${issue.title}\n${issue.url}`];
	if (settings.instructions.trim() !== "") parts.unshift(settings.instructions);
	if (settings.level === "pr") parts.push(BOT_COMMIT_LINE);
	return parts.join("\n\n");
}

// ---------------------------------------------------------------------------
// Pull requests and done

/**
 * The pull request a `pr` bot opens for a worktree with `timber pr`: titled
 * `<key>: <title>` (the key alone when no title was kept), its body linking
 * the issue and naming the bot, draft as the bot says, into the base Timber
 * saved, with no reviewers. The body does not close the issue on merge: the
 * `done` event does, and only once the merge is verified.
 */
export function botPullRequestRequest(repository: string, link: Pick<BotWorktree, "worktree" | "bot" | "key" | "title" | "url">, settings: Pick<BotSettings, "draft">): CreatePullRequestRequest {
	const title = link.title.trim() === "" ? link.key : `${link.key}: ${link.title}`;
	const issue = link.url === "" ? `Issue ${link.key}.` : `Issue ${link.key}: ${link.url}`;
	return { repository, worktree: link.worktree, title, body: `${issue}\n\nOpened by the Timber bot ${link.bot}.`, base: null, draft: settings.draft, reviewers: [] };
}

/**
 * The issue update a bot's `pr` or `done` event sends, with its placeholders
 * filled, or null when the event changes nothing. At `done` a status also
 * closes a GitHub issue (`--close`), which Jira and Linear ignore, since
 * their done statuses close it.
 */
export function botEventUpdate(settings: Pick<BotSettings, "tracker" | "events">, link: Pick<BotWorktree, "bot" | "key" | "branch">, event: "pr" | "done", filled: { prUrl: string | null; machine: string }): IssueUpdate | null {
	const values: PlaceholderValues = { bot: link.bot, issueKey: link.key, branch: link.branch, ...filled };
	const { status, fields, comment } = settings.events[event];
	const names = Object.keys(fields);
	if (status === null && comment === null && names.length === 0) return null;
	return {
		tracker: settings.tracker,
		...(status === null ? {} : { status }),
		...(event === "done" && status !== null ? { close: true } : {}),
		...(names.length === 0 ? {} : { fields: Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, fillPlaceholders(value, values)])) }),
		...(comment === null ? {} : { comment: fillPlaceholders(comment, values) }),
	};
}

/**
 * Whether the `done` event counts as sent, so it is never sent again: it
 * changed nothing, it worked, the app stopped it, a part of it ran, or the
 * tracker stopped answering after the status was read, when a write may
 * have landed. Only a failure before any write is tried again, which never
 * adds the comment twice, since Timber writes it last and stops at the
 * first failure. An event with a comment and no status that went offline
 * cannot tell, and is tried again: a comment twice is better than a done
 * issue never marked.
 */
export function botEventSent(update: IssueUpdateResult | null): boolean {
	if (update === null || update.outcome === "updated" || update.reason === "stopped") return true;
	const detail = update.detail;
	if (detail === null) return false;
	if (update.reason === "offline" && ["moved", "already-there", "already-further"].includes(detail.status.outcome)) return true;
	return detail.status.outcome === "moved" || detail.labels.added.length > 0 || detail.labels.removed.length > 0 || detail.comment === "added" || detail.fields.some(field => field.outcome === "set");
}

/** A worktree a bot took, by its registered path, in a repository from the list. */
export interface BotWorktreeRequest {
	repository: string;
	worktree: string;
}

/**
 * What opening a `pr` bot's pull request came to. `opened`: Timber created
 * it, or one from the branch into the same base was open already
 * (`created` false), and `update` is how the `pr` event went, or null when
 * the event changes nothing. `no-commits`: the worktree has no commits
 * ahead of its base, so Timber was not run.
 */
export type BotPullRequestResult =
	| { outcome: "opened"; pullRequest: { number: number; url: string }; created: boolean; update: IssueUpdateResult | null }
	| { outcome: "no-commits"; message: string }
	| { outcome: "failed"; message: string };

/**
 * What checking a `pr` bot's merge came to. `done`: verified, and `update`
 * is how the `done` event went, or null when it changes nothing.
 * `mismatch`: merged without every change; nothing was written.
 * `not-merged`: ask again later.
 */
export type BotFinishResult =
	| { outcome: "done"; pullRequest: BotPullRequest; update: IssueUpdateResult | null }
	| { outcome: "mismatch"; pullRequest: BotPullRequest; mismatched: { path: string; expected: "content" | "deleted" }[] }
	| { outcome: "not-merged" }
	| { outcome: "failed"; message: string };

// ---------------------------------------------------------------------------
// Approvals

/** The approved pair of digests of a bot. */
export interface BotDigests {
	digest: string;
	workflowDigest: string;
}

/** One bot as the person left it on this machine: on or off, and the pair approved last, if any. */
export interface SavedBot {
	bot: string;
	on: boolean;
	approved: BotDigests | null;
}

/**
 * Bots turned on or approved on this machine, kept app-side by the primary
 * checkout of the repository, one entry per bot name, most recently changed
 * last. A file or `.timber.toml` that changed has another digest, so the bot
 * waits for approval again.
 */
export type BotApprovals = Readonly<Record<string, readonly SavedBot[]>>;

/** The most bots kept for one repository, as for chop approvals. The oldest go first. */
export const BOT_APPROVAL_LIMIT = 200;

/** The saved entry of a bot, or null. */
export function savedBot(approvals: BotApprovals, repository: string, bot: string): SavedBot | null {
	return approvals[repository]?.find(entry => entry.bot === bot) ?? null;
}

/** Whether a bot with these digests may run as it is now (see `BotApprovalState`). */
export function botApproval(approvals: BotApprovals, repository: string, bot: string, digest: string, workflowDigest: string): BotApprovalState {
	if (!isBotDigest(digest) || !isBotDigest(workflowDigest)) return "cannot-approve";
	const approved = savedBot(approvals, repository, bot)?.approved;
	return approved?.digest === digest && approved.workflowDigest === workflowDigest ? "approved" : "needs-approval";
}

/** The approvals with one bot's entry changed and moved last. An entry neither on nor approved is dropped. */
function withSaved(approvals: BotApprovals, repository: string, bot: string, change: (entry: SavedBot) => SavedBot): Record<string, SavedBot[]> {
	const next: Record<string, SavedBot[]> = Object.fromEntries(Object.entries(approvals).map(([key, entries]) => [key, entries.map(entry => structuredClone(entry))]));
	const entries = next[repository] ?? [];
	const changed = change(entries.find(entry => entry.bot === bot) ?? { bot, on: false, approved: null });
	const kept = entries.filter(entry => entry.bot !== bot);
	if (changed.on || changed.approved !== null) kept.push(changed);
	if (kept.length > 0) next[repository] = kept.slice(-BOT_APPROVAL_LIMIT);
	else delete next[repository];
	return next;
}

/** The approvals with this pair approved for a bot. Whether it is on stays as it was. */
export function withBotApproval(approvals: BotApprovals, repository: string, bot: string, digests: BotDigests): Record<string, SavedBot[]> {
	return withSaved(approvals, repository, bot, entry => ({ ...entry, approved: { digest: digests.digest, workflowDigest: digests.workflowDigest } }));
}

/** The approvals with a bot turned on or off. Its approval stays as it was. */
export function withBotEnabled(approvals: BotApprovals, repository: string, bot: string, on: boolean): Record<string, SavedBot[]> {
	return withSaved(approvals, repository, bot, entry => ({ ...entry, on }));
}

/**
 * Entries kept by repository in a settings file: each one `read` accepts, by
 * repository, the later of two with the same `same` key, at most `limit`, the
 * oldest dropped first. A repository left with none has no entry.
 */
export function readByRepository<Entry>(value: unknown, readOne: (entry: unknown) => Entry | null, same: (one: Entry, other: Entry) => boolean, limit: number): Record<string, Entry[]> {
	if (!isFields(value)) return {};
	const kept: Record<string, Entry[]> = {};
	for (const [repository, entries] of Object.entries(value)) {
		if (repository === "" || !Array.isArray(entries)) continue;
		const read: Entry[] = [];
		for (const entry of entries) {
			const known = readOne(entry);
			if (known === null) continue;
			const at = read.findIndex(other => same(other, known));
			if (at !== -1) read.splice(at, 1);
			read.push(known);
		}
		if (read.length > 0) kept[repository] = read.slice(-limit);
	}
	return kept;
}

function readSavedBot(entry: unknown): SavedBot | null {
	if (!isFields(entry) || !isFilled(entry.bot) || typeof entry.on !== "boolean") return null;
	const { approved } = entry;
	let pair: BotDigests | null = null;
	if (approved !== null) {
		if (!isFields(approved) || !isBotDigest(approved.digest) || !isBotDigest(approved.workflowDigest)) return null;
		pair = { digest: approved.digest, workflowDigest: approved.workflowDigest };
	}
	return entry.on || pair !== null ? { bot: entry.bot, on: entry.on, approved: pair } : null;
}

/** The approvals from a settings file. An entry that cannot be read is dropped on its own; a name kept twice keeps the later one. */
export function readBotApprovals(value: unknown): Record<string, SavedBot[]> {
	return readByRepository(value, readSavedBot, (one, other) => one.bot === other.bot, BOT_APPROVAL_LIMIT);
}

/** Timber's entries with whether each is approved and on here. */
export function withApprovals(entries: readonly BotEntry[], approvals: BotApprovals, repository: string): ListedBot[] {
	return entries.map(entry => ({
		...structuredClone(entry),
		approval: entry.settings === null ? "cannot-approve" : botApproval(approvals, repository, entry.name, entry.digest, entry.workflowDigest),
		on: savedBot(approvals, repository, entry.name)?.on ?? false,
	}));
}

// ---------------------------------------------------------------------------
// Bot worktrees and skip lists

/**
 * A worktree a bot took an issue into on this machine: its absolute path and
 * branch as Timber gave them, the bot, the issue as the bot's last check read
 * it, and whether the bot's agent was started in it. Written by the main
 * process when a take reports the worktree, never from the window, so the
 * prompt typed into the agent holds only what Timber printed.
 */
export interface BotWorktree {
	worktree: string;
	branch: string;
	bot: string;
	key: string;
	title: string;
	url: string;
	started: boolean;
	/**
	 * At the `pr` level, the link of the pull request the app opened, or
	 * found open, for the worktree. Absent until then, and in records saved
	 * before the app opened pull requests.
	 */
	pullRequest?: string;
	/** The merge of that pull request was verified and the `done` event was sent, or may have been in part. Absent until then. */
	done?: true;
}

/**
 * The worktrees bots took on this machine, kept app-side by the primary
 * checkout, oldest first, so a restart keeps each worktree's bot badge, what
 * counts against its bot's cap, and a staged worktree's Start agent. A
 * worktree is listed once.
 */
export type BotWorktrees = Readonly<Record<string, readonly BotWorktree[]>>;

/** The most bot worktrees, and skipped issues, kept for one repository. The oldest go first. */
const BOT_WORKTREE_LIMIT = 200;

const cloneRecord = <Entry extends object>(links: Readonly<Record<string, readonly Entry[]>>): Record<string, Entry[]> =>
	Object.fromEntries(Object.entries(links).map(([key, entries]) => [key, entries.map(entry => ({ ...entry }))]));

/** The links with one more, in place of an earlier link of the same worktree. */
export function withBotWorktree(links: BotWorktrees, repository: string, link: BotWorktree): Record<string, BotWorktree[]> {
	const next = cloneRecord(links);
	const kept = (next[repository] ?? []).filter(entry => entry.worktree !== link.worktree);
	kept.push(botWorktreeOf(link));
	next[repository] = kept.slice(-BOT_WORKTREE_LIMIT);
	return next;
}

/** The links with a worktree's agent marked as started. Unchanged when the worktree has no link. */
export function withBotWorktreeStarted(links: BotWorktrees, repository: string, worktree: string): Record<string, BotWorktree[]> {
	return withBotWorktreeChange(links, repository, worktree, { started: true });
}

/** The links with a field of one worktree's link changed. Unchanged when the worktree has no link. */
function withBotWorktreeChange(links: BotWorktrees, repository: string, worktree: string, change: Partial<BotWorktree>): Record<string, BotWorktree[]> {
	const next = cloneRecord(links);
	const kept = next[repository];
	if (kept !== undefined) next[repository] = kept.map(entry => entry.worktree === worktree ? { ...entry, ...change } : entry);
	return next;
}

/** The links with the pull request a worktree's bot opened, or found open. */
export const withBotWorktreePullRequest = (links: BotWorktrees, repository: string, worktree: string, url: string) => withBotWorktreeChange(links, repository, worktree, { pullRequest: url });

/** The links with a worktree's work marked done: its merge verified and the `done` event sent. */
export const withBotWorktreeDone = (links: BotWorktrees, repository: string, worktree: string) => withBotWorktreeChange(links, repository, worktree, { done: true });

const botWorktreeOf = (link: BotWorktree): BotWorktree => ({
	worktree: link.worktree, branch: link.branch, bot: link.bot, key: link.key, title: link.title, url: link.url, started: link.started,
	...(typeof link.pullRequest === "string" ? { pullRequest: link.pullRequest } : {}),
	...(link.done === true ? { done: true as const } : {}),
});

function readBotWorktree(entry: unknown): BotWorktree | null {
	if (!isFields(entry) || !isBotOperand(entry.worktree) || !isBotOperand(entry.branch) || !isBotOperand(entry.bot) || !isBotOperand(entry.key)) return null;
	const { title, url, started, pullRequest, done } = entry;
	if (typeof title !== "string" || typeof url !== "string" || typeof started !== "boolean") return null;
	// Both are absent in records saved before the app opened pull requests; another value is not one the app wrote.
	if (!(pullRequest === undefined || isWebAddress(pullRequest)) || !(done === undefined || done === true)) return null;
	return botWorktreeOf({ worktree: entry.worktree, branch: entry.branch, bot: entry.bot, key: entry.key, title, url, started, ...(pullRequest === undefined ? {} : { pullRequest }), ...(done === undefined ? {} : { done }) });
}

/** The links from a settings file. An entry that cannot be read is dropped on its own; a worktree kept twice keeps the later one. */
export function readBotWorktrees(value: unknown): Record<string, BotWorktree[]> {
	return readByRepository(value, readBotWorktree, (one, other) => one.worktree === other.worktree, BOT_WORKTREE_LIMIT);
}

/** An issue a bot leaves out of its checks on this machine until the person presses Retry. */
export interface BotSkip {
	bot: string;
	key: string;
}

/**
 * Each repository's skipped issues, by primary checkout, oldest first. Kept
 * app-side, so a failing issue is never taken again after a restart.
 */
export type BotSkips = Readonly<Record<string, readonly BotSkip[]>>;

const sameSkip = (one: BotSkip, other: BotSkip) => one.bot === other.bot && one.key === other.key;

/** The skip lists with an issue on a bot's, once. */
export function withBotSkip(skips: BotSkips, repository: string, skip: BotSkip): Record<string, BotSkip[]> {
	const next = cloneRecord(skips);
	const kept = (next[repository] ?? []).filter(entry => !sameSkip(entry, skip));
	kept.push({ bot: skip.bot, key: skip.key });
	next[repository] = kept.slice(-BOT_WORKTREE_LIMIT);
	return next;
}

/** The skip lists without an issue on a bot's. A repository left with none has no entry. */
export function withoutBotSkip(skips: BotSkips, repository: string, skip: BotSkip): Record<string, BotSkip[]> {
	const next = cloneRecord(skips);
	const kept = (next[repository] ?? []).filter(entry => !sameSkip(entry, skip));
	if (kept.length > 0) next[repository] = kept;
	else delete next[repository];
	return next;
}

const readBotSkip = (entry: unknown): BotSkip | null => isFields(entry) && isBotOperand(entry.bot) && isBotOperand(entry.key) ? { bot: entry.bot, key: entry.key } : null;

/** The skip lists from a settings file. An entry that cannot be read is dropped on its own. */
export function readBotSkips(value: unknown): Record<string, BotSkip[]> {
	return readByRepository(value, readBotSkip, sameSkip, BOT_WORKTREE_LIMIT);
}

/** What the app keeps about a repository's bots on this machine, apart from approvals: the worktrees they took and each bot's skip list. Read without Timber. */
export interface BotRecords {
	worktrees: BotWorktree[];
	/** Each bot's skipped issue keys by its name, oldest first. */
	skip: Record<string, string[]>;
}

/** One repository's records from the saved links and skip lists. */
export function botRecordsOf(links: BotWorktrees, skips: BotSkips, repository: string): BotRecords {
	const skip: Record<string, string[]> = {};
	for (const entry of skips[repository] ?? []) (skip[entry.bot] ??= []).push(entry.key);
	return { worktrees: (links[repository] ?? []).map(botWorktreeOf), skip };
}

/** A request to start the agent of the bot that took a worktree, with the bot's prompt for its issue. The main process reads everything else. */
export interface StartBotAgentRequest {
	repository: string;
	worktree: string;
	cols: number;
	rows: number;
	/** The person pressed Start agent. Absent, the bot starts it by itself, which the provider rules may refuse (issue 1254). */
	byPerson?: true;
}

/** Why a bot's agent cannot start: the agent it names is not saved, or, naming none, there is no default agent. Said the same by the main process and the mock. */
function noBotAgent(bot: string, named: string | null, why: NoDefaultAgent): string {
	if (named !== null) return `${bot} names the agent ${named}, which is not in Settings, Agents. No agent started.`;
	if (typeof why === "object") return `${describeMissingPick(why)}, so ${bot} has no agent to start. No agent started.`;
	if (why === "none-saved") return `No agent is saved in Settings, Agents, so ${bot} has no agent to start. No agent started.`;
	if (why === "not-known") return `The app has not found out yet which agents are installed, so ${bot} started no agent. Try Start agent again.`;
	return `None of the agents in Settings, Agents was found, so ${bot} has no agent to start. No agent started.`;
}

/**
 * The agent a bot starts: the one it names, found in Settings or none, never
 * another; or, naming none, the default agent (`defaultAgent`).
 */
export function botAgent(bot: string, named: string | null, agents: readonly AgentSetting[], locations: readonly AgentLocation[] | null, pick: RepositoryPick): { ok: true; agent: AgentSetting } | { ok: false; message: string } {
	const agent = named === null ? defaultAgent(agents, locations, pick) : findAgent(agents, named);
	return agent === null ? { ok: false, message: noBotAgent(bot, named, whyNoDefaultAgent(agents, locations, pick)) } : { ok: true, agent };
}

/** Why a bot item needs the person. */
const BOT_ITEM_KINDS = ["staged", "notify", "no-commits", "mismatch", "pr-closed", "take-failed"] as const;
export type BotItemKind = typeof BOT_ITEM_KINDS[number];

/**
 * One thing a bot did that needs the person and has no session to show it:
 * a staged worktree waiting for its agent, a notify match, a pull request
 * with no commits, a merge that does not hold what it should, a pull request
 * closed without merging, or a take that failed. `key` is the issue's key,
 * `url` its link, and `worktree` the worktree's registered path, when there
 * is one. `detail` is said under the item, such as the issue's title or the
 * paths that differ.
 */
export interface BotItem {
	bot: string;
	key: string;
	kind: BotItemKind;
	detail: string;
	worktree: string | null;
	url: string;
}

// ---------------------------------------------------------------------------
// Readers

/**
 * What Commander, and Timber's own action check, say when this Timber has no
 * such command, action, or option. Released Timber 0.2.0 has neither
 * `__app-bot` nor `__app-issue-update`, and builds between had `__app-bot`
 * with fewer actions.
 */
const UNKNOWN_TO_TIMBER = /^error: (unknown command '(__app-bot|__app-issue-update)'|unknown option '--(skip|digest|workflow-digest|close|field|add-label|remove-label|comment|status|tracker)|Unknown __app-bot action)/m;

/** Whether what Timber printed says it has no such command: exit 1, nothing on standard output, and Commander's words. */
export function isBotCommandUnknown(stdout: string, stderr: string, exitCode: number | null): boolean {
	return exitCode === 1 && stdout.trim() === "" && UNKNOWN_TO_TIMBER.test(stderr);
}

/** What a Timber older than `__app-issue-update --assignee` prints: nothing on standard output, and Commander's words. */
const UNKNOWN_ASSIGNEE = /^error: unknown option '--assignee/m;

/** What the app says for a Timber without `__app-issue-update --assignee`. Nothing was written: Commander refuses before any request. */
export const UNSUPPORTED_ASSIGNEE_MESSAGE = "This Timber cannot assign issues. A Timber built from its main branch can. Nothing was changed.";

/** What a Timber older than `__app-issue-update --priority`, `--sprint`, and `--milestone` prints, such as 0.4.0: nothing on standard output, and Commander's words. */
const UNKNOWN_FIELD_OPTION = /^error: unknown option '--(priority|sprint|milestone)/m;

/** What the app says for a Timber without `--priority`, `--sprint`, and `--milestone`. Nothing was written: Commander refuses before any request. */
export const UNSUPPORTED_FIELDS_MESSAGE = "This Timber cannot set an issue's priority, sprint, or milestone. Timber 0.5.0 or newer can. Nothing was changed.";

/** What the app says for a Timber without a bot command. */
export const UNSUPPORTED_BOTS_MESSAGE = "The Timber found has no bots for apps. Install a newer Timber.";

/** Whether what Timber printed is Commander refusing an option this Timber does not have: exit 1, nothing on standard output, and its words. */
const isOptionUnknown = (option: string, stdout: string, stderr: string, exitCode: number | null) =>
	exitCode === 1 && stdout.trim() === "" && stderr.split(/\r?\n/).some(line => line.startsWith(`error: unknown option '${option}'`));

/** Whether this Timber lists no answer bots, being older than `slack` blocks, such as 0.4.0. Its plain list is read instead. */
export const isAnswerBotsUnknown = (stdout: string, stderr: string, exitCode: number | null) => isOptionUnknown("--with-answer-bots", stdout, stderr, exitCode);

/** Whether this Timber lists no watch bots, being older than `watch` blocks, such as 0.5.10. The list without them is read instead. */
export const isWatchBotsUnknown = (stdout: string, stderr: string, exitCode: number | null) => isOptionUnknown("--with-watch-bots", stdout, stderr, exitCode);

/** Whether this Timber cannot take a Slack-made issue, being older than `take --slack`, such as 0.4.0. */
export const isTakeSlackUnknown = (stdout: string, stderr: string, exitCode: number | null) => isOptionUnknown("--slack", stdout, stderr, exitCode);

/** What the app says for a Timber without `take --slack`. Nothing was claimed: Commander refuses before any request. */
export const UNSUPPORTED_SLACK_TAKE_MESSAGE = "This Timber cannot take an issue made from a Slack message. Timber 0.5.0 or newer can. Nothing was taken.";

/** A Timber older than `--any-direction`, such as 0.4.0, rejects the option with no record. */
const ANY_DIRECTION_UNKNOWN_TO_TIMBER = /^error: unknown option '--any-direction'/m;

/** Whether what Timber printed says it has no `--any-direction`: exit 1, nothing on standard output, and Commander's words. */
export function isAnyDirectionUnknown(stdout: string, stderr: string, exitCode: number | null): boolean {
	return exitCode === 1 && stdout.trim() === "" && ANY_DIRECTION_UNKNOWN_TO_TIMBER.test(stderr);
}

/** What the issues board says for a Timber that moves an issue only forward. */
export const FORWARD_ONLY_MESSAGE = "This Timber moves an issue only forward, so a move back to an earlier status needs a Timber built from its main branch.";

function readAll<Item>(value: unknown, read: (item: unknown) => Item | null): Item[] | null {
	if (!Array.isArray(value)) return null;
	const items: Item[] = [];
	for (const entry of value) {
		const item = read(entry);
		if (item === null) return null;
		items.push(item);
	}
	return items;
}

const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === "string");
const isWebAddress = (value: unknown): value is string => {
	if (!isFilled(value)) return false;
	try {
		const url = new URL(value);
		return url.protocol === "https:" || url.protocol === "http:";
	} catch {
		return false;
	}
};

function readEvent(value: unknown): BotEvent | null {
	if (!isFields(value) || !isTextOrNull(value.status) || !isTextOrNull(value.comment) || !isFields(value.fields)) return null;
	const fields: Record<string, string> = {};
	for (const [name, text] of Object.entries(value.fields)) {
		if (name === "" || typeof text !== "string") return null;
		fields[name] = text;
	}
	return { status: value.status, fields, comment: value.comment };
}

function readClaim(value: unknown): BotClaim | null {
	if (!isFields(value)) return null;
	switch (value.kind) {
		case "assignee": return { kind: "assignee" };
		case "none": return { kind: "none" };
		case "label": return isFilled(value.label) ? { kind: "label", label: value.label } : null;
		case "field": return isFilled(value.field) ? { kind: "field", field: value.field } : null;
		default: return null;
	}
}

/**
 * A bot file's `slack` block, or null with none: absent from a Timber older
 * than it. Undefined when it cannot be read. Shapes only: the ID shapes and
 * how many callers there may be are Timber's rules.
 */
function readSlack(value: unknown): BotSlack | null | undefined {
	if (value === undefined || value === null) return null;
	if (!isFields(value) || !isOneOf(SLACK_MODES, value.mode)) return undefined;
	const { mode, app, owner, channels, direct, callers } = value;
	if (!isTextOrNull(app) || !isTextOrNull(owner) || typeof direct !== "boolean" || !isTextList(callers)) return undefined;
	if (!(channels === null || isTextList(channels))) return undefined;
	return { mode, app, owner, channels, direct, callers };
}

/**
 * The level and trigger of a bot: both null for an answer or watch bot and
 * only for one, so a bot the app misread is never checked or taken. Undefined when
 * they cannot be read.
 */
function readLevelAndTrigger(value: Fields, slack: BotSlack | null): Pick<BotSettings, "level" | "trigger"> | undefined {
	if (slack !== null && slack.mode !== "issue") return value.level === null && value.trigger === null ? { level: null, trigger: null } : undefined;
	if (!isOneOf(BOT_LEVELS, value.level)) return undefined;
	const trigger = readTrigger(value.trigger);
	return trigger === null ? undefined : { level: value.level, trigger };
}

/** A valid bot's settings. Types and words only: the ranges are Timber's, except that `everyMs` drives a timer here. */
function readSettings(value: unknown): BotSettings | null {
	if (!isFields(value)) return null;
	const { name, agent, workflow, cap, everyMs, draft, tracker, instructions } = value;
	const slack = readSlack(value.slack);
	if (!isFilled(name) || slack === undefined) return null;
	const levelAndTrigger = readLevelAndTrigger(value, slack);
	if (levelAndTrigger === undefined) return null;
	const claim = readClaim(value.claim);
	if (claim === null || !isTextOrNull(agent) || !isTextOrNull(workflow)) return null;
	if (!isCount(cap) || cap === 0 || !isCount(everyMs) || everyMs === 0 || typeof draft !== "boolean") return null;
	if (!(tracker === null || isOneOf(BOT_TRACKERS, tracker)) || typeof instructions !== "string") return null;
	const events = readEvents(value.events);
	if (events === null) return null;
	const watch = readWatchOf(value.watch, slack);
	if (watch === undefined) return null;
	return { name, ...levelAndTrigger, claim, agent, workflow, cap, everyMs, draft, tracker, events, slack, ...(watch === null ? {} : { watch }), instructions };
}

/** The `watch` record a watch bot has and no other bot does, null without one, undefined when the two disagree or it cannot be read. */
function readWatchOf(value: unknown, slack: BotSlack | null): BotWatch | null | undefined {
	if (slack?.mode !== "watch") return value === undefined ? null : undefined;
	return readWatch(value) ?? undefined;
}

/** A bot's trigger: a label or a status, or both, and maybe a person field. Null when it cannot be read. */
function readTrigger(trigger: unknown): BotSettings["trigger"] | null {
	if (!isFields(trigger)) return null;
	if (!isTextOrNull(trigger.label) || !isTextOrNull(trigger.status) || (trigger.label === null && trigger.status === null)) return null;
	const personField = trigger.personField;
	if (!(personField === null || (isFields(personField) && isFilled(personField.name)))) return null;
	return { label: trigger.label, status: trigger.status, personField: personField === null ? null : { name: (personField as Fields).name as string } };
}

/** A bot's events, each one read. Null when any cannot be read. */
function readEvents(events: unknown): Record<BotEventName, BotEvent> | null {
	if (!isFields(events)) return null;
	const read: Partial<Record<BotEventName, BotEvent>> = {};
	for (const event of BOT_EVENTS) {
		const one = readEvent(events[event]);
		if (one === null) return null;
		read[event] = one;
	}
	return read as Record<BotEventName, BotEvent>;
}

const isDigestOrEmpty = (value: unknown): value is string => value === "" || isBotDigest(value);

function readEntry(value: unknown): BotEntry | null {
	if (!isFields(value) || !isFilled(value.name) || !isFilled(value.path) || !isDigestOrEmpty(value.digest) || !isDigestOrEmpty(value.workflowDigest)) return null;
	const { name, path, digest, workflowDigest } = value;
	if (value.settings === null) {
		// An invalid entry has an error and no settings, never both.
		if (!isFilled(value.error)) return null;
		return { name, path, digest, workflowDigest, settings: null, error: displayText(value.error, 300) };
	}
	if (value.error !== null) return null;
	const settings = readSettings(value.settings);
	// A valid bot always has its file's digest; its workflow digest may be empty (a workflow `.timber.toml` lacks).
	if (settings === null || settings.name !== name || digest === "") return null;
	return { name, path, digest, workflowDigest, settings, error: null };
}

/** The outside of a bot record, read the same way by every reader below. */
type Opened =
	| { ok: true; record: Fields }
	| { ok: false; failure: { reason: BotFailureReason; message: string } };

function open(stdout: string, stderr: string, exitCode: number | null, command: string, consequence: string): Opened {
	const failed = (reason: BotFailureReason, message: string): Opened => ({ ok: false, failure: { reason, message } });
	if (isBotCommandUnknown(stdout, stderr, exitCode)) return failed("unsupported", UNSUPPORTED_BOTS_MESSAGE);
	const explained = () => failed("failed", `${describeFailedRun(command, stderr, exitCode)}${consequence}`);
	if (exitCode !== 0 && exitCode !== 1) return explained();
	const envelope = readEnvelope(stdout, command, SUPPORTED_BOT_SCHEMA_VERSION);
	if (!envelope.ok) {
		if (envelope.problem === "not-json" && exitCode !== 0) return explained();
		return envelope.problem === "version" ? failed("unreadable", envelope.message) : failed("unreadable", `${command} did not answer with a record this app can read: ${envelope.detail}.${consequence}`);
	}
	return { ok: true, record: envelope.record };
}

const unreadable = (command: string, detail: string, consequence = "") => ({ reason: "unreadable" as const, message: `${command} did not answer with a record this app can read: ${detail}.${consequence}` });

/**
 * Read what one run of `timber __app-bot list` printed, with or without
 * `--with-answer-bots` (`command` says which). Exit 0 lists every bot file,
 * invalid ones with their error; exit 1 is a failure with its diagnostic,
 * and lists none. `slack` is whether the record's `features` name `slack`;
 * a Timber older than them prints none.
 */
export function readBotList(stdout: string, stderr: string, exitCode: number | null, command = BOT_LIST_COMMAND): BotRecordList {
	const opened = open(stdout, stderr, exitCode, command, "");
	if (!opened.ok) return opened.failure.reason === "unsupported" ? { state: "unsupported" } : { state: "failed", message: opened.failure.message };
	const { record } = opened;
	const bad = (detail: string): BotRecordList => ({ state: "failed", message: unreadable(command, detail).message });
	if (!isTextOrNull(record.diagnostic)) return bad("its diagnostic is not text");
	if (!(record.features === undefined || isTextList(record.features))) return bad("its features are not a list of names");
	const failed = record.outcome === "failed";
	if (record.outcome !== "found" && !failed) return bad("its outcome is not one this app knows");
	if (failed !== (exitCode === 1) || failed !== (record.diagnostic !== null)) return bad(`its outcome "${String(record.outcome)}" does not go with how it exited or its diagnostic`);
	const bots = readAll(record.bots, readEntry);
	if (bots === null) return bad("a bot in it cannot be read");
	if (failed) {
		if (bots.length > 0) return bad("it lists bots with a failure");
		return { state: "failed", message: `${command} could not read the bots: ${displayText(record.diagnostic as string, 300)}` };
	}
	return { state: "listed", bots, slack: (record.features as string[] | undefined)?.includes("slack") ?? false };
}

/** Read what one run of `timber __app-bot new <template> <name>` printed. */
export function readBotNew(stdout: string, stderr: string, exitCode: number | null, template: string, name: string): BotNewResult {
	const command = botCommand(botNewArguments(template, name));
	const opened = open(stdout, stderr, exitCode, command, " No bot was written.");
	if (!opened.ok) return { ok: false, message: opened.failure.message };
	const { record } = opened;
	const bad = (detail: string): BotNewResult => ({ ok: false, message: unreadable(command, detail, " The bot list shows whether a file was written.").message });
	const { outcome, path, diagnostic } = record;
	if (!isTextOrNull(path) || !isTextOrNull(diagnostic)) return bad("its path or diagnostic is not text");
	if (outcome === "created" && exitCode === 0 && isFilled(path) && diagnostic === null) return { ok: true, path };
	if (outcome === "failed" && exitCode === 1 && path === null && diagnostic !== null) return { ok: false, message: `${displayText(diagnostic, 300)} No bot was written.` };
	return bad(`its outcome "${String(outcome)}" does not go with its other fields`);
}

function readIssue(value: unknown): BotIssue | null {
	if (!isFields(value) || !isFilled(value.key) || typeof value.title !== "string" || !isWebAddress(value.url)) return null;
	return { key: value.key, title: value.title, url: value.url };
}

function readSkipped(value: unknown): { key: string; reason: BotSkipReason } | null {
	if (!isFields(value) || !isFilled(value.key) || !isOneOf(BOT_SKIP_REASONS, value.reason)) return null;
	return { key: value.key, reason: value.reason };
}

/** A tracker failure from a record: its reason and diagnostic, both set. */
function readTrackerFailure(record: Fields): { reason: TrackerReason; diagnostic: string } | null {
	return isOneOf(TRACKER_REASONS, record.reason) && isFilled(record.diagnostic) ? { reason: record.reason, diagnostic: record.diagnostic } : null;
}

/**
 * Read what one run of `timber __app-bot check <name>` printed, about the bot
 * that was asked about. The answer has `approval: "needs-approval"` and
 * `on: false`; the main process fills them in from the saved approvals.
 */
export function readBotCheck(stdout: string, stderr: string, exitCode: number | null, name: string): BotCheck {
	const command = `timber __app-bot check ${name}`;
	const opened = open(stdout, stderr, exitCode, command, "");
	if (!opened.ok) return { outcome: "failed", ...opened.failure };
	const { record } = opened;
	const bad = (detail: string): BotCheck => ({ outcome: "failed", ...unreadable(command, detail) });
	if (record.bot !== name) return bad("it is about another bot");
	const { outcome, digest, workflowDigest, truncated } = record;
	if (outcome === "failed") {
		const failure = readTrackerFailure(record);
		if (exitCode !== 1 || failure === null) return bad("its failure has no reason or does not go with how it exited");
		return { outcome: "failed", reason: failure.reason, message: `${command} failed: ${displayText(failure.diagnostic, 300)}` };
	}
	if (outcome !== "found" && outcome !== "none") return bad("its outcome is not one this app knows");
	if (exitCode !== 0 || record.reason !== null || record.diagnostic !== null) return bad(`its outcome "${outcome}" does not go with how it exited or its reason`);
	if (!isBotDigest(digest) || !isDigestOrEmpty(workflowDigest) || typeof truncated !== "boolean") return bad("its digests cannot be read");
	const candidates = readAll(record.candidates, readIssue);
	const matches = readAll(record.matches, readIssue);
	const skipped = readAll(record.skipped, readSkipped);
	if (candidates === null || matches === null || skipped === null) return bad("an issue in it cannot be read");
	if ((outcome === "found") !== (candidates.length + matches.length > 0)) return bad(`its outcome "${outcome}" does not go with the issues it lists`);
	return { outcome, bot: name, digest, workflowDigest, candidates, matches, skipped, truncated, approval: "needs-approval", on: false };
}

const STATUS_OUTCOMES = ["moved", "already-there", "already-further", "no-transition", "not-asked", "not-attempted"] as const;
const COMMENT_OUTCOMES = ["added", "not-asked", "not-attempted"] as const;
const FIELD_OUTCOMES = ["set", "unknown-field", "unsupported-type", "unknown-user", "not-attempted"] as const;
const ASSIGNEE_OUTCOMES = ["set", "unknown-person", "not-asked", "not-attempted"] as const;

const PRIORITY_OUTCOMES = ["set", "unknown-priority", "not-asked", "not-attempted"] as const;
const SPRINT_OUTCOMES = ["set", "no-sprint", "not-asked", "not-attempted"] as const;
const MILESTONE_OUTCOMES = ["set", "unknown-milestone", "not-asked", "not-attempted"] as const;

/** The record's assignee part; a record without one is from a Timber older than `--assignee`, which was not asked to assign. */
function readAssigneePart(value: unknown): IssueUpdateDetail["assignee"] | null {
	if (value === undefined) return { outcome: "not-asked", id: null };
	return isFields(value) && isOneOf(ASSIGNEE_OUTCOMES, value.outcome) && isTextOrNull(value.id) ? { outcome: value.outcome, id: value.id } : null;
}

/** The record's priority or sprint part, by its outcomes; a record without one is from a Timber older than the option, which was not asked. */
function readNamedPart<Outcome extends string>(value: unknown, outcomes: readonly Outcome[]): { outcome: Outcome | "not-asked"; name: string | null } | null {
	if (value === undefined) return { outcome: "not-asked", name: null };
	return isFields(value) && isOneOf(outcomes, value.outcome) && isTextOrNull(value.name) ? { outcome: value.outcome, name: value.name } : null;
}

/** The record's milestone part; a record without one is from a Timber older than `--milestone`, which was not asked. */
function readMilestonePart(value: unknown): IssueUpdateDetail["milestone"] | null {
	if (value === undefined) return { outcome: "not-asked", id: null, name: null };
	return isFields(value) && isOneOf(MILESTONE_OUTCOMES, value.outcome) && isTextOrNull(value.id) && isTextOrNull(value.name) ? { outcome: value.outcome, id: value.id, name: value.name } : null;
}

/** The parts of a record that a Timber older than them leaves out: the assignee, priority, sprint, and milestone. Null when one cannot be read. */
function readBoardParts(record: Fields): Pick<IssueUpdateDetail, "assignee" | "priority" | "sprint" | "milestone"> | null {
	const assignee = readAssigneePart(record.assignee);
	const priority = readNamedPart(record.priority, PRIORITY_OUTCOMES);
	const sprint = readNamedPart(record.sprint, SPRINT_OUTCOMES);
	const milestone = readMilestonePart(record.milestone);
	if (assignee === null || priority === null || sprint === null || milestone === null) return null;
	return { assignee, priority, sprint, milestone };
}

function readUpdateDetail(record: Fields): IssueUpdateDetail | null {
	const { key, tracker, status, labels, comment } = record;
	if (!isFilled(key) || !(tracker === null || isOneOf(BOT_TRACKERS, tracker))) return null;
	if (!isFields(status) || !isOneOf(STATUS_OUTCOMES, status.outcome) || !isTextOrNull(status.name)) return null;
	if (!isFields(labels) || !isTextList(labels.added) || !isTextList(labels.removed) || !isOneOf(COMMENT_OUTCOMES, comment)) return null;
	const fields = readAll(record.fields, (value: unknown) => isFields(value) && typeof value.name === "string" && isOneOf(FIELD_OUTCOMES, value.outcome) ? { name: value.name, outcome: value.outcome } : null);
	const board = readBoardParts(record);
	if (fields === null || board === null) return null;
	return { key, tracker, status: { outcome: status.outcome, name: status.name }, labels: { added: [...labels.added], removed: [...labels.removed] }, comment, fields, ...board };
}

/**
 * Read one issue update record, without its exit code: the one
 * `__app-issue-update` printed, or the `update` inside a take record. Null
 * when it cannot be read.
 */
export function readIssueUpdateRecord(value: unknown, command: string): IssueUpdateResult | null {
	if (!isFields(value) || value.schemaVersion !== SUPPORTED_BOT_SCHEMA_VERSION) return null;
	const detail = readUpdateDetail(value);
	if (detail === null) return null;
	if (value.outcome === "updated") return value.reason === null && value.diagnostic === null ? { outcome: "updated", ...detail } : null;
	if (value.outcome !== "failed") return null;
	const failure = readTrackerFailure(value);
	if (failure === null) return null;
	return { outcome: "failed", reason: failure.reason, message: `${command} failed: ${displayText(failure.diagnostic, 300)}`, detail };
}

/** Read what one run of `timber __app-issue-update` printed. A failed update may have written the parts its detail says ran. */
export function readIssueUpdate(stdout: string, stderr: string, exitCode: number | null, command: string): IssueUpdateResult {
	if (exitCode === 1 && stdout.trim() === "" && UNKNOWN_ASSIGNEE.test(stderr)) return { outcome: "failed", reason: "unsupported", message: UNSUPPORTED_ASSIGNEE_MESSAGE, detail: null };
	if (isAnyDirectionUnknown(stdout, stderr, exitCode)) return { outcome: "failed", reason: "unsupported", message: `${FORWARD_ONLY_MESSAGE} Nothing was written.`, detail: null };
	if (exitCode === 1 && stdout.trim() === "" && UNKNOWN_FIELD_OPTION.test(stderr)) return { outcome: "failed", reason: "unsupported", message: UNSUPPORTED_FIELDS_MESSAGE, detail: null };
	const opened = open(stdout, stderr, exitCode, command, " What it changed is unknown.");
	if (!opened.ok) return { outcome: "failed", ...opened.failure, detail: null };
	const result = readIssueUpdateRecord(opened.record, command);
	if (result === null) return { outcome: "failed", ...unreadable(command, "its fields cannot be read", " What it changed is unknown."), detail: null };
	if ((result.outcome === "updated") !== (exitCode === 0)) return { outcome: "failed", ...unreadable(command, `its outcome "${result.outcome}" does not go with how it exited`, " What it changed is unknown."), detail: null };
	return result;
}

function readWorktree(value: unknown): { path: string; branch: string } | null | "unreadable" {
	if (value === null) return null;
	return isFields(value) && isFilled(value.path) && isFilled(value.branch) ? { path: value.path, branch: value.branch } : "unreadable";
}

/**
 * Read what one run of `timber __app-bot take <name> <key>` printed, about
 * the bot that was asked about. The key is not compared: Timber gives it in
 * its own form, such as `ENG-12` for `eng-12`.
 */
export function readBotTake(stdout: string, stderr: string, exitCode: number | null, name: string, key: string): BotTake {
	const command = `timber __app-bot take ${name} ${key}`;
	const consequence = " The issue may be claimed; put it on the skip list.";
	const failed = (failure: { reason: BotFailureReason; message: string }): BotTake => ({ outcome: "failed", ...failure, worktree: null, released: false, update: null });
	const opened = open(stdout, stderr, exitCode, command, consequence);
	if (!opened.ok) return failed(opened.failure);
	const { record } = opened;
	const bad = (detail: string) => failed(unreadable(command, detail, consequence));
	if (record.bot !== name || !isFilled(record.key)) return bad("it is about another bot");
	const worktree = readWorktree(record.worktree);
	const { outcome, setupSkipped, released, diagnostic } = record;
	if (worktree === "unreadable" || typeof setupSkipped !== "boolean" || typeof released !== "boolean" || !isTextOrNull(diagnostic)) return bad("its fields cannot be read");
	let update: IssueUpdateResult | null = null;
	if (record.update !== null) {
		update = readIssueUpdateRecord(record.update, `the claimed event of ${command}`);
		if (update === null) return bad("its issue update cannot be read");
	}
	const take: TakeFields = { exitCode, name, key: record.key, command, worktree, setupSkipped, released, diagnostic, update };
	const read = readTakeOutcome(outcome, take);
	return typeof read === "string" ? bad(read) : read;
}

/** The fields of a take record that its outcome is read against. */
interface TakeFields {
	exitCode: number | null;
	name: string;
	key: string;
	command: string;
	worktree: { path: string; branch: string } | null;
	setupSkipped: boolean;
	released: boolean;
	diagnostic: string | null;
	update: IssueUpdateResult | null;
}

/** A take record by its outcome, or what finishes "did not answer with a record this app can read: ..." when it does not go with the rest. */
function readTakeOutcome(outcome: unknown, take: TakeFields): BotTake | string {
	switch (outcome) {
		case "taken": return readTaken(take);
		case "already-claimed": return readAlreadyClaimed(take);
		case "stale-digest": return readStaleDigest(take);
		case "failed": return readTakeFailed(take);
		default: return "its outcome is not one this app knows";
	}
}

/** A take whose outcome is `taken`. */
function readTaken({ exitCode, worktree, diagnostic, released, name, key, setupSkipped, update }: TakeFields): BotTake | string {
	if (exitCode !== 0 || worktree === null || diagnostic !== null || released) return "it says taken without a worktree, or with a failure";
	return { outcome: "taken", bot: name, key, worktree, setupSkipped, update };
}

/** A take whose outcome is `already-claimed`. */
function readAlreadyClaimed({ exitCode, worktree, diagnostic, released, update, name, key }: TakeFields): BotTake | string {
	if (exitCode !== 0 || worktree !== null || diagnostic !== null || released || update !== null) return "it says already claimed with a worktree, an update, or a failure";
	return { outcome: "already-claimed", bot: name, key };
}

/** A take whose outcome is `stale-digest`. */
function readStaleDigest({ exitCode, worktree, diagnostic, update, name, key }: TakeFields): BotTake | string {
	if (exitCode !== 0 || worktree !== null || diagnostic === null || update !== null) return "it says the digest is stale with a worktree or without a reason";
	return { outcome: "stale-digest", bot: name, key, message: `${displayText(diagnostic, 300)} Nothing was read or written.` };
}

/** A take whose outcome is `failed`. */
function readTakeFailed({ exitCode, diagnostic, worktree, released, update, command }: TakeFields): BotTake | string {
	if (exitCode !== 1 || diagnostic === null) return "its failure has no reason or does not go with how it exited";
	return {
		outcome: "failed", reason: "failed", worktree, released, update,
		message: `${command} failed: ${displayText(diagnostic, 300)}${released ? " The claim was removed again." : ""}`,
	};
}

function readPullRequest(value: unknown): BotPullRequest | null | "unreadable" {
	if (value === null) return null;
	if (!isFields(value) || !isCount(value.number) || value.number === 0 || !isWebAddress(value.url) || !isTextOrNull(value.mergeCommit)) return "unreadable";
	return { number: value.number, url: value.url, mergeCommit: value.mergeCommit };
}

function readMismatch(value: unknown): { path: string; expected: "content" | "deleted" } | null {
	return isFields(value) && isFilled(value.path) && (value.expected === "content" || value.expected === "deleted") ? { path: value.path, expected: value.expected } : null;
}

/** Read what one run of `timber __app-bot verify <name> <worktree>` printed. */
export function readBotVerify(stdout: string, stderr: string, exitCode: number | null, name: string, worktree: string): BotVerify {
	const command = botCommand(["__app-bot", "verify", name, worktree]);
	const opened = open(stdout, stderr, exitCode, command, "");
	if (!opened.ok) return { outcome: "failed", ...opened.failure, pullRequest: null };
	const { record } = opened;
	const bad = (detail: string): BotVerify => ({ outcome: "failed", ...unreadable(command, detail), pullRequest: null });
	const pullRequest = readPullRequest(record.pullRequest);
	const mismatched = readAll(record.mismatched, readMismatch);
	if (pullRequest === "unreadable" || mismatched === null || !isTextOrNull(record.diagnostic)) return bad("its pull request or paths cannot be read");
	const { outcome, diagnostic } = record;
	if ((outcome === "failed") !== (exitCode === 1) || (outcome === "failed") !== (diagnostic !== null)) return bad(`its outcome "${String(outcome)}" does not go with how it exited or its diagnostic`);
	if ((outcome === "mismatch") !== (mismatched.length > 0)) return bad(`its outcome "${String(outcome)}" does not go with the paths it lists`);
	switch (outcome) {
		case "verified":
		case "mismatch": {
			if (pullRequest === null || pullRequest.mergeCommit === null) return bad(`it says ${outcome} without a merged pull request`);
			const merged = { ...pullRequest, mergeCommit: pullRequest.mergeCommit };
			return outcome === "verified" ? { outcome, pullRequest: merged } : { outcome, pullRequest: merged, mismatched };
		}
		case "not-merged":
			if (pullRequest !== null && pullRequest.mergeCommit !== null) return bad("it says not merged with a merge commit");
			return { outcome, pullRequest };
		case "failed":
			return { outcome: "failed", reason: "failed", message: `${command} failed: ${displayText(diagnostic as string, 300)}`, pullRequest };
		default:
			return bad("its outcome is not one this app knows");
	}
}
