import { type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useState } from "react";
import type { ChangesSection } from "../../shared/changes-sections";
import type { RepositoryRemote } from "../../shared/engine";
import { sectionFolded } from "../../shared/layout";
import type { Repository, Worktree } from "../../shared/model";
import type { LocalBranch, RepositoryCounts, Stash } from "../../shared/repository-facts";
import { BRANCH_MENU_ENTRIES, chooseFromBranchMenu, describeBranchMenu } from "../branch-menu-format";
import { CHANGES_SECTIONS } from "../changes-sections-format";
import { commitDate, describeSize, graphReadKey, shortAgo, shortSync } from "../commit-graph-format";
import { describeSync } from "../format";
import { useAppState, useStore } from "../store/react";
import type { AppStore } from "../store/store";
import { type OpenRowMenu, WORKTREE_MENU_SHORTCUTS, openRowMenu, opensWorktreeMenu } from "../worktree-menu-format";
import type { SectionHeadProps } from "./ChangesSectionMenu";
import { underBox } from "./ChopsPanel";
import { FoldIcon } from "./FoldIcon";
import { WorktreeMenu } from "./WorktreeMenu";

/** The sections about the repository, between Graph and Review. */
export type FactsSectionId = Exclude<ChangesSection, "graph" | "review">;

type FactsPlace = { repository: Repository; worktree: Worktree };

/** A branch whose menu is open, and its row, which gets the keyboard back. */
type BranchRow = { name: string; button: HTMLElement };

/**
 * The menu of a branch's row (issue 1613): a click, a right-click, Shift+F10,
 * or the menu key opens it. Answers what each row takes, and the menu while it
 * is open. It is drawn in the section's body, so scrolling the section, or
 * the foot, puts it away.
 */
function useBranchMenu(listed: readonly LocalBranch[], { repository, worktree }: FactsPlace) {
	const store = useStore();
	const [open, setOpen] = useState<OpenRowMenu<BranchRow> | null>(null);
	// A branch that leaves the list takes its menu with it, so the menu does not come back when the branch does.
	// Set while rendering, as React allows for state that follows props.
	if (open !== null && !listed.some(branch => branch.name === open.row.name)) setOpen(null);
	const show = (name: string, button: HTMLElement, at: OpenRowMenu<BranchRow>["at"] | null) =>
		setOpen(now => openRowMenu(now, { name, button }, at, underBox(button.getBoundingClientRect())));
	const row = (name: string) => ({
		"aria-haspopup": "menu" as const,
		"aria-expanded": open?.row.name === name,
		"aria-keyshortcuts": WORKTREE_MENU_SHORTCUTS,
		onClick: (event: MouseEvent<HTMLButtonElement>) => show(name, event.currentTarget, null),
		onContextMenu: (event: MouseEvent<HTMLButtonElement>) => {
			event.preventDefault();
			show(name, event.currentTarget, { left: event.clientX, top: event.clientY });
		},
		onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
			if (!opensWorktreeMenu(event)) return;
			event.preventDefault();
			show(name, event.currentTarget, null);
		},
	});
	const menu = open !== null && (
		<WorktreeMenu
			key={open.row.name}
			label={describeBranchMenu(open.row.name)}
			items={BRANCH_MENU_ENTRIES}
			at={open.at}
			onClose={backToRow => {
				setOpen(null);
				// A scroll closes it too: giving the row the keyboard must not scroll back to the row.
				if (backToRow) open.row.button.focus({ preventScroll: true });
			}}
			onChoose={id => void chooseFromBranchMenu(store, { repository: repository.path, worktree: worktree.id }, open.row.name, id)}
		/>
	);
	return { row, menu };
}

function BranchesBody({ branches: every, repository, worktree }: { branches: readonly LocalBranch[] } & FactsPlace) {
	// A branch a worktree has checked out is that worktree's; this lists the rest.
	const checkedOut = new Set(repository.worktrees.flatMap(other => (other.branch === null ? [] : [other.branch])));
	const branches = every.filter(branch => !checkedOut.has(branch.name));
	const { row, menu } = useBranchMenu(branches, { repository, worktree });
	const now = Date.now();
	if (branches.length === 0) return <p className="facts-note">Every branch has a worktree.</p>;
	return (
		<>
			<ul className="facts-rows" aria-label="Branches without a worktree">
				{branches.map(branch => (
					<li key={branch.name}>
						<button type="button" className="facts-row" title={`${branch.name}${branch.sync ? `. ${describeSync(branch.sync)}` : ""}`} {...row(branch.name)}>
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

function StashesBody({ stashes }: { stashes: readonly Stash[] }) {
	const now = Date.now();
	if (stashes.length === 0) return <p className="facts-note">No stashes.</p>;
	return (
		<ul className="facts-rows" aria-label="Stashes">
			{stashes.map(stash => (
				<li key={stash.index} className="facts-row" title={`stash@{${stash.index}}, ${commitDate(stash.at)}`}>
					<span className="facts-name">{stash.message}</span>
					<span className="facts-meta" aria-hidden="true">{shortAgo(stash.at, now)}</span>
					<span className="visually-hidden">{`, stash@{${stash.index}}, ${commitDate(stash.at)}`}</span>
				</li>
			))}
		</ul>
	);
}

function RemotesBody({ remotes }: { remotes: readonly RepositoryRemote[] }) {
	if (remotes.length === 0) return <p className="facts-note">No remotes.</p>;
	return (
		<ul className="facts-rows" aria-label="Remotes">
			{remotes.map(remote => (
				<li key={`${remote.name} ${remote.url}`} className="facts-row" title={remote.url}>
					<span className="facts-name">{remote.name}</span>
					<span className="facts-meta facts-url">{remote.url}</span>
				</li>
			))}
		</ul>
	);
}

function RepositoryBody({ counts }: { counts: RepositoryCounts }) {
	const rows: [string, string][] = [
		["Local branches", String(counts.localBranches)],
		["Remote branches", String(counts.remoteBranches)],
		["Tags", String(counts.tags)],
		["Size on disk", counts.sizeKib === null ? "Unknown" : describeSize(counts.sizeKib)],
		["Last fetch", counts.fetchedAt === null ? "Never" : commitDate(counts.fetchedAt)],
	];
	return (
		<dl className="facts-counts">
			{rows.map(([label, value]) => (
				<div key={label} className="facts-count">
					<dt>{label}</dt>
					<dd>{value}</dd>
				</div>
			))}
		</dl>
	);
}

/** What a section's read came back with: its rows, or why there are none. */
export type FactsAnswer = { rows: (place: FactsPlace) => ReactNode } | { problem: string };

/** One section's own read, and only that (issue 1215): opening Remotes asks nothing about the stashes. */
const SECTION_READS: Record<FactsSectionId, (store: AppStore, worktree: string) => Promise<FactsAnswer>> = {
	branches: async (store, worktree) => {
		const read = await store.readLocalBranches(worktree);
		return read.outcome === "read" ? { rows: place => <BranchesBody branches={read.branches} {...place} /> } : { problem: read.message };
	},
	stashes: async (store, worktree) => {
		const read = await store.readStashes(worktree);
		return read.outcome === "read" ? { rows: () => <StashesBody stashes={read.stashes} /> } : { problem: read.message };
	},
	remotes: async (store, worktree) => {
		const read = await store.readRemotes(worktree);
		return read.outcome === "read" ? { rows: () => <RemotesBody remotes={read.remotes} /> } : { problem: read.message };
	},
	repository: async (store, worktree) => {
		const read = await store.readRepositoryCounts(worktree);
		return read.outcome === "read" ? { rows: () => <RepositoryBody counts={read.counts} /> } : { problem: read.message };
	},
};

export const readFacts = (store: AppStore, section: FactsSectionId, worktree: string): Promise<FactsAnswer> => SECTION_READS[section](store, worktree);

/** A section's body: reading, why the read failed, or its rows. */
export function factsBody(answer: FactsAnswer | null, place: FactsPlace): ReactNode {
	if (answer === null) return <p className="facts-note" role="status">Reading</p>;
	if ("problem" in answer) return <p className="facts-note problem" role="alert">{answer.problem}</p>;
	return answer.rows(place);
}

/** The body of an open section. It is drawn only while the section is open, so a folded or hidden one reads nothing. */
function OpenFacts({ section, repository, worktree, refreshed }: { section: FactsSectionId; refreshed: number } & FactsPlace) {
	const store = useStore();
	const state = useAppState();
	const [answer, setAnswer] = useState<FactsAnswer | null>(null);
	// The branches, their sync, and the counts change with the same things the graph's first page does.
	const key = graphReadKey({ scope: "all", ref: null }, repository.worktrees, state.fetches[repository.path]?.lastFetched ?? null, refreshed);

	useEffect(() => {
		let current = true;
		void readFacts(store, section, worktree.id).then(read => {
			if (current) setAnswer(read);
		});
		return () => {
			current = false;
		};
	}, [store, section, worktree.id, key]);

	return factsBody(answer, { repository, worktree });
}

/**
 * Branches (those without a worktree), Stashes, Remotes, or a few counts of
 * the Repository, at the foot of the Changes view (issue 836). Each is a
 * section of its own, as Graph is: its heading folds it, and `head` opens the
 * menu that hides it (issue 1215). It starts folded. Its rows scroll by
 * themselves.
 */
export function FactsSection({ section, repository, worktree, refreshed, head }: { section: FactsSectionId; refreshed: number; head: SectionHeadProps } & FactsPlace) {
	const store = useStore();
	const open = !sectionFolded(useAppState().layout, section);
	const { title } = CHANGES_SECTIONS[section];
	const bodyId = `facts-${section}-${worktree.id}`;
	return (
		<section className="facts-panel" aria-label={title}>
			<div className="facts-head" {...head}>
				<h3 className="change-group-title">
					<button type="button" className="section-fold" aria-expanded={open} aria-controls={bodyId} aria-keyshortcuts={WORKTREE_MENU_SHORTCUTS} onClick={() => store.setSectionFolded(section, open)}>
						<FoldIcon open={open} />
						{title}
					</button>
				</h3>
			</div>
			<div id={bodyId} className="facts-body" hidden={!open}>
				{open && <OpenFacts section={section} repository={repository} worktree={worktree} refreshed={refreshed} />}
			</div>
		</section>
	);
}
