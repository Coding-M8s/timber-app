import type { IssueLink, TimberFailure } from "../shared/model";
import type { PullRequestHost, PullRequestList } from "../shared/pull-requests";
import type { IncompleteReviewerList, ReviewerCandidate, ReviewerListName, ReviewersHost, ReviewersLookup } from "../shared/reviewers";
import { type CreatePullRequestResult, type ReviewerRequestOutcome, prResultArguments, pullRequestBaseFromText, pullRequestReviewersFromText } from "../shared/timber-pr";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../shared/timber-result";
import { pullRequestHostName } from "./pull-request-format";

/**
 * Words for the form in the Pull request tab that opens a pull request with
 * `timber pr`, and what each way it ends shows. Pure, so it can be tested
 * without a window.
 */

export const CREATE_HEADING = "Open a pull request";
/** What the form does, naming the host Timber opens the pull request on. */
export const createNote = (host: PullRequestHost | undefined): string =>
	`Timber publishes the branch, then opens the pull request on ${pullRequestHostName(host)} with its own login. The app never pushes on its own.`;
export const BASE_HINT = "Empty uses the base Timber saved for this worktree. Otherwise type a branch on the remote, such as origin/main.";
export const REVIEWERS_HINT = "Check who to ask in the list; typing narrows it. Timber asks each one for a review once the pull request is open.";
export const CREATE_SUBMIT = "Publish and open";
export const CREATE_RUNNING = "Publishing and opening";

/** What is typed in the form. */
export interface PullRequestFields {
	title: string;
	body: string;
	/** The Base field as typed. Empty means the base Timber saved. */
	base: string;
	draft: boolean;
	/** The reviewers chosen, in order: logins or `org/team`, or Bitbucket account IDs, separated by commas. */
	reviewers: string;
}

/**
 * The key a title starts with for a worktree's saved issue link: the Jira or
 * Linear key, which is one way those trackers link a pull request to its
 * issue. Null for a GitHub issue, which Timber already mentions in the body,
 * and for no link, invalid metadata, or a Timber that does not say.
 */
export function titleKeyOf(issue: IssueLink | null): string | null {
	if (issue?.kind !== "linked" || issue.tracker === "github") return null;
	const key = issue.key.trim();
	return key === "" ? null : key;
}

/**
 * A quiet line under Description that says which issue Timber mentions in
 * the body, from the worktree's saved link only: `Refs ENG-42` for Jira or
 * Linear, `Refs #102` for GitHub. Timber writes `owner/repo#102` instead when
 * the pull request opens in a repository other than the issue's, which only
 * Timber knows, so the line names both. Null without a saved link, so the
 * app never guesses from the branch name.
 */
export function issueMentionHint(issue: IssueLink | null): string | null {
	if (issue?.kind !== "linked") return null;
	const key = issue.key.trim();
	if (key === "") return null;
	const unless = "unless the description already mentions it";
	if (issue.tracker !== "github") return `Timber adds Refs ${key} ${unless}.`;
	const repository = githubRepositoryOf(issue.url);
	const elsewhere = repository === null ? "" : `, or Refs ${repository}#${key} when the pull request opens in another repository`;
	return `Timber adds Refs #${key} ${unless}${elsewhere}.`;
}

/** `owner/repo` from a saved `https://github.com/<owner>/<repo>/issues/<n>` link, or null. */
function githubRepositoryOf(url: string): string | null {
	try {
		const [, owner, name] = new URL(url).pathname.split("/");
		return owner && name ? `${owner}/${name}` : null;
	} catch {
		return null;
	}
}

const isLetterOrDigit = (character: string) => /^[\p{L}\p{N}]$/u.test(character);

/** The title already starts with the key, in any case, maybe after one `[` or `(`, and not as part of a longer key such as PROJ-1234 for PROJ-123. */
function startsWithKey(title: string, key: string): boolean {
	const text = title.startsWith("[") || title.startsWith("(") ? title.slice(1) : title;
	if (text.slice(0, key.length).toLowerCase() !== key.toLowerCase()) return false;
	const next = text.charAt(key.length);
	return next === "" || !isLetterOrDigit(next);
}

/**
 * The title the form starts with: the last commit's subject, else the
 * branch, else nothing. With a saved Jira or Linear link it starts with the
 * issue's key, as `PROJ-123: subject`, unless it already does.
 */
export function defaultPullRequestTitle(subject: string | null, branch: string | null, issue: IssueLink | null): string {
	return pullRequestTitleWithKey(subject, branch, titleKeyOf(issue));
}

/** `defaultPullRequestTitle` for a key already taken from the link with `titleKeyOf`. */
export function pullRequestTitleWithKey(subject: string | null, branch: string | null, key: string | null): string {
	const title = subject ?? branch ?? "";
	if (key === null || title === "" || startsWithKey(title, key)) return title;
	return `${key}: ${title}`;
}

/**
 * The command the form shows for what is typed, worded from the same
 * arguments the main process runs, with the result file as a placeholder.
 */
export function pullRequestCommandFor(worktreePath: string, fields: PullRequestFields): string {
	const { title, body, base, draft, reviewers } = fields;
	return describeTimberCommand(prResultArguments({ worktree: worktreePath, title, body, base: pullRequestBaseFromText(base), draft, reviewers: pullRequestReviewersFromText(reviewers) }, RESULT_FILE_PLACEHOLDER));
}

/** A person or team to offer in the Reviewers field. */
export interface ReviewerSuggestion {
	/** What `timber pr --reviewer` takes and what a pick puts in the field: a GitHub login or `org/team`, or a Bitbucket account ID. */
	id: string;
	/** What the list shows and typing matches: the id on GitHub, the display name on Bitbucket. */
	name: string;
	/** What its chip shows once chosen: the name, with the end of the account ID when two Bitbucket people share it. */
	chip: string;
	kind: "user" | "team";
	/** A quiet word beside the name, such as "team" or "code owner", or null. */
	label: string | null;
}

/** At most this many suggestions show at once: Timber can list 3,000 people, and typing narrows them. */
export const SHOWN_REVIEWERS = 100;

/** The host the Reviewers field works for: the one Timber says the pull request opens on, once read, else the one the pull requests were read from. */
export function reviewersHostOf(list: PullRequestList | undefined, lookup: ReviewersLookup | null): PullRequestHost | undefined {
	if (lookup?.ok && lookup.outcome === "found") return lookup.host;
	return list?.ok ? list.host : undefined;
}

/** The end of a Bitbucket account ID, which tells two people of one display name apart. */
const idEnd = (id: string) => `ID ...${id.slice(-6)}`;

function candidateLabel(candidate: ReviewerCandidate, sharedName: boolean): string | null {
	const marks = [
		...(candidate.kind === "team" ? ["team"] : []),
		...(candidate.codeOwner ? ["code owner"] : []),
		...(candidate.defaultReviewer ? ["default reviewer"] : []),
		// Bitbucket display names are not unique: the end of the account ID tells two apart.
		...(sharedName ? [idEnd(candidate.id)] : []),
	];
	return marks.length === 0 ? null : marks.join(", ");
}

/**
 * The people and teams to offer, each once whatever its case, by id: first
 * who Timber says can review (`timber __app-reviewers`), in its order, then
 * the ones the repository's pull requests already list as reviewers, by
 * name. Bots are left out: a login such as Copilot's is not one `--reviewer`
 * takes. The pull requests' reviewers are offered on GitHub only: on
 * Bitbucket they are display names without the account ID `--reviewer`
 * takes. Until Timber answers, or when it could not, only those are offered,
 * as before Timber could say who can review.
 */
export function reviewerSuggestions(list: PullRequestList | undefined, lookup: ReviewersLookup | null = null): ReviewerSuggestion[] {
	const fromTimber = lookup?.ok && lookup.outcome === "found" ? timberSuggestions(lookup.reviewers, lookup.host) : [];
	if (!list?.ok || list.host === "bitbucket" || reviewersHostOf(list, lookup) === "bitbucket") return fromTimber;
	return [...fromTimber, ...pullRequestSuggestions(list, new Set(fromTimber.map(suggestion => suggestion.id.toLowerCase())))];
}

/**
 * Who Timber lists, each once by id whatever its case, in Timber's order,
 * except that on Bitbucket the default reviewers come first.
 */
function timberSuggestions(candidates: readonly ReviewerCandidate[], host: ReviewersHost): ReviewerSuggestion[] {
	const named = new Map<string, number>();
	for (const { name } of candidates) named.set(name.toLowerCase(), (named.get(name.toLowerCase()) ?? 0) + 1);
	const byId = new Map<string, ReviewerSuggestion & { first: boolean }>();
	for (const candidate of candidates) {
		if (byId.has(candidate.id.toLowerCase())) continue;
		const shared = host === "bitbucket" && named.get(candidate.name.toLowerCase())! > 1;
		const chip = shared ? `${candidate.name} (${idEnd(candidate.id)})` : candidate.name;
		byId.set(candidate.id.toLowerCase(), { id: candidate.id, name: candidate.name, chip, kind: candidate.kind, label: candidateLabel(candidate, shared), first: host === "bitbucket" && candidate.defaultReviewer });
	}
	// A stable sort: Timber's order holds within each part.
	return [...byId.values()].sort((left, right) => Number(right.first) - Number(left.first)).map(({ first: _, ...suggestion }) => suggestion);
}

/** The reviewers the repository's GitHub pull requests list, without bots and the ids in `taken`, each once whatever its case, by name. */
function pullRequestSuggestions(list: Extract<PullRequestList, { ok: true }>, taken: Set<string>): ReviewerSuggestion[] {
	const suggestions: ReviewerSuggestion[] = [];
	for (const entry of list.worktrees) {
		if (entry.outcome !== "found") continue;
		for (const { name, kind } of entry.pullRequest.reviewers) {
			if (kind === "bot" || name === "" || taken.has(name.toLowerCase())) continue;
			taken.add(name.toLowerCase());
			suggestions.push({ id: name, name, chip: name, kind, label: kind === "team" ? "team" : null });
		}
	}
	return suggestions.sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: "base" }));
}

/** The reviewers chosen, each once whatever its case, in the order chosen. */
export function chosenReviewers(text: string): string[] {
	return pullRequestReviewersFromText(text);
}

const reviewersText = (ids: readonly string[]) => ids.join(", ");

/** The field's text with a listed reviewer checked, at the end, or unchecked when it was chosen. */
export function withReviewerToggled(text: string, id: string): string {
	const chosen = chosenReviewers(text);
	const kept = chosen.filter(chosenId => chosenId.toLowerCase() !== id.toLowerCase());
	return reviewersText(kept.length < chosen.length ? kept : [...chosen, id]);
}

/** The field's text without the chosen reviewer at `index`. */
export function withoutReviewerAt(text: string, index: number): string {
	return reviewersText(chosenReviewers(text).filter((_, at) => at !== index));
}

/** What the list shows for what is typed: the first `SHOWN_REVIEWERS` matches, and how many more match. */
export interface ReviewerMatches {
	shown: ReviewerSuggestion[];
	more: number;
	/** How many match in all. */
	count: number;
}

/**
 * The suggestions whose name contains the text typed, whatever its case,
 * chosen ones included, in the order offered: every one for no text. On
 * GitHub the id is the name; a Bitbucket account ID is opaque and not
 * matched.
 */
export function matchReviewers(suggestions: readonly ReviewerSuggestion[], query: string): ReviewerMatches {
	const typed = query.trim().toLowerCase();
	const matches = suggestions.filter(suggestion => suggestion.name.toLowerCase().includes(typed));
	return { shown: matches.slice(0, SHOWN_REVIEWERS), more: Math.max(0, matches.length - SHOWN_REVIEWERS), count: matches.length };
}

/** A chosen reviewer as its chip shows it. */
export interface ReviewerChip {
	id: string;
	name: string;
}

/**
 * Each chosen reviewer, in order, named as its suggestion's chip. One no
 * longer offered, after a read that failed or left it out, stays chosen and
 * shows by its id on GitHub, or by the end of its account ID on Bitbucket.
 */
export function reviewerChips(text: string, suggestions: readonly ReviewerSuggestion[], bitbucket: boolean): ReviewerChip[] {
	const names = new Map(suggestions.map(suggestion => [suggestion.id.toLowerCase(), suggestion.chip]));
	return chosenReviewers(text).map(id => ({ id, name: names.get(id.toLowerCase()) ?? (bitbucket ? idEnd(id) : id) }));
}

/**
 * A quiet line beside the list, or null: that Timber still reads who can
 * review, that nobody is offered, or that nobody matches what is typed.
 */
export function reviewerListNote(reading: boolean, offered: number, matched: number): string | null {
	if (reading) return matched === 0 ? "Reading who can review." : "Reading who can review. More may show.";
	if (offered === 0) return "Nobody to offer.";
	return matched === 0 ? "Nobody listed matches that." : null;
}

/** What a key does in the Reviewers box. */
export type ReviewerKey =
	| { kind: "open" }
	| { kind: "close" }
	| { kind: "step"; step: 1 | -1 }
	| { kind: "toggle" }
	| { kind: "mark-first" }
	| { kind: "remove-last" };

/** Where the Reviewers box stands when a key comes. */
export interface ReviewerKeyState {
	/** The list shows. */
	open: boolean;
	/** How many entries the list shows. */
	count: number;
	/** The marked entry, -1 for none. */
	active: number;
	/** The text typed in the box. */
	box: string;
}

/**
 * The field's use of a key, or null when the key is the box's own or the
 * form's. The arrows open the list, then move the mark. Space and Enter
 * check or uncheck the marked entry, so a space can be typed in a name
 * while nothing is marked. Enter with the list open or text typed, and
 * nothing marked, marks the first match and never submits the form, which
 * would publish the branch; only with the list closed and the box empty
 * does Enter submit it, as in any field. Escape closes the list, and
 * Backspace in the empty box takes out the last chip.
 */
export function reviewerKeyAction(key: string, state: ReviewerKeyState): ReviewerKey | null {
	return REVIEWER_KEYS.get(key)?.(state) ?? null;
}

/** The box's state as `reviewerKeyStep` reads it. */
export interface ReviewerBoxState extends ReviewerKeyState {
	/** The marked entry's id, or null. */
	marked: string | null;
	/** The ids the list shows, in order. */
	shown: readonly string[];
	/** The ids that match what is typed, shown or not, in order. */
	matched: readonly string[];
	/** The field's value: the ids chosen. */
	value: string;
	/** The key is held down. */
	repeat: boolean;
	/** Timber runs: no key is the field's. */
	disabled: boolean;
}

/** What a key in the Reviewers box does: whether the list shows after it, which entry is marked, and the field's value after it, with the marked one checked or unchecked, or the last chip gone. */
export interface ReviewerKeyStep {
	open: boolean;
	marked: string | null;
	value: string;
}

/**
 * What a key in the Reviewers box does (`reviewerKeyAction`), or null when
 * it is not the field's. A held Backspace that empties the box does not go
 * on to take out the chips.
 */
export function reviewerKeyStep(key: string, state: ReviewerBoxState): ReviewerKeyStep | null {
	const action = state.disabled ? null : reviewerKeyAction(key, state);
	if (action === null || (action.kind === "remove-last" && state.repeat)) return null;
	const same: ReviewerKeyStep = { open: state.open, marked: state.marked, value: state.value };
	const chosen = chosenReviewers(state.value).length;
	switch (action.kind) {
		case "open": return { ...same, open: true };
		case "close": return { ...same, open: false, marked: null };
		case "toggle": return { ...same, value: state.marked === null ? state.value : withReviewerToggled(state.value, state.marked) };
		case "remove-last": return { ...same, value: chosen === 0 ? state.value : withoutReviewerAt(state.value, chosen - 1) };
		case "mark-first": return { ...same, open: true, marked: state.matched[0] ?? null };
		case "step": return { ...same, marked: steppedTo(state.shown, state.marked, action.step) };
	}
}

/** The id one step on from the marked one, wrapping, or the first or last when none is marked. */
function steppedTo(shown: readonly string[], marked: string | null, step: 1 | -1): string | null {
	if (shown.length === 0) return null;
	const at = marked === null ? -1 : shown.indexOf(marked);
	if (at === -1) return step === 1 ? shown[0]! : shown.at(-1)!;
	return shown[(at + step + shown.length) % shown.length]!;
}

/** The arrows open the list, then move the mark while anything is listed. */
const arrow = (step: 1 | -1) => ({ open, count }: ReviewerKeyState): ReviewerKey | null => {
	if (!open) return { kind: "open" };
	return count > 0 ? { kind: "step", step } : null;
};

const REVIEWER_KEYS: ReadonlyMap<string, (state: ReviewerKeyState) => ReviewerKey | null> = new Map<string, (state: ReviewerKeyState) => ReviewerKey | null>([
	["ArrowDown", arrow(1)],
	["ArrowUp", arrow(-1)],
	[" ", ({ open, active }) => open && active >= 0 ? { kind: "toggle" } : null],
	["Enter", ({ open, active, box }) => {
		if (open && active >= 0) return { kind: "toggle" };
		return open || box.trim() !== "" ? { kind: "mark-first" } : null;
	}],
	["Escape", ({ open }) => open ? { kind: "close" } : null],
	["Backspace", ({ box }) => box === "" ? { kind: "remove-last" } : null],
]);

const LIST_NAMES: Readonly<Record<Exclude<ReviewerListName, "account">, string>> = {
	"collaborators": "collaborators",
	"teams": "teams",
	"code-owners": "code owners",
	"members": "workspace members",
	"default-reviewers": "default reviewers",
};

/** `a`, `a and b`, `a, b and c`. */
function listed(words: readonly string[]): string {
	return words.length <= 1 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** At most this many code owners are named; Timber can list many more. */
const NAMED_OWNERS = 10;

/** The code owners to name, the rest counted as `N more`. */
function namedOwners(owners: readonly string[]): string[] {
	return owners.length <= NAMED_OWNERS ? [...owners] : [...owners.slice(0, NAMED_OWNERS), `${owners.length - NAMED_OWNERS} more`];
}

/** Each diagnostic once, in order. */
const diagnosticsOf = (lists: readonly IncompleteReviewerList[]) => [...new Set(lists.map(list => list.diagnostic))].join(" ");

/**
 * The quiet lines under the Reviewers field about who is offered, from
 * Timber's answer: the code owners GitHub asks anyway, the lists Timber
 * could not read whole, that the person may be offered themselves, or why
 * nobody could be read. None while Timber reads.
 */
export function reviewerNotes(lookup: ReviewersLookup | null, host: PullRequestHost | undefined): string[] {
	if (lookup === null) return [];
	const fallback = host === "bitbucket" ? "nobody is offered" : "only reviewers of this repository's pull requests are offered";
	if (!lookup.ok) return [`Timber could not say who can review, so ${fallback}. ${lookup.message}`];
	if (lookup.outcome === "failed") return [`Timber could not say who can review, so ${fallback}. ${lookup.diagnostic}`];
	const lines: string[] = [];
	const owners = lookup.reviewers.filter(candidate => candidate.codeOwner).map(candidate => candidate.id);
	const ownersMissing = lookup.incomplete.some(list => list.list === "code-owners");
	if (owners.length > 0) lines.push(`GitHub asks the code owners for a review anyway${ownersMissing ? ", and maybe others Timber could not read" : ""}: ${listed(namedOwners(owners))}. They are not added here.`);
	const missing = lookup.incomplete.filter(list => list.list !== "account");
	if (missing.length > 0) lines.push(`Some who can review may be missing: Timber could not read all the ${listed(missing.map(list => LIST_NAMES[list.list as Exclude<ReviewerListName, "account">]))}. ${diagnosticsOf(missing)}`);
	const account = lookup.incomplete.filter(list => list.list === "account");
	if (account.length > 0) lines.push(`Timber could not tell which account is yours, so you may be offered too. ${diagnosticsOf(account)}`);
	return lines;
}

/**
 * What the Reviewers field offers and notes, the same in the Pull request
 * tab's form and in the one-click dialog. `reading` is true until Timber's
 * first answer; a read again keeps showing the answer before it.
 */
export function reviewerFieldOf(list: PullRequestList | undefined, lookup: ReviewersLookup | null): { suggestions: ReviewerSuggestion[]; host: PullRequestHost | undefined; notes: string[]; reading: boolean } {
	const host = reviewersHostOf(list, lookup);
	return { suggestions: reviewerSuggestions(list, lookup), host, notes: reviewerNotes(lookup, host), reading: lookup === null };
}

/**
 * Whether an answer may read better later, so the tab reads again after a
 * while: Timber could not be run or read, it failed for a reason other than
 * a remote on neither host, or a list was cut short, offline, by a failure,
 * or by a login the person may have fixed since. A missing saved base reads
 * again with a new commit, as everything does.
 */
export function reviewersWorthReadingAgain(lookup: ReviewersLookup | null): boolean {
	if (lookup === null) return false;
	if (!lookup.ok) return true;
	if (lookup.outcome === "failed") return lookup.reason === "failed";
	// A sign-in or access fixed meanwhile reads better too. Without a saved base, code owners do not.
	return lookup.incomplete.some(list => list.reason !== "no-base");
}

/** Bitbucket account IDs by id, to name a reviewer by the display name Timber listed. Empty on GitHub, where the id is the name. */
export function reviewerNamesOf(lookup: ReviewersLookup | null): ReadonlyMap<string, string> {
	if (!lookup?.ok || lookup.outcome !== "found" || lookup.host !== "bitbucket") return new Map();
	return new Map(lookup.reviewers.map(candidate => [candidate.id, candidate.name]));
}

/** Why the latest try did not open a pull request, as the form shows it above Timber's diagnostic. */
export interface PullRequestCreationFailure {
	title: string;
	/** What happened to the branch, when that is worth saying. */
	note: string | null;
	failure: TimberFailure;
}

/** A pull request Timber reported, which the tab shows until the pull requests read again list it. */
export interface ReportedPullRequestView {
	outcome: "created" | "exists";
	number: number;
	url: string;
	/** A line above the pull request. Null when the toast said it all. */
	note: string | null;
}

/**
 * The reviewers Timber could not request on a pull request it created or
 * found, shown below what was reported about that pull request until they
 * are put away or the form runs again. Each line names the reviewer and
 * gives Timber's reason.
 */
export interface ReviewerFailuresView {
	number: number;
	lines: string[];
}

/** What one ending of `timber pr` shows. */
export interface PullRequestCreationView {
	toast: string | null;
	failure: PullRequestCreationFailure | null;
	reported: ReportedPullRequestView | null;
	reviewerFailures: ReviewerFailuresView | null;
}

/** The reviewers that could not be requested, or null when every one was, or none was asked for. */
function reviewerFailuresOf(number: number, reviewers: readonly ReviewerRequestOutcome[], names: ReadonlyMap<string, string>): ReviewerFailuresView | null {
	const lines = reviewers.filter(reviewer => reviewer.result === "failed").map(reviewer => `Review could not be requested from ${names.get(reviewer.name) ?? reviewer.name}. ${reviewer.diagnostic}`);
	return lines.length === 0 ? null : { number, lines };
}

/** The end of the toast: a second sentence when some reviewers could not be requested. */
function notRequested(failures: ReviewerFailuresView | null): string {
	if (failures === null) return "";
	const count = failures.lines.length;
	return count === 1 ? ". 1 reviewer could not be requested." : `. ${count} reviewers could not be requested.`;
}

const NOT_OPENED = "Timber did not open the pull request";
const RETRY_FINDS_IT = "Trying again reports a pull request that was opened as already open.";

/**
 * Map how `timber pr` ended to what the tab shows. `names` gives the display
 * name of a Bitbucket account ID (`reviewerNamesOf`), since Timber names
 * a Bitbucket reviewer by the ID it was given.
 */
export function presentPullRequestCreation(result: CreatePullRequestResult, names: ReadonlyMap<string, string> = new Map()): PullRequestCreationView {
	switch (result.outcome) {
		case "created": {
			const reviewerFailures = reviewerFailuresOf(result.number, result.reviewers, names);
			return { toast: `Pull request #${result.number} opened${notRequested(reviewerFailures)}`, failure: null, reported: { outcome: "created", number: result.number, url: result.url, note: null }, reviewerFailures };
		}
		case "exists": {
			const into = result.base === null ? "" : ` into ${result.base}`;
			const note = `A pull request from this branch${into} was already open, so Timber opened no other: #${result.number}.${result.published ? " Timber published the branch's new commits to it." : ""}`;
			return { toast: null, failure: null, reported: { outcome: "exists", number: result.number, url: result.url, note }, reviewerFailures: reviewerFailuresOf(result.number, result.reviewers, names) };
		}
		case "refused":
			return { toast: null, reported: null, reviewerFailures: null, failure: { title: NOT_OPENED, note: "Nothing was pushed, and no ref changed.", failure: result.failure } };
		case "failed": {
			if (!result.ran) return { toast: null, reported: null, reviewerFailures: null, failure: { title: "The pull request was not opened", note: null, failure: result.failure } };
			const note = result.published === true
				? `Timber published the branch before this failed, so the branch on the remote has its commits. ${RETRY_FINDS_IT}`
				: result.published === false
					? "This run pushed nothing."
					: `What it did is unknown: the branch may have been published and a pull request opened. The pull requests were read again. ${RETRY_FINDS_IT}`;
			return { toast: null, reported: null, reviewerFailures: null, failure: { title: NOT_OPENED, note, failure: result.failure } };
		}
	}
}
