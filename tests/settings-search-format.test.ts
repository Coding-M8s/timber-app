import { describe, expect, test } from "bun:test";
import {
	SETTINGS_SEARCH_ITEMS, applySearchKey, markedParts, placeWords, resultCountWords, searchKeyHint, settingsSearch, settingsSearchKey, takesSearchFocusKey, wordMarks,
} from "../src/mainview/settings-search-format";
import { SETTINGS_SECTIONS } from "../src/mainview/store/state";

/** The search at the top of the Settings list (issue 660): what it finds and its keys. */

const rows = (text: string) => settingsSearch(text)?.map(result => `${result.kind}: ${result.label} (${placeWords(result.place)})`);

describe("the Settings search", () => {
	test("finds where the Orchestration row sits", () => {
		expect(rows("side by side")).toEqual(["setting: Orchestration row (Workflow › Orchestration › Orchestration board)"]);
	});

	test("finds how worktree rows are grouped and sorted (issue 1635)", () => {
		expect(rows("by tag")).toContain("setting: Group worktrees by tag (Appearance › Layout › Worktree rows)");
		expect(rows("sort worktrees")).toContain("setting: Sort worktrees by (Appearance › Layout › Worktree rows)");
	});

	test("shows the full list while nothing, or only spaces and punctuation, is typed", () => {
		expect(settingsSearch("")).toBeNull();
		expect(settingsSearch("   ")).toBeNull();
		expect(settingsSearch(" - ")).toBeNull();
	});

	test("finds a section, a group heading, and settings, section first, each with its place", () => {
		expect(rows("fetch")).toEqual([
			"section: Fetching (Activity)",
			"setting: Background fetching (Activity › Fetching)",
			"setting: Fetch in the background (Activity › Fetching › Background fetching)",
			"setting: Minutes between fetches (Activity › Fetching › Background fetching)",
		]);
	});

	test("finds the three Notify phones settings (issue 825)", () => {
		expect(rows("notify phones")).toEqual([
			"setting: Notify phones when an agent needs you (Workflow › Phone › Phone notifications)",
			"setting: Notify phones when an agent finishes (Workflow › Phone › Phone notifications)",
			"setting: Notify phones when a terminal rings its bell (Workflow › Phone › Phone notifications)",
		]);
	});

	test("finds the order of the side panel's buttons (issue 832)", () => {
		expect(rows("panel order")).toEqual(["setting: Side panel order (Appearance › Layout › Window)"]);
	});

	test("finds who last changed the cursor's line by its label and by git blame (issue 856)", () => {
		const found = "setting: Show who last changed the cursor's line (Workflow › Editor › File tabs)";
		expect(rows("last changed")).toEqual([found]);
		expect(rows("blame line")).toEqual([found]);
	});

	test("finds how a file opens by its choices and by preview tab (issue 910)", () => {
		expect(rows("always open")).toEqual(["setting: Always open a new tab (Workflow › Editor › Opening a file)"]);
		expect(rows("replace preview")).toEqual(["setting: Replace the preview tab (Workflow › Editor › Opening a file)"]);
		expect(rows("double click")).toEqual(["setting: A file opened by a single click or from quick open (Workflow › Editor › Opening a file)"]);
	});

	test("finds the two amounts kept of a plan (issue 1230)", () => {
		expect(rows("keep back")).toEqual([
			"setting: Keep back of each plan (Workflow \u203a Orchestration \u203a Plan limits)",
			"setting: Keep back more for the orchestrator (Workflow \u203a Orchestration \u203a Plan limits)",
		]);
	});

	test("finds the Orchestration section and its one switch (issue 1090)", () => {
		expect(rows("show orchestration")).toEqual([
			"setting: Show Orchestration (Workflow \u203a Orchestration \u203a Orchestration board)",
			"setting: Show Mass-merge (Workflow \u203a Orchestration \u203a Mass-merge)",
		]);
	});

	test("ignores case and needs every typed word, in any order", () => {
		expect(rows("JIRA token")).toEqual([
			"setting: Jira API token (Timber › Machine › Issue tracking)",
			"setting: Jira API token (Timber › Repository › Issue tracking)",
		]);
		expect(rows("token jira")).toEqual(rows("jira token"));
		expect(rows("jira zebra")).toEqual([]);
	});

	test("matches a setting's other words on its group, section, and the list's group, but needs one in its own label", () => {
		expect(rows("size terminal")).toEqual(["setting: Text size (Appearance › Terminal › Appearance)"]);
		expect(rows("review text")).toEqual(["setting: Review text size (Appearance › Layout › Window)"]);
		expect(rows("timber")).toEqual([
			"section: Executable (Timber)",
			"section: Machine (Timber)",
			"section: Repository (Timber)",
			"setting: When Timber quits (Appearance › Terminal)",
			"setting: Keep sessions running when Timber quits (Appearance › Terminal › When Timber quits)",
			"setting: Timber's editor (Workflow › Editor)",
			"setting: Agents write reviews as Timber reviews (Workflow › Agents › Agent reviews)",
			"setting: Which Timber (Timber › Executable)",
		]);
	});

	test("finds Agent status by its label and by the words the title bar shows, marking only its label (issue 783)", () => {
		const row = "setting: Agent status (Appearance › Layout › Window)";
		expect(rows("agent status")).toEqual([row]);
		expect(rows("needs you")).toContain(row);
		expect(rows("working")).toContain(row);
		expect(rows("working layout")).toEqual([row]);
		const found = settingsSearch("working")!.find(result => result.label === "Agent status")!;
		expect(found.marks).toEqual([]);
	});

	test("finds the GPU compositing switch by its words and by GPU (issue 902)", () => {
		const row = "setting: Composite with the graphics card (Appearance › Rendering › Compositing)";
		expect(rows("composite")).toContain(row);
		expect(rows("gpu")).toContain(row);
	});

	test("finds sections by the list's group, and About, which has none", () => {
		expect(rows("activity")).toEqual(["section: Notifications (Activity)", "section: Fetching (Activity)", "section: Pull and push (Activity)"]);
		expect(rows("about")).toEqual(["section: About ()"]);
		expect(settingsSearch("about")?.[0]?.place).toEqual([]);
	});

	test("finds Timber's Machine and Repository settings, and a shortcut by its label", () => {
		expect(rows("worktree folder")).toEqual([
			"setting: Worktree folder (Timber › Machine › Branch, remote, and folder)",
			"setting: Worktree folder (Timber › Repository › Branch, remote, and folder)",
		]);
		expect(rows("command palette")).toEqual(["setting: Open the command palette (Workflow › Shortcuts › General)"]);
	});

	test("answers an empty list when nothing matches", () => {
		expect(settingsSearch("zebra")).toEqual([]);
	});

	test("gives each result a key of its own", () => {
		const keys = settingsSearch("e")!.map(result => result.key);
		expect(keys.length).toBeGreaterThan(50);
		expect(new Set(keys).size).toBe(keys.length);
	});

	test("marks every place of every typed word in the label", () => {
		const [result] = settingsSearch("api jira")!;
		expect(result!.marks).toEqual([[0, 4], [5, 8]]);
		expect(markedParts(result!.label, result!.marks)).toEqual([
			{ text: "Jira", marked: true },
			{ text: " ", marked: false },
			{ text: "API", marked: true },
			{ text: " token", marked: false },
		]);
	});
});

test("finds the workers' notifications switch (issue 1514)", () => {
	expect(settingsSearch("mute workers")!.map(result => result.label)).toContain("Mute workers' notifications");
});

describe("the search's marks", () => {
	test("merge where words overlap or touch, and find a word more than once", () => {
		expect(wordMarks("Show or hide the files", ["hide", "id"])).toEqual([[8, 12]]);
		expect(wordMarks("abcabc", ["ab", "c"])).toEqual([[0, 6]]);
		expect(wordMarks("New worktree in the selected worktree's repository", ["worktree"])).toEqual([[4, 12], [29, 37]]);
	});

	test("draw a label with no marks as one plain piece", () => {
		expect(markedParts("Zoom", [])).toEqual([{ text: "Zoom", marked: false }]);
		expect(markedParts("Zoom", [[0, 4]])).toEqual([{ text: "Zoom", marked: true }]);
	});
});

describe("the search's words", () => {
	test("count the results, or say none match", () => {
		expect(resultCountWords(0)).toBe("No settings match");
		expect(resultCountWords(1)).toBe("1 result");
		expect(resultCountWords(4)).toBe("4 results");
	});

	test("hint the key that focuses the field, then the one that clears it", () => {
		expect(searchKeyHint("", false)).toBe("Ctrl F");
		expect(searchKeyHint("", true)).toBe("⌘F");
		expect(searchKeyHint("fetch", false)).toBe("Esc");
	});
});

describe("the search field's keys", () => {
	test("Down and Up step through the results and stop at the ends", () => {
		expect(settingsSearchKey("ArrowDown", "f", 0, 3)).toEqual({ kind: "move", active: 1 });
		expect(settingsSearchKey("ArrowDown", "f", 2, 3)).toEqual({ kind: "move", active: 2 });
		expect(settingsSearchKey("ArrowUp", "f", 1, 3)).toEqual({ kind: "move", active: 0 });
		expect(settingsSearchKey("ArrowUp", "f", 0, 3)).toEqual({ kind: "move", active: 0 });
		expect(settingsSearchKey("ArrowDown", "zebra", 0, 0)).toBeNull();
	});

	test("Enter picks a result when there is one", () => {
		expect(settingsSearchKey("Enter", "f", 0, 3)).toEqual({ kind: "pick" });
		expect(settingsSearchKey("Enter", "zebra", 0, 0)).toBeNull();
	});

	test("Escape clears the text, and is the dialog's once nothing is typed", () => {
		expect(settingsSearchKey("Escape", "f", 0, 3)).toEqual({ kind: "clear" });
		expect(settingsSearchKey("Escape", "", 0, 0)).toBeNull();
		expect(settingsSearchKey("a", "f", 0, 3)).toBeNull();
	});
});

describe("the search field's keys, applied", () => {
	const record = () => {
		const done: string[] = [];
		return { done, handlers: { move: (active: number) => done.push(`move ${active}`), clear: () => done.push("clear"), pick: () => done.push("pick") } };
	};

	test("move, clear, and pick through the field's handlers, and say the key was the search's", () => {
		const { done, handlers } = record();
		expect(applySearchKey("ArrowDown", { text: "f", active: 0, count: 2 }, handlers)).toBe(true);
		expect(applySearchKey("Escape", { text: "f", active: 0, count: 2 }, handlers)).toBe(true);
		expect(applySearchKey("Enter", { text: "f", active: 1, count: 2 }, handlers)).toBe(true);
		expect(done).toEqual(["move 1", "clear", "pick"]);
	});

	test("leave other keys, and Escape with nothing typed, to the field and the dialog", () => {
		const { done, handlers } = record();
		expect(applySearchKey("a", { text: "f", active: 0, count: 2 }, handlers)).toBe(false);
		expect(applySearchKey("Escape", { text: "", active: 0, count: 0 }, handlers)).toBe(false);
		expect(done).toEqual([]);
	});
});

describe("Ctrl+F in Settings", () => {
	const press = (change: Partial<Parameters<typeof takesSearchFocusKey>[0]>) => ({ key: "f", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...change });
	const anywhere = { shortcutField: false, otherDialog: false };

	test("is Ctrl+F, or Cmd+F on macOS, with no other modifier", () => {
		expect(takesSearchFocusKey(press({ ctrlKey: true }), false, anywhere)).toBe(true);
		expect(takesSearchFocusKey(press({ ctrlKey: true, key: "F" }), false, anywhere)).toBe(true);
		expect(takesSearchFocusKey(press({ metaKey: true }), true, anywhere)).toBe(true);
		expect(takesSearchFocusKey(press({ metaKey: true }), false, anywhere)).toBe(false);
		expect(takesSearchFocusKey(press({ ctrlKey: true }), true, anywhere)).toBe(false);
		expect(takesSearchFocusKey(press({ ctrlKey: true, shiftKey: true }), false, anywhere)).toBe(false);
		expect(takesSearchFocusKey(press({ ctrlKey: true, altKey: true }), false, anywhere)).toBe(false);
		expect(takesSearchFocusKey(press({ ctrlKey: true, metaKey: true }), false, anywhere)).toBe(false);
		expect(takesSearchFocusKey(press({}), false, anywhere)).toBe(false);
		expect(takesSearchFocusKey(press({ ctrlKey: true, key: "g" }), false, anywhere)).toBe(false);
	});

	test("is left to a shortcut field, which is setting a key, and to a dialog over Settings", () => {
		expect(takesSearchFocusKey(press({ ctrlKey: true }), false, { shortcutField: true, otherDialog: false })).toBe(false);
		expect(takesSearchFocusKey(press({ ctrlKey: true }), false, { shortcutField: false, otherDialog: true })).toBe(false);
	});
});

describe("what the search can find", () => {
	test("lists something in every section", () => {
		for (const section of SETTINGS_SECTIONS) expect(SETTINGS_SEARCH_ITEMS[section].length).toBeGreaterThan(0);
	});

	test("lists each label once in its group, and each group's heading before its settings", () => {
		for (const section of SETTINGS_SECTIONS) {
			const items = SETTINGS_SEARCH_ITEMS[section];
			const keys = items.map(item => `${item.group ?? ""}/${item.label}`);
			expect(new Set(keys).size).toBe(keys.length);
			for (const [index, item] of items.entries()) {
				if (item.group === undefined) continue;
				expect(items.slice(0, index).some(before => before.group === undefined && before.label === item.group)).toBe(true);
			}
		}
	});
});

describe("the Settings search finds the kept sessions switch", () => {
	test("by its words, in the Terminal section", () => {
		expect(rows("keep sessions")).toEqual(["setting: Keep sessions running when Timber quits (Appearance › Terminal › When Timber quits)"]);
		expect(rows("quits")).toContain("setting: When Timber quits (Appearance › Terminal)");
	});
});
