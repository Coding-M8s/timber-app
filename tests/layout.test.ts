import { describe, expect, test } from "bun:test";
import {
	DEFAULT_CHOPS_WIDTH,
	DEFAULT_SIDEBAR_WIDTH,
	MAX_CHOPS_WIDTH,
	MIN_CHOPS_WIDTH,
	MAX_SIDEBAR_WIDTH,
	MIN_SIDEBAR_WIDTH,
	chooseComparison,
	chooseIssueMilestone,
	chosenComparison,
	clampChopsWidth,
	clampSidebarWidth,
	choosePinned,
	chooseSidebarFilters,
	chooseSidebarView,
	defaultLayout,
	keepListedPins,
	dismissSetup,
	forgetGroup,
	forgetRepository,
	readLayout, rememberRecentFile,
	revealRow,
	sameLayout,
	toggleCollapsed,
	toggleAgentList,
	toggleGroupCollapsed,
} from "../src/shared/layout";
import { parseSettings, serializeSettings } from "../src/shared/settings";

const one = { path: "/work/timber", commonDir: "/work/timber/.git" };
const two = { path: "/work/api-server", commonDir: "/work/api-server/.git" };

describe("clampSidebarWidth", () => {
	test("keeps a width within the limits, as whole pixels", () => {
		expect(clampSidebarWidth(300)).toBe(300);
		expect(clampSidebarWidth(300.6)).toBe(301);
		expect(clampSidebarWidth(10)).toBe(MIN_SIDEBAR_WIDTH);
		expect(clampSidebarWidth(-50)).toBe(MIN_SIDEBAR_WIDTH);
		expect(clampSidebarWidth(5000)).toBe(MAX_SIDEBAR_WIDTH);
	});

	test("answers the default for anything that is not a number", () => {
		expect(clampSidebarWidth(Number.NaN)).toBe(DEFAULT_SIDEBAR_WIDTH);
		expect(clampSidebarWidth(Number.POSITIVE_INFINITY)).toBe(DEFAULT_SIDEBAR_WIDTH);
	});
});

describe("the chops panel in the layout", () => {
	test("is hidden by default, at the default width", () => {
		expect(defaultLayout().chopsOpen).toBe(false);
		expect(defaultLayout().chopsWidth).toBe(DEFAULT_CHOPS_WIDTH);
	});

	test("its width is kept within its own limits, as whole pixels", () => {
		expect(clampChopsWidth(333.4)).toBe(333);
		expect(clampChopsWidth(10)).toBe(MIN_CHOPS_WIDTH);
		expect(clampChopsWidth(9000)).toBe(MAX_CHOPS_WIDTH);
		expect(clampChopsWidth(Number.NaN)).toBe(DEFAULT_CHOPS_WIDTH);
	});

	test("is read from outside part by part, a part that cannot be read taking its default", () => {
		expect(readLayout({ chopsOpen: true, chopsWidth: 400, sidePanel: "files" as const })).toMatchObject({ chopsOpen: true, chopsWidth: 400, sidePanel: "files" as const });
		expect(readLayout({ chopsOpen: "yes", chopsWidth: "wide" })).toMatchObject({ chopsOpen: false, chopsWidth: DEFAULT_CHOPS_WIDTH, sidePanel: "chops" as const });
		expect(readLayout({ chopsWidth: 50 }).chopsWidth).toBe(MIN_CHOPS_WIDTH);
	});

	test("a change to either part is a change to the layout", () => {
		expect(sameLayout(defaultLayout(), { ...defaultLayout(), chopsOpen: true })).toBe(false);
		expect(sameLayout(defaultLayout(), { ...defaultLayout(), chopsWidth: 400 })).toBe(false);
	});

	test("is written to the file only once it differs from the default, so an older file stays as it was", () => {
		const settings = { repositories: [one], layout: defaultLayout() };
		const written = JSON.parse(serializeSettings(settings)).layout;
		expect("chopsOpen" in written).toBe(false);
		expect("chopsWidth" in written).toBe(false);
		expect(parseSettings(serializeSettings(settings))).toEqual(settings);
		const shown = { repositories: [one], layout: { ...defaultLayout(), chopsOpen: true, chopsWidth: 420, sidePanel: "files" as const } };
		expect(JSON.parse(serializeSettings(shown)).layout).toMatchObject({ chopsOpen: true, chopsWidth: 420 });
		expect(parseSettings(serializeSettings(shown))).toEqual(shown);
	});
});

describe("what the side panel shows in the layout", () => {
	test("is the chops by default, and the files once chosen", () => {
		expect(defaultLayout().sidePanel).toBe("chops");
		expect(readLayout({ sidePanel: "files" }).sidePanel).toBe("files");
		expect(readLayout({ sidePanel: "editor" }).sidePanel).toBe("chops");
		expect(readLayout({ sidePanel: 3 }).sidePanel).toBe("chops");
	});

	test("is a change to the layout, written only once it differs from the default", () => {
		expect(sameLayout(defaultLayout(), { ...defaultLayout(), sidePanel: "files" })).toBe(false);
		expect("sidePanel" in JSON.parse(serializeSettings({ repositories: [one], layout: defaultLayout() })).layout).toBe(false);
		const files = { repositories: [one], layout: { ...defaultLayout(), sidePanel: "files" as const } };
		expect(JSON.parse(serializeSettings(files)).layout.sidePanel).toBe("files");
		expect(parseSettings(serializeSettings(files))).toEqual(files);
	});

	test("can be the changes, saved and read back", () => {
		expect(readLayout({ chopsOpen: true, sidePanel: "changes" })).toMatchObject({ chopsOpen: true, sidePanel: "changes" });
		const changes = { repositories: [one], layout: { ...defaultLayout(), chopsOpen: true, sidePanel: "changes" as const } };
		expect(JSON.parse(serializeSettings(changes)).layout.sidePanel).toBe("changes");
		expect(parseSettings(serializeSettings(changes))).toEqual(changes);
	});

	test("a layout saved before the Changes view reads as it was", () => {
		// Saved by the app before the Changes view: two views, and every part kept.
		const before = { sidebarWidth: 300, collapsed: ["/a"], setupDismissed: [], expectedContainers: [], baseChanges: ["wt-1"], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: true, chopsWidth: 400, sidePanel: "files" };
		expect(readLayout(before)).toEqual({ ...defaultLayout(), ...before, sidePanel: "files" });
	});
});

describe("the diff tab's layout in the layout", () => {
	test("is Unified by default, and Split once chosen", () => {
		expect(defaultLayout().diffLayout).toBe("unified");
		expect(readLayout({ diffLayout: "split", reviewLogins: {} }).diffLayout).toBe("split");
		expect(readLayout({ diffLayout: "columns" }).diffLayout).toBe("unified");
		expect(readLayout({ diffLayout: 2 }).diffLayout).toBe("unified");
	});

	test("is saved and read back, so it is kept after a restart, and a layout saved before it reads as Unified", () => {
		expect(sameLayout(defaultLayout(), { ...defaultLayout(), diffLayout: "split", reviewLogins: {} })).toBe(false);
		const split = { repositories: [one], layout: { ...defaultLayout(), diffLayout: "split" as const, reviewLogins: {} } };
		expect(JSON.parse(serializeSettings(split)).layout.diffLayout).toBe("split");
		expect(parseSettings(serializeSettings(split))).toEqual(split);
		const { diffLayout: _left, ...before } = defaultLayout();
		expect(readLayout(before)).toEqual(defaultLayout());
	});
});

describe("which list the sidebar shows, in the layout", () => {
	test("is Worktrees by default, and Agents once chosen, saved and read back, so it is kept after a restart", () => {
		expect(defaultLayout().sidebarView).toBe("worktrees");
		const agents = chooseSidebarView(defaultLayout(), "agents");
		expect(sameLayout(defaultLayout(), agents)).toBe(false);
		expect(chooseSidebarView(agents, "agents")).toBe(agents);
		const settings = { repositories: [one], layout: agents };
		expect(JSON.parse(serializeSettings(settings)).layout.sidebarView).toBe("agents");
		expect(parseSettings(serializeSettings(settings))).toEqual(settings);
		expect("sidebarView" in JSON.parse(serializeSettings({ repositories: [one], layout: defaultLayout() })).layout).toBe(false);
	});

	test("reads anything else as Worktrees", () => {
		expect(readLayout({ sidebarView: "chats" }).sidebarView).toBe("worktrees");
		expect(readLayout({ sidebarView: 1 }).sidebarView).toBe("worktrees");
	});
});

describe("readLayout", () => {
	test("reads a width and the collapsed repositories", () => {
		expect(readLayout({ sidebarWidth: 320, collapsed: ["/work/timber"], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} })).toEqual({ sidebarWidth: 320, collapsed: ["/work/timber"], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
	});

	test("gives the defaults for anything that is not a layout", () => {
		for (const value of [undefined, null, 7, "wide", [], [320]]) expect(readLayout(value)).toEqual(defaultLayout());
	});

	test("keeps the readable part when the other part is damaged", () => {
		expect(readLayout({ sidebarWidth: "wide", collapsed: ["/work/timber"], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} })).toEqual({ sidebarWidth: DEFAULT_SIDEBAR_WIDTH, collapsed: ["/work/timber"], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
		expect(readLayout({ sidebarWidth: 320, collapsed: "all" })).toEqual({ sidebarWidth: 320, collapsed: [], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
		expect(readLayout({ collapsed: ["/work/timber"] })).toEqual({ sidebarWidth: DEFAULT_SIDEBAR_WIDTH, collapsed: ["/work/timber"], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
	});

	test("brings a width back within the limits, and drops entries that are not paths or are repeated", () => {
		expect(readLayout({ sidebarWidth: 9000, collapsed: ["/a", 7, "", null, "/a", "/b"], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} })).toEqual({ sidebarWidth: MAX_SIDEBAR_WIDTH, collapsed: ["/a", "/b"], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
	});
});

describe("toggleCollapsed, forgetRepository, and sameLayout", () => {
	test("collapse a group, open it again, and leave the given layout as it was", () => {
		const start = defaultLayout();
		const collapsed = toggleCollapsed(start, "/work/timber");
		expect(collapsed.collapsed).toEqual(["/work/timber"]);
		expect(start.collapsed).toEqual([]);
		expect(toggleCollapsed(collapsed, "/work/timber")).toEqual(start);
	});

	test("forget a repository that leaves the list", () => {
		const layout = { sidebarWidth: 300, collapsed: ["/a", "/b"], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} };
		expect(forgetRepository(layout, "/a")).toEqual({ sidebarWidth: 300, collapsed: ["/b"], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
		expect(forgetRepository(layout, "/other")).toBe(layout);
	});

	test("compare width and collapsed groups", () => {
		const layout = { sidebarWidth: 300, collapsed: ["/a"], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} };
		expect(sameLayout(layout, { sidebarWidth: 300, collapsed: ["/a"], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} })).toBe(true);
		expect(sameLayout(layout, { sidebarWidth: 301, collapsed: ["/a"], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} })).toBe(false);
		expect(sameLayout(layout, { sidebarWidth: 300, collapsed: [], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} })).toBe(false);
		expect(sameLayout(layout, { sidebarWidth: 300, collapsed: ["/b"], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} })).toBe(false);
	});
});

describe("dismissed setup prompts", () => {
	test("an older layout without them reads as none dismissed", () => {
		expect(readLayout({ sidebarWidth: 300, collapsed: ["/a"] }).setupDismissed).toEqual([]);
	});

	test("are read as distinct paths, dropping anything else", () => {
		expect(readLayout({ setupDismissed: ["/a", 7, "", null, "/a", "/b"], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const }).setupDismissed).toEqual(["/a", "/b"]);
		expect(readLayout({ setupDismissed: "all" }).setupDismissed).toEqual([]);
	});

	test("dismissing adds the repository once and leaves the given layout as it was", () => {
		const start = defaultLayout();
		const dismissed = dismissSetup(start, "/work/docs-site");
		expect(dismissed).toEqual({ ...start, setupDismissed: ["/work/docs-site"], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const });
		expect(start.setupDismissed).toEqual([]);
		expect(dismissSetup(dismissed, "/work/docs-site")).toBe(dismissed);
	});

	test("a repository that leaves the list is forgotten here too", () => {
		const layout = { sidebarWidth: 300, collapsed: ["/b"], setupDismissed: ["/a", "/b"], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} };
		expect(forgetRepository(layout, "/a")).toEqual({ sidebarWidth: 300, collapsed: ["/b"], setupDismissed: ["/b"], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
		expect(forgetRepository(layout, "/b")).toEqual({ sidebarWidth: 300, collapsed: [], setupDismissed: ["/a"], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
	});

	test("a file opened goes first in its worktree; the one opened last again changes nothing", () => {
		const one = rememberRecentFile(defaultLayout(), "/w", "a.ts");
		const two = rememberRecentFile(rememberRecentFile(one, "/w", "b.ts"), "/v", "c.ts");
		expect(two.recentFiles).toEqual([["/w", ["b.ts", "a.ts"]], ["/v", ["c.ts"]]]);
		expect(rememberRecentFile(two, "/v", "c.ts")).toBe(two);
		// The same file in a worktree not used last makes that worktree the one used last.
		expect(rememberRecentFile(two, "/w", "b.ts").recentFiles).toEqual([["/v", ["c.ts"]], ["/w", ["b.ts", "a.ts"]]]);
		expect(sameLayout(one, two)).toBe(false);
		expect(sameLayout(two, rememberRecentFile(two, "/w", "b.ts"))).toBe(false);
		expect(sameLayout(two, { ...two, recentFiles: [...two.recentFiles] })).toBe(true);
	});

	test("count when comparing layouts", () => {
		const layout = { sidebarWidth: 300, collapsed: [], setupDismissed: ["/a"], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} };
		expect(sameLayout(layout, { sidebarWidth: 300, collapsed: [], setupDismissed: ["/a"], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} })).toBe(true);
		expect(sameLayout(layout, { sidebarWidth: 300, collapsed: [], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} })).toBe(false);
		expect(sameLayout(layout, { sidebarWidth: 300, collapsed: [], setupDismissed: ["/b"], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} })).toBe(false);
	});

	test("are written to the settings file and read back", () => {
		const settings = { repositories: [one], layout: { sidebarWidth: 300, collapsed: [], setupDismissed: [one.path], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} } };
		expect(parseSettings(serializeSettings(settings))).toEqual(settings);
	});
});

describe("the layout part of the settings file", () => {
	test("round-trips beside the repositories", () => {
		const settings = { repositories: [one, two], layout: { sidebarWidth: 340, collapsed: [two.path], setupDismissed: [], expectedContainers: ["redisinsight"], baseChanges: [], issueLists: {}, issueMilestones: { "/work/x": { tracker: "github" as const, id: "16", name: "16 Notifications" } }, savedIssueFilters: { "/work/x": [{ id: "10174", name: "Needs My attention" }] }, issueFilters: { "/work/x": [{ id: "101", name: "To Do" }, { id: "104", name: "Needs my attention" }] }, issueViews: { "/work/x": "list" as const }, quickFilters: { "/work/x": { text: "", label: null, blocked: false, people: [null] } }, collapsedGroups: ["g-work"], openAgentLists: ["/work/one-worktrees/feature"], pinnedWorktrees: { [one.path]: ["/work/one-worktrees/feature"] }, sidebarFilters: { hideSnoozed: true, hidePrimary: false, onlyFromTimber: true, onlyDetached: false, tags: [] }, sidebarView: "agents" as const, chopsOpen: true, chopsWidth: 400, sidePanel: "files" as const, diffLayout: "split" as const, foldedSections: { graph: true, stashes: false }, reviewLogins: { "/work/x": "octo-sam" }, chopGroups: { "/work/x": { test: true, deploy: false } }, collapsedPlans: { "/work/x": "plan-1" }, recentFiles: [["/work/x", ["src/app.ts"]] as [string, string[]]] } };
		const text = serializeSettings(settings);
		expect(JSON.parse(text)).toEqual({ version: 1, ...settings });
		expect(parseSettings(text)).toEqual(settings);
	});

	test("an older file without it stays valid, and stays without it when written again", () => {
		const older = JSON.stringify({ version: 1, repositories: [one] });
		const settings = parseSettings(older);
		expect(settings).toEqual({ repositories: [one] });
		expect(settings && "layout" in settings).toBe(false);
		expect(JSON.parse(serializeSettings(settings!))).toEqual({ version: 1, repositories: [one] });
	});

	test("a damaged layout part falls back to the defaults and never costs the repository list", () => {
		for (const layout of [null, "wide", 7, [], { sidebarWidth: "wide", collapsed: 3 }]) {
			expect(parseSettings(JSON.stringify({ version: 1, repositories: [one, two], layout }))).toEqual({ repositories: [one, two], layout: defaultLayout() });
		}
		expect(parseSettings(JSON.stringify({ version: 1, repositories: [one], layout: { sidebarWidth: 1, collapsed: [one.path, 5], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} } })))
			.toEqual({ repositories: [one], layout: { sidebarWidth: MIN_SIDEBAR_WIDTH, collapsed: [one.path], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, foldedSections: {}, reviewLogins: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} } });
	});

	test("a damaged repository list is still a damaged file, whatever the layout says", () => {
		expect(parseSettings(JSON.stringify({ version: 1, repositories: "all", layout: defaultLayout() }))).toBeNull();
	});
});

describe("the comparison of each worktree's Changes tab", () => {
	test("is Uncommitted unless Base was chosen there, and choosing it again changes nothing", () => {
		const start = defaultLayout();
		expect(chosenComparison(start, "w1")).toBe("uncommitted");
		const base = chooseComparison(start, "w1", "base");
		expect(base.baseChanges).toEqual(["w1"]);
		expect(chosenComparison(base, "w1")).toBe("base");
		expect(chosenComparison(base, "w2")).toBe("uncommitted");
		expect(chooseComparison(base, "w1", "base")).toBe(base);
		expect(chooseComparison(base, "w1", "uncommitted").baseChanges).toEqual([]);
		expect(start.baseChanges).toEqual([]);
	});

	test("is read from the settings file, keeping only distinct names, and counts when comparing layouts", () => {
		expect(readLayout({ baseChanges: ["w1", 7, "", "w1", "w2"] }).baseChanges).toEqual(["w1", "w2"]);
		expect(readLayout({ baseChanges: "all" }).baseChanges).toEqual([]);
		expect(sameLayout(defaultLayout(), { ...defaultLayout(), baseChanges: ["w1"] })).toBe(false);
		const settings = { repositories: [one], layout: { ...defaultLayout(), baseChanges: ["w1"] } };
		expect(parseSettings(serializeSettings(settings))).toEqual(settings);
	});

	test("starts on Uncommitted for a layout an older app saved, and keeps the rest of it", () => {
		const older = {
			sidebarWidth: 344,
			collapsed: [one.path],
			setupDismissed: [two.path],
			uncommittedChanges: ["w1"],
			diffLayout: "split",
			pinnedWorktrees: { [one.path]: ["/work/timber-pinned"] },
		};
		const settings = parseSettings(JSON.stringify({ version: 1, repositories: [one], layout: older }))!;
		const { uncommittedChanges: _, ...kept } = older;
		expect(settings.layout).toEqual({ ...defaultLayout(), ...kept, diffLayout: "split" });
		expect(chosenComparison(settings.layout!, "w1")).toBe("uncommitted");
		expect(chosenComparison(settings.layout!, "w2")).toBe("uncommitted");
		const written = JSON.parse(serializeSettings(settings)).layout;
		expect(written.baseChanges).toEqual([]);
		expect(written).not.toHaveProperty("uncommittedChanges");
	});
});

describe("folded repository groups", () => {
	test("start as none, and an older layout without them reads as none", () => {
		expect(defaultLayout().collapsedGroups).toEqual([]);
		expect(readLayout({ sidebarWidth: 300, collapsed: ["/a"] }).collapsedGroups).toEqual([]);
	});

	test("are read as distinct non-empty ids, dropping anything else", () => {
		expect(readLayout({ collapsedGroups: ["g1", 7, "", null, "g1", "g2"], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const }).collapsedGroups).toEqual(["g1", "g2"]);
		expect(readLayout({ collapsedGroups: "all" }).collapsedGroups).toEqual([]);
	});

	test("toggle both ways and leave the given layout as it was", () => {
		const start = defaultLayout();
		const folded = toggleGroupCollapsed(start, "g1");
		expect(folded.collapsedGroups).toEqual(["g1"]);
		expect(start.collapsedGroups).toEqual([]);
		expect(toggleGroupCollapsed(folded, "g1")).toEqual(start);
	});

	test("a deleted group is forgotten", () => {
		const layout = { ...defaultLayout(), collapsedGroups: ["g1", "g2"], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const };
		expect(forgetGroup(layout, "g1")).toEqual({ ...defaultLayout(), collapsedGroups: ["g2"], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const });
		expect(forgetGroup(layout, "other")).toBe(layout);
	});

	test("count when comparing layouts", () => {
		const layout = { ...defaultLayout(), collapsedGroups: ["g1"], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const };
		expect(sameLayout(layout, { ...defaultLayout(), collapsedGroups: ["g1"], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const })).toBe(true);
		expect(sameLayout(layout, defaultLayout())).toBe(false);
		expect(sameLayout(layout, { ...defaultLayout(), collapsedGroups: ["g2"], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const })).toBe(false);
	});
});

describe("the open lists of agent worktrees in the layout", () => {
	const feature = "/work/timber-worktrees/feature";
	test("every list is collapsed by default, and in a layout saved before them", () => {
		expect(defaultLayout().openAgentLists).toEqual([]);
		expect(readLayout({ sidebarWidth: 300 }).openAgentLists).toEqual([]);
	});

	test("a list opens and collapses again, per worktree, leaving the given layout as it was", () => {
		const before = defaultLayout();
		const opened = toggleAgentList(before, feature);
		expect(opened.openAgentLists).toEqual([feature]);
		expect(before.openAgentLists).toEqual([]);
		expect(sameLayout(before, opened)).toBe(false);
		expect(toggleAgentList(toggleAgentList(opened, "/work/timber"), feature).openAgentLists).toEqual(["/work/timber"]);
		expect(sameLayout(toggleAgentList(opened, feature), before)).toBe(true);
	});

	test("are read as distinct paths, dropping anything else", () => {
		expect(readLayout({ openAgentLists: [feature, feature, "", 3, null, "/work/timber"] }).openAgentLists).toEqual([feature, "/work/timber"]);
		expect(readLayout({ openAgentLists: "not a list" }).openAgentLists).toEqual([]);
	});
});

describe("revealRow", () => {
	const place = { repository: "/work/docs-site", groups: ["inner", "outer"], agentList: "/work/docs-site-worktrees/feat-search-page" };

	test("expands the repository, unfolds every group around it, and opens its agent list, leaving the rest", () => {
		const layout = { ...defaultLayout(), collapsed: ["/work/docs-site", "/work/timber"], collapsedGroups: ["outer", "other", "inner"], openAgentLists: ["/work/elsewhere"] };
		const shown = revealRow(layout, place);
		expect(shown.collapsed).toEqual(["/work/timber"]);
		expect(shown.collapsedGroups).toEqual(["other"]);
		expect(shown.openAgentLists).toEqual(["/work/elsewhere", place.agentList]);
		expect(layout.collapsed).toEqual(["/work/docs-site", "/work/timber"]);
	});

	test("answers the same layout when nothing hid the row", () => {
		const layout = { ...defaultLayout(), collapsed: ["/work/timber"], collapsedGroups: ["other"], openAgentLists: [place.agentList] };
		expect(revealRow(layout, place)).toBe(layout);
		expect(revealRow(layout, { repository: "/work/docs-site", groups: [], agentList: null })).toBe(layout);
	});

	test("changes only what hid the row", () => {
		const layout = { ...defaultLayout(), collapsed: ["/work/docs-site"] };
		const shown = revealRow(layout, { repository: "/work/docs-site", groups: [], agentList: null });
		expect(shown).toEqual({ ...layout, collapsed: [] });
		expect(shown.collapsedGroups).toBe(layout.collapsedGroups);
		expect(shown.openAgentLists).toBe(layout.openAgentLists);
	});
});

describe("the milestone picked on each issues board (issue 636)", () => {
	const notifications = { tracker: "github" as const, id: "16", name: "16 Notifications" };

	test("is remembered per repository, the same layout when unchanged, and forgotten for All milestones", () => {
		const picked = chooseIssueMilestone(defaultLayout(), "/work/x", notifications);
		expect(picked.issueMilestones).toEqual({ "/work/x": notifications });
		expect(chooseIssueMilestone(picked, "/work/x", { ...notifications })).toBe(picked);
		expect(chooseIssueMilestone(picked, "/work/x", { tracker: "github", id: "none", name: "No milestone" }).issueMilestones["/work/x"]?.id).toBe("none");
		expect(chooseIssueMilestone(picked, "/work/x", null).issueMilestones).toEqual({});
		expect(sameLayout(picked, defaultLayout())).toBe(false);
		expect(forgetRepository(picked, "/work/x").issueMilestones).toEqual({});
	});

	test("reads only a known tracker with an ID in its shape and a name", () => {
		const read = readLayout({
			issueMilestones: {
				"/work/a": notifications,
				"/work/b": { tracker: "jira", id: "10042", name: "  1.2  " },
				"/work/c": { tracker: "linear", id: "16", name: "Wrong shape" },
				"/work/d": { tracker: "gitlab", id: "1", name: "x" },
				"/work/e": { tracker: "github", id: "3", name: " " },
				"": notifications,
			},
		});
		expect(read.issueMilestones).toEqual({ "/work/a": notifications, "/work/b": { tracker: "jira", id: "10042", name: "1.2" } });
		expect(readLayout({ issueMilestones: [notifications] }).issueMilestones).toEqual({});
	});
});

describe("pinned worktrees and the sidebar's filters in the layout (issue 848)", () => {
	test("pins are kept by repository, and the last unpin forgets the repository's entry", () => {
		const pinned = choosePinned(choosePinned(defaultLayout(), "/a", "/a-worktrees/x", true), "/a", "/a-worktrees/y", true);
		expect(pinned.pinnedWorktrees).toEqual({ "/a": ["/a-worktrees/x", "/a-worktrees/y"] });
		expect(choosePinned(pinned, "/a", "/a-worktrees/x", true)).toBe(pinned);
		expect(choosePinned(choosePinned(pinned, "/a", "/a-worktrees/x", false), "/a", "/a-worktrees/y", false).pinnedWorktrees).toEqual({});
	});

	test("only the pins of listed worktrees are kept, and forgetting a repository drops its pins", () => {
		const pinned = { ...defaultLayout(), pinnedWorktrees: { "/a": ["/a-worktrees/x", "/a-worktrees/y"], "/b": ["/b-worktrees/z"] } };
		expect(keepListedPins(pinned, "/a", ["/a", "/a-worktrees/y"]).pinnedWorktrees).toEqual({ "/a": ["/a-worktrees/y"], "/b": ["/b-worktrees/z"] });
		expect(keepListedPins(pinned, "/a", ["/a-worktrees/x", "/a-worktrees/y"])).toBe(pinned);
		expect(forgetRepository(pinned, "/b").pinnedWorktrees).toEqual({ "/a": ["/a-worktrees/x", "/a-worktrees/y"] });
	});

	test("unreadable pins and filters fall back to none, and the rest is kept", () => {
		const read = readLayout({ pinnedWorktrees: { "/a": ["/a-worktrees/x", 7, "", "/a-worktrees/x"], "": ["/x"], "/b": "all", "/c": [] }, sidebarFilters: { hideSnoozed: true, onlyDetached: "on" }, sidebarView: "worktrees" as const });
		expect(read.pinnedWorktrees).toEqual({ "/a": ["/a-worktrees/x"] });
		expect(read.sidebarFilters).toEqual({ hideSnoozed: true, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] });
		expect(readLayout({ pinnedWorktrees: ["/x"], sidebarFilters: "all" })).toEqual(defaultLayout());
	});

	test("the filters change only when they differ, and sameLayout tells pins and filters apart", () => {
		const layout = defaultLayout();
		expect(chooseSidebarFilters(layout, { ...layout.sidebarFilters })).toBe(layout);
		const filtered = chooseSidebarFilters(layout, { ...layout.sidebarFilters, hidePrimary: true });
		expect(sameLayout(layout, filtered)).toBe(false);
		expect(sameLayout(layout, choosePinned(layout, "/a", "/a-worktrees/x", true))).toBe(false);
	});
});
