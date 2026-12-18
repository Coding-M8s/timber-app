import { type ReactNode, useEffect, useState } from "react";
import type { RepositoryRemote } from "../../shared/engine";
import type { Repository, Worktree } from "../../shared/model";
import { TRIAL_SECTIONS, TRIAL_SECTION_TITLES, type TrialSection, type TrialSectionsResult } from "../../shared/trial-sections";
import { commitDate, describeSize, graphReadKey, shortAgo, shortSync } from "../commit-graph-format";
import { describeSync } from "../format";
import { useAppState, useStore } from "../store/react";
import { sectionFolded } from "../store/state";
import { FoldIcon } from "./CommitGraph";

export type Read = { sections: TrialSectionsResult; remotes: RepositoryRemote[] } | null;

function BranchesBody({ read, repository, worktree }: { read: Exclude<Read, null>; repository: Repository; worktree: Worktree }) {
	const store = useStore();
	if (read.sections.outcome !== "read") return null;
	// A branch a worktree has checked out is that worktree's; this lists the rest.
	const checkedOut = new Set(repository.worktrees.flatMap(other => (other.branch === null ? [] : [other.branch])));
	const branches = read.sections.branches.filter(branch => !checkedOut.has(branch.name));
	const now = Date.now();
	if (branches.length === 0) return <p className="trial-note">Every branch has a worktree.</p>;
	return (
		<ul className="trial-rows" aria-label="Branches without a worktree">
			{branches.map(branch => (
				<li key={branch.name}>
					<button
						type="button"
						className="trial-row"
						title={`Show ${branch.name} in the graph${branch.sync ? `. ${describeSync(branch.sync)}` : ""}`}
						onClick={() => store.setGraphChoice(worktree.id, { scope: "ref", ref: branch.name })}
					>
						<span className="trial-name">{branch.name}</span>
						<span className="trial-meta">{shortSync(branch.sync)}</span>
						<span className="trial-meta">{shortAgo(branch.at, now)}</span>
					</button>
				</li>
			))}
		</ul>
	);
}

function StashesBody({ read }: { read: Exclude<Read, null> }) {
	if (read.sections.outcome !== "read") return null;
	const now = Date.now();
	if (read.sections.stashes.length === 0) return <p className="trial-note">No stashes.</p>;
	return (
		<ul className="trial-rows" aria-label="Stashes">
			{read.sections.stashes.map(stash => (
				<li key={stash.index} className="trial-row" title={`stash@{${stash.index}}, ${commitDate(stash.at)}`}>
					<span className="trial-name">{stash.message}</span>
					<span className="trial-meta" aria-hidden="true">{shortAgo(stash.at, now)}</span>
					<span className="visually-hidden">{`, stash@{${stash.index}}, ${commitDate(stash.at)}`}</span>
				</li>
			))}
		</ul>
	);
}

function RemotesBody({ read }: { read: Exclude<Read, null> }) {
	if (read.remotes.length === 0) return <p className="trial-note">No remotes.</p>;
	return (
		<ul className="trial-rows" aria-label="Remotes">
			{read.remotes.map(remote => (
				<li key={`${remote.name} ${remote.url}`} className="trial-row" title={remote.url}>
					<span className="trial-name">{remote.name}</span>
					<span className="trial-meta trial-url">{remote.url}</span>
				</li>
			))}
		</ul>
	);
}

function RepositoryBody({ read }: { read: Exclude<Read, null> }) {
	if (read.sections.outcome !== "read") return null;
	const { counts } = read.sections;
	const rows: [string, string][] = [
		["Local branches", String(counts.localBranches)],
		["Remote branches", String(counts.remoteBranches)],
		["Tags", String(counts.tags)],
		["Size on disk", counts.sizeKib === null ? "Unknown" : describeSize(counts.sizeKib)],
		["Last fetch", counts.fetchedAt === null ? "Never" : commitDate(counts.fetchedAt)],
	];
	return (
		<dl className="trial-counts">
			{rows.map(([label, value]) => (
				<div key={label} className="trial-count">
					<dt>{label}</dt>
					<dd>{value}</dd>
				</div>
			))}
		</dl>
	);
}

const SECTION_BODIES: Record<TrialSection, (props: { read: Exclude<Read, null>; repository: Repository; worktree: Worktree }) => ReactNode> = {
	branches: BranchesBody,
	stashes: StashesBody,
	remotes: RemotesBody,
	repository: RepositoryBody,
};

/** A section's body: reading, why the read failed, or its rows. Remotes come from the repository's own list, so they show when the rest failed. */
export function sectionBody(section: TrialSection, read: Read, repository: Repository, worktree: Worktree): ReactNode {
	if (read === null) return <p className="trial-note" role="status">Reading</p>;
	if (section !== "remotes" && read.sections.outcome !== "read") return <p className="trial-note problem" role="alert">{read.sections.message}</p>;
	const Body = SECTION_BODIES[section];
	return <Body read={read} repository={repository} worktree={worktree} />;
}

/**
 * The trial sections under the graph (issue 836), shown only when the
 * setting turns them on: Branches without a worktree, Stashes, Remotes, and
 * a few counts of the Repository. Each folds, and starts folded; nothing is
 * read until one is open. A trial, to learn which earn a place.
 */
export function TrialSections({ repository, worktree, refreshed }: { repository: Repository; worktree: Worktree; refreshed: number }) {
	const store = useStore();
	const state = useAppState();
	const [read, setRead] = useState<Read>(null);
	const anyOpen = TRIAL_SECTIONS.some(section => !sectionFolded(state, section));
	// The branches, their sync, and the counts change with the same things the graph's first page does.
	const key = graphReadKey({ scope: "all", ref: null }, repository.worktrees, state.fetches[repository.path]?.lastFetched ?? null, refreshed);

	useEffect(() => {
		if (!anyOpen) return;
		let current = true;
		void store.readTrialSections(worktree.id).then(answer => {
			if (current) setRead(answer);
		});
		return () => {
			current = false;
		};
	}, [store, worktree.id, anyOpen, key]);

	return (
		<div className="trial-sections">
			{TRIAL_SECTIONS.map(section => {
				const open = !sectionFolded(state, section);
				const bodyId = `trial-${section}-${worktree.id}`;
				return (
					<section key={section} className="trial-section" aria-label={TRIAL_SECTION_TITLES[section]}>
						<div className="trial-head">
							<h3 className="change-group-title">
								<button type="button" className="section-fold" aria-expanded={open} aria-controls={bodyId} onClick={() => store.setSectionFolded(section, open)}>
									<FoldIcon open={open} />
									{TRIAL_SECTION_TITLES[section]}
								</button>
							</h3>
						</div>
						<div id={bodyId} className="trial-body" hidden={!open}>
							{open && sectionBody(section, read, repository, worktree)}
						</div>
					</section>
				);
			})}
		</div>
	);
}
