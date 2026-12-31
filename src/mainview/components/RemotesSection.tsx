import { useEffect, useRef, useState } from "react";
import type { Repository, Worktree } from "../../shared/model";
import { type RemoteBranch, type RemoteWithBranches, hasWorktree } from "../../shared/remote-branches";
import { MAX_LISTED_ROWS } from "../../shared/repository-facts";
import { type BranchViewId, describeBranchMenu } from "../branch-menu-format";
import { listCountText, shortAgo } from "../commit-graph-format";
import { describeAgo, fetchUnavailable } from "../fetch-format";
import { worktreeLabel } from "../format";
import { isFetching } from "../palette";
import { REMOTE_BRANCH_MENU_ENTRIES, type RemoteMenuId, chooseFromRemoteBranchMenu, chooseFromRemoteMenu, openRemoteBranch, remoteMenuEntries } from "../remote-menu-format";
import { useAppState, useStore } from "../store/react";
import { FoldIcon } from "./FoldIcon";
import { type RowMenuContent, useRowMenu } from "./row-menu";
import { PanelFilter } from "./SidePanelStates";

type Place = { repository: Repository; worktree: Worktree };

const branchKey = (remote: string, name: string) => `branch ${remote}/${name}`;
const remoteKey = (remote: string) => `remote ${remote}`;
const pickKey = (remote: string, name: string) => `pick ${remote}/${name}`;

/** When the repository was last fetched, and Fetch now. Nothing here fetches by itself. */
function LastFetch({ repository, fetchedAt }: { repository: Repository; fetchedAt: number | null }) {
	const store = useStore();
	const state = useAppState();
	// The app's own fetches write no FETCH_HEAD, so the newer of the two.
	const at = Math.max(fetchedAt ?? 0, state.fetches[repository.path]?.lastFetched ?? 0);
	const fetching = isFetching(state, repository.path);
	const unavailable = fetchUnavailable(repository);
	return (
		<>
			<div className="remotes-fetch">
				<span>{at === 0 ? "Never fetched" : `Last fetched ${describeAgo(at, Date.now())}`}</span>
				<button
					type="button"
					className="text-button"
					aria-busy={fetching}
					aria-disabled={fetching || unavailable !== null}
					title={unavailable ?? undefined}
					onClick={() => {
						if (!fetching && unavailable === null) void store.fetchNow(repository.path);
					}}
				>
					{fetching ? "Fetching" : "Fetch now"}
				</button>
			</div>
			{unavailable !== null && <p className="facts-note">{unavailable}</p>}
		</>
	);
}

/** What the filter leaves of a remote's branches, the newest first, and how many it matched. */
function matching(remote: RemoteWithBranches, filter: string): { shown: RemoteBranch[]; matched: number } {
	const wanted = filter.trim().toLowerCase();
	const found = wanted === "" ? remote.branches : remote.branches.filter(branch => branch.name.toLowerCase().includes(wanted));
	return { shown: found.slice(0, MAX_LISTED_ROWS), matched: found.length };
}

/** Said under a list cut short. */
function describeCut(matched: number, filtering: boolean): string {
	const counted = (count: number) => count.toLocaleString("en-US");
	return filtering
		? `Showing the newest ${counted(MAX_LISTED_ROWS)} of ${counted(matched)} matches. Type more to narrow them.`
		: `Showing the newest ${counted(MAX_LISTED_ROWS)} of ${counted(matched)} branches. Filter to find the others.`;
}

/**
 * Open in worktree, once chosen in a branch's menu: the worktrees to pick
 * from, when the branch has several, and what starts it. A choice made while
 * one is read puts the older one aside, as does leaving the worktree.
 */
function useOpenBranch({ repository, worktree }: Place) {
	const store = useStore();
	const [picking, setPicking] = useState<{ key: string; branch: string; worktrees: Worktree[] } | null>(null);
	const latest = useRef(0);
	/** Puts an open still being read aside, as does leaving the section. */
	const moveOn = () => ++latest.current;
	useEffect(() => () => void moveOn(), []);
	const open = async (remote: string, name: string, then: (key: string) => void) => {
		const mine = moveOn();
		const wanted = () => latest.current === mine && store.getState().selection?.worktree === worktree.id && store.getState().dialog === null;
		const answer = await openRemoteBranch(store, { repository: repository.path, worktree: worktree.id }, remote, name, wanted);
		if (!answer) return;
		const key = pickKey(remote, name);
		setPicking({ key, branch: `${remote}/${name}`, worktrees: answer.pick });
		then(key);
	};
	/** The menu of the worktrees to pick from. */
	const pickMenu = (key: string): RowMenuContent | null => picking?.key !== key ? null : {
		label: `Open which worktree of ${picking.branch}?`,
		items: picking.worktrees.map(each => ({ id: each.id, label: worktreeLabel(each), disabled: false, note: each.path, description: null })),
		onChoose: id => store.revealWorktree(id),
	};
	return { open, moveOn, pickMenu };
}

/** The menus of the section's remotes and branches. */
function useRemoteMenus(remotes: readonly RemoteWithBranches[], shown: ReadonlyMap<string, { remote: string; name: string }>, place: Place) {
	const store = useStore();
	const { open, moveOn, pickMenu } = useOpenBranch(place);
	const menus = useRowMenu(key => {
		const branch = shown.get(key);
		if (branch) {
			const called = `${branch.remote}/${branch.name}`;
			return {
				label: describeBranchMenu(called),
				items: REMOTE_BRANCH_MENU_ENTRIES,
				onChoose: (id, button) => {
					const chosen = id as BranchViewId;
					if (chosen === "open") {
						void open(branch.remote, branch.name, pick => {
							if (button.isConnected) menus.show(pick, button, null);
						});
						return;
					}
					moveOn();
					void chooseFromRemoteBranchMenu(store, place.worktree.id, branch, chosen);
				},
			};
		}
		const remote = remotes.find(candidate => remoteKey(candidate.name) === key);
		if (remote) {
			return {
				label: `Actions for ${remote.name}`,
				items: remoteMenuEntries(remote.url),
				onChoose: id => {
					moveOn();
					void chooseFromRemoteMenu(store, remote.url, id as RemoteMenuId);
				},
			};
		}
		return pickMenu(key);
	});
	return menus;
}

function BranchRows({ remote, branches, worktrees, row }: { remote: string; branches: readonly RemoteBranch[]; worktrees: Repository["worktrees"]; row: ReturnType<typeof useRowMenu>["row"] }) {
	const now = Date.now();
	return (
		<ul className="facts-rows" aria-label={`Branches of ${remote}`}>
			{branches.map(branch => {
				const marked = hasWorktree(branch, worktrees);
				return (
					<li key={branch.name}>
						<button type="button" className="facts-row remote-branch" title={`${remote}/${branch.name}${marked ? ". It has a worktree." : ""}`} {...row(branchKey(remote, branch.name))}>
							<span className="facts-name">{branch.name}</span>
							{marked && (
								<>
									<span className="facts-meta" aria-hidden="true">worktree</span>
									<span className="visually-hidden">, has a worktree</span>
								</>
							)}
							<span className="facts-meta">{shortAgo(branch.at, now)}</span>
						</button>
					</li>
				);
			})}
		</ul>
	);
}

interface RemoteItemProps {
	remote: RemoteWithBranches;
	/** The branches to draw while it is open, and how many the filter matched. */
	shown: readonly RemoteBranch[];
	matched: number;
	open: boolean;
	filtering: boolean;
	/** Whether Fetch now is offered at all: when it is not, the line beside it already says why. */
	fetchable: boolean;
	worktrees: Repository["worktrees"];
	menus: Pick<ReturnType<typeof useRowMenu>, "row" | "context">;
	onToggle: () => void;
}

/** A remote's row, and its branches while it is open. */
export function RemoteItem({ remote, shown, matched, open, filtering, fetchable, worktrees, menus, onToggle }: RemoteItemProps) {
	// How many it has, whatever the filter says (issue 1622): its list is cut at the newest of them.
	const count = listCountText({ count: Math.min(remote.branches.length, MAX_LISTED_ROWS), more: remote.branches.length > MAX_LISTED_ROWS });
	return (
		<li>
			<button type="button" className="facts-row remote-head" title={remote.url} aria-label={`${remote.name}, ${count}, ${remote.url}`} aria-expanded={open} {...menus.context(remoteKey(remote.name))} onClick={onToggle}>
				<FoldIcon open={open} />
				<span className="facts-name">{remote.name}</span>
				<span className="facts-meta">{count}</span>
				<span className="facts-meta facts-url">{remote.url}</span>
			</button>
			{open && (
				<>
					{!remote.followed && fetchable && <p className="facts-note">No local branch follows this remote, so Fetch now skips it.</p>}
					{remote.branches.length === 0 && <p className="facts-note">No branches of {remote.name} have been fetched.</p>}
					{shown.length > 0 && <BranchRows remote={remote.name} branches={shown} worktrees={worktrees} row={menus.row} />}
					{matched > shown.length && <p className="facts-note">{describeCut(matched, filtering)}</p>}
				</>
			)}
		</li>
	);
}

/**
 * The body of Remotes (issue 1618): when the repository was last fetched, a
 * filter, and each remote, which folds, with its branches. A branch with a
 * worktree says so, and a click opens its menu.
 */
export function RemotesBody({ remotes, fetchedAt, repository, worktree }: { remotes: readonly RemoteWithBranches[]; fetchedAt: number | null } & Place) {
	const [filter, setFilter] = useState("");
	const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
	const filtering = filter.trim() !== "";
	const lists = remotes.map(remote => {
		const { shown, matched } = matching(remote, filter);
		// While filtering, a remote with a match shows it, folded or not.
		return { remote, shown, matched, open: filtering ? matched > 0 : unfolded.has(remote.name) };
	});
	const rows = new Map(lists.flatMap(({ remote, shown, open }) => (open ? shown : []).map(branch => [branchKey(remote.name, branch.name), { remote: remote.name, name: branch.name }])));
	const { row, context, menu } = useRemoteMenus(remotes, rows, { repository, worktree });
	// While filtering, what matches is open whatever the fold, so a click changes nothing.
	const toggle = (name: string) => filtering || setUnfolded(now => {
		const next = new Set(now);
		if (!next.delete(name)) next.add(name);
		return next;
	});
	if (remotes.length === 0) return <p className="facts-note">No remotes.</p>;
	const matches = lists.reduce((sum, list) => sum + list.matched, 0);
	return (
		<>
			<LastFetch repository={repository} fetchedAt={fetchedAt} />
			<div className="remotes-filter">
				<PanelFilter label="Filter remote branches" value={filter} onChange={setFilter} />
			</div>
			{/* Always there, so a screen reader hears how many branches match as the filter changes. */}
			<p className={filtering && matches === 0 ? "facts-note" : "visually-hidden"} role="status">{!filtering ? "" : matches === 0 ? "No branch matches." : `${matches} ${matches === 1 ? "branch matches" : "branches match"}.`}</p>
			<ul className="facts-rows" aria-label="Remotes">
				{lists.map(list => (
					<RemoteItem key={list.remote.name} {...list} filtering={filtering} fetchable={fetchUnavailable(repository) === null} worktrees={repository.worktrees} menus={{ row, context }} onToggle={() => toggle(list.remote.name)} />
				))}
			</ul>
			{menu}
		</>
	);
}
