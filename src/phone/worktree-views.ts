import { SIDE_PANEL_RAIL_ORDER, type SidePanelView } from "../shared/layout";
import { SIDE_PANEL_VIEW_LABELS } from "../mainview/side-panel-format";
import type { ActionRow } from "./action-plan";

/**
 * The views of the desktop's side panel that the phone has (issue 916). A
 * view added here gets its row in the Views sheet, and the type asks for its
 * panel in `tabPanels` (./screens/WorktreeScreen.tsx): nothing else of the
 * navigation changes.
 */
const ON_PHONE = ["files", "changes", "chops", "bots", "workflows", "containers"] as const satisfies readonly SidePanelView[];

export type PhoneView = typeof ON_PHONE[number];

/** What the Worktree screen shows under its tabs: one of its tabs, or a view opened with More. Review has a tab only when the branch has a review (issue 1520). */
export type WorktreeTab = "sessions" | "pull-request" | "review" | PhoneView;

/**
 * A tab the Worktree screen can be opened on by name: from a row's pull request, on the way back from New worktree
 * (issue 918), and Sessions from the "needs you" banner and a row's counts of sessions (issue 911). Without one it
 * opens where the person left off in it.
 */
export type OpeningTab = Extract<WorktreeTab, "sessions" | "pull-request" | "review" | "workflows">;

/** The views with a tab of their own, always one tap away. Every other view is reached with More. */
const WITH_TAB: readonly PhoneView[] = ["changes", "files"];

const isOnPhone = (view: SidePanelView): view is PhoneView => (ON_PHONE as readonly SidePanelView[]).includes(view);

/** The Views sheet's rows, in the order of the desktop's side panel and in its words. */
export const viewRows = (): ActionRow<PhoneView>[] => SIDE_PANEL_RAIL_ORDER.filter(isOnPhone).map(view => ({ id: view, label: SIDE_PANEL_VIEW_LABELS[view], blocker: null }));

/** The button at the end of the tabs: "More", or the name of the view it opened while that shows. */
export function moreButton(tab: WorktreeTab): { label: string; shown: boolean } {
	if (tab === "sessions" || tab === "pull-request" || tab === "review" || WITH_TAB.includes(tab)) return { label: "More", shown: false };
	return { label: SIDE_PANEL_VIEW_LABELS[tab], shown: true };
}
