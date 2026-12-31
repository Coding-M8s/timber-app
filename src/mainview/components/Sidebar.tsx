import { Fragment, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MOVE_GROUP_HINT, describeGroupNameProblem, describeListNotice, describeReloadError, worktreeLabel } from "../format";
import { SETTINGS_LABEL, describeLayoutProblem } from "../shell";
import { type GroupDropPlace, MOVE_REPOSITORY_SHORTCUTS, draggingPress, dropPlace, groupDropPlace, moveStep, pressBy, sameGroupDropPlace } from "../repository-drag";
import { type GroupMenuChoice, arenaMenuItems, describeArenaMenu, describeGroupMenu, describeRepositoryMenu, groupMenuItems, repositoryMenuItems } from "../repository-menu-format";
import { GROUP_NEEDS_LOOK_TITLE, type ShownGroup, arrangeSidebar, canDragRepositories, chooseFromRepositoryMenu, dropSlotsOf, groupDropMark, groupDropSlotsOf, groupDropTarget, groupNeedsLook, repositoryDropMark } from "../sidebar-groups";
import { type RepositoryGroup, ancestorsOf, itemsInGroup } from "../../shared/repository-groups";
import { opensWorktreeMenu, cleanUpMenuItems, groupCleanUpMenuItem } from "../worktree-menu-format";
import { clashMarksOf } from "../ports-format";
import { useAppState, useStore } from "../store/react";
import { type AppState, isRunning, isSnoozed } from "../store/state";
import { knownTagFilters, passesSidebarFilters, sidebarFiltersOn } from "../../shared/sidebar-filters";
import { ARRANGE_MENU, arrangeChange, arrangeItems, describeArrangeButton } from "../row-sort-format";
import { rowArrangementOf } from "../../shared/sidebar-state";
import { SIDEBAR_FILTERS_MENU, chooseSidebarFilter, describeFiltersButton, describeNothingMatches, sidebarFilterItems } from "../sidebar-filter-format";
import { onScreen, worktreeShown } from "../on-screen";
import { mostUrgent, summarizeStatuses } from "../../shared/session-status";
import { unseenStatuses } from "../seen-status";
import type { Repository, Worktree } from "../../shared/model";
import { SIDEBAR_ID } from "./SidebarResizer";
import { type ArenaHeadParts, RepositorySection, type RepositorySectionProps } from "./RepositorySection";
import { MoreIcon } from "./MoreIcon";
import { RepositoryMenu } from "./RepositoryMenu";
import { RepositoryGroupName } from "./RepositoryGroupName";
import { SidebarIconView } from "./SidebarIcon";
import { groupIcon } from "../../shared/sidebar-icons";
import { type HeaderTarget, headerColor, tagOf, worktreeTagId } from "../../shared/worktree-tags";
import { arenaTitle } from "../arena-format";
import { tagStyle, useShownTheme } from "../tag-style";
import { type Naming, type NamingOpener, groupSectionClass, namingOpenerOf, repositoryMarks } from "./sidebar-parts";
import { isMac } from "../platform";
import { withKeys } from "../workspace-keys";
import { revealWishedRow } from "../sidebar-reveal";
import { shortcutKeys } from "../../shared/shortcuts";
import { PlanLimits } from "./PlanLimits";
import { OrchestrationRow } from "./OrchestrationScreen";
import { IssuesRow } from "./IssuesScreen";
import { DASHBOARD_TEXT } from "../orchestration-format";
import type { SidebarListView } from "../../shared/layout";
import { AGENTS_TEXT } from "../sidebar-agents-format";
import { SidebarAgents, SidebarSwitch } from "./SidebarAgents";
import type { Picks } from "../sidebar-picks";

/** Where a menu is asked to be. */
type MenuPlace = { left: number; top: number };

/** An open menu: of a repository header, a group header, an arena header, or the filters (issue 848), and where it was asked to be. */
type OpenMenu = { kind: "repository"; path: string; at: MenuPlace } | { kind: "group"; id: string; at: MenuPlace } | { kind: "arena"; repository: string; name: string; at: MenuPlace } | { kind: "filters"; at: MenuPlace } | { kind: "arrange"; at: MenuPlace };

/** A repository's row in the list: the repository, and its worktrees that match the filter. */
type Row = { repository: Repository; matches: Worktree[] };

/** Where a menu opened from the keyboard goes: under the control that has the keyboard. */
const underneath = (element: Element) => {
	const box = element.getBoundingClientRect();
	return { left: box.left, top: box.bottom };
};

/** The presses on headers that may become drags, and the drags they became. */
function useSidebarDrags() {
	// A press on a header that has not moved far enough to be a drag yet, or the drag it became.
	const press = useRef<{ path: string; pointerId: number; startY: number; dragging: boolean } | null>(null);
	const [drag, setDrag] = useState<{ path: string; place: { group: string | null; before: string | null } } | null>(null);
	// The same for a group header, which moves among the groups.
	const groupPress = useRef<{ id: string; pointerId: number; startY: number; dragging: boolean } | null>(null);
	const [groupDrag, setGroupDrag] = useState<{ id: string; place: GroupDropPlace } | null>(null);
	// The click that ends a drag must not also open or close the group.
	const dragEnded = useRef(false);
	return { press, drag, setDrag, groupPress, groupDrag, setGroupDrag, dragEnded };
}

/** The drawn sections and headers the sidebar finds again, its name field, and its open menu. */
function useSidebarControls() {
	const groupElements = useRef(new Map<string, HTMLElement>());
	const headerButtons = useRef(new Map<string, HTMLButtonElement>());
	const repositoryGroupHeads = useRef(new Map<string, HTMLElement>());
	const repositoryGroupHeaders = useRef(new Map<string, HTMLButtonElement>());
	// Arena headers, by `arenaKey`.
	const arenaHeaders = useRef(new Map<string, HTMLButtonElement>());
	const newGroupButton = useRef<HTMLButtonElement>(null);
	const filtersButton = useRef<HTMLButtonElement>(null);
	const arrangeButton = useRef<HTMLButtonElement>(null);
	const [naming, setNaming] = useState<Naming | null>(null);
	const [menu, setMenu] = useState<OpenMenu | null>(null);
	// A browser may follow Shift+F10 with a contextmenu event; the menu the key opened stays where it is (see WorktreeRow).
	const menuByKey = useRef(false);
	return { groupElements, headerButtons, repositoryGroupHeads, repositoryGroupHeaders, arenaHeaders, newGroupButton, filtersButton, arrangeButton, naming, setNaming, menu, setMenu, menuByKey };
}

/** Everything the sidebar keeps between draws: what the store holds, and its own filter, presses, drags, fields, menus, and controls. */
function useSidebarHooks() {
	const store = useStore();
	const state = useAppState();
	// Rows that share a host port with another worktree get a warning (see ../ports-format.ts).
	const clashMarks = useMemo(() => clashMarksOf(state.portClashes, state.repositories), [state.portClashes, state.repositories]);
	const [filter, setFilter] = useState("");
	// The picked rows (issue 849): the sidebar's own, as the filter is, since only it knows which rows are drawn.
	const [picks, setPicks] = useState<Picks | null>(null);
	const idBase = useId();
	// A header in a custom color takes its tint from the theme that shows.
	const theme = useShownTheme();
	return { store, state, clashMarks, filter, setFilter, picks, setPicks, idBase, theme, ...useSidebarDrags(), ...useSidebarControls() };
}

/** The filters of the Filters menu as they hold now: a ticked tag that was removed in Settings does not count (issue 1636). */
const shownFilters = (state: AppState) => knownTagFilters(state.layout.sidebarFilters, state.preferences.tags);

/** The id of the tag a worktree's row shows: Work's for one with no tag, or with a removed one. */
const rowTag = (state: AppState, repository: string, worktree: string) => tagOf(state.preferences.tags, worktreeTagId(state.sidebarTags, repository, worktree)).id;

/** What the sidebar draws from: what it keeps, and what is worked out from that anew on each draw. */
function sidebarView(hooks: ReturnType<typeof useSidebarHooks>) {
	const { state, drag, groupDrag } = hooks;
	const { repositories, repositoryGroups } = state;
	// Which repositories and groups are collapsed is part of the layout the store holds, so it is remembered between runs.
	const { collapsed, collapsedGroups } = state.layout;
	const query = hooks.filter.trim().toLowerCase();
	// The filter menu (issue 848) narrows the rows as the typed filter does, but opens nothing.
	const filters = shownFilters(state);
	const filtering = query !== "" || sidebarFiltersOn(filters) > 0;
	// With no repository there is nothing to switch between.
	const agents = state.layout.sidebarView === "agents" && repositories.length > 0;
	const rows: Row[] = repositories.map(repository => ({
		repository,
		matches: repository.worktrees.filter(worktree => (!query || worktreeLabel(worktree).toLowerCase().includes(query)) && passesSidebarFilters(worktree, filters, rowTag(state, repository.path, worktree.path), isSnoozed(state, worktree.id), worktree.id === state.selection?.worktree)),
	}));
	const arranged = arrangeSidebar(rows, repositoryGroups, collapsedGroups, query, filtering);
	return {
		...hooks, repositories, repositoryGroups, collapsed, collapsedGroups, query, filtering, arranged, agents,
		// While an issues board or an arena's dashboard shows, no worktree row is the one shown.
		selectedId: worktreeShown(onScreen(state)),
		failure: state.error && describeReloadError(state.error, repositories),
		now: Date.now(),
		groupCount: repositoryGroups.groups.length,
		nothingMatches: filtering && rows.every(row => row.matches.length === 0),
		// Where the line that shows a repository's drop goes. Nothing while it would land where it is.
		dropMark: drag ? repositoryDropMark(arranged, drag.path, drag.place) : null,
		// The same for a group: a line beside the group it lands next to, or around the one it goes inside or cannot go to.
		groupMark: groupDrag ? groupDropMark(repositoryGroups.groups, groupDrag.id, groupDrag.place) : null,
	};
}

type SidebarView = ReturnType<typeof sidebarView>;

const removing = (state: AppState, path: string) => state.operations.some(operation => operation.kind === "remove-repository" && operation.repository === path);
const fetchAsked = (state: AppState, path: string) => state.operations.some(operation => operation.kind === "fetch-repository" && operation.repository === path);

/** A ref that keeps the element drawn for `key` in `map`, and forgets it once it is gone. */
const keep = <E,>(map: Map<string, E>, key: string) => (element: E | null) => {
	if (element) map.set(key, element);
	else map.delete(key);
};

/**
 * A drag just ended. The click that follows it is swallowed, and only that one: a header that moved into or out of
 * a group is drawn anew, so its click may never come, and the next real click must not be lost instead.
 */
function endDrag(view: SidebarView) {
	view.dragEnded.current = true;
	setTimeout(() => {
		view.dragEnded.current = false;
	}, 0);
}

/** A header's click, which does what it does unless it is the click that ends a drag. */
function clickUnlessDragged(view: SidebarView, act: () => void) {
	if (view.dragEnded.current) {
		view.dragEnded.current = false;
		return;
	}
	act();
}

/** Give the keyboard to a control once the page has drawn it where it now is. */
const focusLater = (target: () => HTMLElement | null | undefined) => requestAnimationFrame(() => target()?.focus());

/** The identity the list has now for the worktree at this path, which is what the Done dialog is opened with. */
const listedIdAt = (view: SidebarView, repositoryPath: string, path: string) =>
	view.repositories.find(repository => repository.path === repositoryPath)?.worktrees.find(worktree => worktree.path === path)?.id ?? null;

const boxOf = (view: SidebarView, name: string) => {
	const element = name.startsWith("group:") ? view.repositoryGroupHeads.current.get(name.slice("group:".length)) : view.groupElements.current.get(name);
	return element?.getBoundingClientRect();
};
const placeAt = (view: SidebarView, path: string, y: number) => dropPlace(dropSlotsOf(view.arranged, path, name => boxOf(view, name)), y);
const groupPlaceAt = (view: SidebarView, y: number) => groupDropPlace(groupDropSlotsOf(view.arranged.grouped, name => boxOf(view, name)), y);

/** The header of a group, or while it is not drawn, as inside a folded group, the nearest one around it that is. */
const headerOrAround = (view: SidebarView, id: string) => () => {
	const groups = view.store.getState().repositoryGroups.groups;
	for (const candidate of [id, ...ancestorsOf(groups, id).map(group => group.id)]) {
		const header = view.repositoryGroupHeaders.current.get(candidate);
		if (header) return header;
	}
	return null;
};

function startNaming(view: SidebarView, next: Naming) {
	view.store.clearGroupNameProblem();
	view.setMenu(null);
	view.setNaming(next);
}

/** Put the name field away, and give the keyboard back to where naming started. */
function stopNaming(view: SidebarView, focus: () => HTMLElement | null | undefined) {
	const was = view.naming;
	view.setNaming(null);
	view.store.clearGroupNameProblem();
	if (was) focusLater(focus);
}

/** Finds again each place naming can start from, by the key of its kind. */
const NAMING_OPENERS: Record<NamingOpener["kind"], (view: SidebarView, key: string) => HTMLElement | null | undefined> = {
	group: (view, id) => view.repositoryGroupHeaders.current.get(id),
	repository: (view, path) => view.headerButtons.current.get(path),
	around: (view, id) => headerOrAround(view, id)(),
	"new-group": view => view.newGroupButton.current,
};

const namingOpener = (view: SidebarView, was: Naming | null) => () => {
	const { kind, key } = namingOpenerOf(was);
	return NAMING_OPENERS[kind](view, key);
};

/** Save the name typed: a new group, or a group's new name. Answers whether it was saved. */
const saveName = (view: SidebarView, was: Naming, name: string) => (was.kind === "new" ? view.store.createGroup(name, was.repository, was.parent) : view.store.renameGroup(was.id, name));

/** The group made is the one that was not there before. None was made when its parent went meanwhile. */
const madeGroup = (view: SidebarView, known: ReadonlySet<string>) => view.store.getState().repositoryGroups.groups.find(group => !known.has(group.id))?.id;

/** Where the keyboard goes once naming ends: the group a new name made, else where naming started. */
function afterNaming(view: SidebarView, was: Naming, saved: boolean, known: ReadonlySet<string>) {
	if (!saved || was.kind !== "new") return namingOpener(view, was);
	const made = madeGroup(view, known);
	return made === undefined ? namingOpener(view, was) : () => view.repositoryGroupHeaders.current.get(made);
}

async function submitName(view: SidebarView, name: string) {
	const { store } = view;
	const was = view.naming;
	if (!was) return;
	const known = new Set(store.getState().repositoryGroups.groups.map(group => group.id));
	const saved = await saveName(view, was, name);
	// A name that is empty or taken keeps the field, with the reason under it.
	if (!saved && store.getState().groupNameProblem) return;
	stopNaming(view, afterNaming(view, was, saved, known));
}

function onHeaderPointerDown(view: SidebarView, path: string, event: PointerEvent<HTMLButtonElement>) {
	if (event.button !== 0 || !canDragRepositories(view.repositories.length, view.groupCount)) return;
	view.press.current = { path, pointerId: event.pointerId, startY: event.clientY, dragging: false };
}

/** Whether a repository dragged is shown at this place already. */
const showsDrag = (drag: SidebarView["drag"], path: string, place: { group: string | null; before: string | null }) =>
	drag?.path === path && drag.place.group === place.group && drag.place.before === place.before;

function onHeaderPointerMove(view: SidebarView, event: PointerEvent<HTMLButtonElement>) {
	const current = draggingPress(view.press.current, event);
	if (!current) return;
	const place = placeAt(view, current.path, event.clientY);
	if (!showsDrag(view.drag, current.path, place)) view.setDrag({ path: current.path, place });
}

function onHeaderPointerUp(view: SidebarView, event: PointerEvent<HTMLButtonElement>) {
	const current = pressBy(view.press.current, event.pointerId);
	if (!current) return;
	view.press.current = null;
	view.setDrag(null);
	if (!current.dragging) return;
	endDrag(view);
	const place = placeAt(view, current.path, event.clientY);
	void view.store.placeRepository(current.path, place.group, place.before);
}

function onHeaderPointerCancel(view: SidebarView) {
	view.press.current = null;
	view.setDrag(null);
}

function onRepositoryHeaderKeyDown(view: SidebarView, path: string, event: KeyboardEvent<HTMLButtonElement>) {
	if (opensWorktreeMenu(event)) {
		event.preventDefault();
		view.menuByKey.current = true;
		view.setMenu({ kind: "repository", path, at: underneath(event.currentTarget) });
		return;
	}
	const step = moveStep(event);
	if (step === 0) return;
	event.preventDefault();
	void view.store.stepRepository(path, step);
	// The header was moved in the page, so give it the focus back.
	focusLater(() => view.headerButtons.current.get(path));
}

function onGroupPointerDown(view: SidebarView, id: string, event: PointerEvent<HTMLButtonElement>) {
	if (event.button !== 0 || view.groupCount < 2) return;
	view.groupPress.current = { id, pointerId: event.pointerId, startY: event.clientY, dragging: false };
}

/** Whether a group dragged is shown at this place already. */
const showsGroupDrag = (groupDrag: SidebarView["groupDrag"], id: string, place: GroupDropPlace) => groupDrag?.id === id && sameGroupDropPlace(groupDrag.place, place);

function onGroupPointerMove(view: SidebarView, event: PointerEvent<HTMLButtonElement>) {
	const current = draggingPress(view.groupPress.current, event);
	if (!current) return;
	const place = groupPlaceAt(view, event.clientY);
	if (!showsGroupDrag(view.groupDrag, current.id, place)) view.setGroupDrag({ id: current.id, place });
}

function onGroupPointerUp(view: SidebarView, event: PointerEvent<HTMLButtonElement>) {
	const current = pressBy(view.groupPress.current, event.pointerId);
	if (!current) return;
	view.groupPress.current = null;
	view.setGroupDrag(null);
	if (!current.dragging) return;
	endDrag(view);
	const target = groupDropTarget(view.repositoryGroups.groups, current.id, groupPlaceAt(view, event.clientY));
	if (target) void view.store.moveGroup(current.id, target.parent, target.before);
}

function onGroupPointerCancel(view: SidebarView) {
	view.groupPress.current = null;
	view.setGroupDrag(null);
}

function onGroupHeaderKeyDown(view: SidebarView, id: string, event: KeyboardEvent<HTMLButtonElement>) {
	if (opensWorktreeMenu(event)) {
		event.preventDefault();
		view.menuByKey.current = true;
		view.setMenu({ kind: "group", id, at: underneath(event.currentTarget) });
		return;
	}
	const step = moveStep(event);
	if (step === 0) return;
	event.preventDefault();
	void view.store.stepGroup(id, step);
	focusLater(() => view.repositoryGroupHeaders.current.get(id));
}

function openMenuAt(view: SidebarView, next: OpenMenu, event: MouseEvent<HTMLElement>) {
	event.preventDefault();
	if (view.menuByKey.current && view.menu !== null) return;
	view.menuByKey.current = false;
	view.setMenu(next);
}

/** For each kind of menu, the control that opened it, which the keyboard goes back to when the menu closes. */
const MENU_OPENERS: { [Kind in OpenMenu["kind"]]: (view: SidebarView, menu: Extract<OpenMenu, { kind: Kind }>) => HTMLButtonElement | null | undefined } = {
	repository: (view, menu) => view.headerButtons.current.get(menu.path),
	group: (view, menu) => view.repositoryGroupHeaders.current.get(menu.id),
	arena: (view, menu) => view.arenaHeaders.current.get(arenaKey(menu.repository, menu.name)),
	filters: view => view.filtersButton.current,
	arrange: view => view.arrangeButton.current,
};

/** The control whose menu this is. */
function menuOpener(view: SidebarView, menu: OpenMenu): HTMLButtonElement | null | undefined {
	return (MENU_OPENERS[menu.kind] as (view: SidebarView, menu: OpenMenu) => HTMLButtonElement | null | undefined)(view, menu);
}

function closeMenu(view: SidebarView, backToOpener: boolean) {
	const was = view.menu;
	view.menuByKey.current = false;
	view.setMenu(null);
	if (backToOpener && was) menuOpener(view, was)?.focus();
}

/** The More button of a repository's, a group's, or an arena's header, which opens its menu under the button. */
function moreButton(view: SidebarView, { className, label, open, menu }: { className: string; label: string; open: boolean; menu: (at: MenuPlace) => OpenMenu }) {
	return (
		<button
			type="button"
			className={className}
			aria-label={label}
			title={open ? undefined : label}
			aria-haspopup="menu"
			aria-expanded={open}
			onClick={event => {
				view.menuByKey.current = false;
				view.setMenu(menu(underneath(event.currentTarget)));
			}}
		>
			<MoreIcon />
		</button>
	);
}

/** A repository's header button: its ref, its drag, its keys, and the click that opens or closes it. */
function repositoryHeader(view: SidebarView, path: string): RepositorySectionProps["header"] {
	return {
		ref: keep(view.headerButtons.current, path),
		onPointerDown: event => onHeaderPointerDown(view, path, event),
		onPointerMove: event => onHeaderPointerMove(view, event),
		onPointerUp: event => onHeaderPointerUp(view, event),
		onPointerCancel: () => onHeaderPointerCancel(view),
		// The browser may take the pointer back with no pointerup, as when the window loses focus.
		onLostPointerCapture: () => onHeaderPointerCancel(view),
		onKeyDown: event => onRepositoryHeaderKeyDown(view, path, event),
		onClick: () => clickUnlessDragged(view, () => view.store.toggleGroup(path)),
	};
}

function repositoryMenu(view: SidebarView, repository: Repository, at: MenuPlace) {
	const { state, store } = view;
	return (
		<RepositoryMenu
			label={describeRepositoryMenu(repository.name)}
			items={repositoryMenuItems(view.repositoryGroups, repository.path, cleanUpMenuItems(repository, state.pullRequests[repository.path])[0], { name: repository.name, current: headerColor(state.sidebarTags, { kind: "repository", path: repository.path }) })}
			at={at}
			onClose={backToOpener => closeMenu(view, backToOpener)}
			onChoose={choice => {
				chooseFromRepositoryMenu(store, repository.path, choice, path => startNaming(view, { kind: "new", repository: path }));
				// Going into or out of a group moves the header in the page, so give it the focus back.
				if (choice.kind === "place" || choice.kind === "take-out") focusLater(() => view.headerButtons.current.get(repository.path));
			}}
		/>
	);
}

/** Where an arena's header is kept among the others: its repository, then its name. */
const arenaKey = (repository: string, name: string) => `${repository}\u0000${name}`;

/** An arena header's menu (issue 891): Color, as a repository's or a group's header has it. */
function arenaMenu(view: SidebarView, repository: string, name: string, at: MenuPlace) {
	const target: HeaderTarget = { kind: "arena", repository, name };
	const title = arenaTitle(name);
	return (
		<RepositoryMenu
			label={describeArenaMenu(title)}
			items={arenaMenuItems(title, headerColor(view.state.sidebarTags, target))}
			at={at}
			onClose={backToOpener => closeMenu(view, backToOpener)}
			onChoose={choice => {
				if (choice.kind === "color") void view.store.setHeaderColor(target, choice.color);
				else view.store.openDialog({ kind: "header-color", target });
			}}
		/>
	);
}

/** What an arena's header gets from the sidebar: its More button, its menu while open, and the right-click and keys that open it. */
function arenaHead(view: SidebarView, repository: string, name: string): ArenaHeadParts {
	const { menu } = view;
	const menuAt = menu?.kind === "arena" && menu.repository === repository && menu.name === name ? menu.at : null;
	const opened = (at: MenuPlace): OpenMenu => ({ kind: "arena", repository, name, at });
	return {
		ref: keep(view.arenaHeaders.current, arenaKey(repository, name)),
		more: moreButton(view, { className: "icon-button arena-more", label: `More for ${arenaTitle(name)}`, open: menuAt !== null, menu: opened }),
		menu: menuAt && arenaMenu(view, repository, name, menuAt),
		menuOpen: menuAt !== null,
		onContextMenu: event => openMenuAt(view, opened({ left: event.clientX, top: event.clientY }), event),
		onKeyDown: event => {
			if (!opensWorktreeMenu(event)) return;
			event.preventDefault();
			view.menuByKey.current = true;
			view.setMenu(opened(underneath(event.currentTarget)));
		},
	};
}

function section(view: SidebarView, { repository, matches }: Row) {
	const { state, store, repositories, query, menu } = view;
	const index = repositories.indexOf(repository);
	const open = query ? matches.length > 0 : !view.collapsed.includes(repository.path);
	// Whatever opened a menu has no tooltip while it is open: the tooltip would cover the menu.
	const menuAt = menu?.kind === "repository" && menu.path === repository.path ? menu.at : null;
	const menuOpen = menuAt !== null;
	return (
		<Fragment key={repository.path}>
			{RepositorySection({
				state, store, theme: view.theme, repository, matches, query, filtering: view.filtering, now: view.now, idBase: view.idBase, index, selectedId: view.selectedId, open,
				marks: repositoryMarks(repository.path, view.drag, view.dropMark),
				sectionRef: keep(view.groupElements.current, repository.path),
				movable: repositories.length > 1,
				header: repositoryHeader(view, repository.path),
				fetchAsked: fetchAsked(state, repository.path),
				clashMarks: view.clashMarks,
				removing: removing(state, repository.path),
				menuOpen,
				more: moreButton(view, { className: "icon-button group-more", label: `More for ${repository.name}`, open: menuOpen, menu: at => ({ kind: "repository", path: repository.path, at }) }),
				onHeadContextMenu: event => openMenuAt(view, { kind: "repository", path: repository.path, at: { left: event.clientX, top: event.clientY } }, event),
				listedIdAt: path => listedIdAt(view, repository.path, path),
				arenaHead: name => arenaHead(view, repository.path, name),
				picks: view.picks,
				onPicks: view.setPicks,
			})}
			{menuAt && repositoryMenu(view, repository, menuAt)}
		</Fragment>
	);
}

function nameField(view: SidebarView, label: string, initial: string) {
	const { state, store } = view;
	return (
		<RepositoryGroupName
			label={label}
			initial={initial}
			problem={state.groupNameProblem && describeGroupNameProblem(state.groupNameProblem)}
			onSubmit={name => void submitName(view, name)}
			onCancel={() => stopNaming(view, namingOpener(view, view.naming))}
			onEdit={() => store.clearGroupNameProblem()}
		/>
	);
}

const pendingGroup = (view: SidebarView, label: string) => (
	// A group not saved yet: only its name field, at the end where the group will be.
	<section className="repository-group pending" aria-label="Unsaved group">
		<div className="repository-group-head">{nameField(view, label, "")}</div>
	</section>
);

/** What a group's section shows besides its name: the summary and flag of a folded group, its name field, its menu, and its color. */
function groupLook(view: SidebarView, { group, items, children, open, paths }: ShownGroup<Row>) {
	const { state, idBase, naming, menu } = view;
	const folded = !open;
	// Only while the group is folded, what its repositories would show is summed up on its header. Seen ones are left out.
	const statuses = folded ? unseenStatuses(state.terminals.filter(session => paths.includes(session.repository)), state.seenStatuses) : [];
	const summary = summarizeStatuses(statuses);
	const summaryId = `${idBase}-group-summary-${group.id}`;
	const needsLook = folded && groupNeedsLook(state, paths);
	const needsLookId = `${idBase}-group-check-${group.id}`;
	const pendingHere = naming?.kind === "new" && naming.parent === group.id;
	// Whatever opened a menu has no tooltip while it is open: the tooltip would cover the menu.
	const menuAt = menu?.kind === "group" && menu.id === group.id ? menu.at : null;
	return {
		statuses, summary, summaryId, needsLook, needsLookId, pendingHere, menuAt,
		describedBy: [summary ? summaryId : "", needsLook ? needsLookId : ""].filter(Boolean).join(" "),
		renaming: naming?.kind === "rename" && naming.id === group.id,
		menuOpen: menuAt !== null,
		color: headerColor(state.sidebarTags, { kind: "group", id: group.id }),
		members: open && (items.length > 0 || children.length > 0 || pendingHere),
	};
}

type GroupLook = ReturnType<typeof groupLook>;

function groupHeaderButton(view: SidebarView, { group, open, paths }: ShownGroup<Row>, look: GroupLook) {
	const { groupCount } = view;
	return (
		<button
			type="button"
			className="repository-group-header"
			aria-expanded={open}
			aria-describedby={look.describedBy === "" ? undefined : look.describedBy}
			aria-keyshortcuts={groupCount > 1 ? MOVE_REPOSITORY_SHORTCUTS : undefined}
			title={look.menuOpen ? undefined : groupCount > 1 ? `${group.name}. ${MOVE_GROUP_HINT}` : group.name}
			ref={keep(view.repositoryGroupHeaders.current, group.id)}
			onPointerDown={event => onGroupPointerDown(view, group.id, event)}
			onPointerMove={event => onGroupPointerMove(view, event)}
			onPointerUp={event => onGroupPointerUp(view, event)}
			onPointerCancel={() => onGroupPointerCancel(view)}
			// The browser may take the pointer back with no pointerup, as when the window loses focus.
			onLostPointerCapture={() => onGroupPointerCancel(view)}
			onKeyDown={event => onGroupHeaderKeyDown(view, group.id, event)}
			onClick={() => clickUnlessDragged(view, () => view.store.toggleRepositoryGroup(group.id))}
		>
			<svg className={open ? "chevron open" : "chevron"} aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
				<path d="M3.5 2 6.5 5 3.5 8" />
			</svg>
			<SidebarIconView icon={groupIcon(view.state.sidebarIcons, group.id)} />
			<span className="repository-group-name">{group.name}</span>
			{look.summary && (
				// Its words are the button's description too.
				<span className={`group-status repository-group-status status-${mostUrgent(look.statuses)}`} aria-hidden="true">{look.summary}</span>
			)}
			{look.needsLook && <span className="group-flag repository-group-check" title={GROUP_NEEDS_LOOK_TITLE} aria-hidden="true">check</span>}
			<span className="repository-group-count">{paths.length}</span>
		</button>
	);
}

/** What each entry of a group's menu does, for the group it is the menu of. */
const GROUP_MENU_CHOICES: { [Kind in GroupMenuChoice["kind"]]: (view: SidebarView, group: RepositoryGroup, choice: Extract<GroupMenuChoice, { kind: Kind }>) => void } = {
	"clean-up-merged"(view, group) {
		view.store.openDialog({ kind: "clean-up-merged-group", group: group.id });
	},
	rename(view, group) {
		startNaming(view, { kind: "rename", id: group.id });
	},
	icon(view, group) {
		view.store.openDialog({ kind: "sidebar-icon", target: { kind: "group", id: group.id } });
	},
	color(view, group, choice) {
		void view.store.setHeaderColor({ kind: "group", id: group.id }, choice.color);
	},
	"custom-color"(view, group) {
		view.store.openDialog({ kind: "header-color", target: { kind: "group", id: group.id } });
	},
	"new-subgroup"(view, group) {
		// The field goes at the end of the group, so a folded one opens.
		if (view.collapsedGroups.includes(group.id)) view.store.toggleRepositoryGroup(group.id);
		startNaming(view, { kind: "new", parent: group.id });
	},
	step(view, group, choice) {
		void view.store.stepGroup(group.id, choice.step).then(() => focusLater(headerOrAround(view, group.id)));
	},
	move(view, group, choice) {
		// Its header is drawn anew where it went, or not at all inside a folded group.
		void view.store.moveGroup(group.id, choice.parent, null).then(() => focusLater(headerOrAround(view, group.id)));
	},
	delete(view, group) {
		// Its header goes with it, so the keyboard goes to New group.
		void view.store.deleteGroup(group.id).then(() => focusLater(() => view.newGroupButton.current));
	},
};

function chooseFromGroupMenu(view: SidebarView, group: RepositoryGroup, choice: GroupMenuChoice) {
	const choose = GROUP_MENU_CHOICES[choice.kind] as (view: SidebarView, group: RepositoryGroup, choice: GroupMenuChoice) => void;
	choose(view, group, choice);
}

function groupMenu(view: SidebarView, group: RepositoryGroup, at: MenuPlace) {
	const { state, repositoryGroups } = view;
	// Every repository inside it at any depth, whatever a filter shows, so a folded group offers it too.
	const cleanUp = groupCleanUpMenuItem(itemsInGroup(state.repositories, repositoryGroups, group.id), state.pullRequests);
	return (
		<RepositoryMenu
			label={describeGroupMenu(group.name)}
			items={groupMenuItems(repositoryGroups.groups, group.id, headerColor(state.sidebarTags, { kind: "group", id: group.id }), cleanUp)}
			at={at}
			onClose={backToOpener => closeMenu(view, backToOpener)}
			onChoose={choice => chooseFromGroupMenu(view, group, choice)}
		/>
	);
}

function groupHead(view: SidebarView, shown: ShownGroup<Row>, look: GroupLook) {
	const { group } = shown;
	return (
		<div
			className={look.color !== null ? "repository-group-head colored" : "repository-group-head"}
			style={look.color === null ? undefined : tagStyle(look.color, view.theme)}
			ref={keep(view.repositoryGroupHeads.current, group.id)}
			onContextMenu={event => openMenuAt(view, { kind: "group", id: group.id, at: { left: event.clientX, top: event.clientY } }, event)}
		>
			{look.renaming ? nameField(view, `New name for ${group.name}`, group.name) : groupHeaderButton(view, shown, look)}
			{look.summary && <span id={look.summaryId} hidden>{`Agents: ${look.summary}.`}</span>}
			{look.needsLook && <span id={look.needsLookId} hidden>{GROUP_NEEDS_LOOK_TITLE}</span>}
			{moreButton(view, { className: "icon-button repository-group-more", label: `More for group ${group.name}`, open: look.menuOpen, menu: at => ({ kind: "group", id: group.id, at }) })}
			{look.menuAt && groupMenu(view, group, look.menuAt)}
		</div>
	);
}

/** A group, its repositories, and its subgroups, each drawn the same way. */
function groupSection(view: SidebarView, shown: ShownGroup<Row>): ReactNode {
	const { group, items, children } = shown;
	const look = groupLook(view, shown);
	return (
		<section
			key={group.id}
			className={groupSectionClass(group.id, view.groupDrag, view.groupMark, view.dropMark)}
			aria-label={`Group ${group.name}`}
			data-group={group.id}
		>
			{groupHead(view, shown, look)}
			{look.members && (
				<div className="repository-group-members">
					{items.map(row => section(view, row))}
					{children.map(child => groupSection(view, child))}
					{look.pendingHere && pendingGroup(view, `Name of the new group in ${group.name}`)}
				</div>
			)}
		</section>
	);
}

/**
 * The Filters button beside the filter box (issue 848), and its menu while open. It is marked while a filter is on,
 * so rows a saved filter hides after a restart are never hidden without a sign.
 */
function filtersControl(view: SidebarView) {
	const { menu, store } = view;
	const filters = shownFilters(view.state);
	const label = describeFiltersButton(filters);
	const on = sidebarFiltersOn(filters);
	const open = menu?.kind === "filters";
	return (
		<>
			<button
				ref={view.filtersButton}
				type="button"
				className={on > 0 ? "icon-button sidebar-filters on" : "icon-button sidebar-filters"}
				aria-label={label}
				title={open ? undefined : label}
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={event => {
					view.menuByKey.current = false;
					view.setMenu(open ? null : { kind: "filters", at: underneath(event.currentTarget) });
				}}
			>
				<svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
					<path d="M2 3.5h12L9.5 9v4l-3-1.5V9z" />
				</svg>
				{on > 0 && <span className="sidebar-filters-count" aria-hidden="true">{on}</span>}
			</button>
			{open && (
				<RepositoryMenu
					label={SIDEBAR_FILTERS_MENU}
					items={sidebarFilterItems(filters, view.state.preferences.tags)}
					at={menu.at}
					onClose={backToOpener => closeMenu(view, backToOpener)}
					onChoose={choice => store.setSidebarFilters(chooseSidebarFilter(filters, choice))}
				/>
			)}
		</>
	);
}

/** The button beside Filters that says how rows are grouped and sorted (issue 1635), and its menu while open. */
function arrangeControl(view: SidebarView) {
	const { menu, store } = view;
	const arrangement = rowArrangementOf(view.state.preferences);
	const label = describeArrangeButton(arrangement.sort);
	const open = menu?.kind === "arrange";
	return (
		<>
			<button
				ref={view.arrangeButton}
				type="button"
				className="icon-button sidebar-arrange"
				aria-label={label}
				title={open ? undefined : label}
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={event => {
					view.menuByKey.current = false;
					view.setMenu(open ? null : { kind: "arrange", at: underneath(event.currentTarget) });
				}}
			>
				<svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
					<path d="M5 13V3M2.5 5.5 5 3l2.5 2.5M11 3v10M8.5 10.5 11 13l2.5-2.5" />
				</svg>
			</button>
			{open && (
				<RepositoryMenu
					label={ARRANGE_MENU}
					items={arrangeItems(arrangement)}
					at={menu.at}
					onClose={backToOpener => closeMenu(view, backToOpener)}
					onChoose={choice => void store.setRowArrangement(arrangeChange(arrangement, choice))}
				/>
			)}
		</>
	);
}

/** Show the other list, with nothing left over from this one: no picked rows, open menu, name field, or drag. */
function showList(view: SidebarView, list: SidebarListView) {
	view.setPicks(null);
	view.setMenu(null);
	view.menuByKey.current = false;
	view.setNaming(null);
	view.store.clearGroupNameProblem();
	onHeaderPointerCancel(view);
	onGroupPointerCancel(view);
	view.store.setSidebarView(list);
}

/** What the Worktrees list has beside the filter: its Filters menu, Group and sort, Refresh, and New group. */
function worktreeTools(view: SidebarView) {
	const { store } = view;
	return (
		<>
			{filtersControl(view)}
			{arrangeControl(view)}
			<button
				type="button"
				className="icon-button"
				aria-label="Refresh worktrees"
				title="Refresh worktrees"
				disabled={isRunning(view.state, "reload-all")}
				onClick={() => void store.refresh()}
			>
				<svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
					<path d="M13 8a5 5 0 1 1-1.5-3.6" />
					<path d="M13 2.6v2.9h-2.9" />
				</svg>
			</button>
			<button
				ref={view.newGroupButton}
				type="button"
				className="icon-button new-group"
				aria-label="New group"
				title="New group"
				disabled={view.naming?.kind === "new"}
				onClick={() => startNaming(view, { kind: "new" })}
			>
				<svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
					<path d="M1.5 4.5v8h13v-7H8L6.5 3.5h-5z" />
					<path d="M8 7.5v4M6 9.5h4" />
				</svg>
			</button>
		</>
	);
}

function sidebarTools(view: SidebarView) {
	const label = view.agents ? AGENTS_TEXT.filter : "Filter worktrees";
	return (
		<div className="sidebar-tools">
			<input
				className="filter"
				type="search"
				aria-label={label}
				placeholder={label}
				value={view.filter}
				onChange={event => view.setFilter(event.target.value)}
			/>
			{!view.agents && worktreeTools(view)}
		</div>
	);
}

/** The repositories with their worktrees, under the headers of their groups. */
function worktreeList(view: SidebarView) {
	const { arranged, naming } = view;
	return (
		<>
			<div className="groups">
				{arranged.grouped.map(shown => groupSection(view, shown))}
				{naming?.kind === "new" && naming.parent === undefined && pendingGroup(view, "Name of the new group")}
				{/* Below the groups, so a repository just added shows last (issue 759). */}
				{arranged.loose.map(row => section(view, row))}
			</div>

			{view.nothingMatches && <p className="sidebar-note">{describeNothingMatches(view.query !== "", shownFilters(view.state))}</p>}
		</>
	);
}

function failureNote({ failure, state }: SidebarView) {
	return failure && (
		<div className="sidebar-error" role="alert">
			<p className="sidebar-error-title">{failure.title}</p>
			<p className="sidebar-error-text">{failure.text}</p>
			{state.loaded && <p className="sidebar-error-text">Showing what was read last.</p>}
		</div>
	);
}

function sidebarFoot({ state, store, repositories }: SidebarView) {
	const notice = state.notice && describeListNotice(state.notice, repositories);
	const adding = isRunning(state, "add-repository");
	return state.loaded && (
		<div className="sidebar-foot">
			{notice && (
				<div className={notice.problem ? "sidebar-error" : "sidebar-error info"} role={notice.problem ? "alert" : "status"}>
					<p className="sidebar-error-title">{notice.title}</p>
					<p className="sidebar-error-text">{notice.text}</p>
					<button type="button" className="text-button" onClick={() => store.dismissNotice()}>Dismiss</button>
				</div>
			)}
			<button type="button" className="add-repository" disabled={adding} onClick={() => void store.addRepository()}>
				<svg aria-hidden="true" width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
					<path d="M5.5 1.5v8M1.5 5.5h8" />
				</svg>
				{adding ? "Choosing a folder" : "Add repository"}
			</button>
		</div>
	);
}

function sidebarBottom({ state, store }: SidebarView) {
	const layoutProblem = state.layoutProblem && describeLayoutProblem(state.layoutProblem);
	return (
		<div className="sidebar-bottom">
			{layoutProblem && (
				<div className="sidebar-error layout-problem" role="alert">
					<p className="sidebar-error-title">{layoutProblem.title}</p>
					<p className="sidebar-error-text">{layoutProblem.text}</p>
					<p className="sidebar-error-text">{layoutProblem.consequence}</p>
					<button type="button" className="text-button" onClick={() => store.dismissLayoutProblem()}>Dismiss</button>
				</div>
			)}
			<div className="sidebar-bottom-row">
				<button
					type="button"
					className="icon-button sidebar-settings"
					aria-label={SETTINGS_LABEL}
					title={withKeys(SETTINGS_LABEL, shortcutKeys(state.preferences.shortcuts, "settings", isMac()))}
					aria-haspopup="dialog"
					onClick={() => store.openDialog({ kind: "settings" })}
				>
					<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
						<circle cx="8" cy="8" r="4.3" />
						<circle cx="8" cy="8" r="1.5" />
						<path strokeWidth="2.2" d="M8 1.3v2.4M8 12.3v2.4M1.3 8h2.4M12.3 8h2.4M3.26 3.26l1.7 1.7M11.04 11.04l1.7 1.7M12.74 3.26l-1.7 1.7M4.96 11.04l-1.7 1.7" />
					</svg>
				</button>
				{/* Beside Settings when Settings, Layout puts the plan limits here. */}
				<PlanLimits place="sidebar" />
			</div>
		</div>
	);
}

/** Settings places Orchestration's row beside Issues', on one line; a row on its own keeps the whole width. */
const globalClass = ({ preferences, repositories }: AppState): string =>
	preferences.showOrchestration && preferences.orchestrationPlace === "beside" && repositories.length > 0 ? "sidebar-global beside" : "sidebar-global";

export function Sidebar() {
	const view = sidebarView(useSidebarHooks());
	const { agents, selectedId } = view;
	// Only the typed text hides chats; the Filters menu narrows worktrees alone.
	const filtering = agents ? view.query !== "" : view.filtering;
	// After each draw, before it shows: a row a session was brought to scrolls into sight once it is drawn (see ../sidebar-reveal.ts).
	useLayoutEffect(() => {
		revealWishedRow(selectedId, filtering);
	});
	// Another worktree shown, by a click, the palette, or a shortcut, clears the picks (issue 849).
	const { setPicks } = view;
	useEffect(() => setPicks(null), [selectedId, setPicks]);
	return (
		// Escape clears the picks, unless an open menu took it first. Only in the sidebar: the terminal needs Escape.
		<aside
			id={SIDEBAR_ID}
			className={agents ? "sidebar agents" : "sidebar"}
			aria-label={agents ? AGENTS_TEXT.agents : AGENTS_TEXT.worktrees}
			data-worktree-colors={view.state.preferences.worktreeColors}
			onKeyDown={event => {
				if (event.key !== "Escape" || event.defaultPrevented || view.picks === null) return;
				event.preventDefault();
				setPicks(null);
			}}
		>
			{/* Above the filter, which searches worktrees only. */}
			{(view.state.preferences.showOrchestration || view.state.repositories.length > 0) && (
				<nav className={globalClass(view.state)} aria-label={DASHBOARD_TEXT.allRepositories}>
					{view.state.repositories.length > 0 && <IssuesRow />}
					{view.state.preferences.showOrchestration && <OrchestrationRow />}
				</nav>
			)}
			{view.repositories.length > 0 && <SidebarSwitch shown={view.state.layout.sidebarView} onShow={list => showList(view, list)} />}
			{sidebarTools(view)}

			{!view.state.loaded && !view.failure && <p className="sidebar-note">Reading worktrees</p>}
			{failureNote(view)}

			{agents ? <SidebarAgents filter={view.filter} /> : worktreeList(view)}

			{sidebarFoot(view)}

			{/* Fixed at the bottom, whatever the list above holds. */}
			{sidebarBottom(view)}
		</aside>
	);
}
