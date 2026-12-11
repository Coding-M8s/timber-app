import { CHOPS_LIMITS, SIDEBAR_LIMITS, type WidthLimits, clampWidth } from "../shared/layout";
import type { SidebarSide } from "../shared/preferences";
import type { Repository } from "../shared/model";
import { type LayoutProblem, type SettingsSection, WORKSPACE_TABS, type WorkspaceTab } from "./store/state";

/**
 * Words and keyboard rules of the window's frame: the title bar, the sidebar's
 * edge, and the tabs. Pure, so they can be tested without a window.
 */

export const SETTINGS_LABEL = "Settings";

/** The names of the Settings dialog's sections, as listed down its side. */
export const SETTINGS_SECTION_LABELS: Record<SettingsSection, string> = {
	layout: "Layout",
	tags: "Tags",
	theme: "Theme",
	terminal: "Terminal",
	rendering: "Rendering",
	editor: "Editor",
	agents: "Agents",
	multiplexers: "Multiplexers",
	chops: "Chops",
	shortcuts: "Shortcuts",
	phone: "Phone",
	notifications: "Notifications",
	fetch: "Fetching",
	pull: "Pull",
	about: "About",
	executable: "Executable",
	machine: "Machine",
	repository: "Repository",
};

/** Sections about Timber, listed under a heading of their own: which Timber runs, then Timber's own settings. */
export const TIMBER_SETTINGS_SECTIONS: readonly SettingsSection[] = ["executable", "machine", "repository"];

/**
 * How the list down the side of Settings groups its sections, top to bottom.
 * About is not in a group: it sits on its own at the foot of the list.
 */
export const SETTINGS_NAV_GROUPS: readonly { label: string; sections: readonly SettingsSection[] }[] = [
	{ label: "Appearance", sections: ["layout", "tags", "theme", "terminal", "rendering"] },
	{ label: "Workflow", sections: ["editor", "agents", "multiplexers", "chops", "shortcuts", "phone"] },
	{ label: "Activity", sections: ["notifications", "fetch", "pull"] },
	{ label: "Timber", sections: TIMBER_SETTINGS_SECTIONS },
];

/** The section at the foot of the Settings list, apart from the groups. */
export const SETTINGS_NAV_FOOT: SettingsSection = "about";

export const SIDEBAR_SIDE_LABELS: Record<SidebarSide, string> = {
	left: "Left",
	right: "Right",
};

/** The label of Settings, Layout's choice of where the title bar's agent status shows (issue 783), also what the Settings search finds. */
export const AGENT_STATUS_LABEL = "Agent status";

export const TAB_LABELS: Record<WorkspaceTab, string> = {
	workspace: "Workspace",
	"pull-request": "Pull request",
	review: "Review",
	diff: "Diff",
	file: "File",
};

/**
 * The tabs a worktree shows: the diff only while a diff is open there, File
 * only while a file is, and Review only when its branch has a review.
 */
export function visibleTabs(fileOpen: boolean, diffOpen = false, reviewed = false): WorkspaceTab[] {
	return WORKSPACE_TABS.filter(tab => (tab !== "file" || fileOpen) && (tab !== "diff" || diffOpen) && (tab !== "review" || reviewed));
}

/** The tab that shows: the one chosen when this worktree has it, else Workspace, as when another worktree has no review. */
export function shownTab(chosen: WorkspaceTab, tabs: readonly WorkspaceTab[]): WorkspaceTab {
	return tabs.includes(chosen) ? chosen : "workspace";
}

/**
 * The tab a key moves to from `current`: the arrows step and wrap around, Home
 * and End jump to the first and the last. Null for any other key.
 */
export function tabAfterKey(current: WorkspaceTab, key: string, tabs: readonly WorkspaceTab[] = visibleTabs(false)): WorkspaceTab | null {
	const count = tabs.length;
	const index = Math.max(0, tabs.indexOf(current));
	switch (key) {
		case "ArrowRight":
			return tabs[(index + 1) % count]!;
		case "ArrowLeft":
			return tabs[(index + count - 1) % count]!;
		case "Home":
			return tabs[0]!;
		case "End":
			return tabs[count - 1]!;
		default:
			return null;
	}
}

/** How far one press of an arrow key moves the sidebar's edge, in pixels. */
export const SIDEBAR_KEY_STEP = 16;

/**
 * The sidebar width after a key on its resize handle: the arrows move the edge
 * one step the way they point, so toward the workspace widens the sidebar
 * whichever side it is on. Home and End go to the narrowest and the widest.
 * Null for any other key.
 */
export function sidebarWidthAfterKey(width: number, key: string, side: SidebarSide = "left", limits: WidthLimits = SIDEBAR_LIMITS): number | null {
	const widen = side === "left" ? "ArrowRight" : "ArrowLeft";
	const narrow = side === "left" ? "ArrowLeft" : "ArrowRight";
	switch (key) {
		case narrow:
			return clampWidth(width - SIDEBAR_KEY_STEP, limits);
		case widen:
			return clampWidth(width + SIDEBAR_KEY_STEP, limits);
		case "Home":
			return limits.min;
		case "End":
			return limits.max;
		default:
			return null;
	}
}

/**
 * The sidebar width while its edge is dragged `deltaX` pixels to the right
 * from where the drag started. The edge follows the pointer, so on the right
 * a drag to the left widens the sidebar.
 */
export function sidebarWidthAfterDrag(startWidth: number, deltaX: number, side: SidebarSide = "left", limits: WidthLimits = SIDEBAR_LIMITS): number {
	return clampWidth(side === "left" ? startWidth + deltaX : startWidth - deltaX, limits);
}

/** How far Shift and an arrow key move the side panel's edge, in pixels. */
export const SIDE_PANEL_BIG_STEP = 64;

/**
 * The side panel's width after a key on its edge, which is on its inner
 * side: the arrows move the edge the way they point, so the arrow pointing
 * away from the panel's side of the window widens it, within the panel's own
 * limits, and with Shift in bigger steps. Home and End go to the limits.
 */
export function chopsWidthAfterKey(width: number, key: string, side: SidebarSide = "right", big = false): number | null {
	if (!big || (key !== "ArrowLeft" && key !== "ArrowRight")) return sidebarWidthAfterKey(width, key, side, CHOPS_LIMITS);
	const widen = side === "left" ? "ArrowRight" : "ArrowLeft";
	return clampWidth(key === widen ? width + SIDE_PANEL_BIG_STEP : width - SIDE_PANEL_BIG_STEP, CHOPS_LIMITS);
}

/** The side panel's width while its edge is dragged `deltaX` pixels to the right: on the right, a drag to the left widens it. */
export function chopsWidthAfterDrag(startWidth: number, deltaX: number, side: SidebarSide = "right"): number {
	return sidebarWidthAfterDrag(startWidth, deltaX, side, CHOPS_LIMITS);
}

/** The tooltip of a repository header: the whole name, which the header may cut short, and where it is. */
export function describeRepository(repository: Pick<Repository, "name" | "path">): string {
	return `${repository.name} (${repository.path})`;
}

/** What to tell the person when the layout could not be read or saved. */
export function describeLayoutProblem(problem: LayoutProblem): { title: string; text: string; consequence: string } {
	return problem.action === "save"
		? {
			title: "Could not save the layout",
			text: problem.message,
			consequence: "The window stays as you arranged it, but the next start may not remember it.",
		}
		: {
			title: "Could not read the saved layout",
			text: problem.message,
			consequence: "The window starts with the usual layout.",
		};
}
