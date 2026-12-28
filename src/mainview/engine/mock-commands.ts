import { type Assignment, type BranchSuggestion, type IssueLink, type NewWorktreeRequest, type OpenWorktreeRequest, type Repository, type SavedBase, type Worktree, type WorktreeCommandResult, worktreeId } from "../../shared/model";
import { isCommitHash } from "../../shared/file-changes";
import type { Issue } from "../../shared/issues";
import { RESULT_FILE_PLACEHOLDER, type ResultCommand, type TimberRun, describeTimberCommand, readTimberResult } from "../../shared/timber-result";
import { newWorktreeArguments, openWorktreeArguments, worktreeCommandResult } from "../../shared/worktree-commands";
import { TRACKER_NAMES } from "../issue-format";
import { mockIssueBranch, sampleIssue, sampleIssueLink, sampleLogin } from "./mock-issue-lists";
import { sampleBaseCounts } from "./mock-base";

/**
 * Acting out `timber new` and `timber open` for the mock engine. Nothing
 * runs. Each ending writes the record Timber would write, and the record is
 * read exactly as the main process reads a real one, so the interface is
 * tried against the same results it gets in the desktop app.
 */

/** How the acted commands end. */
export const commandEndings = {
	"succeeds": "Timber does what was asked",
	"refused": "Timber refuses before anything is created",
	"ambiguous": "Timber finds several matches for what was typed, and lists them",
	"stops-after-create": "Timber creates the worktree, then stops before setup",
	"setup-fails": "Timber creates the worktree, and its setup script then fails in the setup terminal",
	"no-result": "Timber exits with 0 but leaves no result",
} as const;

export type CommandEnding = keyof typeof commandEndings;

export const isCommandEnding = (value: unknown): value is CommandEnding => typeof value === "string" && Object.hasOwn(commandEndings, value);

/** A worktree as Timber writes it in a record. */
function worktreeRecord(worktree: Worktree): object {
	const { path, canonicalPath, branch, head, detached, pathExists, changes } = worktree;
	return {
		path, canonicalPath, branch, head, detached, pathExists,
		isPrimary: worktree.primary,
		locked: worktree.locked ? { reason: null } : null,
		prunable: worktree.prunable ? { reason: null } : null,
		status: changes.kind === "known" ? { ...changes, ignored: [] } : changes,
	};
}

/** Reads acted results for one command in one repository. */
function stage(command: ResultCommand, repository: Repository, shown: string) {
	const record = (fields: object) => JSON.stringify({
		schemaVersion: 1, command, outcome: "succeeded", exitCode: 0, materialized: false, diagnostic: null, worktree: null,
		repository: { commonGitDir: `${repository.path}/.git`, primaryWorktreeRoot: repository.path, currentWorktreeRoot: repository.path },
		...fields,
	});
	const read = (text: string | null, exitCode: number, printed: string): WorktreeCommandResult => {
		const run: TimberRun = { command: shown, result: readTimberResult(command, text, exitCode), output: { text: printed, truncated: false } };
		return worktreeCommandResult(run);
	};
	return {
		succeeded: (fields: object, printed: string) => read(record(fields), 0, printed),
		failed: (diagnostic: string, fields: object = {}, printed = "") => read(record({ outcome: "failed", exitCode: 1, diagnostic, ...fields }), 1, `${printed}error: ${diagnostic}\n`),
		noResult: (printed: string) => read(null, 0, printed),
	};
}

type Staged = ReturnType<typeof stage>;

const stoppedDiagnostic = (path: string) =>
	`Could not save the base association; created worktree retained at ${path}. Setup and launch have not run. Inspect its private Git metadata and permissions, then retry with:\ntimber rebase --base refs/remotes/origin/main -- '${path}'`;

/** Timber's words for a workflow its settings do not have, word for word. */
export const UNKNOWN_WORKFLOW_DIAGNOSTIC = "Unknown workflow. Restore its definition or assign another configured workflow with --workflow <name>.";

/** What Timber prints when `--no-setup` skipped the pretend setup script every mock repository has. */
const skippedNote = (path: string, workflow: string | undefined) =>
	`Setup skipped (--no-setup). Run it with: timber open --setup${workflow === undefined ? "" : ` --workflow ${workflow}`} -- '${path}'\n`;

/** The branch the mock makes of what was typed. The real Timber has its own rules. */
function branchFor(name: string): string {
	const trimmed = name.trim();
	// An issue gets a branch named after its key, as Timber names one after the issue's title.
	const issue = /^(github|jira|linear):(\S+)$/.exec(trimmed);
	if (issue) return issue[1] === "github" ? `GH-${issue[2]}` : issue[2]!;
	return /\s/.test(trimmed) ? trimmed.toLowerCase().replaceAll(/\s+/g, "-") : trimmed;
}

/** Timber's guidance when what was typed matches more than one branch. */
const ambiguousDiagnostic = (input: string) =>
	`Input "${input}" matches 2 targets. Did you mean one of these exact branches or paths?\n  fork/${input}\n  origin/${input}`;

/**
 * The base the pretend Timber saves for a new worktree: the one asked for, or
 * `origin/main`, as a canonical ref. A full commit hash, in any case, is saved
 * as a commit base in lowercase, as Timber does.
 */
function savedBaseFor(base: string | null): SavedBase {
	const chosen = base ?? "origin/main";
	if (isCommitHash(chosen.toLowerCase())) return { kind: "commit", commit: chosen.toLowerCase() };
	return { kind: "assigned", ref: chosen.startsWith("refs/") ? chosen : `refs/remotes/${chosen}` };
}

function newWorktreeIn(repository: Repository, branch: string, base: Worktree["base"], sync: Worktree["sync"] = { kind: "unpublished" }): Worktree {
	const path = `${repository.path}-worktrees/${branch.replaceAll("/", "-")}`;
	const head = "0000000000000000000000000000000000000000";
	return {
		id: worktreeId(`${repository.path}/.git`, { path, canonicalPath: path }),
		path,
		canonicalPath: path,
		branch,
		head,
		primary: false,
		detached: false,
		locked: false,
		prunable: false,
		pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] },
		base,
		issue: null,
		sync,
		// A new worktree starts at its base.
		baseCounts: sampleBaseCounts(base, head),
	};
}

/**
 * What Timber does with the issue `timber new` looked up, before anything is
 * created: refuse, in its own words and with the record's fields, or go on
 * with the assignment to write, if one was asked for.
 */
export function issueAssignmentFor(issue: Issue, request: NewWorktreeRequest): { refused: string; fields?: object } | { assignment: Assignment | undefined } {
	const id = issue.tracker === "github" ? `GH-${issue.key}` : issue.key;
	if (issue.status.category === "closed" && request.allowClosed !== true) return { refused: `${TRACKER_NAMES[issue.tracker]} issue ${id} is ${issue.status.name.toLowerCase()}. Rerun with -c to start work on it anyway. Nothing was created.` };
	if (request.branch !== undefined && !request.branch.startsWith(`${id}-`)) return { refused: `Branch name ${request.branch} must start with ${id}-. No worktree was created.` };
	if (request.assign === undefined) return { assignment: undefined };
	const me = sampleLogin[issue.tracker];
	const previous = issue.assignee === null ? [] : [issue.assignee];
	if (issue.assignee !== null && issue.assignee !== me && request.assign === "reassign") return { assignment: { result: "reassigned", me, previous, diagnostic: null } };
	if (issue.assignee !== null && issue.assignee !== me) {
		const notAttempted = { tracker: issue.tracker, key: issue.key, result: "not-attempted", me, previous, diagnostic: null };
		// Timber's own words go on to offer --reassign, which the app passes only once the person chose it.
		return { refused: `${TRACKER_NAMES[issue.tracker]} issue ${id} is assigned to ${issue.assignee}. Nothing was created.\nTo replace them with you, rerun with --reassign.`, fields: { assignment: notAttempted } };
	}
	return { assignment: { result: issue.assignee === me ? "already-mine" : "assigned", me, previous, diagnostic: null } };
}

/** Why Timber refuses to create a worktree for `branch`, or null when it goes on. */
export function newBranchProblem(repository: Repository, branch: string): string | null {
	if (branch === "") return "Invalid branch name: branch name must not be blank.";
	const existing = repository.worktrees.find(worktree => worktree.branch === branch);
	if (existing) return `Branch ${branch} is already checked out at ${existing.path}. Use timber open instead.`;
	return null;
}

/** How `timber new` ends once it creates the worktree for `branch`. */
function createdByNew(
	acted: Staged, repository: Repository, request: NewWorktreeRequest, ending: Exclude<CommandEnding, "refused" | "ambiguous">,
	branch: string, issue: Issue | null, assignment: Assignment | undefined,
): { result: WorktreeCommandResult; created: Worktree | null } {
	const link = issue === null ? null : sampleIssueLink(request.name.trim());
	const created = { ...newWorktreeIn(repository, branch, savedBaseFor(request.base)), issue: link };
	const fields = { materialized: true, worktree: worktreeRecord(created) };
	const recorded = (written: Assignment | undefined) => (written === undefined || issue === null ? {} : { assignment: { tracker: issue.tracker, key: issue.key, ...written } });
	const printed = `Created ${branch} at ${created.path}\n`;
	switch (ending) {
		case "succeeds":
		case "setup-fails":
			// With --no-setup Timber answers before setup, which fails later, in its session.
			return { result: acted.succeeded({ ...fields, setupSkipped: true, ...recorded(assignment) }, printed + skippedNote(created.path, request.workflow)), created };
		case "stops-after-create":
			// Timber stops before it writes the assignee, so nothing was assigned.
			return { result: acted.failed(stoppedDiagnostic(created.path), { ...fields, ...recorded(assignment && { ...assignment, result: "not-attempted" }) }, printed), created };
		case "no-result":
			return { result: acted.noResult(printed), created };
	}
}

/**
 * Act out `timber new`. `created` is the worktree to add to the pretend
 * disk, or null when the command made none. A branch that is checked out
 * already is refused whatever the ending, as Timber does, and so is a
 * workflow that is not in `workflows`, the names the repository has.
 */
export function actOutNew(
	repository: Repository,
	request: NewWorktreeRequest,
	ending: CommandEnding,
	workflows: readonly string[] = [],
): { result: WorktreeCommandResult; created: Worktree | null } {
	const acted = stage("new", repository, describeTimberCommand(newWorktreeArguments(request, RESULT_FILE_PLACEHOLDER)));
	const refused = (diagnostic: string, fields?: object) => ({ result: acted.failed(diagnostic, fields), created: null });
	if (request.workflow !== undefined && !workflows.includes(request.workflow)) return refused(UNKNOWN_WORKFLOW_DIAGNOSTIC);
	// An issue the samples know is looked up once, before anything is created, as Timber does, and the new worktree is linked to it.
	const issue = /^(github|jira|linear):/.test(request.name.trim()) ? sampleIssue(request.name.trim()) : null;
	const forIssue = request.branch !== undefined || request.assign !== undefined || request.allowClosed === true;
	if (forIssue && issue === null) return refused(`Could not find ${request.name}. Nothing was created.`);
	let assignment: Assignment | undefined;
	if (issue !== null) {
		const checked = issueAssignmentFor(issue, request);
		if ("refused" in checked) return refused(checked.refused, checked.fields);
		assignment = checked.assignment;
	}
	// An issue's own branch is the name its lists report, as Timber makes both with the same code.
	const branch = request.branch ?? (issue === null ? branchFor(request.name) : mockIssueBranch(issue));
	const problem = newBranchProblem(repository, branch);
	if (problem !== null) return refused(problem);
	if (ending === "refused") return refused(`Base branch ${request.base ?? "main"} is missing or ambiguous. Select an exact branch.`);
	if (ending === "ambiguous") return refused(ambiguousDiagnostic(request.name));
	return createdByNew(acted, repository, request, ending, branch, issue, assignment);
}

type LinkedIssue = Extract<IssueLink, { kind: "linked" }>;

type OpenActed = { result: WorktreeCommandResult; created: Worktree | null; replaced?: Worktree };

/**
 * The worktree `timber open` found, with the issue it was asked to link, as
 * Timber links it: refused for the primary worktree or one linked to another
 * issue. `replaced` is the worktree with its new link, when there is one.
 */
export function linkFound(found: Worktree | undefined, link: LinkedIssue | null): { refused: string } | { found: Worktree | undefined; replaced: Worktree | undefined } {
	if (!found || link === null) return { found, replaced: undefined };
	if (found.primary) return { refused: "The primary worktree cannot be linked to an issue." };
	const before = found.issue;
	if (before?.kind === "linked" && (before.tracker !== link.tracker || before.key !== link.key)) {
		return { refused: `This worktree is already linked to ${before.tracker}:${before.key}; nothing was changed. Rerun with --replace-issue to replace the link.` };
	}
	const replaced = { ...found, issue: link };
	return { found: replaced, replaced };
}

/** How `timber open` ends for a worktree that is there already. */
function openedExisting(acted: Staged, found: Worktree, replaced: Worktree | undefined, ending: Exclude<CommandEnding, "ambiguous">): OpenActed {
	const fields = { worktree: worktreeRecord(found) };
	const printed = `Opened existing worktree at ${found.path}\n`;
	const linked = replaced === undefined ? {} : { replaced };
	switch (ending) {
		case "succeeds":
			return { result: acted.succeeded(fields, printed), created: null, ...linked };
		case "refused":
			return { result: acted.failed(`Worktree ${found.path} is missing or unverifiable. Check it before opening it again.`), created: null };
		case "setup-fails":
		case "stops-after-create":
			// An existing worktree runs no setup and creates nothing, so there is nothing to fail.
			return { result: acted.succeeded(fields, printed), created: null, ...linked };
		case "no-result":
			return { result: acted.noResult(printed), created: null };
	}
}

/**
 * The base `timber open` saves for the branch `name` it creates a worktree
 * for, as Timber decides it: `--base` if given, else the default,
 * `origin/main`. The local branch itself is refused as a base.
 */
function openedBase(name: string, base: string | undefined): { saved: SavedBase } | { refused: string } {
	const saved = savedBaseFor(base ?? null);
	if (saved.kind === "assigned" && saved.ref === `refs/heads/${name}`) return { refused: `Cannot use the branch ${name} as its own base; nothing was changed. Choose another --base.` };
	return { saved };
}

/** How `timber open` ends for a branch with no worktree, which it then creates, linked to `link`. */
function openedBranch(
	acted: Staged, repository: Repository, request: OpenWorktreeRequest, ending: Exclude<CommandEnding, "ambiguous">,
	branches: readonly BranchSuggestion[], link: LinkedIssue | null,
): OpenActed {
	const { selector } = request;
	// As Timber does: an exact local branch, then an exact remote branch, also when named without its remote.
	const branch = branches.find(candidate => candidate.selector === selector)
		?? branches.find(candidate => candidate.kind === "remote" && candidate.selector === `origin/${selector}`);
	if (!branch || ending === "refused") return { result: acted.failed(`No existing branch or worktree matches "${selector}". Check the exact branch or absolute worktree path.`), created: null };
	// A remote-tracking branch becomes a local branch that follows it. A new worktree always leaves its setup to the app.
	const name = branch.kind === "remote" ? branch.selector.slice(branch.selector.indexOf("/") + 1) : branch.selector;
	const base = openedBase(name, request.base);
	if ("refused" in base) return { result: acted.failed(base.refused), created: null };
	// As Timber does: opening a branch saves the base asked for, else the default. With --issue, it saves the link.
	const created = { ...newWorktreeIn(repository, name, base.saved, branch.kind === "remote" ? { kind: "tracking", upstream: branch.selector, ahead: 0, behind: 0 } : { kind: "unpublished" }), issue: link };
	const fields = { materialized: true, worktree: worktreeRecord(created) };
	const printed = `Created worktree at ${created.path}\n`;
	switch (ending) {
		case "succeeds":
		case "setup-fails":
			return { result: acted.succeeded({ ...fields, setupSkipped: true }, printed + skippedNote(created.path, request.workflow)), created };
		case "stops-after-create":
			return { result: acted.failed(stoppedDiagnostic(created.path), fields, printed), created };
		case "no-result":
			return { result: acted.noResult(printed), created };
	}
}

/**
 * Act out `timber open`. The pretend Timber knows a worktree by its branch or
 * its path, and a branch without a worktree by the name `branches` lists it
 * under. `created` is the worktree to add to the pretend disk, or null when
 * the command made none. A workflow that is not in `workflows` is refused.
 */
export function actOutOpen(
	repository: Repository,
	request: OpenWorktreeRequest,
	ending: CommandEnding,
	branches: readonly BranchSuggestion[] = [],
	workflows: readonly string[] = [],
): OpenActed {
	const acted = stage("open", repository, describeTimberCommand(openWorktreeArguments(request, RESULT_FILE_PLACEHOLDER)));
	const { selector } = request;
	const refused = (diagnostic: string) => ({ result: acted.failed(diagnostic), created: null });
	if (request.workflow !== undefined && !workflows.includes(request.workflow)) return refused(UNKNOWN_WORKFLOW_DIAGNOSTIC);
	if (ending === "ambiguous") return refused(ambiguousDiagnostic(selector));
	const existing = repository.worktrees.find(worktree => worktree.path === selector || worktree.branch === selector);
	// As Timber does: --base only for a worktree this creates, refused before the issue lookup.
	if (existing && request.base !== undefined) {
		return refused(`--base applies only when timber open creates a worktree; ${existing.path} already exists and nothing was changed. Change its base with: timber base --set <ref> -- ${existing.path}`);
	}
	// As Timber does with --issue: the issue is looked up once, before anything is created.
	const link = request.issue === undefined ? null : sampleIssueLink(request.issue);
	if (request.issue !== undefined && link === null) return refused(`Could not find ${request.issue}. Nothing was changed.`);

	const linked = linkFound(existing, link);
	if ("refused" in linked) return refused(linked.refused);
	if (linked.found) return openedExisting(acted, linked.found, linked.replaced, ending);
	return openedBranch(acted, repository, request, ending, branches, link);
}
