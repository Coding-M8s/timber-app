import { basename } from "node:path";
import type { DiscardRequest, DiscardResult } from "../shared/discard-files";
import { type DoneApplyRequest, type DoneApplyResult, doneRemovedWorktree } from "../shared/timber-done";
import { unsavedOnDesktop } from "../shared/unsaved-text";
import type { Done } from "./done";
import type { PhoneHandlers } from "./phone-bridge";
import type { Removals } from "./removals";
import type { WhyNot } from "./repository-list";

/**
 * A phone's Done and Discard (issue 458): the window's own functions
 * (./done.ts, ./file-changes.ts), which read the repository again and refuse
 * what is no longer as it was shown. No rule about what may be removed is
 * here. A phone's call adds one question, asked right before Timber or Git
 * runs (`whyNoRemoval`), and what the window's store does after its own
 * removal: the sessions of the worktree that is gone are closed. The
 * window's Done already ended the worktree's sessions right before Timber ran
 * (issue 1367), so this closes only one started since.
 *
 * A removal holds its worktree (./removals.ts), so no second one runs beside
 * it. The queue of a phone's Clean up merged runs `applyForPhone` too.
 */
export interface PhoneRemovalSources {
	/** The window's own Done. */
	done: Pick<Done, "preview" | "apply">;
	/** The window's own Discard. */
	discard(request: DiscardRequest, whyNot: WhyNot): Promise<DiscardResult>;
	/** The folders of the worktrees with text in the desktop's window that is not saved, as it last said. */
	unsavedWorktrees(): readonly string[];
	/** Close every session that runs in this worktree. Never throws. */
	closeSessions(repository: string, worktree: string): Promise<void>;
	/** A repository changed: what was read of it before is not used again, and the window and the phones hear it. */
	changed(repository: string): void;
	/** Holds the worktree while it is removed. */
	removals: Pick<Removals, "run">;
}

/** Why a phone's removal may not run now: the bridge refuses it (the phone is gone or `removal` is off), or the window holds text there that is not saved, which Done would lose and a discard would change the file under. Null when it may. */
export function whyNoRemoval(sources: Pick<PhoneRemovalSources, "unsavedWorktrees">, worktree: string, whyGone: WhyNot): string | null {
	return whyGone() ?? unsavedOnDesktop(sources.unsavedWorktrees().includes(worktree) ? [basename(worktree)] : []);
}

/** One phone's Done, with what a phone's call adds to the window's own. */
export async function applyForPhone(sources: Pick<PhoneRemovalSources, "done" | "unsavedWorktrees" | "closeSessions" | "changed">, request: DoneApplyRequest, whyGone: WhyNot): Promise<DoneApplyResult> {
	const result = await sources.done.apply(request, () => whyNoRemoval(sources, request.path, whyGone));
	// Also a worktree that is gone though only its review could not be deleted.
	const gone = doneRemovedWorktree(result);
	if (gone) await sources.closeSessions(request.repository, request.path);
	// One that failed may have run in part.
	if (gone || (result.outcome === "failed" && result.ran)) sources.changed(request.repository);
	return result;
}

export function removalHandlers(sources: PhoneRemovalSources): Pick<PhoneHandlers, "previewDone" | "applyDone" | "discardFiles"> {
	return {
		previewDone: request => sources.done.preview(request),
		applyDone: (request, whyGone) => sources.removals.run(request, "phone", () => applyForPhone(sources, request, whyGone)),
		// Git's own write tells of the change (./git-writes.ts).
		discardFiles: (request, whyGone) => sources.discard(request, () => whyNoRemoval(sources, request.worktree, whyGone)),
	};
}
