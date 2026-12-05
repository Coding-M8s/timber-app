import type { Engine, RepositoryRemote } from "../../shared/engine";
import { messageOf } from "../../shared/error-message";
import { UNSUPPORTED_REVIEW_MESSAGE } from "../../shared/review-artifact";
import { buildReviewLink, parseReviewLink } from "../../shared/review-link";
import { LINK_WAITING_TEXT, type ReviewLinkPlace, type ReviewLinkResolution, copyLinkProblem, linkCopiedText, openedText, resolveReviewLink } from "../review-link-format";
import type { ReviewTabs } from "./review-tabs";
import type { AppState, DialogRequest } from "./state";

/**
 * Review links (issue 676), apart from the store so they can be read whole:
 * Copy link on the Review tab, where a pasted or clicked link leads, and
 * opening it. A link is someone else's text: where it leads is only shown
 * until the person chooses Open, and then it selects a worktree, shows its
 * Review tab, and syncs it, as the tab's Fetch would.
 */
export interface ReviewLinksDeps {
	engine: Pick<Engine, "listRemotes" | "takeReviewLink" | "writeClipboard">;
	state: () => AppState;
	reviewTabs: Pick<ReviewTabs, "open">;
	/** Select a worktree and bring its row into sight. */
	reveal: (worktreeId: string) => void;
	openDialog: (request: DialogRequest) => void;
	showToast: (text: string, problem?: boolean) => void;
	now?: () => number;
}

export interface ReviewLinks {
	/** Copy the link to the review the worktree's Review tab shows, at the round shown. Never throws. */
	copy(worktreeId: string): Promise<void>;
	/** Where a link leads now. Reads the remotes of the listed repositories; runs nothing else. */
	resolve(text: string): Promise<ReviewLinkResolution>;
	/** Open a place a link led to, at the link's round. */
	open(place: ReviewLinkPlace, text: string): Promise<void>;
	/** The main process has a link from the operating system: take it, and offer it. */
	arrived(): Promise<void>;
	/** The link that arrived while another dialog showed, once, for "Open review link" to start with. */
	takeWaiting(): string | null;
}

/** How long a repository's remotes are kept between reads: long enough for typing a link, short enough to see a remote added. */
const REMOTES_KEPT_MS = 30_000;

export function createReviewLinks(deps: ReviewLinksDeps): ReviewLinks {
	const { engine, state, showToast } = deps;
	const now = deps.now ?? Date.now;
	let waiting: string | null = null;
	/** Remotes read for working out where links lead, by repository, so typing and list reads do not run Git again each time. */
	const kept = new Map<string, { at: number; remotes: Promise<RepositoryRemote[]> }>();

	const remotesOf = async (path: string): Promise<RepositoryRemote[]> => {
		try {
			return await engine.listRemotes(path);
		} catch {
			return [];
		}
	};
	const keptRemotesOf = (path: string): Promise<RepositoryRemote[]> => {
		const found = kept.get(path);
		if (found && now() - found.at < REMOTES_KEPT_MS) return found.remotes;
		const remotes = remotesOf(path);
		kept.set(path, { at: now(), remotes });
		return remotes;
	};

	return {
		async copy(worktreeId) {
			const tab = state().reviewTabs[worktreeId];
			const record = tab?.record;
			if (!tab || !record || record.round === null) return;
			const remote = copyLinkProblem(record.remote, await remotesOf(tab.repository));
			if ("problem" in remote) return showToast(remote.problem, true);
			const link = buildReviewLink({ remote: remote.url, branch: tab.branch, round: tab.round?.round ?? record.round });
			try {
				await engine.writeClipboard(link);
			} catch (error) {
				return showToast(`The link was not copied: ${messageOf(error)}`, true);
			}
			showToast(linkCopiedText(link));
		},
		async resolve(text) {
			// A text that is not a link reads no remote.
			if (!parseReviewLink(text).ok) return resolveReviewLink(text, [], {});
			const repositories = state().repositories.filter(repository => repository.available);
			const remotes = Object.fromEntries(await Promise.all(repositories.map(async repository => [repository.path, await keptRemotesOf(repository.path)] as const)));
			// The list may have changed while the remotes were read: what leads where is decided on the list as it is now.
			return resolveReviewLink(text, state().repositories, remotes);
		},
		async open(place, text) {
			const read = parseReviewLink(text);
			if (!read.ok) return;
			const repository = state().repositories.find(candidate => candidate.path === place.repository);
			const worktree = repository?.worktrees.find(candidate => candidate.id === place.worktree);
			if (!worktree || worktree.branch !== read.link.branch) return showToast(`${read.link.branch} is no longer checked out there, so the review was not opened.`, true);
			deps.reveal(place.worktree);
			const rounds = await deps.reviewTabs.open(place.repository, place.worktree, worktree.path, read.link.branch, read.link.round);
			const tab = state().reviewTabs[place.worktree];
			const note = openedText(read.link, place, {
				rounds,
				problem: state().reviewUnsupported ? UNSUPPORTED_REVIEW_MESSAGE : tab?.problem ?? null,
				syncFailed: (tab?.syncFailure ?? null) !== null,
				remote: tab?.record?.remote ?? null,
			});
			if (note !== null) showToast(note.text, note.problem);
		},
		async arrived() {
			// Before the first listing a link would lead nowhere: it waits, and is taken once the list is read.
			if (!state().loaded) return;
			let link: string | null;
			try {
				link = await engine.takeReviewLink();
			} catch {
				return;
			}
			if (link === null) return;
			const dialog = state().dialog;
			// Never in place of a dialog the person is in the middle of; the palette is only a way to get somewhere.
			if (dialog === null || dialog.kind === "palette" || dialog.kind === "open-review-link") {
				deps.openDialog({ kind: "open-review-link", link });
				return;
			}
			waiting = link;
			showToast(LINK_WAITING_TEXT);
		},
		takeWaiting() {
			const link = waiting;
			waiting = null;
			return link;
		},
	};
}
