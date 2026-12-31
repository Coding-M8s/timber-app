import type { Comparison } from "./file-changes";
import { ISSUE_LISTS, type IssueList } from "./issue-lists";
import { BOARD_FILTER_LIMIT, FILTER_NAME_LIMIT, type FilterRef, isFilterId } from "./board-filters";
import { SAVED_FILTER_LIMIT } from "./saved-filters";
import { type QuickFilters, hasQuickFilters, readQuickFilters, sameQuickFilters } from "./quick-filters";
import { ISSUE_TRACKERS } from "./issue-trackers";
import type { ChopGroupChoices } from "./chop-groups";
import { readCollapsedPlans, withPlanCollapsed } from "./collapsed-plans";
import { type RecentFileEntries, recentFilesFrom, withRecentFile } from "./recent-files";
import { type SidebarFilters, noSidebarFilters, readSidebarFilters, sameSidebarFilters } from "./sidebar-filters";
import { isMilestoneFilter } from "./issue-milestones";
import type { IssueTracker } from "./model";
import { CHANGES_SECTION_ORDER, type ChangesSection } from "./changes-sections";

/** The lists the sidebar switches between (issue 1656). */
export const SIDEBAR_LIST_VIEWS = ["worktrees", "agents"] as const;
export type SidebarListView = typeof SIDEBAR_LIST_VIEWS[number];

/**
 * How the person arranged the window: the part of the layout that is
 * remembered between runs. Everything here is pure.
 */
export interface Layout {
	/** Width of the sidebar in pixels, always within the limits below. */
	sidebarWidth: number;
	/** The repositories whose group is collapsed, each named by the path of its primary checkout. */
	collapsed: string[];
	/**
	 * The repositories whose setup prompt the person dismissed with "Not now",
	 * each named by the path of its primary checkout. Setup stays possible
	 * in Settings > Repository, or with `timber setup` in a terminal.
	 */
	setupDismissed: string[];
	/**
	 * The Docker containers in no worktree that the person marked Expected
	 * (issue 1619), each by its name, so one made again under the same name
	 * stays expected. The rail does not count them.
	 */
	expectedContainers: string[];
	/**
	 * The worktrees, each named by its identity (`Worktree.id`), whose Changes
	 * view was set to Base: chosen in the switch, or by saving a base or
	 * opening a review line or note there. Every other worktree opens on
	 * Uncommitted. An older app saved the opposite list, `uncommittedChanges`,
	 * which cannot tell a chosen Base from its old default, so it is not read.
	 */
	baseChanges: string[];
	/**
	 * The list each repository's issues board was last set to, by the path of
	 * its primary checkout. A repository not named here starts on the
	 * current sprint.
	 */
	issueLists: Record<string, IssueList>;
	/**
	 * The Jira board custom filters ticked on each repository's issues
	 * board, by the path of its primary checkout, in board order, each with
	 * its name, so a filter that is gone can be named. A repository not named
	 * here has none ticked. They narrow the list `issueLists` names.
	 */
	issueFilters: Record<string, FilterRef[]>;
	/**
	 * The saved Jira filters ticked on each repository's issues board, by
	 * the path of its primary checkout, in the order ticked, each with its
	 * name (issue 664). Kept apart from `issueFilters`: their IDs are Jira's
	 * saved filter IDs, passed as `--filter`, and an older app reads every
	 * entry of `issueFilters` as a board custom filter.
	 */
	savedIssueFilters: Record<string, FilterRef[]>;
	/**
	 * The milestone picked on each repository's issues board, by the path of
	 * its primary checkout, with the tracker it belongs to and its name
	 * (issue 636). A repository not named here shows all milestones. It
	 * narrows the list only on its own tracker.
	 */
	issueMilestones: Record<string, PickedMilestone>;
	/**
	 * Whether each repository's issues board shows its issues as a Board of
	 * columns or a List, by the path of its primary checkout, once the person
	 * chose. A repository not named here opens as the board decides: a List
	 * for GitHub without a Project, else a Board.
	 */
	issueViews: Record<string, IssueView>;
	/**
	 * The quick filters set on each repository's issues board (search,
	 * Label, Blocked, and people), by the path of its primary checkout. A
	 * repository not named here has none set. They narrow the list shown, in
	 * the app.
	 */
	quickFilters: Record<string, QuickFilters>;
	/** The repository groups that are folded, each named by its id. */
	collapsedGroups: string[];
	/**
	 * The worktrees whose list of agent worktrees is open, each named by its
	 * path (issue 503). Every other list is collapsed.
	 */
	openAgentLists: string[];
	/**
	 * The pinned worktrees of each repository, by the path of its primary
	 * checkout, each named by its path as the worktree order is (issue 848).
	 * A pinned row sits first in its repository. Kept in the window's layout,
	 * so phones do not see them.
	 */
	pinnedWorktrees: Record<string, string[]>;
	/** The kinds of worktree the sidebar's filter menu hides (issue 848). All off until the person turns one on. */
	sidebarFilters: SidebarFilters;
	/** Which list the sidebar shows, its worktrees or their agents' chats (issue 1656). */
	sidebarView: SidebarListView;
	/**
	 * Whether the side panel shows beside the workspace, with the chops, the
	 * files, or the changes (`sidePanel`). Hidden until the person shows it. Named for
	 * the chops panel it was first, so a saved layout keeps working.
	 */
	chopsOpen: boolean;
	/** Width of the side panel in pixels, always within the limits below, kept while the panel is hidden. */
	chopsWidth: number;
	/** What the side panel shows: the chops, the selected worktree's files or changes, or its repository's bots. */
	sidePanel: SidePanelView;
	/** How a diff tab lays out a diff's lines, for every worktree: one column, or old and new side by side. */
	diffLayout: DiffLayout;
	/**
	 * The person's own GitHub login or Bitbucket account ID for reviews, by
	 * the path of each repository's primary checkout, as Timber reported it
	 * on the last decision there (issue 662). Timber names the signed-in
	 * account only when a decision is recorded, so this is how the Review tab
	 * tells the person's own decisions from everyone else's after a restart.
	 */
	reviewLogins: Record<string, string>;
	/**
	 * The parts of the Changes view that the person folded to their heading or
	 * opened, for every worktree (issue 1211). A part not named here was never
	 * chosen; `sectionFolded` says how it shows.
	 */
	foldedSections: Partial<Record<FoldingSection, boolean>>;
	/**
	 * The files opened lately in the window, by the path of each worktree
	 * (issue 1417), which quick open lists first. The phone keeps its own.
	 */
	recentFiles: RecentFileEntries;
	/**
	 * The groups of the chops panel the person opened (true) or closed
	 * (false), by the path of each repository's primary checkout (issue
	 * 1453). A group not named here was never chosen; `chopGroupOpen` in
	 * ./chop-groups.ts says how it shows.
	 */
	chopGroups: Record<string, ChopGroupChoices>;
	/**
	 * The approved crew plan collapsed to one line, by the path of each
	 * repository's primary checkout (issue 1513): the plan's id, as
	 * ./collapsed-plans.ts says. The phone keeps its own.
	 */
	collapsedPlans: Record<string, string>;
}

/** A section of the Changes view whose fold is kept: every one but Review. */
export type FoldingSection = Exclude<ChangesSection, "review">;
const FOLDING_SECTIONS = CHANGES_SECTION_ORDER.filter(section => section !== "review");

/**
 * A milestone picked on the issues board: its tracker, Timber's ID for
 * `--milestone`, or `none` for issues in no milestone, and its name, so a
 * milestone that is no longer open can be named.
 */
export interface PickedMilestone {
	tracker: IssueTracker;
	id: string;
	name: string;
}

/** How the issues board shows a list: as a Board of columns, or as a List of rows. */
export type IssueView = "board" | "list";
export const ISSUE_VIEWS: readonly IssueView[] = ["board", "list"];

/** How the lines of a diff are laid out: one column, old above new, or Split, old on the left and new on the right. */
export type DiffLayout = "unified" | "split";
export const DIFF_LAYOUTS: readonly DiffLayout[] = ["unified", "split"];

export type SidePanelView = "chops" | "files" | "search" | "changes" | "bots" | "workflows" | "containers";
export const SIDE_PANEL_VIEWS: readonly SidePanelView[] = ["chops", "files", "search", "changes", "bots", "workflows", "containers"];
/**
 * The views in the rail's default order, top to bottom, most used first. The
 * person's own order is the `sidePanelOrder` preference (./side-panel-order.ts).
 */
export const SIDE_PANEL_RAIL_ORDER: readonly SidePanelView[] = ["files", "search", "changes", "chops", "bots", "workflows", "containers"];

export const DEFAULT_SIDEBAR_WIDTH = 272;
export const MIN_SIDEBAR_WIDTH = 200;
export const MAX_SIDEBAR_WIDTH = 480;

export const DEFAULT_CHOPS_WIDTH = 320;
export const MIN_CHOPS_WIDTH = 240;
export const MAX_CHOPS_WIDTH = 560;

/** The narrowest and widest a resizable part may be, and the width it takes when nothing usable is saved. */
export interface WidthLimits {
	min: number;
	max: number;
	fallback: number;
}

export const SIDEBAR_LIMITS: WidthLimits = { min: MIN_SIDEBAR_WIDTH, max: MAX_SIDEBAR_WIDTH, fallback: DEFAULT_SIDEBAR_WIDTH };
export const CHOPS_LIMITS: WidthLimits = { min: MIN_CHOPS_WIDTH, max: MAX_CHOPS_WIDTH, fallback: DEFAULT_CHOPS_WIDTH };

export function defaultLayout(): Layout {
	return {
		sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
		collapsed: [],
		setupDismissed: [],
		expectedContainers: [],
		baseChanges: [],
		issueLists: {},
		issueFilters: {},
		savedIssueFilters: {},
		issueMilestones: {},
		issueViews: {},
		quickFilters: {},
		collapsedGroups: [],
		openAgentLists: [],
		pinnedWorktrees: {},
		sidebarFilters: noSidebarFilters(),
		sidebarView: "worktrees",
		chopsOpen: false,
		chopsWidth: DEFAULT_CHOPS_WIDTH,
		sidePanel: "chops",
		diffLayout: "unified",
		reviewLogins: {},
		foldedSections: {},
		recentFiles: [],
		chopGroups: {},
		collapsedPlans: {},
	};
}

/** A whole number of pixels within the limits. Anything that is not a number gives the fallback width. */
export function clampWidth(width: number, limits: WidthLimits): number {
	if (!Number.isFinite(width)) return limits.fallback;
	return Math.min(limits.max, Math.max(limits.min, Math.round(width)));
}

/** A whole number of pixels within the limits. Anything that is not a number gives the default width. */
export function clampSidebarWidth(width: number): number {
	return clampWidth(width, SIDEBAR_LIMITS);
}

/** The chops panel's width within its limits. Anything that is not a number gives the default width. */
export function clampChopsWidth(width: number): number {
	return clampWidth(width, CHOPS_LIMITS);
}

/**
 * Read a layout from a value that came from outside, such as the settings
 * file. A layout is a convenience, so this never fails: each part that is
 * missing or unreadable falls back to its default, and the rest is kept.
 */
export function readLayout(value: unknown): Layout {
	const layout = defaultLayout();
	if (typeof value !== "object" || value === null || Array.isArray(value)) return layout;
	const { sidebarWidth, collapsed, setupDismissed, expectedContainers, baseChanges, issueLists, issueFilters, savedIssueFilters, issueMilestones, issueViews, quickFilters, collapsedGroups, openAgentLists, pinnedWorktrees, sidebarFilters, sidebarView, chopsOpen, chopsWidth, sidePanel, diffLayout, reviewLogins, foldedSections, recentFiles, chopGroups, collapsedPlans } = value as Record<string, unknown>;
	if (typeof sidebarWidth === "number") layout.sidebarWidth = clampSidebarWidth(sidebarWidth);
	if (typeof chopsOpen === "boolean") layout.chopsOpen = chopsOpen;
	if (typeof chopsWidth === "number") layout.chopsWidth = clampChopsWidth(chopsWidth);
	if ((SIDE_PANEL_VIEWS as readonly unknown[]).includes(sidePanel)) layout.sidePanel = sidePanel as SidePanelView;
	if ((DIFF_LAYOUTS as readonly unknown[]).includes(diffLayout)) layout.diffLayout = diffLayout as DiffLayout;
	layout.collapsed = readPaths(collapsed);
	layout.setupDismissed = readPaths(setupDismissed);
	layout.expectedContainers = readPaths(expectedContainers);
	layout.baseChanges = readPaths(baseChanges);
	layout.issueLists = readIssueLists(issueLists);
	layout.issueFilters = readIssueFilters(issueFilters, BOARD_FILTER_LIMIT);
	layout.savedIssueFilters = readIssueFilters(savedIssueFilters, SAVED_FILTER_LIMIT);
	layout.issueMilestones = readIssueMilestones(issueMilestones);
	layout.issueViews = readIssueViews(issueViews);
	layout.quickFilters = readQuickFiltersByPath(quickFilters);
	layout.collapsedGroups = readPaths(collapsedGroups);
	layout.openAgentLists = readPaths(openAgentLists);
	layout.pinnedWorktrees = readPathsByPath(pinnedWorktrees);
	layout.sidebarFilters = readSidebarFilters(sidebarFilters);
	if ((SIDEBAR_LIST_VIEWS as readonly unknown[]).includes(sidebarView)) layout.sidebarView = sidebarView as SidebarListView;
	layout.reviewLogins = readReviewLogins(reviewLogins);
	layout.foldedSections = readFoldedSections(foldedSections);
	layout.recentFiles = [...recentFilesFrom(recentFiles)];
	layout.chopGroups = readChopGroups(chopGroups);
	layout.collapsedPlans = readCollapsedPlans(collapsedPlans);
	return layout;
}

/** The groups of chops opened or closed in each repository. A value that is not yes or no is left out, as is a repository with none. */
function readChopGroups(value: unknown): Record<string, ChopGroupChoices> {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
	const read = Object.entries(value).map(([path, groups]) => [path, Object.fromEntries(Object.entries((groups ?? {}) as object).filter((entry): entry is [string, boolean] => entry[0] !== "" && typeof entry[1] === "boolean"))] as const);
	return Object.fromEntries(read.filter(([path, groups]) => path !== "" && Object.keys(groups).length > 0));
}

/** The review login remembered for each repository: one word of printable text, as Timber names a decisions file. Anything else is left out. */
function readReviewLogins(value: unknown): Record<string, string> {
	const logins: Record<string, string> = {};
	if (typeof value !== "object" || value === null || Array.isArray(value)) return logins;
	for (const [path, login] of Object.entries(value)) {
		if (path !== "" && typeof login === "string" && /^[^\s\p{C}]{1,128}$/u.test(login)) logins[path] = login;
	}
	return logins;
}

/** The folds chosen for the parts of the Changes view. A part this app does not know, or a value that is not yes or no, is left out. */
function readFoldedSections(value: unknown): Layout["foldedSections"] {
	const folded: Layout["foldedSections"] = {};
	if (typeof value !== "object" || value === null) return folded;
	for (const section of FOLDING_SECTIONS) {
		const chosen = (value as Record<string, unknown>)[section];
		if (typeof chosen === "boolean") folded[section] = chosen;
	}
	return folded;
}

/** The lists remembered for each repository. A path that is empty, or a list this app does not know, is left out. */
function readIssueLists(value: unknown): Record<string, IssueList> {
	const lists: Record<string, IssueList> = {};
	if (typeof value !== "object" || value === null || Array.isArray(value)) return lists;
	for (const [path, list] of Object.entries(value)) {
		if (path !== "" && typeof list === "string" && (ISSUE_LISTS as readonly string[]).includes(list)) lists[path] = list as IssueList;
	}
	return lists;
}

/** The views remembered for each repository. A path that is empty, or a view this app does not know, is left out. */
function readIssueViews(value: unknown): Record<string, IssueView> {
	const views: Record<string, IssueView> = {};
	if (typeof value !== "object" || value === null || Array.isArray(value)) return views;
	for (const [path, view] of Object.entries(value)) {
		if (path !== "" && (ISSUE_VIEWS as readonly unknown[]).includes(view)) views[path] = view as IssueView;
	}
	return views;
}

/** The quick filters remembered for each repository. A path that is empty, or filters with nothing set, are left out. */
function readQuickFiltersByPath(value: unknown): Record<string, QuickFilters> {
	const read: Record<string, QuickFilters> = {};
	if (typeof value !== "object" || value === null || Array.isArray(value)) return read;
	for (const [path, filters] of Object.entries(value)) {
		const one = path === "" ? null : readQuickFilters(filters);
		if (one !== null) read[path] = one;
	}
	return read;
}

const sameQuickFiltersByPath = (one: Readonly<Record<string, QuickFilters>>, other: Readonly<Record<string, QuickFilters>>) =>
	Object.keys(one).length === Object.keys(other).length && Object.entries(one).every(([path, filters]) => other[path] !== undefined && sameQuickFilters(filters, other[path]!));

/** Whether two records of plain values by path hold the same. */
const sameByPath = <Value>(one: Readonly<Record<string, Value>>, other: Readonly<Record<string, Value>>) =>
	Object.keys(one).length === Object.keys(other).length && Object.entries(one).every(([path, value]) => other[path] === value);

/** One remembered filter, or null without a valid ID and a name. */
function readFilterRef(value: unknown): FilterRef | null {
	if (typeof value !== "object" || value === null) return null;
	const { id, name } = value as Record<string, unknown>;
	return isFilterId(id) && typeof name === "string" && name.trim() !== "" ? { id, name: name.trim().slice(0, FILTER_NAME_LIMIT) } : null;
}

/**
 * The filters ticked for each repository. A path that is empty, or whose
 * value is not a list, such as the single saved filter an older app wrote,
 * is left out, and so is a filter without a valid ID and a name, or one
 * listed twice. At most as many as Timber takes (`limit`) are kept.
 */
function readIssueFilters(value: unknown, limit: number): Record<string, FilterRef[]> {
	const filters: Record<string, FilterRef[]> = {};
	if (typeof value !== "object" || value === null || Array.isArray(value)) return filters;
	for (const [path, ticked] of Object.entries(value)) {
		if (path === "" || !Array.isArray(ticked)) continue;
		const read = ticked.map(readFilterRef).filter((filter): filter is FilterRef => filter !== null);
		const once = read.filter((filter, index) => read.findIndex(other => other.id === filter.id) === index).slice(0, limit);
		if (once.length > 0) filters[path] = once;
	}
	return filters;
}

/** A remembered milestone, or null without a known tracker, an ID or `none` in its shape, and a name. */
function readPickedMilestone(value: unknown): PickedMilestone | null {
	if (typeof value !== "object" || value === null) return null;
	const { tracker, id, name } = value as Record<string, unknown>;
	if (typeof tracker !== "string" || !(ISSUE_TRACKERS as readonly string[]).includes(tracker)) return null;
	if (!isMilestoneFilter(tracker as IssueTracker, id) || typeof name !== "string" || name.trim() === "") return null;
	return { tracker: tracker as IssueTracker, id, name: name.trim().slice(0, MILESTONE_NAME_LIMIT) };
}

const MILESTONE_NAME_LIMIT = 200;

/** The milestone picked for each repository. A path that is empty, or a milestone that cannot be read, is left out. */
function readIssueMilestones(value: unknown): Record<string, PickedMilestone> {
	const picked: Record<string, PickedMilestone> = {};
	if (typeof value !== "object" || value === null || Array.isArray(value)) return picked;
	for (const [path, milestone] of Object.entries(value)) {
		const one = path === "" ? null : readPickedMilestone(milestone);
		if (one !== null) picked[path] = one;
	}
	return picked;
}

const samePicked = (one: PickedMilestone, other: PickedMilestone | undefined) =>
	other !== undefined && one.tracker === other.tracker && one.id === other.id && one.name === other.name;

const sameIssueMilestones = (one: Readonly<Record<string, PickedMilestone>>, other: Readonly<Record<string, PickedMilestone>>) =>
	Object.keys(one).length === Object.keys(other).length && Object.entries(one).every(([path, milestone]) => samePicked(milestone, other[path]));

const sameFilters = (one: readonly FilterRef[], other: readonly FilterRef[] | undefined) =>
	other !== undefined && one.length === other.length && one.every((filter, index) => other[index]?.id === filter.id && other[index]?.name === filter.name);

const sameIssueFilters = (one: Readonly<Record<string, FilterRef[]>>, other: Readonly<Record<string, FilterRef[]>>) =>
	Object.keys(one).length === Object.keys(other).length && Object.entries(one).every(([path, filters]) => sameFilters(filters, other[path]));

/** The distinct non-empty paths (or group ids) of a list from outside. Anything else in it is left out. */
function readPaths(value: unknown): string[] {
	const paths: string[] = [];
	if (!Array.isArray(value)) return paths;
	for (const path of value) {
		if (typeof path === "string" && path !== "" && !paths.includes(path)) paths.push(path);
	}
	return paths;
}

const samePaths = (one: readonly string[], other: readonly string[]) =>
	one.length === other.length && one.every((path, index) => path === other[index]);

/** Lists of paths by the path of a repository's primary checkout. An empty or unreadable list is left out. */
function readPathsByPath(value: unknown): Record<string, string[]> {
	const read: Record<string, string[]> = {};
	if (typeof value !== "object" || value === null || Array.isArray(value)) return read;
	for (const [path, paths] of Object.entries(value)) {
		const one = path === "" ? [] : readPaths(paths);
		if (one.length > 0) read[path] = one;
	}
	return read;
}

const samePathsByPath = (one: Readonly<Record<string, readonly string[]>>, other: Readonly<Record<string, readonly string[]>>) =>
	Object.keys(one).length === Object.keys(other).length && Object.entries(one).every(([path, paths]) => other[path] !== undefined && samePaths(paths, other[path]!));

const sameRecentFiles = (one: RecentFileEntries, other: RecentFileEntries) =>
	one.length === other.length && one.every(([worktree, paths], index) => other[index]![0] === worktree && samePaths(paths, other[index]![1]));

/** The layout with this file the one opened last in the worktree; the same layout when it was already. */
export function rememberRecentFile(layout: Layout, worktree: string, path: string): Layout {
	const last = layout.recentFiles.at(-1);
	if (last?.[0] === worktree && last[1][0] === path) return layout;
	return { ...layout, recentFiles: [...withRecentFile(new Map(layout.recentFiles), worktree, path)] };
}

/** Whether the side panel stands the same: shown or not, how wide, and with what. */
const sameSidePanel = (one: Layout, other: Layout) =>
	one.chopsOpen === other.chopsOpen && one.chopsWidth === other.chopsWidth && one.sidePanel === other.sidePanel;

/** Whether the same setup prompts are dismissed and the same containers marked Expected. */
const sameSetAside = (one: Layout, other: Layout) =>
	samePaths(one.setupDismissed, other.setupDismissed) && samePaths(one.expectedContainers, other.expectedContainers);

/** Whether the sidebar shows the same list, filtered the same way. */
const sameSidebarList = (one: Layout, other: Layout) =>
	one.sidebarView === other.sidebarView && sameSidebarFilters(one.sidebarFilters, other.sidebarFilters);

export function sameLayout(one: Layout, other: Layout): boolean {
	return one.sidebarWidth === other.sidebarWidth
		&& samePaths(one.collapsed, other.collapsed)
		&& sameSetAside(one, other)
		&& samePaths(one.baseChanges, other.baseChanges)
		&& sameByPath(one.issueLists, other.issueLists)
		&& sameIssueFilters(one.issueFilters, other.issueFilters)
		&& sameIssueFilters(one.savedIssueFilters, other.savedIssueFilters)
		&& sameIssueMilestones(one.issueMilestones, other.issueMilestones)
		&& sameByPath(one.issueViews, other.issueViews)
		&& sameQuickFiltersByPath(one.quickFilters, other.quickFilters)
		&& samePaths(one.collapsedGroups, other.collapsedGroups)
		&& samePaths(one.openAgentLists, other.openAgentLists)
		&& samePathsByPath(one.pinnedWorktrees, other.pinnedWorktrees)
		&& sameSidebarList(one, other)
		&& sameSidePanel(one, other)
		&& one.diffLayout === other.diffLayout
		&& sameByPath(one.reviewLogins, other.reviewLogins)
		&& sameByPath<boolean>(one.foldedSections, other.foldedSections)
		&& sameRecentFiles(one.recentFiles, other.recentFiles)
		&& sameRepositoryChoices(one, other);
}

/** Whether the choices kept for each repository's side panel and board stand the same. */
const sameRepositoryChoices = (one: Layout, other: Layout) =>
	sameChopGroups(one.chopGroups, other.chopGroups) && sameByPath(one.collapsedPlans, other.collapsedPlans);

const sameChopGroups = (one: Layout["chopGroups"], other: Layout["chopGroups"]) =>
	Object.keys(one).length === Object.keys(other).length && Object.entries(one).every(([path, groups]) => other[path] !== undefined && sameByPath<boolean>(groups, other[path]!));

/** The groups of chops the person opened or closed in a repository. */
export function chopGroupsIn(layout: Pick<Layout, "chopGroups">, repository: string | null): ChopGroupChoices {
	return repository !== null && Object.hasOwn(layout.chopGroups, repository) ? layout.chopGroups[repository]! : {};
}

/** The layout with a group of a repository's chops opened or closed; the same layout when the person left it so already. */
export function chooseChopGroup(layout: Layout, repository: string, id: string, open: boolean): Layout {
	const groups = chopGroupsIn(layout, repository);
	if (Object.hasOwn(groups, id) && groups[id] === open) return layout;
	return { ...layout, chopGroups: { ...layout.chopGroups, [repository]: { ...groups, [id]: open } } };
}

/** Whether a part of the Changes view shows only its heading: the graph starts open, and the others folded, so they read nothing until opened. */
export function sectionFolded(layout: Pick<Layout, "foldedSections">, section: FoldingSection): boolean {
	return layout.foldedSections[section] ?? section !== "graph";
}

/** The layout with this part of the Changes view folded or open; the same layout when it already shows that way. */
export function chooseSectionFolded(layout: Layout, section: FoldingSection, folded: boolean): Layout {
	return sectionFolded(layout, section) === folded ? layout : { ...layout, foldedSections: { ...layout.foldedSections, [section]: folded } };
}

/** The layout with a repository's approved crew plan collapsed or open; the same layout when it already shows that way. */
export function choosePlanCollapsed(layout: Layout, repository: string, planId: string, collapsed: boolean): Layout {
	const next = withPlanCollapsed(layout.collapsedPlans, repository, planId, collapsed);
	return next === layout.collapsedPlans ? layout : { ...layout, collapsedPlans: { ...next } };
}

/** What the Changes view of a worktree asks to compare with: the last commit, unless it was set to Base there. */
export function chosenComparison(layout: Layout, worktree: string): Comparison {
	return layout.baseChanges.includes(worktree) ? "base" : "uncommitted";
}

/** The layout with this comparison remembered for the worktree's Changes view. */
export function chooseComparison(layout: Layout, worktree: string, compare: Comparison): Layout {
	if (chosenComparison(layout, worktree) === compare) return layout;
	const baseChanges = compare === "base"
		? [...layout.baseChanges, worktree]
		: layout.baseChanges.filter(id => id !== worktree);
	return { ...layout, baseChanges };
}

/** The layout with the group of this repository collapsed when it was open, and open when it was collapsed. */
export function toggleCollapsed(layout: Layout, repository: string): Layout {
	const collapsed = layout.collapsed.includes(repository)
		? layout.collapsed.filter(path => path !== repository)
		: [...layout.collapsed, repository];
	return { ...layout, collapsed };
}

/** The layout with this container marked Expected, or no longer. */
export function chooseExpectedContainer(layout: Layout, name: string, expected: boolean): Layout {
	if (layout.expectedContainers.includes(name) === expected) return layout;
	return { ...layout, expectedContainers: expected ? [...layout.expectedContainers, name] : layout.expectedContainers.filter(each => each !== name) };
}

/** The layout with the setup prompt of this repository dismissed. */
export function dismissSetup(layout: Layout, repository: string): Layout {
	return layout.setupDismissed.includes(repository) ? layout : { ...layout, setupDismissed: [...layout.setupDismissed, repository] };
}

/** The layout with this list remembered for the repository's issues board. */
export function chooseIssueList(layout: Layout, repository: string, list: IssueList): Layout {
	return layout.issueLists[repository] === list ? layout : { ...layout, issueLists: { ...layout.issueLists, [repository]: list } };
}

/** The layout with this view remembered for the repository's issues board. */
export function chooseIssueView(layout: Layout, repository: string, view: IssueView): Layout {
	return layout.issueViews[repository] === view ? layout : { ...layout, issueViews: { ...layout.issueViews, [repository]: view } };
}

/** Filters by path with these ticked for the repository, the same value when nothing changed; none forgets the repository's entry. */
function chooseByPath(byPath: Record<string, FilterRef[]>, repository: string, filters: readonly FilterRef[]): Record<string, FilterRef[]> {
	const now = byPath[repository];
	if (filters.length === 0) {
		if (now === undefined) return byPath;
		const { [repository]: _forgotten, ...rest } = byPath;
		return rest;
	}
	if (now !== undefined && sameFilters(filters, now)) return byPath;
	return { ...byPath, [repository]: filters.map(({ id, name }) => ({ id, name })) };
}

/** The layout with these custom filters ticked on the repository's issues board; none forgets the repository's entry. */
export function chooseIssueFilters(layout: Layout, repository: string, filters: readonly FilterRef[]): Layout {
	const issueFilters = chooseByPath(layout.issueFilters, repository, filters);
	return issueFilters === layout.issueFilters ? layout : { ...layout, issueFilters };
}

/** The layout with these saved filters ticked on the repository's issues board; none forgets the repository's entry. */
export function chooseSavedIssueFilters(layout: Layout, repository: string, filters: readonly FilterRef[]): Layout {
	const savedIssueFilters = chooseByPath(layout.savedIssueFilters, repository, filters);
	return savedIssueFilters === layout.savedIssueFilters ? layout : { ...layout, savedIssueFilters };
}

/** The layout with this milestone picked on the repository's issues board; null, All milestones, forgets the repository's entry. */
export function chooseIssueMilestone(layout: Layout, repository: string, milestone: PickedMilestone | null): Layout {
	const now = layout.issueMilestones[repository];
	if (milestone === null) {
		if (now === undefined) return layout;
		const { [repository]: _forgotten, ...issueMilestones } = layout.issueMilestones;
		return { ...layout, issueMilestones };
	}
	if (samePicked(milestone, now)) return layout;
	return { ...layout, issueMilestones: { ...layout.issueMilestones, [repository]: { tracker: milestone.tracker, id: milestone.id, name: milestone.name } } };
}

/** The layout with these quick filters set on the repository's issues board; none set forgets the repository's entry. */
export function chooseQuickFilters(layout: Layout, repository: string, filters: QuickFilters): Layout {
	const now = layout.quickFilters[repository];
	if (!hasQuickFilters(filters)) {
		if (now === undefined) return layout;
		const { [repository]: _forgotten, ...quickFilters } = layout.quickFilters;
		return { ...layout, quickFilters };
	}
	if (now !== undefined && sameQuickFilters(filters, now)) return layout;
	return { ...layout, quickFilters: { ...layout.quickFilters, [repository]: { ...filters, people: [...filters.people] } } };
}

/** The layout without anything remembered about this repository, for when it leaves the list. */
export function forgetRepository(layout: Layout, repository: string): Layout {
	const remembered = layout.collapsed.includes(repository) || layout.setupDismissed.includes(repository) || repository in layout.issueLists || repository in layout.issueFilters || repository in layout.savedIssueFilters || repository in layout.issueMilestones || repository in layout.issueViews || repository in layout.quickFilters || repository in layout.pinnedWorktrees || repository in layout.collapsedPlans;
	if (!remembered) return layout;
	const { [repository]: _forgotten, ...issueLists } = layout.issueLists;
	const { [repository]: _forgottenFilter, ...issueFilters } = layout.issueFilters;
	const { [repository]: _forgottenSaved, ...savedIssueFilters } = layout.savedIssueFilters;
	const { [repository]: _forgottenMilestone, ...issueMilestones } = layout.issueMilestones;
	const { [repository]: _forgottenView, ...issueViews } = layout.issueViews;
	const { [repository]: _forgottenQuick, ...quickFilters } = layout.quickFilters;
	const { [repository]: _forgottenPins, ...pinnedWorktrees } = layout.pinnedWorktrees;
	const { [repository]: _forgottenPlan, ...collapsedPlans } = layout.collapsedPlans;
	return {
		...layout,
		collapsed: layout.collapsed.filter(path => path !== repository),
		setupDismissed: layout.setupDismissed.filter(path => path !== repository),
		issueLists,
		issueFilters,
		savedIssueFilters,
		issueMilestones,
		issueViews,
		quickFilters,
		pinnedWorktrees,
		collapsedPlans,
	};
}

/** The worktrees pinned in a repository, by path (issue 848). */
export function pinsOf(layout: Pick<Layout, "pinnedWorktrees">, repository: string): readonly string[] {
	return layout.pinnedWorktrees[repository] ?? [];
}

/** The layout with this worktree of the repository pinned or not; the same layout when nothing changes. The last unpin forgets the repository's entry. */
export function choosePinned(layout: Layout, repository: string, worktree: string, pinned: boolean): Layout {
	const now = pinsOf(layout, repository);
	if (now.includes(worktree) === pinned) return layout;
	return withPins(layout, repository, pinned ? [...now, worktree] : now.filter(path => path !== worktree));
}

/**
 * The layout with only the pins of the repository whose worktree is still
 * listed (issue 848), from a read of the repository that listed its worktrees.
 * The same layout when none went.
 */
export function keepListedPins(layout: Layout, repository: string, listed: readonly string[]): Layout {
	const now = pinsOf(layout, repository);
	const kept = now.filter(path => listed.includes(path));
	return kept.length === now.length ? layout : withPins(layout, repository, kept);
}

function withPins(layout: Layout, repository: string, pins: string[]): Layout {
	const { [repository]: _was, ...rest } = layout.pinnedWorktrees;
	return { ...layout, pinnedWorktrees: pins.length === 0 ? rest : { ...rest, [repository]: pins } };
}

/** The layout with the sidebar showing this list; the same layout when it shows it. */
export function chooseSidebarView(layout: Layout, sidebarView: SidebarListView): Layout {
	return layout.sidebarView === sidebarView ? layout : { ...layout, sidebarView };
}

/** The layout with these sidebar filters; the same layout when they are the ones it has. */
export function chooseSidebarFilters(layout: Layout, filters: SidebarFilters): Layout {
	return sameSidebarFilters(layout.sidebarFilters, filters) ? layout : { ...layout, sidebarFilters: { ...filters } };
}

/** The layout with this repository group folded when it was open, and open when it was folded. */
export function toggleGroupCollapsed(layout: Layout, group: string): Layout {
	const collapsedGroups = layout.collapsedGroups.includes(group)
		? layout.collapsedGroups.filter(id => id !== group)
		: [...layout.collapsedGroups, group];
	return { ...layout, collapsedGroups };
}

/** The layout without anything remembered about this repository group, for when it is deleted. */
export function forgetGroup(layout: Layout, group: string): Layout {
	if (!layout.collapsedGroups.includes(group)) return layout;
	return { ...layout, collapsedGroups: layout.collapsedGroups.filter(id => id !== group) };
}

/** The layout with the list of agent worktrees under this worktree open when it was collapsed, and collapsed when it was open. */
export function toggleAgentList(layout: Layout, worktree: string): Layout {
	const openAgentLists = layout.openAgentLists.includes(worktree)
		? layout.openAgentLists.filter(path => path !== worktree)
		: [...layout.openAgentLists, worktree];
	return { ...layout, openAgentLists };
}

/** What hides a worktree's row in the sidebar: its repository's section, the groups around it, and the list of agent worktrees it sits in. */
export interface RowPlace {
	/** The repository, by the path of its primary checkout. */
	repository: string;
	/** The ids of the repository's group and each group around it. */
	groups: readonly string[];
	/** The path of the worktree whose list of agent worktrees holds the row, or null when the row is not in one. */
	agentList: string | null;
}

/**
 * The layout with the row at `place` in sight: its repository's section
 * expanded, every group around it unfolded, and its list of agent worktrees
 * open. The same layout when nothing hid it.
 */
export function revealRow(layout: Layout, place: RowPlace): Layout {
	const collapsed = layout.collapsed.includes(place.repository) ? layout.collapsed.filter(path => path !== place.repository) : layout.collapsed;
	const collapsedGroups = place.groups.some(group => layout.collapsedGroups.includes(group)) ? layout.collapsedGroups.filter(group => !place.groups.includes(group)) : layout.collapsedGroups;
	const openAgentLists = place.agentList !== null && !layout.openAgentLists.includes(place.agentList) ? [...layout.openAgentLists, place.agentList] : layout.openAgentLists;
	if (collapsed === layout.collapsed && collapsedGroups === layout.collapsedGroups && openAgentLists === layout.openAgentLists) return layout;
	return { ...layout, collapsed, collapsedGroups, openAgentLists };
}
