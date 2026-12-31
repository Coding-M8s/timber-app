import { describe, expect, test } from "bun:test";
import { emptySettings, parseSettings, serializeSettings } from "../src/shared/settings";

const one = { path: "/work/timber", commonDir: "/work/timber/.git" };
const two = { path: "/work/api-server", commonDir: "/work/api-server/.git" };

describe("serializeSettings and parseSettings", () => {
	test("round-trip the saved repositories in order", () => {
		const settings = { repositories: [one, two] };
		expect(parseSettings(serializeSettings(settings))).toEqual(settings);
		expect(parseSettings(serializeSettings(emptySettings()))).toEqual({ repositories: [] });
	});

	test("write a versioned file that ends with a newline", () => {
		const text = serializeSettings({ repositories: [one] });
		expect(JSON.parse(text)).toEqual({ version: 1, repositories: [one] });
		expect(text.endsWith("}\n")).toBe(true);
	});
});

describe("the window part", () => {
	const window = { frame: { x: 300, y: 200, width: 1500, height: 900 }, maximized: true };

	test("round-trips next to the repositories", () => {
		const settings = { repositories: [one], window };
		expect(JSON.parse(serializeSettings(settings)).window).toEqual(window);
		expect(parseSettings(serializeSettings(settings))).toEqual(settings);
	});

	test("is left out when it cannot be read, and never makes the file count as damaged", () => {
		for (const damaged of [null, "wide", { frame: { x: 0, y: 0, width: 10, height: 10 } }]) {
			expect(parseSettings(JSON.stringify({ version: 1, repositories: [one], window: damaged }))).toEqual({ repositories: [one] });
		}
	});
});

describe("parseSettings", () => {
	test("reads a file without a repository list as empty", () => {
		expect(parseSettings('{"version":1}')).toEqual({ repositories: [] });
	});

	test("keeps the first of a repeated repository", () => {
		const moved = { path: "/elsewhere", commonDir: one.commonDir };
		expect(parseSettings(JSON.stringify({ version: 1, repositories: [one, two, one, moved] }))).toEqual({ repositories: [one, two] });
	});

	test("answers null for anything damaged", () => {
		const damaged = [
			"",
			"{",
			'{"version":1,"repositories":[{"path":"/work/timber","commonDir":"/work',
			"null",
			"[]",
			'"text"',
			"{}",
			'{"version":2,"repositories":[]}',
			'{"version":1,"repositories":{}}',
			'{"version":1,"repositories":["/work/timber"]}',
			'{"version":1,"repositories":[{"path":"/work/timber"}]}',
			'{"version":1,"repositories":[{"path":"","commonDir":"/x"}]}',
			'{"version":1,"repositories":[{"path":7,"commonDir":"/x"}]}',
		];
		for (const text of damaged) expect(parseSettings(text)).toBeNull();
	});
});

describe("repository groups", () => {
	const work = { id: "g-work", name: "Work" };
	const personal = { id: "g-personal", name: "Personal" };

	test("round-trip the groups and each repository's group, written after the repositories", () => {
		const settings = { repositories: [{ ...one, group: work.id }, two], groups: [work, personal] };
		const text = serializeSettings(settings);
		expect(parseSettings(text)).toEqual(settings);
		expect(Object.keys(JSON.parse(text))).toEqual(["version", "repositories", "groups"]);
		expect(JSON.parse(text).repositories).toEqual([{ ...one, group: work.id }, two]);
	});

	test("a file with no groups is written exactly as before groups existed", () => {
		const text = "{\n\t\"version\": 1,\n\t\"repositories\": [\n\t\t{\n\t\t\t\"path\": \"/work/timber\",\n\t\t\t\"commonDir\": \"/work/timber/.git\"\n\t\t},\n\t\t{\n\t\t\t\"path\": \"/work/api-server\",\n\t\t\t\"commonDir\": \"/work/api-server/.git\"\n\t\t}\n\t],\n\t\"layout\": {\n\t\t\"sidebarWidth\": 300,\n\t\t\"collapsed\": [\n\t\t\t\"/work/timber\"\n\t\t],\n\t\t\"setupDismissed\": [],\n\t\t\"baseChanges\": [],\n\t\t\"issueLists\": {}\n\t}\n}\n";
		expect(serializeSettings(parseSettings(text)!)).toBe(text);
		expect(serializeSettings({ repositories: [one], groups: [] })).toBe(serializeSettings({ repositories: [one] }));
	});

	test("a group that names no saved group is dropped, and the repository kept", () => {
		const text = JSON.stringify({ version: 1, repositories: [{ ...one, group: "gone" }, { ...two, group: work.id }], groups: [work] });
		expect(parseSettings(text)).toEqual({ repositories: [one, { ...two, group: work.id }], groups: [work] });
		expect(parseSettings(JSON.stringify({ version: 1, repositories: [{ ...one, group: 7 }] }))).toEqual({ repositories: [one] });
	});

	test("unreadable group data never costs the repository list", () => {
		for (const groups of [5, "Work", null, {}, [7, { id: "", name: "x" }, { id: "a", name: 3 }]]) {
			expect(parseSettings(JSON.stringify({ version: 1, repositories: [{ ...one, group: "a" }, two], groups }))).toEqual({ repositories: [one, two] });
		}
		expect(parseSettings(JSON.stringify({ version: 1, repositories: [one], groups: [work, { id: work.id, name: "Again" }, { id: "x", name: "  " }] })))
			.toEqual({ repositories: [one], groups: [work] });
	});

	test("a group's parent round-trips, written only for a group inside another", () => {
		const client = { id: "g-client", name: "Client", parent: work.id };
		const settings = { repositories: [{ ...one, group: client.id }, two], groups: [work, personal, client] };
		const text = serializeSettings(settings);
		expect(parseSettings(text)).toEqual(settings);
		expect(JSON.parse(text).groups).toEqual([{ id: work.id, name: "Work" }, { id: personal.id, name: "Personal" }, { id: client.id, name: "Client", parent: work.id }]);
		// A file whose groups have no parent is written back exactly as it was.
		const flat = JSON.stringify({ version: 1, repositories: [{ ...one, group: work.id }], groups: [work, personal] }, null, "\t") + "\n";
		expect(serializeSettings(parseSettings(flat)!)).toBe(flat);
	});

	test("a parent that is unknown, the group itself, or on a loop is dropped, and the group goes to the top level", () => {
		const text = JSON.stringify({
			version: 1,
			repositories: [{ ...one, group: "a" }],
			groups: [
				{ id: "a", name: "A", parent: "b" },
				{ id: "b", name: "B", parent: "a" },
				{ id: "c", name: "C", parent: "gone" },
				{ id: "d", name: "D", parent: "d" },
				{ id: "e", name: "E", parent: 5 },
			],
		});
		expect(parseSettings(text)).toEqual({ repositories: [{ ...one, group: "a" }], groups: ["A", "B", "C", "D", "E"].map(name => ({ id: name.toLowerCase(), name })) });
	});

	test("the folded groups round-trip in the layout", () => {
		const settings = { repositories: [{ ...one, group: work.id }], groups: [work], layout: { sidebarWidth: 300, collapsed: [], setupDismissed: [], expectedContainers: ["redisinsight"], baseChanges: [], issueLists: {}, issueMilestones: { "/work/x": { tracker: "github" as const, id: "16", name: "16 Notifications" } }, savedIssueFilters: { "/work/x": [{ id: "10174", name: "Needs My attention" }] }, issueFilters: {}, issueViews: {}, quickFilters: {}, collapsedGroups: [work.id], openAgentLists: [] as string[], pinnedWorktrees: {}, sidebarFilters: { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] }, sidebarView: "worktrees" as const, chopsOpen: false, chopsWidth: 320, sidePanel: "chops" as const, diffLayout: "unified" as const, reviewLogins: {}, foldedSections: {}, recentFiles: [], chopGroups: {}, collapsedPlans: { "/work/x": "plan-1" } } };
		expect(parseSettings(serializeSettings(settings))).toEqual(settings);
		expect(JSON.parse(serializeSettings(settings)).layout.collapsedGroups).toEqual([work.id]);
		// No list of agent worktrees is open, so the file says nothing of them.
		expect(JSON.parse(serializeSettings(settings)).layout.openAgentLists).toBeUndefined();
		const opened = { ...settings, layout: { ...settings.layout, openAgentLists: ["/work/timber-worktrees/feature"] } };
		expect(parseSettings(serializeSettings(opened))).toEqual(opened);
	});
});

describe("the worktree order of a repository", () => {
	const order = ["/work/timber-worktrees/feat", "/work/timber"];

	test("round-trips with its repository, and is written only once there is one", () => {
		const settings = { repositories: [{ ...one, worktreeOrder: order }, two] };
		expect(JSON.parse(serializeSettings(settings)).repositories).toEqual([{ ...one, worktreeOrder: order }, two]);
		expect(parseSettings(serializeSettings(settings))).toEqual(settings);
		// A file without one serializes as it always did.
		expect(JSON.parse(serializeSettings({ repositories: [{ ...one, worktreeOrder: [] }] })).repositories).toEqual([one]);
	});

	test("a part that cannot be read costs only itself, never the repository or the file", () => {
		const text = (worktreeOrder: unknown) => JSON.stringify({ version: 1, repositories: [{ ...one, worktreeOrder }] });
		expect(parseSettings(text("nope"))).toEqual({ repositories: [one] });
		expect(parseSettings(text({ a: 1 }))).toEqual({ repositories: [one] });
		expect(parseSettings(text([1, "", "/a", "/a", null, "/b"]))).toEqual({ repositories: [{ ...one, worktreeOrder: ["/a", "/b"] }] });
	});
});
