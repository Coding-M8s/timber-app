import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { type CommitFile, type CommitFilesResult, type CommitSummary, HISTORY_LIMIT } from "../../shared/commit-history";
import { sectionFolded } from "../../shared/layout";
import type { Repository, Worktree } from "../../shared/model";
import { splitPath } from "../changes-format";
import { type GraphContext, GRAPH_TITLE, HISTORY_LIMIT_NOTE, MAX_DRAWN_LANES, SCOPE_LABELS, SCOPE_NOTES, badgeText, commitBadges, commitTooltip, describeBadge, describeCommitRow, describeOpenedCommit, graphReadKey, laneColorValue, messageBody, refColorFor, shortAgo, shortAuthor, type CommitBadge } from "../commit-graph-format";
import type { GraphRow } from "../commit-graph-lanes";
import { NO_PAGES, type Pages, pagesAfter, pagesReading, wantsMore } from "../commit-graph-pages";
import { iconFor } from "../file-icons";
import { useAppState, useStore } from "../store/react";
import { BRANCH_GRAPH } from "../store/state";
import type { AppStore } from "../store/store";
import { currentAppearance, onAppearanceChange } from "../theme-apply";
import { WORKTREE_MENU_SHORTCUTS } from "../worktree-menu-format";
import type { SectionHeadProps } from "./ChangesSectionMenu";
import { CommitCard } from "./CommitCard";
import { type HoverCardParts, useHoverCard } from "./HoverCard";
import { LineCounts } from "./LineCounts";
import { FileIcon } from "./FileIcon";
import { KindLetter } from "./KindLetter";
import { ModeSwitch } from "./worktree-modes/ModeSwitch";

/** The width of one lane, and the height of a row, in pixels. */
const LANE = 12;
const ROW = 24;
const SCOPES = ["branch", "all"] as const;

export function FoldIcon({ open }: { open: boolean }) {
	return (
		<svg aria-hidden="true" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d={open ? "M3 6l5 5 5-5" : "M6 3l5 5-5 5"} />
		</svg>
	);
}

/** The lines and the dot of one row, in a box as wide as the widest row read, cut at `MAX_DRAWN_LANES`. */
function Lanes({ row, lanes, colorOf, merge }: { row: GraphRow; lanes: number; colorOf: (color: GraphRow["color"]) => string; merge: boolean }) {
	const x = (lane: number) => lane * LANE + LANE / 2;
	const half = ROW / 2;
	return (
		<svg className="graph-lanes" aria-hidden="true" width={lanes * LANE} height={ROW} viewBox={`0 0 ${lanes * LANE} ${ROW}`}>
			{row.through.map((line, index) => <path key={`t${index}`} d={`M${x(line.from)} 0 L${x(line.to)} ${ROW}`} stroke={colorOf(line.color)} />)}
			{row.into.map((line, index) => <path key={`i${index}`} d={`M${x(line.from)} 0 L${x(line.to)} ${half}`} stroke={colorOf(line.color)} />)}
			{row.out.map((line, index) => <path key={`o${index}`} d={`M${x(line.from)} ${half} L${x(line.to)} ${ROW}`} stroke={colorOf(line.color)} />)}
			<circle cx={x(row.lane)} cy={half} r={merge ? 3 : 3.5} fill={merge ? "var(--bg-main)" : colorOf(row.color)} stroke={colorOf(row.color)} strokeWidth={merge ? 1.5 : 1} />
		</svg>
	);
}

/** `named` gives the badge its words as a tooltip, which the commit card says instead when it is on. */
function Badge({ badge, named }: { badge: CommitBadge; named: boolean }) {
	const style = badge.kind === "worktree" ? { borderColor: badge.color, color: badge.color } : undefined;
	return (
		<span className={`graph-badge ${badge.kind}${badge.kind === "branch" && badge.current ? " current" : ""}`} style={style} title={named ? describeBadge(badge) : undefined}>
			{badgeText(badge)}
		</span>
	);
}

/**
 * An opened commit, under its row: its files, each opening its diff in a
 * commit's diff tab. With `details`, as while the commit card is off, who and
 * when and the rest of its message come first.
 */
function OpenedCommit({ store, worktree, commit, files, details }: { store: AppStore; worktree: Worktree; commit: CommitSummary; files: CommitFilesResult | null; details: boolean }) {
	const appearance = useSyncExternalStore(onAppearanceChange, currentAppearance, currentAppearance);
	if (files === null) return <p className="graph-opened-note" role="status">Reading the commit</p>;
	if (files.outcome !== "read") return <p className="graph-opened-note problem" role="alert">{files.message}</p>;
	const body = details ? messageBody(files.message) : "";
	const open = (file: CommitFile, sticky: boolean) => void store.openCommitFile(worktree.id, commit, files.files, file, sticky);
	return (
		<div className="graph-opened">
			{details && <p className="graph-opened-head">{describeOpenedCommit(commit)}</p>}
			{body !== "" && <p className="graph-opened-body">{body}</p>}
			{files.files.length === 0 && <p className="graph-opened-note">No files changed.</p>}
			<ul className="graph-files" aria-label={`Files of ${commit.subject}`}>
				{files.files.map(file => {
					const { name, folder } = splitPath(file.path);
					return (
						<li key={`${file.previousPath ?? ""}>${file.path}`}>
							<button
								type="button"
								className="change-file graph-file"
								title={file.previousPath === null ? file.path : `${file.previousPath} → ${file.path}`}
								// A click opens the diff in the pane's preview tab, a double click in a tab of its own, as the changed files do.
								onClick={() => open(file, false)}
								onDoubleClick={() => open(file, true)}
							>
								<FileIcon className="change-file-icon" icon={iconFor(name, "file", false, appearance)} />
								<span className="change-file-name">{name}</span>
								{folder !== "" && <span className="change-file-folder">{folder}</span>}
								<LineCounts file={file} />
								<KindLetter file={file} />
							</button>
						</li>
					);
				})}
			</ul>
			{files.more && <p className="graph-opened-note">Only the first {files.files.length} files are listed.</p>}
		</div>
	);
}

/** Why a read failed, with Try again. */
function problemNote(problem: string, retry: () => void): ReactNode {
	return (
		<div className="graph-note problem" role="alert">
			<p>{problem}</p>
			<button type="button" className="text-button" onClick={retry}>Try again</button>
		</div>
	);
}

/** What the graph says instead of rows: reading, a problem with Try again, or nothing to show. A later page's problem shows under the rows instead. */
export function graphNote(pages: Pages, retry: () => void): ReactNode {
	if (pages.commits.length > 0) return null;
	if (pages.problem !== null) return problemNote(pages.problem, retry);
	if (pages.empty) return <p className="graph-note">No commits to show.</p>;
	return pages.reading ? <p className="graph-note" role="status">Reading the history</p> : null;
}

/** What the graph says under its rows: that it stops reading here, or why a later page failed. */
function graphFoot(pages: Pages, retry: () => void): ReactNode {
	const count = pages.commits.length;
	if (count === 0) return null;
	return (
		<>
			{count >= HISTORY_LIMIT && pages.more && <p className="graph-note">{HISTORY_LIMIT_NOTE}</p>}
			{pages.problem !== null && problemNote(pages.problem, retry)}
		</>
	);
}

/**
 * Reads the graph's pages: the first when `key` changes, and the next when
 * asked. Only the newest read counts: an answer to a read made before the
 * key changed is dropped.
 */
function useGraphPages(store: AppStore, worktree: Worktree, key: string, context: Pick<GraphContext, "worktree" | "worktrees">) {
	const [pages, setPages] = useState<Pages>(NO_PAGES);
	const generation = useRef(0);
	const latest = useRef({ pages, context });
	latest.current = { pages, context };

	/** Read from `before`: the first page from nothing, a later one after the pages so far. */
	const readFrom = async (before: Pages, mine: number) => {
		setPages(pagesReading(before));
		const choice = store.getState().graphChoices[worktree.id] ?? BRANCH_GRAPH;
		const answer = await store.readHistory(worktree.id, choice, before.tips, before.commits.length);
		if (mine === generation.current) setPages(pagesAfter(before, answer, refColorFor(latest.current.context)));
	};
	const read = async (first: boolean) => {
		if (first) return readFrom(NO_PAGES, ++generation.current);
		if (wantsMore(latest.current.pages)) await readFrom(latest.current.pages, generation.current);
	};

	// The first page, again whenever `key`, which holds everything it depends on, changes.
	const first = useRef(read);
	first.current = read;
	useEffect(() => void first.current(true), [key]);
	return { pages, more: () => void read(false), retry: () => void read(latest.current.pages.commits.length === 0) };
}

/** Moves the keyboard between the rows with the arrow keys, Home, and End. Answers whether it took the key. */
function moveFocus(event: KeyboardEvent<HTMLElement>, at: number, count: number, focus: (index: number) => void): boolean {
	const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: count - 1 }[event.key];
	if (to === undefined) return false;
	event.preventDefault();
	focus(Math.max(0, Math.min(count - 1, to)));
	return true;
}

/**
 * Reads the next page when `sentinel` comes within ten rows of sight in
 * `scroller`. It watches again after each page (`count`), so a page that
 * leaves the line in sight reads the next at once.
 */
function useNextPage(scroller: RefObject<HTMLDivElement | null>, sentinel: RefObject<HTMLParagraphElement | null>, count: number, more: () => void): void {
	const latest = useRef(more);
	latest.current = more;
	useEffect(() => {
		const root = scroller.current;
		const target = sentinel.current;
		if (!root || !target || typeof IntersectionObserver === "undefined") return;
		const observer = new IntersectionObserver(entries => {
			if (entries.some(entry => entry.isIntersecting)) latest.current();
		}, { root, rootMargin: `${ROW * 10}px` });
		observer.observe(target);
		return () => observer.disconnect();
	}, [scroller, sentinel, count]);
}

/** What every row of the list shares. */
export interface RowParts {
	context: GraphContext;
	now: number;
	/** How many lanes wide the rows are drawn. */
	drawn: number;
	count: number;
	tabStop: number;
	rows: Map<number, HTMLButtonElement>;
	setFocused: (index: number) => void;
	focus: (index: number) => void;
	onOpen: (commit: CommitSummary) => void;
	/** The commit card, or null while Show commit details on hover is off. */
	card: HoverCardParts | null;
}

/** One commit's row: its lanes, badges, subject, and who and when. */
function CommitRow({ commit, row, index, open, parts }: { commit: CommitSummary; row: GraphRow; index: number; open: boolean; parts: RowParts }) {
	const { context, now } = parts;
	const badges = commitBadges(commit, context);
	const { card } = parts;
	const hover = card?.row(commit.hash);
	return (
		<button
			type="button"
			className="graph-row"
			aria-expanded={open}
			aria-label={describeCommitRow(commit, badges, now)}
			aria-describedby={card?.shown === commit.hash ? card.describedBy : undefined}
			title={card ? undefined : commitTooltip(commit, badges)}
			tabIndex={index === parts.tabStop ? 0 : -1}
			ref={element => {
				if (element) parts.rows.set(index, element);
				else parts.rows.delete(index);
			}}
			onFocus={event => {
				parts.setFocused(index);
				hover?.onFocus(event);
			}}
			onBlur={hover?.onBlur}
			onPointerMove={hover?.onPointerMove}
			onPointerLeave={hover?.onPointerLeave}
			onKeyDown={event => moveFocus(event, index, parts.count, parts.focus)}
			onClick={() => {
				card?.close();
				parts.onOpen(commit);
			}}
		>
			<Lanes row={row} lanes={parts.drawn} colorOf={color => laneColorValue(color, context)} merge={commit.parents.length > 1} />
			{badges.map((badge, at) => <Badge key={at} badge={badge} named={card === null} />)}
			<span className="graph-subject">{commit.subject}</span>
			<span className="graph-who">{shortAuthor(commit.author)} · {shortAgo(commit.at, now)}</span>
		</button>
	);
}

export type Opened = { hash: string; files: CommitFilesResult | null } | null;

/**
 * The commit opened under its row, and its files once read. It stays open
 * when the graph is read again, as after a fetch, and shows while its row is
 * listed: a commit's files never change.
 */
function useOpenedCommit(store: AppStore, worktree: Worktree) {
	const [opened, setOpened] = useState<Opened>(null);
	const toggle = async (commit: CommitSummary) => {
		if (opened?.hash === commit.hash) return setOpened(null);
		setOpened({ hash: commit.hash, files: null });
		const files = await store.readCommitFiles(worktree.id, commit.hash);
		setOpened(now => (now?.hash === commit.hash ? { hash: commit.hash, files } : now));
	};
	return { opened, toggle };
}

/** The row that has the keyboard's one stop, which a new first page (`key`) puts back on the first. */
function useRowFocus(key: string) {
	const [focused, setFocused] = useState(0);
	const rows = useRef(new Map<number, HTMLButtonElement>());
	useEffect(() => setFocused(0), [key]);
	const focus = (index: number) => {
		setFocused(index);
		rows.current.get(index)?.focus();
	};
	return { focused, setFocused, rows: rows.current, focus };
}

/** The list of rows, with the opened commit under its row. */
export function GraphList({ store, worktree, pages, opened, parts }: { store: AppStore; worktree: Worktree; pages: Pages; opened: Opened; parts: RowParts }) {
	return (
		<ul className="graph-rows" aria-label="Commits">
			{pages.commits.map((commit, index) => {
				const files = opened?.hash === commit.hash ? opened.files : undefined;
				return (
					<li key={commit.hash} className={files === undefined ? "graph-item" : "graph-item opened"}>
						<CommitRow commit={commit} row={pages.rows[index]!} index={index} open={files !== undefined} parts={parts} />
						{parts.card?.shown === commit.hash && <CommitCard store={store} worktree={worktree} commit={commit} badges={commitBadges(commit, parts.context)} parts={parts.card} />}
						{files !== undefined && <OpenedCommit store={store} worktree={worktree} commit={commit} files={files} details={parts.card === null} />}
					</li>
				);
			})}
		</ul>
	);
}

/** The rows, with the opened commit under its row, and the line that reads more when it comes into sight. */
function GraphBody({ repository, worktree, context, refreshed }: { repository: Repository; worktree: Worktree; context: GraphContext; refreshed: number }) {
	const store = useStore();
	const state = useAppState();
	const choice = state.graphChoices[worktree.id] ?? BRANCH_GRAPH;
	const key = graphReadKey(choice, repository.worktrees, state.fetches[repository.path]?.lastFetched ?? null, refreshed);
	const { pages, more, retry } = useGraphPages(store, worktree, key, context);
	const { opened, toggle } = useOpenedCommit(store, worktree);
	const { focused, setFocused, rows, focus } = useRowFocus(key);
	const card = useHoverCard({ enabled: state.preferences.commitDetailsOnHover, key, rows: ".graph-row" });
	const scroller = useRef<HTMLDivElement>(null);
	const sentinel = useRef<HTMLParagraphElement>(null);
	const count = pages.commits.length;
	useNextPage(scroller, sentinel, count, more);
	const parts: RowParts = {
		context,
		now: Date.now(),
		drawn: Math.min(MAX_DRAWN_LANES, Math.max(1, ...pages.rows.map(row => row.width))),
		count,
		tabStop: Math.min(focused, count - 1),
		rows,
		setFocused,
		focus,
		onOpen: commit => void toggle(commit),
		card: card.parts,
	};
	return (
		<div ref={scroller} className="graph-scroll" aria-busy={pages.reading} onScroll={card.scrolled}>
			{graphNote(pages, retry)}
			{count > 0 && <GraphList store={store} worktree={worktree} pages={pages} opened={opened} parts={parts} />}
			{graphFoot(pages, retry)}
			<p ref={sentinel} className="graph-more" role="status">
				{pages.reading && count > 0 ? "Reading more commits" : ""}
			</p>
		</div>
	);
}

/** The heading of the graph: its fold, its title, and where it reads from. */
function GraphHead({ store, worktree, open, bodyId, head }: { store: AppStore; worktree: Worktree; open: boolean; bodyId: string; head: SectionHeadProps }) {
	const state = useAppState();
	const choice = state.graphChoices[worktree.id] ?? BRANCH_GRAPH;
	return (
		<div className="graph-head" {...head}>
			<h3 className="change-group-title">
				<button type="button" className="section-fold" aria-expanded={open} aria-controls={bodyId} aria-keyshortcuts={WORKTREE_MENU_SHORTCUTS} onClick={() => store.setSectionFolded("graph", open)}>
					<FoldIcon open={open} />
					{GRAPH_TITLE}
				</button>
			</h3>
			{open && choice.scope === "ref" && choice.ref !== null && (
				<span className="graph-ref" title={`The graph shows branch ${choice.ref}`}>
					<span className="graph-ref-name">{choice.ref}</span>
					<button type="button" className="icon-button graph-ref-clear" aria-label={`Stop showing branch ${choice.ref}`} title="Back to this branch" onClick={() => store.setGraphChoice(worktree.id, BRANCH_GRAPH)}>
						<svg aria-hidden="true" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg>
					</button>
				</span>
			)}
			{open && (
				<ModeSwitch
					label="Commits to show"
					labels={SCOPES.map(scope => SCOPE_LABELS[scope])}
					notes={SCOPES.map(scope => SCOPE_NOTES[scope])}
					selected={SCOPES.indexOf(choice.scope as (typeof SCOPES)[number])}
					disabled={false}
					onSelect={index => store.setGraphChoice(worktree.id, { scope: SCOPES[index]!, ref: null })}
				/>
			)}
		</div>
	);
}

/**
 * The commit graph at the foot of the Changes view (issue 836): the
 * worktree's commits with their lanes, badges, author, and time, read 50 at
 * a time as the list scrolls. Resting on a row shows its commit card (issue
 * 1214). A click opens a commit's files; a click on a
 * file opens its diff in a commit's diff tab. Read-only. Folded, it reads
 * nothing. `refreshed` counts the Changes view's refreshes, each of which
 * reads it again. `head` opens the menu that hides it (issue 1110).
 */
export function CommitGraph({ repository, worktree, refreshed, head }: { repository: Repository; worktree: Worktree; refreshed: number; head: SectionHeadProps }) {
	const store = useStore();
	const state = useAppState();
	const open = !sectionFolded(state.layout, "graph");
	const bodyId = `graph-body-${worktree.id}`;
	const context: GraphContext = {
		worktree,
		worktrees: repository.worktrees,
		pullRequests: state.pullRequests[repository.path],
		tags: state.preferences.tags,
		sidebarTags: state.sidebarTags,
		repository: repository.path,
	};
	return (
		<section className="graph-panel" aria-label={GRAPH_TITLE}>
			<GraphHead store={store} worktree={worktree} open={open} bodyId={bodyId} head={head} />
			<div id={bodyId} className="graph-body" hidden={!open}>
				{open && <GraphBody repository={repository} worktree={worktree} context={context} refreshed={refreshed} />}
			</div>
		</section>
	);
}
