import type { DoneApplyRequest, DonePreviewRequest } from "../timber-done";
import { MAX_NAME_LENGTH, asRecord, limited, only, path } from "./action-params";

/**
 * Reads what a phone sent for Done (issue 458): the preview of a removal and
 * its apply. Each must be exactly the request the window sends, but a phone
 * never chooses a base or what becomes of the review: both are fixed to
 * Timber's own base and the review kept. The main process checks the rest as
 * it does for the window (the repository is listed, the apply names a preview
 * it handed out). Pure; a bad shape throws an Error, which the bridge answers
 * as an error without calling the handler.
 */

/** A choice of the preview: true or false, nothing else. */
function choice(record: Record<string, unknown>, key: string): boolean {
	const value = record[key];
	if (typeof value !== "boolean") throw new Error(`The request needs ${key} as true or false.`);
	return value;
}

/** A preview of Done. Throws when it is not exactly that, or names a base or another end for the review. */
export function readDonePreviewParams(params: unknown): DonePreviewRequest {
	const record = asRecord(params, "a preview of Done");
	only(record, ["repository", "path", "options"], "a preview of Done");
	const options = asRecord(record.options, "the choices of Done");
	only(options, ["keepBranch", "keepIgnored", "base", "review"], "the choices of Done");
	if (options.base !== null || options.review !== "keep") throw new Error("A phone does not choose the base of Done or what becomes of the review.");
	return {
		repository: path(record, "repository"),
		path: path(record, "path"),
		options: { keepBranch: choice(options, "keepBranch"), keepIgnored: choice(options, "keepIgnored"), base: null, review: "keep" },
	};
}

/** The removal a preview described, by the preview's id. Throws when it is not exactly that. */
export function readDoneApplyParams(params: unknown): DoneApplyRequest {
	const record = asRecord(params, "Done");
	only(record, ["repository", "path", "preview"], "Done");
	return { repository: path(record, "repository"), path: path(record, "path"), preview: limited(record, "preview", MAX_NAME_LENGTH) };
}
