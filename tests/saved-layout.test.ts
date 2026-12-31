import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createSavedLayout } from "../src/bun/layout";
import { createSavedPreferences } from "../src/bun/preferences";
import { createRepositoryList } from "../src/bun/repository-list";
import type { RepositoryReader } from "../src/bun/repository-reader";
import { createSettingsHolder, readSettings, writeSettings } from "../src/bun/settings";
import { DEFAULT_SIDEBAR_WIDTH, MAX_CHOPS_WIDTH, MAX_SIDEBAR_WIDTH, defaultLayout, readLayout, sameLayout, sectionFolded } from "../src/shared/layout";
import { git, makeRepository } from "./support/timber";

let root: string;
let primary: string;
let other: string;
let settingsFile: string;
let cases = 0;

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-layout-")));
	primary = join(root, "sample");
	other = join(root, "other");
	makeRepository(root, "sample");
	makeRepository(root, "other");
});

beforeEach(() => {
	settingsFile = join(root, `config-${cases++}`, "timber-app", "settings.json");
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

const onDisk = () => JSON.parse(readFileSync(settingsFile, "utf8"));
const saved = (path: string) => ({ path, commonDir: join(path, ".git") });

/**
 * Stands in for Timber's list, which the layout has nothing to do with: every
 * folder is its own primary checkout. Git still says, for real, which
 * repository a folder belongs to.
 */
const reader: RepositoryReader = {
	find: async folder => ({ outcome: "read", repository: { path: folder, name: basename(folder), available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: [] } }),
	reload: async path => ({ path, name: basename(path), available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: [] }),
};

/** What the main process sets up: one holder of the file, shared by the repository list and the layout. */
function appOn(file = settingsFile) {
	const settings = createSettingsHolder(file, () => {});
	return {
		layout: createSavedLayout(settings),
		preferences: createSavedPreferences(settings),
		repositories: createRepositoryList({ settingsFile: file, settings, pickFolder: async () => null, reader, environment: {}, warn: () => {} }),
	};
}

describe("the saved layout", () => {
	test("is the default when nothing was saved, and reading it writes nothing", async () => {
		expect(await appOn().layout.load()).toEqual(defaultLayout());
		expect(() => readFileSync(settingsFile)).toThrow();
	});

	test("is still there after a restart", async () => {
		const layout = { sidebarWidth: 344, collapsed: [primary], setupDismissed: [], expectedContainers: ["redisinsight"], baseChanges: [], issueLists: {}, issueMilestones: { "/work/x": { tracker: "github" as const, id: "16", name: "16 Notifications" } }, savedIssueFilters: { "/work/x": [{ id: "10174", name: "Needs My attention" }] }, issueFilters: { "/work/x": [{ id: "101", name: "To Do" }, { id: "104", name: "Needs my attention" }] }, issueViews: { "/work/x": "list" as const }, quickFilters: { "/work/x": { text: "header", label: "bug", blocked: true, people: ["octo-sam", null] } }, collapsedGroups: ["g-work"], openAgentLists: [`${primary}-worktrees/feature`], pinnedWorktrees: { [primary]: [`${primary}-worktrees/feature`] }, sidebarFilters: { hideSnoozed: true, hidePrimary: true, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "agents" as const, chopsOpen: true, chopsWidth: 400, sidePanel: "files" as const, diffLayout: "split" as const, reviewLogins: { [primary]: "octo-sam" }, foldedSections: { graph: true, branches: false }, chopGroups: { "/work/x": { test: true, deploy: false } }, collapsedPlans: { "/work/x": "plan-1" }, recentFiles: [[`${primary}-worktrees/feature`, ["src/app.ts", "README.md"]] as [string, string[]]] };
		const first = appOn();
		expect(await first.layout.save(layout)).toEqual({ outcome: "saved" });
		expect(await first.layout.load()).toEqual(layout);
		expect(onDisk()).toEqual({ version: 1, repositories: [], layout });

		// A new holder on the same file is what a restarted app has.
		expect(await appOn().layout.load()).toEqual(layout);
	});

	test("keeps the ticked tag filters with every other filter off, and reads a file from before them as none (issue 1636)", async () => {
		const ticked = { ...defaultLayout(), sidebarFilters: { ...defaultLayout().sidebarFilters, tags: ["review", "tag-1"] } };
		await appOn().layout.save(ticked);
		expect((await appOn().layout.load()).sidebarFilters).toEqual(ticked.sidebarFilters);
		expect(readLayout({ sidebarFilters: { hidePrimary: true } }).sidebarFilters.tags).toEqual([]);
	});

	test("the files opened lately are not written until there is one, and a wrongly shaped list is none", async () => {
		const { layout } = appOn();
		await layout.save({ ...defaultLayout(), sidebarWidth: 300 });
		expect(onDisk().layout).not.toHaveProperty("recentFiles");
		expect(readLayout({ chopGroups: { "/work/x": { test: true, deploy: false } }, recentFiles: [["/w", ["a.ts", "a.ts"]]] }).recentFiles).toEqual([["/w", ["a.ts"]]]);
		for (const value of [undefined, null, 7, {}, [["/w", "a.ts"]]]) expect(readLayout({ recentFiles: value }).recentFiles).toEqual([]);
	});

	test("the latest save wins, and no temporary file is left behind", async () => {
		const { layout } = appOn();
		await Promise.all([280, 300, 320, 340].map(sidebarWidth => layout.save({ sidebarWidth, collapsed: [], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} })));
		expect(onDisk().layout).toEqual({ sidebarWidth: 340, collapsed: [], setupDismissed: [], baseChanges: [], issueLists: {} });
		expect(readdirSync(join(settingsFile, ".."))).toEqual(["settings.json"]);
	});

	test("checks what the interface sent before saving it", async () => {
		const { layout } = appOn();
		await layout.save({ sidebarWidth: 99_999, collapsed: [primary, primary, 7 as unknown as string], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
		expect(onDisk().layout).toEqual({ sidebarWidth: MAX_SIDEBAR_WIDTH, collapsed: [primary], setupDismissed: [], baseChanges: [], issueLists: {} });
	});

	test("an older settings file without a layout keeps its repositories when the layout is first saved", async () => {
		mkdirSync(join(settingsFile, ".."), { recursive: true });
		writeFileSync(settingsFile, JSON.stringify({ version: 1, repositories: [saved(primary), saved(other)] }));

		const { layout, repositories } = appOn();
		expect(await layout.load()).toEqual(defaultLayout());
		expect((await repositories.list()).map(repository => repository.path)).toEqual([primary, other]);
		// Reading alone leaves the older file exactly as it was.
		expect(onDisk()).toEqual({ version: 1, repositories: [saved(primary), saved(other)] });

		await layout.save({ sidebarWidth: 300, collapsed: [other], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
		expect(onDisk()).toEqual({ version: 1, repositories: [saved(primary), saved(other)], layout: { sidebarWidth: 300, collapsed: [other], setupDismissed: [], baseChanges: [], issueLists: {} } });
		expect((await appOn().repositories.list()).map(repository => repository.path)).toEqual([primary, other]);
	});

	test("a damaged layout part is read as the defaults and the repositories are kept", async () => {
		mkdirSync(join(settingsFile, ".."), { recursive: true });
		writeFileSync(settingsFile, JSON.stringify({ version: 1, repositories: [saved(primary)], layout: { sidebarWidth: "wide", collapsed: 3 } }));
		const warnings: string[] = [];
		const settings = createSettingsHolder(settingsFile, message => warnings.push(message));
		expect(await createSavedLayout(settings).load()).toEqual({ sidebarWidth: DEFAULT_SIDEBAR_WIDTH, collapsed: [], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
		expect((await settings.current()).repositories).toEqual([saved(primary)]);
		expect(warnings).toEqual([]);
		expect(readdirSync(join(settingsFile, ".."))).toEqual(["settings.json"]);
	});

	test("saving the layout and changing the repository list never lose each other's part", async () => {
		const { layout, repositories } = appOn();
		// All asked for at once, as a person who drags the sidebar while a repository is being added.
		const results = await Promise.all([
			repositories.addFolder(primary),
			layout.save({ sidebarWidth: 310, collapsed: [primary], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} }),
			repositories.addFolder(other),
			layout.save({ sidebarWidth: 330, collapsed: [primary], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} }),
		]);
		expect(results.map(result => result.outcome)).toEqual(["added", "saved", "added", "saved"]);
		expect(onDisk()).toEqual({
			version: 1,
			repositories: [{ path: primary, commonDir: join(primary, ".git") }, { path: other, commonDir: join(other, ".git") }],
			layout: { sidebarWidth: 330, collapsed: [primary], setupDismissed: [], baseChanges: [], issueLists: {} },
		});
		// Neither repository was touched.
		expect(git(primary, "status", "--porcelain")).toBe("");
		expect(git(other, "status", "--porcelain")).toBe("");
	});

	test("removing a repository forgets its collapsed group and keeps the rest of the layout", async () => {
		const { layout, repositories } = appOn();
		await repositories.addFolder(primary);
		await repositories.addFolder(other);
		await layout.save({ sidebarWidth: 310, collapsed: [primary, other], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });

		expect(await repositories.remove(primary)).toEqual({ outcome: "removed" });
		expect(await layout.load()).toEqual({ sidebarWidth: 310, collapsed: [other], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
		expect(onDisk().layout).toEqual({ sidebarWidth: 310, collapsed: [other], setupDismissed: [], baseChanges: [], issueLists: {} });
		expect(onDisk().repositories.map((entry: { path: string }) => entry.path)).toEqual([other]);
	});

	test("removing a repository drops its switches that skip the Pull and Push dialogs, and keeps the other repositories' and each Ask", async () => {
		const { preferences, repositories } = appOn();
		await repositories.addFolder(primary);
		await repositories.addFolder(other);
		expect(await preferences.save({ pull: { ask: false, skip: [primary, other] }, push: { ask: true, skip: [primary, other] } })).toMatchObject({ outcome: "saved" });

		expect(await repositories.remove(primary)).toEqual({ outcome: "removed" });
		expect((await appOn().preferences.load()).pull).toEqual({ ask: false, skip: [other] });
		expect(onDisk().preferences.pull).toEqual({ ask: false, skip: [other] });
		expect(onDisk().preferences.push).toEqual({ ask: true, skip: [other] });
	});

	// Skipped on Windows, where chmod only sets the read-only flag, so the folder stays writable. Also skipped for root, who can write anywhere.
	test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("a save of the layout that is already saved does not write the file again", async () => {
		const { layout } = appOn();
		await layout.save({ sidebarWidth: 310, collapsed: [], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
		const folder = join(settingsFile, "..");
		// With the folder read-only a write would fail, so "saved" shows that none was tried.
		chmodSync(folder, 0o500);
		try {
			expect(await layout.save({ sidebarWidth: 310, collapsed: [], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} })).toEqual({ outcome: "saved" });
		} finally {
			chmodSync(folder, 0o700);
		}
	});

	// Skipped on Windows, where chmod only sets the read-only flag, so the folder stays writable. Also skipped for root, who can write anywhere.
	test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("a save that fails says so, and leaves the file and the remembered layout as they were", async () => {
		await writeSettings(settingsFile, { repositories: [saved(primary)], layout: { sidebarWidth: 300, collapsed: [], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} } });
		const { layout } = appOn();
		const folder = join(settingsFile, "..");
		chmodSync(folder, 0o500);
		let result;
		try {
			result = await layout.save({ sidebarWidth: 400, collapsed: [primary], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
		} finally {
			chmodSync(folder, 0o700);
		}
		expect(result.outcome).toBe("failed");
		expect(result).toMatchObject({ message: expect.stringContaining(`Could not save settings to ${settingsFile}`) });
		expect(await layout.load()).toEqual({ sidebarWidth: 300, collapsed: [], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
		expect(await readSettings(settingsFile)).toEqual({ repositories: [saved(primary)], layout: { sidebarWidth: 300, collapsed: [], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} } });
		expect(readdirSync(folder)).toEqual(["settings.json"]);

		// And the next save works again.
		expect(await layout.save({ sidebarWidth: 400, collapsed: [primary], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} })).toEqual({ outcome: "saved" });
		expect(await appOn().layout.load()).toEqual({ sidebarWidth: 400, collapsed: [primary], setupDismissed: [], expectedContainers: [], baseChanges: [], issueLists: {}, savedIssueFilters: {}, issueMilestones: {}, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [], openAgentLists: [], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: {} });
	});

	test("remembers whether the chops panel shows and how wide it is across a restart", async () => {
		const first = appOn();
		expect(await first.layout.save({ ...defaultLayout(), chopsOpen: true, chopsWidth: 410, sidePanel: "files" as const })).toEqual({ outcome: "saved" });
		expect(onDisk().layout).toMatchObject({ chopsOpen: true, chopsWidth: 410, sidePanel: "files" as const });
		expect(await appOn().layout.load()).toEqual({ ...defaultLayout(), chopsOpen: true, chopsWidth: 410, sidePanel: "files" as const });
		// Hidden again, the width stays for the next time it shows.
		expect(await first.layout.save({ ...defaultLayout(), chopsOpen: false, chopsWidth: 410, sidePanel: "chops" as const })).toEqual({ outcome: "saved" });
		expect(await appOn().layout.load()).toEqual({ ...defaultLayout(), chopsOpen: false, chopsWidth: 410, sidePanel: "chops" as const });
	});

	test("a chops panel width out of bounds is clamped before it is saved", async () => {
		const { layout } = appOn();
		await layout.save({ ...defaultLayout(), chopsWidth: 9000 });
		expect(onDisk().layout.chopsWidth).toBe(MAX_CHOPS_WIDTH);
	});

	test("folded parts of the Changes view are kept across a restart, and only the chosen ones are written", async () => {
		const { layout } = appOn();
		expect((await layout.load()).foldedSections).toEqual({});
		await layout.save({ ...defaultLayout(), foldedSections: { graph: true, branches: false } });
		expect(onDisk().layout.foldedSections).toEqual({ graph: true, branches: false });
		expect((await appOn().layout.load()).foldedSections).toEqual({ graph: true, branches: false });
	});

	test("a fold that cannot be read is left out, and the others are kept", () => {
		expect(readLayout({ foldedSections: { graph: "yes", branches: false, bogus: true, stashes: 1 } }).foldedSections).toEqual({ branches: false });
		for (const value of [undefined, null, 7, ["graph"]]) expect(readLayout({ foldedSections: value }).foldedSections).toEqual({});
		expect(sectionFolded(defaultLayout(), "graph")).toBe(false);
		expect(sectionFolded(defaultLayout(), "repository")).toBe(true);
		expect(sameLayout(defaultLayout(), { ...defaultLayout(), foldedSections: { graph: true } })).toBe(false);
	});
});
