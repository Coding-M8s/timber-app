import { describe, expect, test } from "bun:test";
import { type FocusRoot, focusFirstWorktree, focusLost, focusWorktreeRow, keepChatFocused } from "../src/mainview/sidebar-focus";

/** A sidebar with groups, each with its header and rows, recording which one took the keyboard. */
function sidebar(groups: { repository: string; rows: string[] }[]) {
	const focused: string[] = [];
	const target = (name: string) => ({ focus: () => void focused.push(name) });
	const root: FocusRoot = {
		querySelectorAll: () => groups.map(group => ({
			dataset: { repository: group.repository },
			// Each group's Landing row comes first, as in the sidebar while it shows. It is a row, and not a worktree's.
			querySelector: (selectors: string) => {
				const rows = ["Landing", ...group.rows];
				if (selectors === ".row") return target(rows[0]!);
				if (selectors === ".row:not(.landing-row)") return group.rows[0] === undefined ? null : target(group.rows[0]);
				return selectors === ".group-header" ? target(`${group.repository} header`) : null;
			},
		})),
	};
	return { root, focused };
}

describe("where the keyboard goes after the Done dialog closes", () => {
	test("the first worktree row of the repository's group", () => {
		const { root, focused } = sidebar([{ repository: "/work/api", rows: ["api main"] }, { repository: "/work/timber", rows: ["timber main", "feat/x"] }]);
		expect(focusFirstWorktree("/work/timber", root)).toBe(true);
		expect(focused).toEqual(["timber main"]);
	});

	test("the group's header while it shows no rows, as when it is collapsed", () => {
		const { root, focused } = sidebar([{ repository: "/work/timber", rows: [] }]);
		expect(focusFirstWorktree("/work/timber", root)).toBe(true);
		expect(focused).toEqual(["/work/timber header"]);
	});

	test("nowhere when the repository has no group", () => {
		const { root, focused } = sidebar([{ repository: "/work/api", rows: ["api main"] }]);
		expect(focusFirstWorktree("/work/timber", root)).toBe(false);
		expect(focused).toEqual([]);
	});

	test("the header of the folded repository group that holds the repository, which is not drawn", () => {
		const focused: string[] = [];
		const root: FocusRoot = {
			querySelectorAll: (selectors: string) => selectors === "[data-group]"
				? [
					{ dataset: { group: "g-personal" }, querySelector: () => ({ focus: () => void focused.push("Personal header") }) },
					{ dataset: { group: "g-work" }, querySelector: (inner: string) => inner === ":scope > .repository-group-head > .repository-group-header" ? { focus: () => void focused.push("Work header") } : null },
				]
				: [{ dataset: { repository: "/work/api" }, querySelector: () => ({ focus: () => void focused.push("api") }) }],
		};
		expect(focusFirstWorktree("/work/timber", root, ["g-work"])).toBe(true);
		expect(focused).toEqual(["Work header"]);
	});

	test("the nearest drawn header around it when its own group sits inside a folded one, and only a group's own header", () => {
		const focused: string[] = [];
		const header = (name: string) => (inner: string) => inner === ":scope > .repository-group-head > .repository-group-header" ? { focus: () => void focused.push(name) } : null;
		// Client, inside Work, is not drawn while Work is folded; Deep, inside Client, neither.
		const root: FocusRoot = {
			querySelectorAll: (selectors: string) => selectors === "[data-group]" ? [{ dataset: { group: "g-work" }, querySelector: header("Work header") }] : [],
		};
		expect(focusFirstWorktree("/work/timber", root, ["g-deep", "g-client", "g-work"])).toBe(true);
		expect(focused).toEqual(["Work header"]);
	});

	test("nowhere when the repository is not drawn and is in no group", () => {
		const focused: string[] = [];
		const root: FocusRoot = { querySelectorAll: () => [{ dataset: { group: "g-work" }, querySelector: () => ({ focus: () => void focused.push("Work header") }) }] };
		expect(focusFirstWorktree("/work/timber", root)).toBe(false);
		expect(focused).toEqual([]);
	});

	test("only when the keyboard is nowhere", () => {
		const body = {} as Element;
		expect(focusLost(null, body)).toBe(true);
		expect(focusLost(body, body)).toBe(true);
		expect(focusLost({} as Element, body)).toBe(false);
	});
});

describe("while the sidebar shows Agents, with no worktree rows", () => {
	/** A sidebar that draws no repository: the chat on screen, when there is one, and the view switch. */
	function agents(current: boolean) {
		const focused: string[] = [];
		const target = (name: string) => ({ focus: () => void focused.push(name) });
		const root = {
			querySelectorAll: () => [],
			querySelector: (selectors: string) => {
				if (selectors.includes(".agent-chat[aria-current]")) return current ? target("chat") : null;
				return selectors.includes(".sidebar-switch") ? target("switch") : null;
			},
		};
		return { root, focused };
	}

	test("the keyboard goes to the chat on screen, else to the switch", () => {
		const shown = agents(true);
		expect(focusFirstWorktree("/work/timber", shown.root)).toBe(true);
		expect(focusWorktreeRow("/work/timber", shown.root)).toBe(true);
		expect(shown.focused).toEqual(["chat", "chat"]);
		const none = agents(false);
		expect(focusWorktreeRow("/work/timber", none.root)).toBe(true);
		expect(none.focused).toEqual(["switch"]);
	});
});

describe("a chat row that moved in the Agents view", () => {
	function list() {
		const asked: string[] = [];
		let focused = 0;
		return { asked, focused: () => focused, root: { querySelector: (selectors: string) => (asked.push(selectors), { focus: () => void (focused += 1) }) } };
	}

	test("takes the keyboard back only when nothing has it", () => {
		const body = {} as Element;
		const moved = list();
		keepChatFocused(moved.root, "chat-1", body, body);
		expect(moved.asked).toEqual(['[data-chat="chat-1"]']);
		expect(moved.focused()).toBe(1);
		keepChatFocused(moved.root, "chat-1", {} as Element, body);
		keepChatFocused(moved.root, null, body, body);
		keepChatFocused(null, "chat-1", body, body);
		expect(moved.focused()).toBe(1);
	});
});
