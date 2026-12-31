/**
 * Deleting a local branch that has no worktree, with version 1 of
 * `timber __app-branch-delete` (docs/ide-contract.md in the Timber
 * repository, "Delete a branch without a worktree"). Timber decides whether
 * the branch may be deleted and what would be lost: `preview` says so and
 * deletes nothing, and `apply` deletes exactly what one preview described.
 * Pure: the main process runs Timber and hands what it printed here.
 *
 * The app always passes `--keep-review`, so a review on the remote is never
 * deleted: nothing on a remote changes.
 */
import type { TimberFailure, TimberStatus } from "./model";
import { SUPPORTED_SCHEMA_VERSION } from "./timber-ls";
import { type Fields, displayText, isFields, readEnvelope } from "./timber-record";
import { APPROVAL_FILE_PLACEHOLDER, RESULT_FILE_PLACEHOLDER, type TimberRun, describeTimberCommand, failureOf } from "./timber-result";
import { satisfiesTimberVersion } from "./timber-version";

/** The first Timber release with `branch delete`. */
export const BRANCH_DELETE_TIMBER_VERSION = "0.5.11";

/**
 * Why no branch can be deleted with the Timber the app found, or null when
 * one can. `null` for the status is a look that has not answered yet.
 */
export function whyNoBranchDelete(status: TimberStatus | null): string | null {
	const needs = `Needs Timber ${BRANCH_DELETE_TIMBER_VERSION} or newer.`;
	if (status === null) return `${needs} The app is still looking for Timber.`;
	if (status.state === "not-found") return `${needs} Timber was not found.`;
	if (status.state === "too-old") return `${needs} This one is ${status.found}.`;
	return satisfiesTimberVersion(status.version, BRANCH_DELETE_TIMBER_VERSION) ? null : `${needs} This one is ${status.version}.`;
}

/** Everything after `timber` for a preview. The branch comes after `--`, so a name that starts with a dash is no option. */
export const branchDeletePreviewArguments = (branch: string): string[] => ["__app-branch-delete", "preview", "--keep-review", "--", branch];

/** Everything after `timber` for the delete. The options are not repeated: they come from the approved preview. */
export const branchDeleteApplyArguments = (approvalFile: string, resultFile: string, branch: string): string[] =>
	["__app-branch-delete", "apply", "--approval-file", approvalFile, "--result-file", resultFile, "--", branch];

/** The delete command as it is shown, with placeholders for its two temporary files. */
export const describeBranchDeleteApply = (branch: string): string =>
	describeTimberCommand(branchDeleteApplyArguments(APPROVAL_FILE_PLACEHOLDER, RESULT_FILE_PLACEHOLDER, branch));

export interface BranchCommit {
	commit: string;
	subject: string;
}

/** Why the commits are safe: in the base, on the upstream, or in other local branches and tags. `none` loses some. */
export type BranchPreservation = "integrated" | "published" | "contained" | "none";

/** One preview, in the app's words. It describes one state of one branch and nothing else. */
export interface BranchDeletePreview {
	branch: string;
	/** The branch's last commit. */
	commit: string;
	subject: string;
	/** Unix milliseconds. Timber refuses the preview from this moment on. */
	expiresAt: number;
	preservation: BranchPreservation;
	/** Where the commits are kept, or null when several refs hold them together, or none does. */
	keptIn: string | null;
	/** Why deleting loses commits; null unless `preservation` is `none`. */
	reason: string | null;
	/** The commits kept nowhere else, newest first, as many as Timber lists. */
	lost: BranchCommit[];
	/** Every commit kept nowhere else, listed or not. */
	lostCount: number;
}

export type BranchDeletePreviewReading =
	| { ok: true; preview: BranchDeletePreview }
	| { ok: false; message: string };

const PREVIEW_NAME = "timber __app-branch-delete preview";
const SNAPSHOT = /^[a-f0-9]{64}$/;
const COMMIT = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const PRESERVATIONS: readonly string[] = ["integrated", "published", "contained", "none"];

const unreadable = (detail: string): BranchDeletePreviewReading =>
	({ ok: false, message: `${PREVIEW_NAME} did not answer with a preview this app can read: ${detail}.` });

const textOrNull = (value: unknown): value is string | null => value === null || typeof value === "string";
const shown = (value: string | null): string | null => value === null ? null : displayText(value, 500);

function readCommit(value: unknown): BranchCommit | null {
	if (!isFields(value) || typeof value.commit !== "string" || !COMMIT.test(value.commit) || typeof value.subject !== "string") return null;
	return { commit: value.commit, subject: displayText(value.subject) };
}

/** What Timber found the commits' fate to be, or what finishes "did not answer with a preview this app can read: ...". */
function readFate(record: Fields): Pick<BranchDeletePreview, "preservation" | "keptIn" | "reason" | "lost" | "lostCount"> | string {
	const { preservation, keptIn, reason, unpreservedCommits, unpreservedCount, confirmationRequired } = record;
	if (typeof preservation !== "string" || !PRESERVATIONS.includes(preservation)) return "it does not say whether the commits are kept";
	if (confirmationRequired !== (preservation === "none")) return "it disagrees with itself on whether commits are lost";
	if (!textOrNull(keptIn) || !textOrNull(reason)) return "it does not say where the commits are";
	const lost = Array.isArray(unpreservedCommits) ? unpreservedCommits.map(readCommit) : [null];
	if (!lost.every(entry => entry !== null)) return "it does not list the commits that would be lost";
	if (typeof unpreservedCount !== "number" || !Number.isSafeInteger(unpreservedCount) || unpreservedCount < lost.length) return "it does not count the commits that would be lost";
	// Losing commits must name some, and keeping them must name none.
	if ((unpreservedCount > 0) !== (preservation === "none")) return "it disagrees with itself on whether commits are lost";
	return { preservation: preservation as BranchPreservation, keptIn: shown(keptIn), reason: shown(reason), lost, lostCount: unpreservedCount };
}

/** Whether a preview is for this repository and leaves the remote alone, as was asked. */
function asAsked(record: Fields, repository: string): boolean {
	const { options, review } = record;
	const at = isFields(record.repository) ? record.repository.primaryWorktreeRoot : null;
	return at === repository && isFields(options) && options.keepReview === true && options.deleteReview === undefined && options.base === undefined && review === null;
}

/**
 * Read what one successful run of the preview printed on standard output. A
 * preview is used only as a whole, and only when it answers the question that
 * was asked: this branch of this repository, with the review kept.
 */
export function readBranchDeletePreview(stdout: string, asked: { repository: string; branch: string }): BranchDeletePreviewReading {
	const envelope = readEnvelope(stdout, PREVIEW_NAME, SUPPORTED_SCHEMA_VERSION);
	if (!envelope.ok) return envelope.problem === "version" ? { ok: false, message: envelope.message } : unreadable(envelope.detail);
	const { record } = envelope;

	const { snapshot, expiresAt, branch } = record;
	if (typeof snapshot !== "string" || !SNAPSHOT.test(snapshot)) return unreadable("it has no snapshot");
	if (typeof expiresAt !== "number" || !Number.isSafeInteger(expiresAt) || expiresAt < 0) return unreadable("it does not say when it expires");
	if (!asAsked(record, asked.repository) || !isFields(branch) || branch.name !== asked.branch) return unreadable("it is not for what was asked");
	const last = readCommit(branch);
	if (last === null) return unreadable("it does not say what the branch's last commit is");
	const fate = readFate(record);
	if (typeof fate === "string") return unreadable(fate);
	return { ok: true, preview: { branch: asked.branch, ...last, expiresAt, ...fate } };
}

/** What the interface asks to preview. */
export interface BranchDeletePreviewRequest {
	/** The path of the repository's primary checkout, as the app lists it. */
	repository: string;
	/** The local branch's name. */
	branch: string;
}

/** The preview to show and a name for it. The approval stays with the engine. */
export type BranchDeletePreviewResult =
	| {
		outcome: "previewed";
		/** Names this one preview for `deleteBranch`. It can be used once. */
		id: string;
		preview: BranchDeletePreview;
	}
	/** Timber refused, could not be run, or answered with something else. Nothing can be approved, and nothing was deleted. */
	| { outcome: "failed"; failure: TimberFailure };

/** What the interface asks after the person pressed Delete branch. */
export interface BranchDeleteRequest extends BranchDeletePreviewRequest {
	/** The `id` of the preview the person was looking at. */
	preview: string;
}

/** A branch that is gone though the run failed: the commit it held and Timber's command that brings it back. */
export interface GoneBranch {
	commit: string;
	restore: string;
}

/** How a delete ended. After every one that ran, the list of branches must be read again. */
export type BranchDeleteResult =
	| { outcome: "deleted" }
	| {
		outcome: "failed";
		failure: TimberFailure;
		/** False when nothing was run, so nothing changed. */
		ran: boolean;
		/** Present when Timber says the branch is gone all the same. */
		gone?: GoneBranch;
	};

/** The branch a result record says was deleted, or null. */
function readGone(fields: Fields | undefined): GoneBranch | null {
	const deleted = fields?.branchDelete;
	if (!isFields(deleted) || typeof deleted.commit !== "string" || !COMMIT.test(deleted.commit) || typeof deleted.restore !== "string") return null;
	return { commit: deleted.commit, restore: displayText(deleted.restore, 500) };
}

/** How one run of `timber __app-branch-delete apply` ended, from its result. */
export function readBranchDelete(run: TimberRun): BranchDeleteResult {
	if (run.result.outcome === "succeeded") return { outcome: "deleted" };
	const gone = readGone(run.result.record?.fields);
	return {
		outcome: "failed",
		ran: true,
		failure: failureOf(run) ?? { command: run.command, diagnostic: "Timber reported that the delete was cancelled.", output: run.output },
		...(gone === null ? {} : { gone }),
	};
}
