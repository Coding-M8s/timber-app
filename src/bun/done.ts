import { randomUUID } from "node:crypto";
import type { TimberFailure, TimberStatus } from "../shared/model";
import { createOutputCapture } from "../shared/captured-output";
import {
	type DoneApplyRequest, type DoneApplyResult, type DonePreviewRequest, type DonePreviewResult,
	describeDonePreview, doneApplyArguments, donePreviewArguments, previewMatchesOptions, readDoneApply, readDonePreview,
} from "../shared/timber-done";
import { APPROVAL_FILE_PLACEHOLDER } from "../shared/timber-result";
import { describeTimberStatus } from "./timber";
import { runTimberWithResultFile } from "./timber-run";
import { messageOf } from "../shared/error-message";
import { type FindRepository, type LaunchFinders, findListedWorktree } from "./listed-worktree";
import type { WhyNot } from "./repository-list";
import { describeSessionsNotEnded } from "./worktree-sessions";

/** A preview only reads the repository, so anything this slow is stuck. */
const PREVIEW_TIMEOUT_MS = 30_000;

/**
 * How many previews are kept for approval at once. The oldest go first. Clean
 * up merged holds one per worktree it removes, up to `CLEAN_UP_LIMIT` in
 * src/shared/removals.ts, a quarter of this. So a run that waits
 * its turn keeps its previews while a second dialog asks for as many, and
 * asks again when its review switch is flipped (issue 1183). Pushed out, a
 * preview is refused and nothing is removed.
 */
export const HELD_PREVIEWS = 128;

export interface DoneDependencies {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** The repository in the app's list, read again (see ./listed-worktree.ts). Asked before every removal. */
	findRepository: FindRepository;
	/** The repository for a preview: its last listing, or a read that previews share (`findKnown` and `findRecent` of `RepositoryList`). */
	previewFinders: LaunchFinders;
	environment?: Record<string, string | undefined>;
	/** Where the private folder for the approval and result files is made. The system's temporary folder by default. */
	temporaryRoot?: string;
	/** The time in Unix milliseconds. Tests pass their own clock. */
	now?: () => number;
	/**
	 * End every session of the worktree, kept ones included, and wait for them
	 * to exit (`endWorktreeSessions` in ./worktree-sessions.ts). Answers the
	 * names of the running ones that did not end. Asked once a removal is
	 * approved, right before Timber runs (issue 1367). None ends without it.
	 */
	endSessions?: (repository: string, path: string) => Promise<string[]>;
}

/** Removing a worktree: the main process side of the Done dialog. */
export interface Done {
	/** Run `timber __ide-done preview` and keep its approval for later. Read-only. */
	preview(request: DonePreviewRequest): Promise<DonePreviewResult>;
	/**
	 * Run `timber __ide-done apply` with one kept preview as the approval. A preview is used up by one call. A phone's
	 * call brings `whyNot` (issue 458), asked right before the sessions end and again right before Timber starts, with
	 * nothing awaited in between: words from it answer a failure with them, and nothing is run. The worktree's sessions
	 * end, and their processes exit, before Timber starts (issue 1367): Windows cannot delete a folder a running
	 * process is in. A removal Timber then refuses or fails does not bring them back. When one does not end, nothing
	 * is run.
	 */
	apply(request: DoneApplyRequest, whyNot?: WhyNot): Promise<DoneApplyResult>;
	/** Whether the kept preview of this id says the removal may delete the branch's review. False once it is used up. */
	mayDeleteReview(preview: string): boolean;
}

/** A preview waiting for the person's answer. */
interface HeldPreview {
	/** The encoded approval from Timber's preview. Never logged. */
	bytes: Uint8Array;
	repository: string;
	path: string;
	expiresAt: number;
	mayDeleteReview: boolean;
}

/**
 * How a preview finds the worktree at `worktreePath`. The shared read may
 * answer with a listing up to ten seconds old, from before the worktree was
 * made, so one that does not name it is read again before it is refused. A
 * path that is really gone can cost two reads, only on the way to a refusal.
 * An answer that is no listing is final: those are never kept, so it was
 * just read.
 */
function findersForPreview({ known, fresh }: LaunchFinders, findRepository: FindRepository, worktreePath: string): LaunchFinders {
	return {
		known,
		fresh: async path => {
			const repository = await fresh(path);
			const readable = repository !== null && repository.available && repository.failure === null;
			return readable && !repository.worktrees.some(worktree => worktree.path === worktreePath) ? findRepository(path) : repository;
		},
	};
}

/**
 * The Done dialog's two commands.
 *
 * - Both act only on a repository in the app's list and on a worktree path
 *   that Timber lists for it. That registered path, verbatim, is what goes
 *   after `--`. The removal reads the listing again. A preview changes
 *   nothing, so the app's last listing is enough for it: reading a
 *   repository again takes longer than Timber's preview, and Clean up merged
 *   asks for up to 32 of them.
 * - Timber's safety rules are not repeated here. Whether a worktree may be
 *   removed, and what is lost, is Timber's answer: the preview says it, and
 *   the removal is refused by Timber when anything changed since.
 * - The approval stays in the main process. The interface gets a name for
 *   it, tying Remove to the preview the person was shown. The approval file
 *   holds the fields checked by Timber, so file lists never count toward
 *   Timber's approval-file size limit.
 * - Nothing is ever retried, and nothing that a command printed is logged.
 */
export function createDone(dependencies: DoneDependencies): Done {
	const { timber, findRepository, previewFinders, environment = process.env, temporaryRoot, now = Date.now, endSessions } = dependencies;
	const held = new Map<string, HeldPreview>();

	function hold(preview: HeldPreview): string {
		for (const [id, entry] of held) if (entry.expiresAt <= now()) held.delete(id);
		// A Map keeps the order of insertion, so the first key is the oldest preview.
		while (held.size >= HELD_PREVIEWS) held.delete(held.keys().next().value!);
		const id = randomUUID();
		held.set(id, preview);
		return id;
	}

	/** The Timber to run for this worktree, or why nothing may be run. */
	async function locate(finders: FindRepository | LaunchFinders, repositoryPath: string, worktreePath: string): Promise<{ executable: string } | { refused: string }> {
		const status = await timber();
		if (status.state !== "ready") return { refused: `${describeTimberStatus(status)}. Nothing was run.` };
		const found = await findListedWorktree(finders, repositoryPath, worktreePath, "Nothing was run.", { listedOnly: true });
		return found.ok ? { executable: status.path } : { refused: found.message };
	}

	async function preview(request: DonePreviewRequest): Promise<DonePreviewResult> {
		const { repository, path, options } = request;
		const shown = describeDonePreview(path, options);
		const failed = (failure: TimberFailure): DonePreviewResult => ({ outcome: "failed", failure });

		const located = await locate(findersForPreview(previewFinders, findRepository, path), repository, path);
		if ("refused" in located) return failed({ command: null, diagnostic: located.refused, output: null });

		// Standard output is the preview. Standard error is Timber's diagnostic when it refuses.
		let printed: string;
		let exitCode: number | null;
		let stopped: boolean;
		const errors = createOutputCapture();
		try {
			const child = Bun.spawn([located.executable, ...donePreviewArguments(path, options)], {
				cwd: repository,
				stdin: "ignore",
				stdout: "pipe",
				stderr: "pipe",
				env: environment,
				timeout: PREVIEW_TIMEOUT_MS,
			});
			const collect = async (stream: ReadableStream<Uint8Array>) => {
				for await (const chunk of stream) errors.add(chunk);
			};
			[printed] = await Promise.all([new Response(child.stdout).text(), collect(child.stderr), child.exited]);
			exitCode = child.exitCode;
			stopped = child.signalCode !== null;
		} catch (error) {
			return failed({ command: shown, diagnostic: `Could not run the preview in ${repository}: ${messageOf(error)}`, output: null });
		}

		const output = errors.finish();
		if (stopped) {
			return failed({ command: shown, diagnostic: `The preview was stopped before it finished. The app waits ${PREVIEW_TIMEOUT_MS / 1000} seconds for it. Nothing was removed.`, output });
		}
		if (exitCode !== 0) {
			// Timber says why on one line of standard error. That line is shown as it is, not interpreted.
			const said = output.text.trim();
			if (said !== "" && !said.includes("\n") && !output.truncated) return failed({ command: shown, diagnostic: said.replace(/^error: /, ""), output: null });
			return failed({ command: shown, diagnostic: `The preview exited with code ${exitCode} and gave no preview. The details below show what it printed. Nothing was removed.`, output });
		}

		const reading = readDonePreview(printed);
		if (!reading.ok) return failed({ command: shown, diagnostic: reading.message, output: null });
		// The preview must answer the question that was asked, or it is not shown and cannot be approved.
		if (reading.preview.worktree.path !== path || reading.preview.repository.primaryWorktreeRoot !== repository) {
			return failed({ command: shown, diagnostic: `Timber answered with a preview for ${reading.preview.worktree.path} in ${reading.preview.repository.primaryWorktreeRoot}, not for ${path} in ${repository}. It was not used.`, output: null });
		}
		if (!previewMatchesOptions(reading.preview, options)) {
			return failed({ command: shown, diagnostic: "Timber answered with a preview for other options than the ones asked for. It was not used.", output: null });
		}

		const bytes = new TextEncoder().encode(JSON.stringify(reading.approval));
		const id = hold({ bytes, repository, path, expiresAt: reading.approval.expiresAt, mayDeleteReview: reading.preview.review !== null });
		return { outcome: "previewed", id, preview: reading.preview };
	}

	/**
	 * End the worktree's sessions before Timber runs (issue 1367). A phone's refusal comes first, so it ends nothing, as
	 * an arena's pick does (./arenas.ts). Answers why the removal stops here, or null.
	 */
	async function endSessionsFirst(request: DoneApplyRequest, whyNot?: WhyNot): Promise<string | null> {
		if (endSessions === undefined) return null;
		const before = whyNot?.() ?? null;
		if (before !== null) return `${before} Nothing was run, and this preview is used up.`;
		const running = await endSessions(request.repository, request.path);
		return running.length > 0 ? describeSessionsNotEnded(running, request.path) : null;
	}

	async function apply(request: DoneApplyRequest, whyNot?: WhyNot): Promise<DoneApplyResult> {
		const refused = (diagnostic: string): DoneApplyResult => ({ outcome: "failed", ran: false, failure: { command: null, diagnostic, output: null } });

		const approved = held.get(request.preview);
		// Used up by this call, whatever comes of it: a second Remove needs a preview the person has seen again.
		held.delete(request.preview);
		if (!approved) return refused("The app no longer holds that preview, so there is nothing to approve. Nothing was run. Ask for a new preview.");
		if (approved.repository !== request.repository || approved.path !== request.path) {
			return refused(`That preview is for ${approved.path}, not for ${request.path}. Nothing was run. Ask for a new preview.`);
		}
		// Timber checks this too. Stopping here spares a run that it would refuse.
		if (approved.expiresAt <= now()) return refused("The preview expired. Nothing was run. Ask for a new preview.");

		const located = await locate(findRepository, request.repository, request.path);
		if ("refused" in located) return refused(located.refused);

		const stillRunning = await endSessionsFirst(request, whyNot);
		if (stillRunning !== null) return refused(stillRunning);

		const run = await runTimberWithResultFile({
			executable: located.executable,
			command: "done",
			arguments: (resultFile, approvalFile) => doneApplyArguments(approvalFile, resultFile, approved.path),
			input: { bytes: approved.bytes, shownAs: APPROVAL_FILE_PLACEHOLDER },
			folder: request.repository,
			environment,
			...(whyNot === undefined ? {} : { whyNot }),
			...(temporaryRoot === undefined ? {} : { temporaryRoot }),
		});
		return run.stopped === undefined ? readDoneApply(run) : refused(`${run.stopped} Nothing was run, and this preview is used up.`);
	}

	return { preview, apply, mayDeleteReview: id => held.get(id)?.mayDeleteReview === true };
}
