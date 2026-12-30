import { useRef, useState } from "react";
import type { FileChange, FileChangeTarget, FileChangesRequest, FileChangesResult } from "../shared/file-changes";
import type { PhoneEngine } from "../shared/phone/methods";
import { NOT_LISTED_WORKTREE, REVIEW_BASE_UNUSABLE, REVIEW_CHANGES_UNREAD, notInReviewDiff, reviewedFile } from "../mainview/review-artifact-format";
import { NOT_CONNECTED } from "./socket-engine";
import { useBackCloses } from "./use-back-closes";

/** The diff a finding's `path:line` opened over the Review tab. */
export interface ReviewDiff {
	request: FileChangesRequest;
	target: FileChangeTarget;
	listed: readonly FileChange[];
	line: number | null;
}

/** The file of the branch's changes a finding's `path` names, or why its diff cannot open, in the desktop's words. Null is a read that did not answer. */
export function reviewedIn(result: FileChangesResult | null, path: string): { refusal: string } | { file: FileChange; listed: readonly FileChange[] } {
	if (result?.outcome === "not-listed") return { refusal: NOT_LISTED_WORKTREE };
	if (result?.outcome !== "read") return { refusal: REVIEW_CHANGES_UNREAD };
	if (result.compared !== "base") return { refusal: REVIEW_BASE_UNUSABLE };
	// The path is someone else's text: only a listed file opens.
	const file = reviewedFile(result.files, path);
	return file ? { file, listed: result.files } : { refusal: notInReviewDiff(path) };
}

/**
 * Opening a finding's file in the diff against the base (issue 1520), as the
 * window's Review tab does, or saying why it cannot. The back gesture closes it.
 */
export function useReviewDiff(engine: PhoneEngine, repository: string, worktree: string, connected: boolean, shown: boolean) {
	const [opened, setOpened] = useState<ReviewDiff | null>(null);
	const stillShown = useRef(shown);
	stillShown.current = shown;
	const close = () => setOpened(null);
	useBackCloses(opened !== null, () => {
		close();
		return true;
	});
	/** Answers why the diff cannot be opened, or null once it is. */
	const open = async (path: string, line: number | null): Promise<string | null> => {
		if (!connected) return NOT_CONNECTED;
		const request: FileChangesRequest = { repository, worktree, compare: "base" };
		const found = reviewedIn(await engine.readFileChanges(request).catch(() => null), path);
		if ("refusal" in found) return found.refusal;
		// Left meanwhile: the diff would cover nothing, and Back would close what nobody sees.
		if (!stillShown.current) return null;
		const { area, path: named, previousPath } = found.file;
		setOpened({ request, target: { area, path: named, previousPath }, listed: found.listed, line });
		return null;
	};
	return { opened, open, close };
}
