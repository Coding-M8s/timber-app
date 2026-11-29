import { type Fields, isFields, isTextOrNull } from "./timber-ls";
import { describeFailedRun, displayText, readEnvelope } from "./timber-record";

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

/** A valid bot's settings, as Timber read them from its file. */
export interface BotSettings {
	name: string;
	level: BotLevel;
	trigger: { label: string | null; status: string | null; personField: { name: string } | null };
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
 */
export type BotList =
	| { state: "listed"; bots: ListedBot[] }
	| { state: "unsupported" }
	| { state: "failed"; message: string };

/** The bots Timber listed, before the app adds its approvals. */
export type BotRecordList =
	| { state: "listed"; bots: BotEntry[] }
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
}

/** What one `timber __app-issue-update` did. A failed update may have written the parts `detail` says ran. */
export type IssueUpdateResult =
	| ({ outcome: "updated" } & IssueUpdateDetail)
	| { outcome: "failed"; reason: BotFailureReason; message: string; detail: IssueUpdateDetail | null };

/**
 * A change to one tracker issue. Leave a part out to leave it as it is.
 * `close` closes a GitHub issue before setting its status, for the done
 * event; it needs `status`. Field values may be Markdown (Jira rich text) or
 * a person (`me` or a display name).
 */
export interface IssueUpdate {
	tracker?: BotTracker | null;
	status?: string | null;
	close?: boolean;
	addLabels?: readonly string[];
	removeLabels?: readonly string[];
	fields?: Readonly<Record<string, string>>;
	comment?: string | null;
}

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

/** Everything after `timber` that takes one issue for a bot with the approved pair of digests. */
export function botTakeArguments(name: string, key: string, approved: { digest: string; workflowDigest: string }): string[] {
	return ["__app-bot", "take", `--digest=${approved.digest}`, `--workflow-digest=${approved.workflowDigest}`, "--", name, key];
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

/** The options of an update; with `hidden`, comment and field values are left out, for the command shown. */
function issueUpdateOptions(update: IssueUpdate, hidden: boolean): string[] {
	const options: string[] = [];
	if (update.tracker) options.push(`--tracker=${update.tracker}`);
	if (typeof update.status === "string") options.push(`--status=${update.status}`);
	if (update.close === true) options.push("--close");
	for (const label of update.addLabels ?? []) options.push(`--add-label=${label}`);
	for (const label of update.removeLabels ?? []) options.push(`--remove-label=${label}`);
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
	return `timber __app-issue-update ${[...issueUpdateOptions(update, true), "--", key].join(" ")}`;
}

/** The command a bot action runs, as it is shown. */
export const botCommand = (args: readonly string[]) => `timber ${args.join(" ")}`;

/**
 * Whether a value has the shape of an update, with no NUL anywhere and no
 * `=` in a field name, since the name ends at the first `=`. Whether it asks
 * for anything, and `close` without `status`, are Timber's to refuse.
 */
export function isIssueUpdate(value: unknown): value is IssueUpdate {
	if (!isFields(value)) return false;
	const { tracker, status, close, addLabels, removeLabels, fields, comment } = value;
	const labels = (list: unknown) => list === undefined || (Array.isArray(list) && list.every(isBotOperand));
	if (!(tracker === undefined || tracker === null || isOneOf(BOT_TRACKERS, tracker))) return false;
	if (!(status === undefined || status === null || typeof status === "string")) return false;
	if (!(close === undefined || typeof close === "boolean") || !labels(addLabels) || !labels(removeLabels)) return false;
	if (!(fields === undefined || (isFields(fields) && Object.values(fields).every(text => typeof text === "string")))) return false;
	if (!(comment === undefined || comment === null || typeof comment === "string")) return false;
	if (Object.keys(fields ?? {}).some(name => name === "" || name.includes("="))) return false;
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

/** The approvals from a settings file. An entry that cannot be read is dropped on its own; a name kept twice keeps the later one. */
export function readBotApprovals(value: unknown): Record<string, SavedBot[]> {
	if (!isFields(value)) return {};
	const approvals: Record<string, SavedBot[]> = {};
	for (const [repository, entries] of Object.entries(value)) {
		if (repository === "" || !Array.isArray(entries)) continue;
		const kept: SavedBot[] = [];
		for (const entry of entries) {
			if (!isFields(entry) || !isFilled(entry.bot) || typeof entry.on !== "boolean") continue;
			const { approved } = entry;
			let pair: BotDigests | null = null;
			if (approved !== null) {
				if (!isFields(approved) || !isBotDigest(approved.digest) || !isBotDigest(approved.workflowDigest)) continue;
				pair = { digest: approved.digest, workflowDigest: approved.workflowDigest };
			}
			if (!entry.on && pair === null) continue;
			const at = kept.findIndex(known => known.bot === entry.bot);
			if (at !== -1) kept.splice(at, 1);
			kept.push({ bot: entry.bot, on: entry.on, approved: pair });
		}
		if (kept.length > 0) approvals[repository] = kept.slice(-BOT_APPROVAL_LIMIT);
	}
	return approvals;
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

/** What the app says for a Timber without a bot command. */
export const UNSUPPORTED_BOTS_MESSAGE = "The Timber found has no bots for apps. Install a newer Timber.";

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

/** A valid bot's settings. Types and words only: the ranges are Timber's, except that `everyMs` drives a timer here. */
function readSettings(value: unknown): BotSettings | null {
	if (!isFields(value)) return null;
	const { name, level, trigger, agent, workflow, cap, everyMs, draft, tracker, events, instructions } = value;
	if (!isFilled(name) || !isOneOf(BOT_LEVELS, level) || !isFields(trigger)) return null;
	if (!isTextOrNull(trigger.label) || !isTextOrNull(trigger.status) || (trigger.label === null && trigger.status === null)) return null;
	const personField = trigger.personField;
	if (!(personField === null || (isFields(personField) && isFilled(personField.name)))) return null;
	const claim = readClaim(value.claim);
	if (claim === null || !isTextOrNull(agent) || !isTextOrNull(workflow)) return null;
	if (!isCount(cap) || cap === 0 || !isCount(everyMs) || everyMs === 0 || typeof draft !== "boolean") return null;
	if (!(tracker === null || isOneOf(BOT_TRACKERS, tracker)) || !isFields(events) || typeof instructions !== "string") return null;
	const read: Partial<Record<BotEventName, BotEvent>> = {};
	for (const event of BOT_EVENTS) {
		const one = readEvent(events[event]);
		if (one === null) return null;
		read[event] = one;
	}
	return {
		name, level,
		trigger: { label: trigger.label, status: trigger.status, personField: personField === null ? null : { name: (personField as Fields).name as string } },
		claim, agent, workflow, cap, everyMs, draft, tracker,
		events: read as Record<BotEventName, BotEvent>,
		instructions,
	};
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
 * Read what one run of `timber __app-bot list` printed. Exit 0 lists every
 * bot file, invalid ones with their error; exit 1 is a failure with its
 * diagnostic, and lists none.
 */
export function readBotList(stdout: string, stderr: string, exitCode: number | null): BotRecordList {
	const opened = open(stdout, stderr, exitCode, BOT_LIST_COMMAND, "");
	if (!opened.ok) return opened.failure.reason === "unsupported" ? { state: "unsupported" } : { state: "failed", message: opened.failure.message };
	const { record } = opened;
	const bad = (detail: string): BotRecordList => ({ state: "failed", message: unreadable(BOT_LIST_COMMAND, detail).message });
	if (!isTextOrNull(record.diagnostic)) return bad("its diagnostic is not text");
	const failed = record.outcome === "failed";
	if (record.outcome !== "found" && !failed) return bad("its outcome is not one this app knows");
	if (failed !== (exitCode === 1) || failed !== (record.diagnostic !== null)) return bad(`its outcome "${String(record.outcome)}" does not go with how it exited or its diagnostic`);
	const bots = readAll(record.bots, readEntry);
	if (bots === null) return bad("a bot in it cannot be read");
	if (failed) {
		if (bots.length > 0) return bad("it lists bots with a failure");
		return { state: "failed", message: `${BOT_LIST_COMMAND} could not read the bots: ${displayText(record.diagnostic as string, 300)}` };
	}
	return { state: "listed", bots };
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

function readUpdateDetail(record: Fields): IssueUpdateDetail | null {
	const { key, tracker, status, labels, comment } = record;
	if (!isFilled(key) || !(tracker === null || isOneOf(BOT_TRACKERS, tracker))) return null;
	if (!isFields(status) || !isOneOf(STATUS_OUTCOMES, status.outcome) || !isTextOrNull(status.name)) return null;
	if (!isFields(labels) || !isTextList(labels.added) || !isTextList(labels.removed) || !isOneOf(COMMENT_OUTCOMES, comment)) return null;
	const fields = readAll(record.fields, (value: unknown) => isFields(value) && typeof value.name === "string" && isOneOf(FIELD_OUTCOMES, value.outcome) ? { name: value.name, outcome: value.outcome } : null);
	if (fields === null) return null;
	return { key, tracker, status: { outcome: status.outcome, name: status.name }, labels: { added: [...labels.added], removed: [...labels.removed] }, comment, fields };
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
	const taken = record.key;
	switch (outcome) {
		case "taken":
			if (exitCode !== 0 || worktree === null || diagnostic !== null || released) return bad("it says taken without a worktree, or with a failure");
			return { outcome: "taken", bot: name, key: taken, worktree, setupSkipped, update };
		case "already-claimed":
			if (exitCode !== 0 || worktree !== null || diagnostic !== null || released || update !== null) return bad("it says already claimed with a worktree, an update, or a failure");
			return { outcome: "already-claimed", bot: name, key: taken };
		case "stale-digest":
			if (exitCode !== 0 || worktree !== null || diagnostic === null || update !== null) return bad("it says the digest is stale with a worktree or without a reason");
			return { outcome: "stale-digest", bot: name, key: taken, message: `${displayText(diagnostic, 300)} Nothing was read or written.` };
		case "failed":
			if (exitCode !== 1 || diagnostic === null) return bad("its failure has no reason or does not go with how it exited");
			return {
				outcome: "failed", reason: "failed", worktree, released, update,
				message: `${command} failed: ${displayText(diagnostic, 300)}${released ? " The claim was removed again." : ""}`,
			};
		default:
			return bad("its outcome is not one this app knows");
	}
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
	const command = `timber __app-bot verify ${name} ${worktree}`;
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
