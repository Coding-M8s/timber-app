import { CLEAN_UP_LIMIT } from "../removals";
import type { StartRemovals } from "../removals";
import type { DoneApplyRequest, DonePreviewRequest } from "../timber-done";
import { MAX_NAME_LENGTH, asRecord, limited, only, path } from "./action-params";

/**
 * Reads what a phone sent for Done (issue 458): the preview of a removal and
 * its apply. Each must be exactly the request the window sends, but a phone
 * never chooses a base, which is Timber's own, and never `--delete-review`: it
 * keeps the review, or leaves it to Timber (`default`), which deletes it only
 * when the signed-in login's pull request merged (issue 1531). The main
 * process checks the rest as it does for the window (the repository is
 * listed, the apply names a preview it handed out). Pure; a bad shape throws an Error, which the bridge answers
 * as an error without calling the handler.
 */

/** A choice of the preview: true or false, nothing else. */
function choice(record: Record<string, unknown>, key: string): boolean {
	const value = record[key];
	if (typeof value !== "boolean") throw new Error(`The request needs ${key} as true or false.`);
	return value;
}

/** A preview of Done. Throws when it is not exactly that, names a base, or asks to delete the review whatever Timber says. */
export function readDonePreviewParams(params: unknown): DonePreviewRequest {
	const record = asRecord(params, "a preview of Done");
	only(record, ["repository", "path", "options"], "a preview of Done");
	const options = asRecord(record.options, "the choices of Done");
	only(options, ["keepBranch", "keepIgnored", "base", "review"], "the choices of Done");
	const { review } = options;
	if (options.base !== null || (review !== "keep" && review !== "default")) throw new Error("A phone does not choose the base of Done, or delete a review that Timber would keep.");
	return {
		repository: path(record, "repository"),
		path: path(record, "path"),
		options: { keepBranch: choice(options, "keepBranch"), keepIgnored: choice(options, "keepIgnored"), base: null, review },
	};
}

/** The removal a preview described, by the preview's id. Throws when it is not exactly that. */
export function readDoneApplyParams(params: unknown): DoneApplyRequest {
	const record = asRecord(params, "Done");
	only(record, ["repository", "path", "preview"], "Done");
	return { repository: path(record, "repository"), path: path(record, "path"), preview: limited(record, "preview", MAX_NAME_LENGTH) };
}

/** The most the paths of one press of Remove may take, in bytes, so the message stays inside what the bridge takes. */
const MAX_REMOVAL_PATH_BYTES = 40_000;

/** A phone's Clean up merged: each ticked worktree once, with its preview's id. Throws when it is not exactly that. */
export function readStartRemovalsParams(params: unknown): StartRemovals {
	const record = asRecord(params, "Clean up merged");
	only(record, ["repository", "worktrees"], "Clean up merged");
	const { worktrees } = record;
	if (!Array.isArray(worktrees) || worktrees.length === 0 || worktrees.length > CLEAN_UP_LIMIT) throw new Error(`Clean up merged takes 1 to ${CLEAN_UP_LIMIT} worktrees.`);
	const read = worktrees.map(each => {
		const worktree = asRecord(each, "a worktree of Clean up merged");
		only(worktree, ["path", "preview"], "a worktree of Clean up merged");
		return { path: path(worktree, "path"), preview: limited(worktree, "preview", MAX_NAME_LENGTH) };
	});
	if (new Set(read.map(each => each.path)).size !== read.length) throw new Error("Clean up merged names a worktree twice.");
	if (new TextEncoder().encode(read.map(each => each.path).join("")).length > MAX_REMOVAL_PATH_BYTES) throw new Error("These worktree paths are too long to send together. Tick fewer.");
	return { repository: path(record, "repository"), worktrees: read };
}
