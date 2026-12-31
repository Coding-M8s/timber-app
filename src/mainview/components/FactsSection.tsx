import { type ReactNode, useEffect, useRef, useState } from "react";
import type { ChangesSection } from "../../shared/changes-sections";
import { sectionFolded } from "../../shared/layout";
import type { Repository, Worktree } from "../../shared/model";
import { whyNoBranchDelete } from "../../shared/timber-branch-delete";
import { branchesWithoutWorktree, type LocalBranch, type Stash } from "../../shared/repository-facts";
import { type StashAction, stashName, stashParts } from "../../shared/stash-actions";
import { type BranchMenuId, branchMenuEntries, chooseFromBranchMenu, describeBranchMenu } from "../branch-menu-format";
import { CHANGES_SECTIONS } from "../changes-sections-format";
import { commitDate, graphReadKey, type ListCount, listCountText, shortAgo, shortSync } from "../commit-graph-format";
import { describeSync } from "../format";
import { afterDelete, focusBranch, neighbourBranch } from "../deleted-branch-focus";
import { focusLost } from "../sidebar-focus";
import { useAppState, useStore } from "../store/react";
import { type ShownFilesResult, writesWait } from "../store/state";
import type { AppStore } from "../store/store";
import { WORKTREE_MENU_SHORTCUTS } from "../worktree-menu-format";
import type { SectionHeadProps } from "./ChangesSectionMenu";
import { CommitFileList, openedNote, useOpenedFiles } from "./CommitFileList";
import { FoldIcon } from "./FoldIcon";
import { MoreIcon } from "./MoreIcon";
import { RemotesBody } from "./RemotesSection";
import { useRowMenu } from "./row-menu";
import { STASH_WAITS, stashMenuEntries } from "./stash-action-dialog-parts";

/** The sections about the repository, between Graph and Review. */
export type FactsSectionId = Exclude<ChangesSection, "graph" | "review">;

type FactsPlace = { repository: Repository; worktree: Worktree };

/** The id of a section's body, which its heading's button controls. */
const factsBodyId = (section: FactsSectionId, worktree: Worktree) => `facts-${section}-${worktree.id}`;

/**
 * Once a deleted branch has left the list, and its dialog is closed, the
 * keyboard goes on to the branch after it, or else the one before, or else the
 * section's heading (issue 1614). Only when nothing has the keyboard, as when
 * it was on the row that went: a person who moved on is not interrupted.
 */
function useFocusAfterDelete(names: readonly string[], { repository, worktree }: FactsPlace) {
	const store = useStore();
	const { deletedBranch, dialog } = useAppState();
	// The list as last drawn with the deleted branch still in it, which says where its neighbours were.
	const before = useRef<readonly string[]>(names);
	useEffect(() => {
		const step = afterDelete(deletedBranch, repository.path, names, dialog !== null);
		if (step === "wait") return;
		if (step === "move") {
			// By id, never by selector: a worktree's id holds characters no selector can name.
			const body = document.getElementById(factsBodyId("branches", worktree));
			if (body && focusLost(document.activeElement, document.body)) focusBranch(neighbourBranch(before.current, deletedBranch!.branch, names), body);
			store.branchDeleteSeen();
		}
		before.current = names;
	});
}

/** A branch's menu (issue 1613): a click, a right-click, Shift+F10, or the menu key opens it. */
function useBranchMenu(listed: readonly LocalBranch[], { repository, worktree }: FactsPlace) {
	const store = useStore();
	const { timber } = useAppState();
	const items = branchMenuEntries(whyNoBranchDelete(timber?.known === true ? timber.status : null));
	return useRowMenu(name => !listed.some(branch => branch.name === name) ? null : {
		label: describeBranchMenu(name),
		items,
		onChoose: id => void chooseFromBranchMenu(store, { repository: repository.path, worktree: worktree.id }, name, id as BranchMenuId),
	});
}

function BranchesBody({ branches: every, repository, worktree }: { branches: readonly LocalBranch[] } & FactsPlace) {
	// A branch a worktree has checked out is that worktree's; this lists the rest.
	const branches = branchesWithoutWorktree(every, repository.worktrees);
	const { row, menu } = useBranchMenu(branches, { repository, worktree });
	useFocusAfterDelete(branches.map(branch => branch.name), { repository, worktree });
	const now = Date.now();
	if (branches.length === 0) return <p className="facts-note">Every branch has a worktree.</p>;
	return (
		<>
			<ul className="facts-rows" aria-label="Branches without a worktree">
				{branches.map(branch => (
					<li key={branch.name}>
						<button type="button" className="facts-row" data-branch={branch.name} title={`${branch.name}${branch.sync ? `. ${describeSync(branch.sync)}` : ""}`} {...row(branch.name)}>
							<span className="facts-name">{branch.name}</span>
							<span className="facts-meta">{shortSync(branch.sync)}</span>
							<span className="facts-meta">{shortAgo(branch.at, now)}</span>
						</button>
					</li>
				))}
			</ul>
			{menu}
		</>
	);
}

/** A stash's place and commit, which name its row: a menu never moves to another stash. */
const stashKey = (stash: Stash) => `${stash.index} ${stash.hash}`;

/** An opened stash, under its row (issue 1609): its files, each opening its diff read-only. */
export function OpenedStash({ files, hash, message, worktree }: { files: ShownFilesResult | null; hash: string; message: string; worktree: Worktree }) {
	const store = useStore();
	if (files?.outcome !== "read") return openedNote(files, "Reading the stash");
	const commit = { hash, subject: message, stash: true as const };
	return (
		<div className="graph-opened">
			{files.files.length === 0 && <p className="graph-opened-note">No files differ from the commit it was made on.</p>}
			<CommitFileList files={files.files} label={`Files of ${message}`} onOpen={(file, sticky) => void store.openCommitFile(worktree.id, commit, files.files, file, sticky)} />
			{files.more && <p className="graph-opened-note">Not every file is listed.</p>}
		</div>
	);
}

/**
 * A click on a stash lists its files (issue 1609). Each has Pop, and Apply and
 * Drop in its menu (issue 1608). Every action asks first, in a dialog with its
 * commands.
 */
function StashesBody({ stashes, repository, worktree }: { stashes: readonly Stash[] } & FactsPlace) {
	const store = useStore();
	const state = useAppState();
	const view = state.changes;
	/** Why nothing can be asked now, or null. */
	const waiting = view === null || view.worktree !== worktree.id || writesWait(state, view) ? STASH_WAITS : null;
	const ask = (action: StashAction, stash: Stash) => {
		if (waiting === null) store.openDialog({ kind: "stash-action", repository: repository.path, worktree: worktree.id, action, stash });
	};
	const { opened, toggle } = useOpenedFiles();
	const { context, show, menu, openKey } = useRowMenu(key => {
		const stash = stashes.find(listed => stashKey(listed) === key);
		return stash === undefined ? null : {
			label: `Actions for ${stashName(stash.index)}`,
			items: stashMenuEntries(waiting),
			onChoose: id => ask(id as StashAction, stash),
		};
	});
	const now = Date.now();
	if (stashes.length === 0) return <p className="facts-note">No stashes.</p>;
	return (
		<>
			<ul className="facts-rows" aria-label="Stashes">
				{stashes.map(stash => {
					const { branch, message } = stashParts(stash.message);
					const where = `${stashName(stash.index)}, ${commitDate(stash.at)}`;
					const key = stashKey(stash);
					// By the worktree too: the section outlives a switch to another one.
					const place = `${worktree.id}\0${stash.hash}`;
					const files = opened?.key === place ? opened.files : undefined;
					const actions = `Actions for ${stashName(stash.index)}`;
					return (
						<li key={key}>
							<div className="stash-row">
								<button type="button" className="facts-row" title={`${stash.message}\n${where}`} aria-expanded={files !== undefined} {...context(key)} onClick={() => void toggle(place, () => store.readStashFiles(worktree.id, stash.hash))}>
									<span className="facts-name">{message}</span>
									{branch !== null && <span className="facts-meta stash-branch"><span className="visually-hidden">, on </span>{branch}</span>}
									<span className="facts-meta" aria-hidden="true">{shortAgo(stash.at, now)}</span>
									<span className="visually-hidden">{`, ${where}`}</span>
								</button>
								<button type="button" className="text-button" aria-label={`Pop ${stashName(stash.index)}`} aria-disabled={waiting !== null} title={waiting ?? undefined} onClick={() => ask("pop", stash)}>Pop</button>
								<button type="button" className="icon-button stash-more" aria-label={actions} aria-haspopup="menu" aria-expanded={openKey === key} title={openKey === key ? undefined : actions} onClick={event => show(key, event.currentTarget, null)}>
									<MoreIcon />
								</button>
							</div>
							{files !== undefined && <OpenedStash files={files} hash={stash.hash} message={message} worktree={worktree} />}
						</li>
					);
				})}
			</ul>
			<p className="facts-note">All worktrees of this repository share these stashes.</p>
			{menu}
		</>
	);
}

/** What a section's read came back with: its rows, and for Branches how many its heading counts, or why there are none. */
export type FactsAnswer = { rows: (place: FactsPlace) => ReactNode; count?: (repository: Repository) => ListCount } | { problem: string };

/** One section's own read, and only that (issue 1215): opening Remotes asks nothing about the stashes. */
const SECTION_READS: Record<FactsSectionId, (store: AppStore, worktree: string) => Promise<FactsAnswer>> = {
	branches: async (store, worktree) => {
		const read = await store.readLocalBranches(worktree);
		return read.outcome === "read"
			? { rows: place => <BranchesBody branches={read.branches} {...place} />, count: repository => ({ count: branchesWithoutWorktree(read.branches, repository.worktrees).length, more: read.more }) }
			: { problem: read.message };
	},
	stashes: async (store, worktree) => {
		const read = await store.readStashes(worktree);
		return read.outcome === "read" ? { rows: place => <StashesBody stashes={read.stashes} {...place} /> } : { problem: read.message };
	},
	remotes: async (store, worktree) => {
		const read = await store.readRemoteBranches(worktree);
		return read.outcome === "read" ? { rows: place => <RemotesBody remotes={read.remotes} fetchedAt={read.fetchedAt} {...place} /> } : { problem: read.message };
	},
};

export const readFacts = (store: AppStore, section: FactsSectionId, worktree: string): Promise<FactsAnswer> => SECTION_READS[section](store, worktree);

/** A section's body: reading, why the read failed, or its rows. */
export function factsBody(answer: FactsAnswer | null, place: FactsPlace): ReactNode {
	if (answer === null) return <p className="facts-note" role="status">Reading</p>;
	if ("problem" in answer) return <p className="facts-note problem" role="alert">{answer.problem}</p>;
	return answer.rows(place);
}

/**
 * A section's last read, made only while it is open, so a folded or hidden one
 * reads nothing. Folded, it is kept for the heading's number (issue 1622), and
 * dropped once what the list holds may have changed: the branches checked
 * out, a branch the app wrote, or another read of the view, as by Refresh.
 */
function useFacts(section: FactsSectionId, open: boolean, refreshed: number, { repository, worktree }: FactsPlace): FactsAnswer | null {
	const store = useStore();
	const state = useAppState();
	const [last, setLast] = useState<{ repository: string; list: string; answer: FactsAnswer } | null>(null);
	// The branches and their sync change with the same things the graph's first page does.
	const read = graphReadKey({ scope: "all", ref: null }, repository.worktrees, state.fetches[repository.path]?.lastFetched ?? null, refreshed);
	// A stash moves no branch, so only Stashes hears of it.
	const key = `${read}\n${section === "stashes" ? state.stashWrites : state.branchWrites}`;
	// Not `key`: a commit in a worktree moves no branch into or out of the list.
	const list = JSON.stringify([repository.worktrees.map(other => other.branch), state.branchWrites, refreshed]);

	useEffect(() => {
		if (!open) return;
		let current = true;
		void readFacts(store, section, worktree.id).then(answer => {
			if (current) setLast({ repository: repository.path, list, answer });
		});
		return () => {
			current = false;
		};
	}, [store, section, open, worktree.id, key]);

	// Dropped for good, so reopening says "Reading" and never draws the old rows.
	useEffect(() => {
		if (!open) setLast(kept => (kept?.list === list ? kept : null));
	}, [open, list]);

	// Never another repository's rows or number.
	return last !== null && last.repository === repository.path && (open || last.list === list) ? last.answer : null;
}

/**
 * Branches (those without a worktree), Stashes, or Remotes, at the foot of the
 * Changes view (issue 836). Each is a section of its own, as Graph is: its
 * heading folds it, and `head` opens the menu that hides it (issue 1215). It
 * starts folded. Its rows scroll by themselves. The Branches heading says how
 * many it lists once read (issue 1622).
 */
export function FactsSection({ section, repository, worktree, refreshed, head }: { section: FactsSectionId; refreshed: number; head: SectionHeadProps } & FactsPlace) {
	const store = useStore();
	const open = !sectionFolded(useAppState().layout, section);
	const { title } = CHANGES_SECTIONS[section];
	const bodyId = factsBodyId(section, worktree);
	const answer = useFacts(section, open, refreshed, { repository, worktree });
	const counted = answer !== null && "rows" in answer ? answer.count?.(repository) : undefined;
	const count = counted && listCountText(counted);
	return (
		<section className="facts-panel" aria-label={title}>
			<div className="facts-head" {...head}>
				<h3 className="change-group-title">
					<button type="button" className="section-fold" aria-expanded={open} aria-controls={bodyId} aria-keyshortcuts={WORKTREE_MENU_SHORTCUTS} aria-label={count && `${title}, ${count}`} onClick={() => store.setSectionFolded(section, open)}>
						<FoldIcon open={open} />
						{title}
						{count !== undefined && <span className="change-group-count">{count}</span>}
					</button>
				</h3>
			</div>
			<div id={bodyId} className="facts-body" hidden={!open}>
				{open && factsBody(answer, { repository, worktree })}
			</div>
		</section>
	);
}
