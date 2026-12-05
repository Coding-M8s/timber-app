import { describe, expect, test } from "bun:test";
import { type TargetNode, controlOf, findSetting, followPick, ownText, revealSetting, searchKeyPlace, showPicked, showWhenDrawn } from "../src/mainview/settings-search-target";

/**
 * Finding a Settings search result in its section's panel (issue 660), over
 * a small stand-in for the page: each node says which simple selectors it
 * matches, and a list of selectors matches a node that matches any of them.
 */

interface Fake extends TargetNode {
	name: string;
	is: string[];
	children: Fake[];
	parent: Fake | null;
	control?: Fake | null;
	disabled?: boolean;
	scrolled: ScrollIntoViewOptions[];
	focused: number;
}

const ENABLED_INPUT = 'input:not([disabled]):not([type="hidden"])';
const BUTTON = "button:not([disabled])";
const CHOSEN = "input:checked:not([disabled])";

function fake(name: string, is: string[], text: string, children: Fake[] = []): Fake {
	const node: Fake = {
		name,
		is,
		children,
		parent: null,
		childNodes: [{ nodeType: 3, textContent: text }, ...children.map(() => ({ nodeType: 1, textContent: "inside" }))],
		scrolled: [],
		focused: 0,
		querySelectorAll(selectors: string) {
			const wanted = selectors.split(", ");
			const found: Fake[] = [];
			const walk = (from: Fake) => {
				for (const child of from.children) {
					if (child.is.some(kind => wanted.includes(kind))) found.push(child);
					walk(child);
				}
			};
			walk(node);
			return found;
		},
		closest(selectors: string) {
			const wanted = selectors.split(", ");
			for (let at: Fake | null = node; at !== null; at = at.parent) {
				if (at.is.some(kind => wanted.includes(kind))) return at;
			}
			return null;
		},
		scrollIntoView(options: ScrollIntoViewOptions) {
			node.scrolled.push(options);
		},
		focus() {
			node.focused += 1;
		},
	};
	for (const child of children) child.parent = node;
	return node;
}

/** A panel with two groups that both have a Command field, a switch with a hint, and a choice. */
function panel() {
	const editorCommand = fake("editor command input", [ENABLED_INPUT], "");
	const editorLabel = fake("editor command label", ["label", ".field-label"], "Command");
	editorLabel.control = editorCommand;
	const editor = fake("editor group", ['[role="group"]'], "", [
		fake("editor title", [".settings-group-title"], "Editor"),
		fake("editor field", [".field"], "", [editorLabel, editorCommand]),
	]);
	const agentCommand = fake("agent command input", [ENABLED_INPUT], "");
	const agentLabel = fake("agent command label", ["label", ".field-label"], "Command");
	agentLabel.control = agentCommand;
	const switchInput = fake("switch input", [ENABLED_INPUT], "");
	const switchText = fake("switch text", [".check-text"], "Start it by itself", [fake("hint", [".check-hint"], "When a workspace opens.")]);
	const switchLabel = fake("switch label", ["label"], "", [switchInput, switchText]);
	switchLabel.control = switchInput;
	const agent = fake("agent form", ["form"], "", [
		fake("agent title", [".settings-group-title"], "Coding assistant"),
		fake("agent field", [".field"], "", [agentLabel, agentCommand]),
		switchLabel,
	]);
	const first = fake("left", [ENABLED_INPUT], "");
	const chosen = fake("right", [ENABLED_INPUT, CHOSEN], "");
	const choice = fake("side fieldset", ["fieldset"], "", [fake("side legend", ["legend", ".field-label"], "Sidebar side"), first, chosen]);
	const hidden = fake("tracking form", ["form"], "", [fake("tracking title", [".settings-group-title"], "Issue tracking"), fake("save", [BUTTON], "Save")]);
	const root = fake("panel", [".settings-panel"], "", [editor, agent, choice, hidden]);
	return { root, editorCommand, agentCommand, switchInput, switchText, chosen, hidden };
}

describe("finding a search result in its section", () => {
	test("reads an element's own text, not the hint inside it", () => {
		expect(ownText(panel().switchText)).toBe("Start it by itself");
	});

	test("finds a label in its own group when two groups share it", () => {
		const page = panel();
		expect(findSetting(page.root, { label: "Command", group: "Coding assistant" })?.control).toBe(page.agentCommand);
		expect(findSetting(page.root, { label: "Command", group: "Editor" })?.control).toBe(page.editorCommand);
	});

	test("gives a switch's own input the keyboard, from its text", () => {
		const page = panel();
		const found = findSetting(page.root, { label: "Start it by itself", group: "Coding assistant" });
		expect(found).toMatchObject({ node: page.switchText, control: page.switchInput, exact: true });
	});

	test("gives a choice's chosen option the keyboard, from its legend", () => {
		const page = panel();
		expect(findSetting(page.root, { label: "Sidebar side" })?.control).toBe(page.chosen);
	});

	test("finds a group heading, which gives the first control in its group the keyboard", () => {
		const page = panel();
		expect(findSetting(page.root, { label: "Editor" })).toMatchObject({ control: page.editorCommand, exact: true });
	});

	test("shows the group while its setting is hidden, and nothing when the group is not there either", () => {
		const page = panel();
		const found = findSetting(page.root, { label: "Jira API token", group: "Issue tracking" });
		expect(found?.exact).toBe(false);
		expect((found?.node as Fake).name).toBe("tracking title");
		expect((found?.control as Fake).name).toBe("save");
		expect(findSetting(page.root, { label: "Jira API token", group: "Somewhere else" })).toBeNull();
		expect(findSetting(page.root, { label: "Nothing like it" })).toBeNull();
	});

	test("has no control for a label with nothing to take the keyboard", () => {
		const lone = fake("lone", [".field-label"], "Status hooks");
		const root = fake("panel", [".settings-panel"], "", [lone]);
		expect(controlOf(lone, root)).toBeNull();
	});
});

describe("showing a search result", () => {
	test("scrolls it to the middle and gives its control the keyboard", () => {
		const page = panel();
		const found = findSetting(page.root, { label: "Command", group: "Editor" })!;
		expect(revealSetting(found)).toBe(true);
		expect((found.node as Fake).scrolled).toEqual([{ block: "center" }]);
		expect(page.editorCommand.focused).toBe(1);
	});

	test("answers false when nothing can take the keyboard, so the list's entry takes it", () => {
		const lone = fake("lone", [".field-label"], "Status hooks");
		expect(revealSetting({ node: lone, control: null, exact: true })).toBe(false);
		expect(lone.scrolled).toEqual([{ block: "center" }]);
	});
});

describe("showing a picked result", () => {
	test("shows the setting at once when it is drawn, and leaves the list's entry alone", () => {
		const page = panel();
		let entry = 0;
		expect(showPicked(page.root, { label: "Command", group: "Editor" }, () => entry += 1)).toBe(true);
		expect(page.editorCommand.focused).toBe(1);
		expect(entry).toBe(0);
	});

	test("shows the group while the setting is hidden, and waits for the setting", () => {
		const page = panel();
		let entry = 0;
		const item = { label: "Jira API token", group: "Issue tracking" };
		expect(showPicked(page.root, item, () => entry += 1)).toBe(false);
		expect(entry).toBe(0);
		expect(showWhenDrawn(page.root, item, () => entry += 1)).toBe(false);
		// Now the token field is drawn in its group.
		const token = fake("token input", ['input:not([disabled]):not([type="hidden"])'], "");
		const label = fake("token label", ["label", ".field-label"], "Jira API token");
		label.control = token;
		page.hidden.children.push(label, token);
		label.parent = page.hidden;
		token.parent = page.hidden;
		expect(showWhenDrawn(page.root, item, () => entry += 1)).toBe(true);
		expect(token.focused).toBe(1);
		expect(entry).toBe(0);
	});

	test("gives the list's entry the keyboard when nothing in the section can take it", () => {
		const lone = fake("lone", [".field-label"], "Status hooks");
		const root = fake("panel", [".settings-panel"], "", [lone]);
		let entry = 0;
		expect(showPicked(root, { label: "Status hooks" }, () => entry += 1)).toBe(true);
		expect(showWhenDrawn(root, { label: "Status hooks" }, () => entry += 1)).toBe(true);
		expect(entry).toBe(2);
		expect(showPicked(root, { label: "Nothing like it" }, () => entry += 1)).toBe(false);
		expect(entry).toBe(3);
	});
});

describe("a disabled control", () => {
	test("does not take the keyboard; the next control that can, in its field, does", () => {
		const off = fake("interval", ["input"], "");
		off.disabled = true;
		const label = fake("interval label", ["label", ".field-label"], "Minutes between fetches");
		label.control = off;
		const help = fake("help", [BUTTON], "Help");
		const field = fake("field", [".field"], "", [label, off, help]);
		const root = fake("panel", [".settings-panel"], "", [field]);
		expect(controlOf(label, root)).toBe(help);
	});
});

describe("following a pick", () => {
	const entry = () => {
		const seen: string[] = [];
		return { seen, node: { focus: () => seen.push("focus"), scrollIntoView: (options: ScrollIntoViewOptions) => seen.push(`scroll ${options.block}`) } };
	};
	const noWatch = () => {
		throw new Error("Nothing to watch for.");
	};

	test("brings the entry into sight and gives it the keyboard for a section", () => {
		const { seen, node } = entry();
		expect(followPick(panel().root, null, node, noWatch)).toBeUndefined();
		expect(seen).toEqual(["scroll nearest", "focus"]);
	});

	test("shows a setting that is drawn, with nothing to watch", () => {
		const page = panel();
		const { seen, node } = entry();
		expect(followPick(page.root, { label: "Command", group: "Editor" }, node, noWatch)).toBeUndefined();
		expect(page.editorCommand.focused).toBe(1);
		expect(seen).toEqual(["scroll nearest"]);
	});

	test("does nothing without a panel", () => {
		const { seen, node } = entry();
		expect(followPick(null, { label: "Zoom" }, node, noWatch)).toBeUndefined();
		expect(seen).toEqual([]);
	});

	test("watches the panel while the setting is not drawn, and stops once it is", () => {
		const page = panel();
		const { node } = entry();
		let onChange = () => {};
		let stopped = 0;
		const stop = followPick(page.root, { label: "Linear API key", group: "Issue tracking" }, node, change => {
			onChange = change;
			return () => stopped += 1;
		});
		expect(stop).toBeDefined();
		onChange();
		expect(stopped).toBe(0);
		const key = fake("key input", ['input:not([disabled]):not([type="hidden"])'], "");
		const label = fake("key label", ["label", ".field-label"], "Linear API key");
		label.control = key;
		page.hidden.children.push(label, key);
		label.parent = page.hidden;
		key.parent = page.hidden;
		onChange();
		expect(key.focused).toBe(1);
		expect(stopped).toBe(1);
	});
});

describe("where Ctrl+F was pressed", () => {
	const dialog = { name: "settings" };
	const target = (closest: Record<string, unknown>) => ({ closest: (selectors: string) => closest[selectors] ?? null });

	test("in Settings itself, or on the page with no element", () => {
		expect(searchKeyPlace(target({ dialog }), dialog)).toEqual({ shortcutField: false, otherDialog: false });
		expect(searchKeyPlace(target({}), dialog)).toEqual({ shortcutField: false, otherDialog: false });
		expect(searchKeyPlace(null, dialog)).toEqual({ shortcutField: false, otherDialog: false });
		expect(searchKeyPlace({}, dialog)).toEqual({ shortcutField: false, otherDialog: false });
	});

	test("in a shortcut field, or in a dialog over Settings", () => {
		expect(searchKeyPlace(target({ dialog, ".shortcut-field": {} }), dialog)).toEqual({ shortcutField: true, otherDialog: false });
		expect(searchKeyPlace(target({ dialog: { name: "status hook" } }), dialog)).toEqual({ shortcutField: false, otherDialog: true });
	});
});
