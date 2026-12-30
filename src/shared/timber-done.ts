import type { TimberFailure } from "./model";
import type { PullRequestEntry } from "./pull-requests";
import { type ListedRepository, type ListedWorktree, SUPPORTED_SCHEMA_VERSION, readRepository, readWorktree } from "./timber-ls";
import { APPROVAL_FILE_PLACEHOLDER, RESULT_FILE_PLACEHOLDER, type TimberRun, describeTimberCommand, failureOf } from "./timber-result";
import { type Fields, displayText, isFields, readEnvelope } from "./timber-record";

/**
 * Removing a worktree through Timber's native cleanup approval, version 1 of
 * its machine interface (docs/ide-contract.md in the Timber repository):
 * `timber __ide-done preview` says what would be removed and changes nothing,
 * and `timber __ide-done apply` removes exactly what one preview described.
 *
 * Pure: the main process runs Timber (see src/bun/done.ts). Nothing here
 * decides what is safe to delete. The app shows what the preview says, and
 * Timber decides.
 */

/** The choices in the Done dialog. Each one is a flag of the preview. */
export interface DoneOptions {
	/** Remove the folder but leave the local branch. */
	keepBranch: boolean;
	/** Have Timber refuse while ignored files exist, instead of deleting them. Nothing is copied. */
	keepIgnored: boolean;
	/** The branch Timber checks the worktree against, or null for Timber's own choice. */
	base: string | null;
	/**
	 * What becomes of the branch's review on the review remote (issue 688).
	 * `keep` is `--keep-review`, `delete` is `--delete-review`, and `default`
	 * passes neither, so Timber deletes it only when the signed-in login's
	 * pull request merged the branch's last commit. Only `doneReviewOption`
	 * gives anything but `keep`, and only for the pull request's author.
	 */
	review: DoneReviewOption;
}

export type DoneReviewOption = "default" | "delete" | "keep";

/** Keeps the review: deleting one is only for its pull request's author, as `doneReviewChoice` says. */
export const DEFAULT_DONE_OPTIONS: DoneOptions = { keepBranch: false, keepIgnored: false, base: null, review: "keep" };

/**
 * The review option for the author's switch. On, with the pull request
 * merged, is Timber's own rule (plain `timber done`); on otherwise asks for
 * `--delete-review`; off keeps it. Keeping the branch keeps the review too:
 * Timber refuses `--delete-review` with `--keep-branch`.
 */
export function doneReviewOption(switchOn: boolean, merged: boolean, keepBranch: boolean): DoneReviewOption {
	if (!switchOn || keepBranch) return "keep";
	return merged ? "default" : "delete";
}

/**
 * Whether the Done dialog offers the switch, and where it starts. Only when
 * the signed-in login opened the branch's pull request; anyone else, an
 * author that is not known, or no pull request gets no switch and the review
 * is kept. `always` is the "Delete my review on Done" setting at "Always":
 * the switch starts on whether the pull request merged or not.
 */
export function doneReviewChoice(entry: PullRequestEntry | null, always: boolean): { offered: false } | { offered: true; merged: boolean; on: boolean } {
	if (entry?.outcome !== "found" || entry.pullRequest.viewerIsAuthor !== true) return { offered: false };
	const merged = entry.pullRequest.state === "merged";
	return { offered: true, merged, on: always || merged };
}

/**
 * What becomes of the review of a worktree on `branch` with the author's
 * switch on: what its own Done dialog would start with. A pull request read
 * for another branch than the worktree has says nothing of its review, so that
 * is kept. `always` is as for `doneReviewChoice`; false, as the phone passes,
 * never gives `delete`.
 */
export function reviewOptionFor(entry: PullRequestEntry | null, branch: string | null, always: boolean): DoneReviewOption {
	if (branch === null || entry?.branch !== branch) return "keep";
	const choice = doneReviewChoice(entry, always);
	return choice.offered ? doneReviewOption(choice.on, choice.merged, false) : "keep";
}

/** How long Timber accepts a preview, as its contract says. The preview's own `expiresAt` is what counts. */
export const DONE_PREVIEW_MINUTES = 10;

/**
 * Everything after `timber` for a preview. `path` is the worktree's registered
 * path, verbatim. The base is joined to its flag, so a name that starts with
 * a dash cannot be read as another option.
 */
export function donePreviewArguments(path: string, options: DoneOptions): string[] {
	return [
		"__ide-done", "preview",
		...(options.keepBranch ? ["--keep-branch"] : []),
		...(options.keepIgnored ? ["--keep-ignored"] : []),
		...(options.review === "delete" ? ["--delete-review"] : options.review === "keep" ? ["--keep-review"] : []),
		...(options.base === null ? [] : [`--base=${options.base}`]),
		"--", path,
	];
}

/** Everything after `timber` for the removal. The options are not repeated: they come from the approved preview. */
export function doneApplyArguments(approvalFile: string, resultFile: string, path: string): string[] {
	return ["__ide-done", "apply", "--approval-file", approvalFile, "--result-file", resultFile, "--", path];
}

/** The preview command as it is shown. */
export const describeDonePreview = (path: string, options: DoneOptions) => describeTimberCommand(donePreviewArguments(path, options));

/** The removal command as it is shown, with placeholders for its two temporary files. */
export const describeDoneApply = (path: string) => describeTimberCommand(doneApplyArguments(APPROVAL_FILE_PLACEHOLDER, RESULT_FILE_PLACEHOLDER, path));

/** One preview, in the app's words. It describes one state of one worktree and nothing else. */
export interface DonePreview {
	/** Timber's fingerprint of what it looked at. Removal is refused when the state no longer matches it. */
	snapshot: string;
	/** Unix milliseconds. Timber refuses the preview from this moment on. */
	expiresAt: number;
	repository: ListedRepository;
	/**
	 * The exact target. `changes` holds the modified and untracked files that
	 * would be lost, with paths relative to the worktree.
	 */
	worktree: ListedWorktree;
	/** Ignored files and folders in the worktree, as Git reports them. */
	ignored: string[];
	/** The options as Timber understood them. */
	options: {
		keepBranch: boolean;
		/** True when ignored files are deleted with the folder. */
		discardIgnored: boolean;
		base: string | null;
		deleteReview: boolean;
		keepReview: boolean;
	};
	/**
	 * The branch's review on the review remote that the removal may delete,
	 * for everyone: always (`--delete-review`), or only when the signed-in
	 * login's pull request merged the branch's last commit. Null when it is
	 * kept whatever happens, and from a Timber before 0.5.0.
	 */
	review: DoneReviewEffect | null;
}

export interface DoneReviewEffect {
	remote: string;
	ref: string;
	when: "always" | "merged-author";
}

/** The fields Timber's version 1 apply command reads from an approval file. */
interface DoneApproval {
	schemaVersion: typeof SUPPORTED_SCHEMA_VERSION;
	snapshot: string;
	expiresAt: number;
	repository: ListedRepository & { currentWorktreeRoot: string };
	worktree: { path: string; canonicalPath: string };
	options: { keepBranch: boolean; discardIgnored: boolean; base?: string; deleteReview?: true; keepReview?: true };
}

export type DonePreviewReading =
	| { ok: true; preview: DonePreview; approval: DoneApproval }
	| { ok: false; message: string };

const PREVIEW_NAME = "timber __ide-done preview";
const SNAPSHOT = /^[a-f0-9]{64}$/;

const unreadable = (detail: string): DonePreviewReading =>
	({ ok: false, message: `${PREVIEW_NAME} did not answer with a preview this app can read: ${detail}.` });

/**
 * Read what one successful run of the preview printed on standard output.
 *
 * A preview is used only as a whole: one version 1 record with a snapshot, an
 * expiry, the repository, the worktree with a known file status, and the
 * options. Anything else is a failure with a message, never part of a
 * preview. Fields the app does not use, or that a later Timber adds within
 * version 1, are ignored.
 */
export function readDonePreview(stdout: string): DonePreviewReading {
	const envelope = readEnvelope(stdout, PREVIEW_NAME, SUPPORTED_SCHEMA_VERSION);
	if (!envelope.ok) return envelope.problem === "version" ? { ok: false, message: envelope.message } : unreadable(envelope.detail);
	const { record } = envelope;

	const { snapshot, expiresAt } = record;
	if (typeof snapshot !== "string" || !SNAPSHOT.test(snapshot)) return unreadable("it has no snapshot");
	if (typeof expiresAt !== "number" || !Number.isSafeInteger(expiresAt) || expiresAt < 0) return unreadable("it does not say when it expires");
	const repository = readPreviewRepository(record.repository);
	if (!repository) return unreadable("it does not say which repository it is for");
	const target = readPreviewWorktree(record.worktree);
	if (typeof target === "string") return unreadable(target);
	const { worktree, canonicalPath, ignored } = target;
	const approvalOptions = readPreviewOptions(record.options);
	if (typeof approvalOptions === "string") return unreadable(approvalOptions);
	const review = readPreviewReview(record.review);
	if (review === undefined) return unreadable("its review is not one this app can read");

	return {
		ok: true,
		preview: {
			snapshot, expiresAt, repository: repository.listed, worktree, ignored,
			options: {
				keepBranch: approvalOptions.keepBranch, discardIgnored: approvalOptions.discardIgnored, base: approvalOptions.base ?? null,
				deleteReview: approvalOptions.deleteReview === true, keepReview: approvalOptions.keepReview === true,
			},
			review,
		},
		approval: {
			schemaVersion: SUPPORTED_SCHEMA_VERSION, snapshot, expiresAt,
			repository: { ...repository.listed, currentWorktreeRoot: repository.currentWorktreeRoot },
			worktree: { path: worktree.path, canonicalPath },
			options: approvalOptions,
		},
	};
}

/** The repository of a preview, with the worktree root it was run from. Null when it cannot be read. */
function readPreviewRepository(value: unknown): { listed: ListedRepository; currentWorktreeRoot: string } | null {
	const listed = readRepository(value);
	if (!listed || !isFields(value) || typeof value.currentWorktreeRoot !== "string" || value.currentWorktreeRoot === "") return null;
	return { listed, currentWorktreeRoot: value.currentWorktreeRoot };
}

/**
 * The worktree of a preview, with its canonical path and ignored files, or
 * what finishes "did not answer with a preview this app can read: ...".
 */
function readPreviewWorktree(value: unknown): { worktree: ListedWorktree; canonicalPath: string; ignored: string[] } | string {
	const worktree = readWorktree(value);
	if (!worktree || !worktree.canonicalPath) return "its worktree is not a worktree record";
	if (worktree.changes.kind !== "known") return "it does not list the files in the worktree";
	// `readWorktree` has checked that the status is an object.
	const ignored = (value as { status: { ignored?: unknown } }).status.ignored;
	if (!Array.isArray(ignored) || !ignored.every(path => typeof path === "string")) return "it does not list the ignored files";
	return { worktree, canonicalPath: worktree.canonicalPath, ignored };
}

/** The options of a preview as the approval file gives them, or what finishes "did not answer with a preview this app can read: ...". */
function readPreviewOptions(options: unknown): DoneApproval["options"] | string {
	if (!isFields(options) || typeof options.keepBranch !== "boolean" || typeof options.discardIgnored !== "boolean") return "it does not say which options it is for";
	if (options.base !== undefined && typeof options.base !== "string") return "its base is not text";
	const review = readReviewFlags(options);
	if (review === null) return "its review options are not true or false";
	return {
		keepBranch: options.keepBranch, discardIgnored: options.discardIgnored,
		...(options.base === undefined ? {} : { base: options.base }),
		...review,
	};
}

/**
 * The review flags of a preview's options, each only when it was given, as
 * Timber prints them and its approval file takes them back. Null when one is
 * not true or false.
 */
function readReviewFlags(options: Fields): { deleteReview?: true; keepReview?: true } | null {
	const flag = (value: unknown) => value === undefined || typeof value === "boolean";
	if (!flag(options.deleteReview) || !flag(options.keepReview)) return null;
	return {
		...(options.deleteReview === true ? { deleteReview: true as const } : {}),
		...(options.keepReview === true ? { keepReview: true as const } : {}),
	};
}

/** The review a preview names, null for none (or a Timber before 0.5.0), or undefined when it cannot be read. */
function readPreviewReview(value: unknown): DoneReviewEffect | null | undefined {
	if (value === undefined || value === null) return null;
	if (!isFields(value) || typeof value.remote !== "string" || typeof value.ref !== "string") return undefined;
	if (value.when !== "always" && value.when !== "merged-author") return undefined;
	return { remote: displayText(value.remote), ref: displayText(value.ref), when: value.when };
}

/** Whether a preview is for these options, so that what is approved is what is on screen. */
export function previewMatchesOptions(preview: DonePreview, options: DoneOptions): boolean {
	return preview.options.keepBranch === options.keepBranch
		&& preview.options.discardIgnored === !options.keepIgnored
		&& preview.options.base === options.base
		&& preview.options.deleteReview === (options.review === "delete")
		&& preview.options.keepReview === (options.review === "keep");
}

/** What the interface asks to preview. */
export interface DonePreviewRequest {
	/** The path of the repository's primary checkout, as the app lists it. */
	repository: string;
	/** The worktree's registered path (`Worktree.path`), verbatim. */
	path: string;
	options: DoneOptions;
}

/**
 * The answer to a preview request. The interface gets the preview to show and
 * a name for it. The approval stays with the engine, so the
 * interface cannot change what is later approved: it can only name a preview.
 */
export type DonePreviewResult =
	| {
		outcome: "previewed";
		/** Names this one preview for `applyDone`. It can be used once. */
		id: string;
		preview: DonePreview;
	}
	/** Timber refused, could not be run, or answered with something else. Nothing can be approved. */
	| { outcome: "failed"; failure: TimberFailure };

/** What the interface asks after the person pressed Remove. */
export interface DoneApplyRequest {
	repository: string;
	path: string;
	/** The `id` of the preview the person was looking at. */
	preview: string;
}

/**
 * What became of the branch's review on the review remote, from the done
 * record's `reviewCleanup`, in as much as the person is told. Kept with the
 * reason `keep-review` is the person's own choice, or the app's for someone
 * who is not the author, and says nothing, as does a review that was not
 * there.
 */
export type DoneReviewOutcome =
	| { kind: "deleted" }
	| DoneReviewKept
	/**
	 * `localOnly`: only the review's ref in this repository was left behind;
	 * the remote did not refuse. `kept` is then why Timber kept the one on the
	 * remote, when it did for a reason worth telling.
	 */
	| { kind: "failed"; ref: string; diagnostic: string | null; localOnly?: true; kept?: DoneReviewKept };

export interface DoneReviewKept {
	kind: "kept";
	reason: DoneReviewKeptReason;
	diagnostic: string | null;
}

export type DoneReviewKeptReason = "not-author" | "not-merged" | "different-commit" | "no-pull-request"
	| "offline" | "sign-in-needed" | "not-github" | "lookup-failed" | "setting";

const KEPT_REASONS: readonly string[] = ["not-author", "not-merged", "different-commit", "no-pull-request", "offline", "sign-in-needed", "not-github", "lookup-failed", "setting"];

/** Text from a record field made safe to show, or null when it is not text or says nothing. */
const shownText = (value: unknown, limit = 300): string | null => typeof value === "string" && value.trim() !== "" ? displayText(value.trim(), limit) : null;

/** The first local review ref a record says could not be deleted, with why. */
function retainedRef(cleanup: Fields): { ref: string | null; diagnostic: string | null } {
	const retained = Array.isArray(cleanup.retainedRefs) ? cleanup.retainedRefs.find(isFields) : undefined;
	return { ref: shownText(retained?.ref), diagnostic: shownText(retained?.diagnostic) };
}

/** What the record's remote part says of the review, when it says it was deleted or kept for a reason worth telling. */
function remoteOutcome(remote: Fields, diagnostic: string | null): DoneReviewOutcome | null {
	if (remote.outcome === "deleted-merged-author" || remote.outcome === "deleted-requested") return { kind: "deleted" };
	const reason = remote.outcome === "kept" && typeof remote.reason === "string" && KEPT_REASONS.includes(remote.reason) ? remote.reason as DoneReviewKeptReason : null;
	return reason === null ? null : { kind: "kept", reason, diagnostic };
}

/** The review outcome a done record reports, or null when there is nothing to tell. Never fails: a field it cannot read tells nothing. */
export function readDoneReviewOutcome(record: Fields | null | undefined): DoneReviewOutcome | null {
	const cleanup = record?.reviewCleanup;
	if (!isFields(cleanup)) return null;
	const remote = isFields(cleanup.remote) ? cleanup.remote : null;
	const diagnostic = shownText(remote?.diagnostic);
	const ref = shownText(remote?.ref) ?? `refs/timber/reviews/${shownText(cleanup.branch) ?? ""}`;
	if (remote?.outcome === "failed") return { kind: "failed", ref, diagnostic };
	const told = remote === null ? null : remoteOutcome(remote, diagnostic);
	// A local review ref left behind fails the record whatever became of the remote one.
	if (cleanup.failed === true) {
		const retained = retainedRef(cleanup);
		return { kind: "failed", ref: retained.ref ?? ref, diagnostic: retained.diagnostic ?? diagnostic, localOnly: true, ...(told?.kind === "kept" ? { kept: told } : {}) };
	}
	return told;
}

/** A removed worktree of a run whose review was not cleaned up as asked. */
export interface ReviewLeft {
	/** The worktree's name in the list. */
	label: string;
	outcome: Extract<DoneReviewOutcome, { kind: "kept" | "failed" }>;
}

/**
 * What to tell of one removal's review (issue 1183): that it, or its ref in
 * this repository, could not be deleted, or that Timber kept it. A kept one is
 * news only when `asked`: the preview said it may be deleted.
 */
export function reviewsNotDone(label: string, review: DoneReviewOutcome | null | undefined, asked: boolean): ReviewLeft[] {
	const left: ReviewLeft[] = review?.kind === "failed" ? [{ label, outcome: review }] : [];
	const kept = review?.kind === "failed" ? review.kept : review;
	if (kept?.kind === "kept" && asked) left.push({ label, outcome: kept });
	return left;
}

/** How one run of `timber __ide-done apply` ended, from its result, with the review's outcome when the record tells one. */
export function readDoneApply(run: TimberRun): DoneApplyResult {
	const review = readDoneReviewOutcome(run.result.record?.fields);
	// A failure names the review only when there is something to say of it.
	const told = review === null ? {} : { review };
	switch (run.result.outcome) {
		case "succeeded":
			return { outcome: "removed", review };
		case "cancelled":
			return { outcome: "failed", ran: true, ...told, failure: { command: run.command, diagnostic: "Timber reported that the removal was cancelled.", output: run.output } };
		case "failed":
			return { outcome: "failed", ran: true, ...told, failure: failureOf(run)! };
	}
}

/** How a removal ended. After every one of these the list must be read again. */
export type DoneApplyResult =
	/** Timber's result says it removed the worktree. `review` is what became of the branch's review, when there is something to say. */
	| { outcome: "removed"; review: DoneReviewOutcome | null }
	| {
		outcome: "failed";
		failure: TimberFailure;
		/** What became of the branch's review, when Timber got that far and there is something to say. */
		review?: DoneReviewOutcome;
		/**
		 * False when the app stopped before it ran Timber, so nothing was
		 * changed. True when Timber ran: the folder can be gone even so, for
		 * example when only deleting the branch failed.
		 */
		ran: boolean;
	};

/**
 * Whether the worktree is gone. Timber cleans up the review only after the
 * worktree and its branch, so a review it could not clean up fails the run
 * of a worktree that was removed.
 */
export function doneRemovedWorktree(result: DoneApplyResult): boolean {
	return result.outcome === "removed" || result.review?.kind === "failed";
}
