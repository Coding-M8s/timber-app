import type { TimberFailure, TimberStatus } from "../shared/model";
import {
	type BranchDeletePreviewRequest, type BranchDeletePreviewResult, type BranchDeleteRequest, type BranchDeleteResult,
	branchDeleteApplyArguments, branchDeletePreviewArguments, readBranchDelete, readBranchDeletePreview, whyNoBranchDelete,
} from "../shared/timber-branch-delete";
import { APPROVAL_FILE_PLACEHOLDER, describeTimberCommand } from "../shared/timber-result";
import { createHeldApprovals } from "./held-approvals";
import { type RepositoryTurns, createRepositoryTurns } from "./repository-turns";
import { runTimberPreview } from "./timber-preview";
import { runTimberWithResultFile } from "./timber-run";

/** Timber may refresh a remote base and ask each remote for its default branch, so a preview takes longer than a removal's. */
const BRANCH_PREVIEW_TIMEOUT_MS = 60_000;

/** How many previews are kept for approval at once: one dialog asks at a time. */
const HELD_PREVIEWS = 8;

export interface BranchDeleteOptions {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	/** The turns shared with the other commands that change a repository (see ./repository-turns.ts). */
	turns?: RepositoryTurns;
	environment?: Record<string, string | undefined>;
	/** Where the private folder for the approval and result files is made. The system's temporary folder by default. */
	temporaryRoot?: string;
	/** The time in Unix milliseconds. Tests pass their own clock. */
	now?: () => number;
}

/** Deleting a local branch that has no worktree: the main process side of the Delete branch dialog. */
export interface BranchDelete {
	/** Run `timber __app-branch-delete preview` and keep its approval for later. Deletes nothing. */
	preview(request: BranchDeletePreviewRequest): Promise<BranchDeletePreviewResult>;
	/** Run `timber __app-branch-delete apply` with one kept preview as the approval, in the repository's turn. */
	remove(request: BranchDeleteRequest): Promise<BranchDeleteResult>;
}

/** A preview waiting for the person's answer. */
interface HeldPreview {
	/** What Timber printed, unchanged: it is the approval. Never logged. */
	bytes: Uint8Array;
	repository: string;
	branch: string;
	expiresAt: number;
}

/**
 * Timber's safety rules are not repeated here. Whether a branch may be
 * deleted, and which commits that loses, is Timber's answer: the preview says
 * it, and the delete is refused by Timber when anything changed since.
 * Nothing is ever retried, and nothing that a command printed is logged.
 */
export function createBranchDelete(options: BranchDeleteOptions): BranchDelete {
	const { timber, isListed, turns = createRepositoryTurns(), environment = process.env, temporaryRoot, now = Date.now } = options;
	const held = createHeldApprovals<HeldPreview>(HELD_PREVIEWS, now);

	/** The Timber to run for this repository, or why nothing may be run. */
	async function locate(repository: string): Promise<{ executable: string } | { refused: string }> {
		if (!await isListed(repository)) return { refused: `${repository} is not a repository in the app's list. Nothing was run.` };
		const status = await timber();
		const why = whyNoBranchDelete(status);
		return status.state === "ready" && why === null ? { executable: status.path } : { refused: `${why} Nothing was run.` };
	}

	async function preview({ repository, branch }: BranchDeletePreviewRequest): Promise<BranchDeletePreviewResult> {
		const failed = (failure: TimberFailure): BranchDeletePreviewResult => ({ outcome: "failed", failure });
		const located = await locate(repository);
		if ("refused" in located) return failed({ command: null, diagnostic: located.refused, output: null });

		const timberArguments = branchDeletePreviewArguments(branch);
		const ran = await runTimberPreview({ executable: located.executable, arguments: timberArguments, folder: repository, environment, unchanged: "Nothing was deleted.", timeoutMs: BRANCH_PREVIEW_TIMEOUT_MS });
		if (!ran.ok) return failed(ran.failure);
		const reading = readBranchDeletePreview(ran.printed, { repository, branch });
		if (!reading.ok) return failed({ command: describeTimberCommand(timberArguments), diagnostic: reading.message, output: null });

		const bytes = new TextEncoder().encode(ran.printed);
		const id = held.hold({ bytes, repository, branch, expiresAt: reading.preview.expiresAt });
		return { outcome: "previewed", id, preview: reading.preview };
	}

	function remove(request: BranchDeleteRequest): Promise<BranchDeleteResult> {
		const refused = (diagnostic: string): BranchDeleteResult => ({ outcome: "failed", ran: false, failure: { command: null, diagnostic, output: null } });

		// Used up by this call, whatever comes of it: a second Delete needs a preview the person has seen again.
		const approved = held.take(request.preview);
		if (!approved || approved.repository !== request.repository || approved.branch !== request.branch) {
			return Promise.resolve(refused("The app no longer holds that preview, so there is nothing to approve. Nothing was run. Close this and choose Delete branch again."));
		}

		return turns.inTurn(request.repository, async () => {
			// Looked at once the turn comes, which may be long after it was asked for. Timber checks it too.
			if (approved.expiresAt <= now()) return refused("The preview expired. Nothing was run. Close this and choose Delete branch again.");
			const located = await locate(request.repository);
			if ("refused" in located) return refused(located.refused);
			return readBranchDelete(await runTimberWithResultFile({
				executable: located.executable,
				command: "branch-delete",
				arguments: (resultFile, approvalFile) => branchDeleteApplyArguments(approvalFile, resultFile, approved.branch),
				input: { bytes: approved.bytes, shownAs: APPROVAL_FILE_PLACEHOLDER },
				folder: request.repository,
				environment,
				...(temporaryRoot === undefined ? {} : { temporaryRoot }),
			}));
		});
	}

	return { preview, remove };
}
