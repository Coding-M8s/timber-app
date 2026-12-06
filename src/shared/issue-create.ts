import { BOT_TRACKERS, type BotTracker, TRACKER_REASONS, type TrackerReason } from "./bots";
import { type Fields, displayText, failureText, isFields, openRecord } from "./timber-record";

/**
 * Making one tracker issue with `timber __app-issue-create`, version 1 of
 * its record ("Issue creation for app consumers" in docs/ide-contract.md in
 * the Timber repository). Pure: the main process writes the body to a file,
 * runs Timber, and hands what it printed here (see src/bun/issue-create.ts).
 *
 * Kept to the title and body: the issues board's New issue (issue 635) adds
 * labels, assignee, priority, sprint, and milestone. Timber cleans the title
 * and body and owns every rule about them; nothing here repeats one. Neither
 * is shown or logged. The body goes in a file; the title goes on the command
 * line, as Timber has no title file, so other users of the machine may see
 * it while Timber runs.
 */
export const SUPPORTED_ISSUE_CREATE_SCHEMA_VERSION = 1;

/** One issue to make. `tracker` null: the repository's default tracker. A blank body sends none. */
export interface IssueCreateRequest {
	tracker: BotTracker | null;
	title: string;
	body: string;
}

/**
 * What one create came to:
 * - `created`: the issue exists, with its key (a GitHub number without `#`,
 *   or a Jira or Linear key), its link, and its title as Timber sent it;
 * - `failed`: in Timber's words, or the app's own reason (`refused`,
 *   `unreadable`, `stopped`). Not always nothing made: Timber says when a
 *   create it sent went unanswered (the issue may or may not exist), and the
 *   app says so for a create it stopped or whose record it cannot read. Look
 *   in the tracker before trying again;
 * - `unsupported`: the Timber found has no `__app-issue-create`.
 */
export type IssueCreateResult =
	| { outcome: "created"; key: string; url: string; title: string }
	| { outcome: "failed"; reason: IssueCreateFailureReason; message: string }
	| { outcome: "unsupported" };

export type IssueCreateFailureReason = TrackerReason | "refused" | "unreadable" | "stopped";

const isText = (value: unknown): value is string => typeof value === "string";

/** Whether a request has the shape of one, with no NUL in the title. The body goes in a file, so it may hold anything. */
export function isIssueCreateRequest(value: unknown): value is IssueCreateRequest {
	if (!isFields(value)) return false;
	const { tracker, title, body } = value;
	if (!(tracker === null || (isText(tracker) && (BOT_TRACKERS as readonly string[]).includes(tracker)))) return false;
	return isText(title) && title.trim() !== "" && !title.includes("\0") && isText(body);
}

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
	return args;
}

/**
 * The command a create runs, as it is shown before it runs and named in its
 * failures: the title and body are left out, since they may be a Slack
 * message's text, which is never shown or logged by the app.
 */
export function issueCreateCommand(request: IssueCreateRequest): string {
	return `timber ${issueCreateArguments({ ...request, title: "<title>" }, hasIssueBody(request) ? "<body>" : null).join(" ")}`;
}

/** What Commander says when this Timber has no such command, such as 0.4.0. */
const UNKNOWN_TO_TIMBER = /^error: unknown command '__app-issue-create'/m;

const isTrackerReason = (value: unknown): value is TrackerReason => isText(value) && (TRACKER_REASONS as readonly string[]).includes(value);

const isFilledText = (value: unknown): value is string => isText(value) && value !== "";

/** A created issue's key, link, and title, or why they cannot be read. */
function readCreated({ key, url, title }: Fields): IssueCreateResult | string {
	return isFilledText(key) && isFilledText(url) && isText(title) ? { outcome: "created", key, url, title } : "it names no issue";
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
