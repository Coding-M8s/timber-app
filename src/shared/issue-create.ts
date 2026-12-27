import { BOT_TRACKERS, type BotTracker, TRACKER_REASONS, type TrackerReason } from "./bots";
import { describePlainCommand } from "./command-line";
import { type Fields, displayText, failureText, isFields, openRecord } from "./timber-record";

/**
 * Making one tracker issue with `timber __app-issue-create`, version 1 of
 * its record ("Issue creation for app consumers" in docs/ide-contract.md in
 * the Timber repository). Pure: the main process writes the body to a file,
 * runs Timber, and hands what it printed here (see src/bun/issue-create.ts).
 *
 * A Slack bot sends the title and body; the issues board's New issue
 * (issue 635) may add labels, an assignee, a priority, the current sprint,
 * and a milestone, which Timber sets with `__app-issue-update`'s writers
 * once the issue exists. Timber cleans the title and body and owns every
 * rule about them and the parts; nothing here repeats one. Neither title
 * nor body is shown or logged. The body goes in a file; the title goes on
 * the command line, as Timber has no title file, so other users of the
 * machine may see it while Timber runs.
 */
export const SUPPORTED_ISSUE_CREATE_SCHEMA_VERSION = 1;

/**
 * One issue to make. `tracker` null: the repository's default tracker. A
 * blank body sends none. Each part left out is not asked for. A new issue
 * has no assignee, sprint, or milestone, so Timber refuses `none` for them.
 */
export interface IssueCreateRequest {
	tracker: BotTracker | null;
	title: string;
	body: string;
	/** Label names, each added once the issue exists. */
	labels?: string[];
	/** A person ID as `__app-issues people` lists it, or `me`. */
	assignee?: string;
	/** The tracker's name of a priority. */
	priority?: string;
	sprint?: "current";
	/** A milestone ID as `__app-issues milestones` lists it. */
	milestone?: string;
}

/** The parts Timber sets after the create, one at a time, besides labels. */
export const ISSUE_CREATE_PARTS = ["assignee", "priority", "sprint", "milestone"] as const;
export type IssueCreatePart = typeof ISSUE_CREATE_PARTS[number];

/**
 * What one create came to:
 * - `created`: the issue exists, with its key (a GitHub number without `#`,
 *   or a Jira or Linear key), its link, and its title as Timber sent it;
 *   whether Timber cut the body; the labels the tracker took; the parts it
 *   did not set (asked, and refused or never reached) and Timber's words for
 *   why, or null when every part asked was set. A part not set leaves the
 *   issue in place, so trying again would make a second one;
 * - `failed`: in Timber's words, or the app's own reason (`refused`,
 *   `unreadable`, `stopped`). Not always nothing made: Timber says when a
 *   create it sent went unanswered (the issue may or may not exist), and the
 *   app says so for a create it stopped or whose record it cannot read. Look
 *   in the tracker before trying again;
 * - `unsupported`: the Timber found has no `__app-issue-create`.
 */
export type IssueCreateResult =
	| { outcome: "created"; key: string; url: string; title: string; bodyCut: boolean; labels: string[]; notSet: IssueCreatePart[]; problem: string | null }
	| { outcome: "failed"; reason: IssueCreateFailureReason; message: string }
	| { outcome: "unsupported" };

export type IssueCreateFailureReason = TrackerReason | "refused" | "unreadable" | "stopped";

const isText = (value: unknown): value is string => typeof value === "string";

/** Text with something visible and no NUL, as a value on the command line must be. */
const isOptionText = (value: unknown): value is string => isText(value) && value.trim() !== "" && !value.includes("\0");

/** Whether an optional part is left out or text an option can take, and not `none`, which Timber refuses on a new issue. */
const isPartText = (value: unknown) => value === undefined || (isOptionText(value) && value !== "none");

/** Whether the parts of a request are left out or have the shape Timber takes. */
function hasPartShapes({ labels, assignee, priority, sprint, milestone }: Fields): boolean {
	if (!(labels === undefined || (Array.isArray(labels) && labels.every(isOptionText)))) return false;
	if (!(sprint === undefined || sprint === "current")) return false;
	return isPartText(assignee) && (priority === undefined || isOptionText(priority)) && isPartText(milestone);
}

/** Whether a request has the shape of one, with no NUL in the title or a part. The body goes in a file, so it may hold anything. */
export function isIssueCreateRequest(value: unknown): value is IssueCreateRequest {
	if (!isFields(value)) return false;
	const { tracker, title, body } = value;
	if (!(tracker === null || (isText(tracker) && (BOT_TRACKERS as readonly string[]).includes(tracker)))) return false;
	return isOptionText(title) && isText(body) && hasPartShapes(value);
}

/** Whether a request asks for any part, so Timber runs an update after the create. */
export const hasIssueParts = (request: IssueCreateRequest) => (request.labels?.length ?? 0) > 0 || ISSUE_CREATE_PARTS.some(part => request[part] !== undefined);

/** Whether a body sends anything: a blank one sends none, as Timber would. */
export const hasIssueBody = (request: Pick<IssueCreateRequest, "body">) => request.body.trim() !== "";

/**
 * Everything after `timber` that makes the issue. Each value is joined to its
 * option with `=`, so a title starting with `-` never reads as an option.
 * `bodyFile` is the file holding the body, or null with none.
 */
export function issueCreateArguments(request: IssueCreateRequest, bodyFile: string | null): string[] {
	const args = ["__app-issue-create"];
	if (request.tracker !== null) args.push(`--tracker=${request.tracker}`);
	args.push(`--title=${request.title}`);
	if (bodyFile !== null) args.push(`--body-file=${bodyFile}`);
	for (const label of request.labels ?? []) args.push(`--label=${label}`);
	for (const part of ISSUE_CREATE_PARTS) if (request[part] !== undefined) args.push(`--${part}=${request[part]}`);
	return args;
}

/**
 * The command a create runs, as it is shown before it runs and named in its
 * failures: the title and body are left out, since they may be a Slack
 * message's text, which is never shown or logged by the app. The parts are
 * shown as given, as `issueUpdateCommand` shows them.
 */
export function issueCreateCommand(request: IssueCreateRequest): string {
	return describePlainCommand(["timber", ...issueCreateArguments({ ...request, title: "<title>" }, hasIssueBody(request) ? "<body>" : null)], ["--title=<title>", "--body-file=<body>"]);
}

/** What Commander says when this Timber has no such command, such as 0.4.0. */
const UNKNOWN_TO_TIMBER = /^error: unknown command '__app-issue-create'/m;

const isTrackerReason = (value: unknown): value is TrackerReason => isText(value) && (TRACKER_REASONS as readonly string[]).includes(value);

const isFilledText = (value: unknown): value is string => isText(value) && value !== "";

/** Whether a part of a record was asked and not set: refused, or not reached. A record without the part says nothing of it. */
const partNotSet = (part: unknown) => isFields(part) && isText(part.outcome) && part.outcome !== "set" && part.outcome !== "not-asked";

/** A created issue's key, link, and title, what of its parts was not set, or why they cannot be read. */
function readCreated(record: Fields): IssueCreateResult | string {
	const { key, url, title, labels, diagnostic } = record;
	if (!(isFilledText(key) && isFilledText(url) && isText(title))) return "it names no issue";
	const notSet = ISSUE_CREATE_PARTS.filter(part => partNotSet(record[part]));
	return {
		outcome: "created", key, url, title,
		bodyCut: record.bodyCut === true,
		labels: Array.isArray(labels) ? labels.filter(isText) : [],
		notSet,
		problem: isFilledText(diagnostic) ? failureText(diagnostic, 300) : null,
	};
}

/** A failure's reason and words, or why they cannot be read. A failed create names no issue. */
function readFailed({ key, url, reason, diagnostic }: Fields): IssueCreateResult | string {
	if (key !== null || url !== null) return "it names an issue with a failure";
	if (!isTrackerReason(reason) || !isText(diagnostic)) return "its failure gives no reason";
	// Timber's words say whether the issue may exist: a create that was sent and not answered may have made it.
	return { outcome: "failed", reason, message: failureText(diagnostic, 300) };
}

/** The parts of a record this app reads, checked against each other and how Timber exited, or why they do not fit. */
function readOutcome(record: Fields, exitCode: number | null): IssueCreateResult | string {
	const { outcome } = record;
	if (outcome !== "created" && outcome !== "failed") return "its outcome is not one this app knows";
	if (exitCode !== (outcome === "created" ? 0 : 1)) return `its outcome "${outcome}" does not go with how it exited`;
	return outcome === "created" ? readCreated(record) : readFailed(record);
}

/**
 * Read what one run of `timber __app-issue-create` printed. A record that
 * cannot be read is a failure that says the issue may have been made, since
 * Timber may have sent the create before it printed.
 */
export function readIssueCreate(stdout: string, stderr: string, exitCode: number | null, command: string): IssueCreateResult {
	if (exitCode === 1 && stdout.trim() === "" && UNKNOWN_TO_TIMBER.test(stderr)) return { outcome: "unsupported" };
	const consequence = " The issue may have been made; look in the tracker before trying again.";
	const opened = openRecord(stdout, stderr, exitCode, command, SUPPORTED_ISSUE_CREATE_SCHEMA_VERSION);
	if (!opened.ok) {
		const message = "message" in opened ? opened.message : `${command} did not answer with a record this app can read: ${opened.detail}.`;
		return { outcome: "failed", reason: "unreadable", message: `${message}${consequence}` };
	}
	const read = readOutcome(opened.record, exitCode);
	if (typeof read === "string") return { outcome: "failed", reason: "unreadable", message: `${command} did not answer with a record this app can read: ${displayText(read)}.${consequence}` };
	return read;
}
