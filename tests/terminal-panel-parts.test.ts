import { describe, expect, test } from "bun:test";
import { chipClassName, chipDescription, chipTabTitle, describeFreshStart, describeSleeping, describeTerminalPanel, keyboardIsFree, newSessionTitle, refocusesNewSession, runCommandKey, savesRename, sessionMenuMoved, sessionMenuPlace, startButtonTitle } from "../src/mainview/components/terminal-panel-parts";
import { type AppState, initialState } from "../src/mainview/store/state";
import type { ChopList, ListedChop } from "../src/shared/chops";
import type { TerminalSession } from "../src/shared/terminal";

const listed = (chops: ListedChop[]): ChopList => ({ outcome: "listed", file: { state: "read" }, path: "/r/.timber/chops.json", chops, overridden: [] });
const chop = (name: string): ListedChop => ({ name, kind: "command", text: `run ${name}`, description: "", agent: null, source: "personal-every", sound: null });
const repository = { path: "/work/app" };
const worktree = { id: "/work/app/.git\0verified\0/work/app-feature" };

const state = (change: Partial<AppState> = {}): AppState => ({ ...initialState, ...change });
const withChops = (useChops: boolean, of = repository.path, names = ["One", "Two", "Three", "Four"]) => state({
	preferences: { ...initialState.preferences, useChops },
	chops: { repository: of, list: listed(names.map(chop)) },
});

describe("the empty pane's start buttons", () => {
	test("name the key that does the same: the shell's, and the default agent's only", () => {
		const keys = { terminal: "Ctrl+T", agent: "Ctrl+Shift+A", defaultAgent: "Codex" };
		expect(startButtonTitle("/work/app", null, keys)).toBe("/work/app (Ctrl+T)");
		expect(startButtonTitle("Start Codex: codex", "Codex", keys)).toBe("Start Codex: codex (Ctrl+Shift+A)");
		expect(startButtonTitle("Start Claude: claude", "Claude", keys)).toBe("Start Claude: claude");
		expect(startButtonTitle("Start Codex: codex", "Codex", { ...keys, agent: undefined })).toBe("Start Codex: codex");
	});
});

describe("what the Workspace tab works out for a worktree", () => {
	test("with nothing going on, nothing closes or starts, and no chops are offered", () => {
		const look = describeTerminalPanel(state(), repository, worktree);
		expect(look).toEqual({
			closingIds: [], starting: false, startingAgent: undefined, offered: null, chops: [], pane: { chops: [], more: false },
			// No agent is saved, and the agent session's key has none until one is set.
			keys: { terminal: "Ctrl+T", agent: undefined, defaultAgent: null },
		});
	});

	test("lists the sessions being closed, and what is starting in this worktree only", () => {
		const look = describeTerminalPanel(state({
			operations: [
				{ kind: "close-terminal", session: "s1" },
				{ kind: "open-terminal", worktree: "elsewhere", agent: "codex" },
				{ kind: "close-terminal", session: "s2" },
				{ kind: "open-terminal", worktree: worktree.id, agent: null },
			] as AppState["operations"],
		}), repository, worktree);
		expect(look.closingIds).toEqual(["s1", "s2"]);
		expect(look.starting).toBe(true);
		expect(look.startingAgent).toBeNull();
	});

	test("offers the repository's own chops: all of them in the menu, a few in the empty pane", () => {
		const look = describeTerminalPanel(withChops(true), repository, worktree);
		expect(look.chops.map(entry => entry.name)).toEqual(["One", "Two", "Three", "Four"]);
		expect(look.pane.chops.map(entry => entry.name)).toEqual(["One", "Two", "Three"]);
		expect(look.pane.more).toBe(true);
		expect(look.offered?.repository).toBe(repository.path);
	});

	test("offers no chops of another repository, nor any with chops turned off", () => {
		const other = describeTerminalPanel(withChops(true, "/work/other"), repository, worktree);
		expect(other.chops).toEqual([]);
		expect(other.offered?.repository).toBe("/work/other");
		const off = describeTerminalPanel(withChops(false), repository, worktree);
		expect(off.chops).toEqual([]);
		expect(off.offered).toBeNull();
	});
});

describe("the tooltip of +", () => {
	test("says why nothing can start first, then what is starting, else where it starts", () => {
		expect(newSessionTitle("The folder is missing.", "codex", "/work/app")).toBe("The folder is missing.");
		expect(newSessionTitle(null, undefined, "/work/app")).toBe("New session in /work/app");
		expect(newSessionTitle(null, null, "/work/app")).not.toBe("New session in /work/app");
		// With the keys as set: the shell's, and the default agent's while it has a key.
		expect(newSessionTitle(null, undefined, "/work/app", { terminal: "Ctrl+T", agent: undefined, defaultAgent: "Codex" })).toBe("New session in /work/app (Ctrl+T for a terminal)");
		expect(newSessionTitle(null, undefined, "/work/app", { terminal: "Cmd+T", agent: "Cmd+Shift+A", defaultAgent: "Codex" })).toBe("New session in /work/app (Cmd+T for a terminal, Cmd+Shift+A for Codex)");
		expect(newSessionTitle(null, undefined, "/work/app", { terminal: "Ctrl+T", agent: "Ctrl+Shift+A", defaultAgent: null })).toBe("New session in /work/app (Ctrl+T for a terminal)");
		expect(newSessionTitle("The folder is missing.", undefined, "/work/app", { terminal: "Ctrl+T", agent: undefined, defaultAgent: null })).toBe("The folder is missing.");
	});
});

describe("a session's chip", () => {
	test("has a class for each way it is marked", () => {
		expect(chipClassName({ selected: false, running: true, unseen: false, closing: false })).toBe("session-chip running");
		expect(chipClassName({ selected: true, running: false, unseen: true, closing: true })).toBe("session-chip selected exited unseen closing");
	});

	test("says Closing while it closes, and has no tooltip while its menu is open", () => {
		const session = { kind: "shell", name: "zsh", state: { kind: "running" }, shell: "/bin/zsh" } as unknown as TerminalSession;
		const open = chipDescription(session, false, false, false);
		expect(chipDescription(session, false, false, true)).toBe(`${open}. Closing`);
		expect(chipTabTitle(open, true)).toBeUndefined();
		expect(chipTabTitle(open, false)).toBe(`${open}. Double-click or F2 renames, Delete closes, a right-click inserts a chop.`);
	});
});

describe("giving the keyboard to New session when the last session goes", () => {
	const element = (name: string) => ({ name }) as unknown as Element;
	const body = element("body");
	const inside = element("inside");
	const outside = element("outside");
	const panel = { contains: (other: Node | null) => other === (inside as unknown as Node) };
	const had = { worktree: "a", had: true };
	const none = { worktree: "a", sessionCount: 0 };

	test("when the keyboard was nowhere, on the page itself, or in the panel", () => {
		expect(refocusesNewSession(had, none, { active: null, body, panel })).toBe(true);
		expect(refocusesNewSession(had, none, { active: body, body, panel })).toBe(true);
		expect(refocusesNewSession(had, none, { active: inside, body, panel })).toBe(true);
	});

	test("not when the keyboard is somewhere else, or the panel is not drawn", () => {
		expect(refocusesNewSession(had, none, { active: outside, body, panel })).toBe(false);
		expect(refocusesNewSession(had, none, { active: inside, body, panel: null })).toBe(false);
	});

	test("only when this worktree's last session went", () => {
		expect(refocusesNewSession({ worktree: "b", had: true }, none, { active: null, body, panel })).toBe(false);
		expect(refocusesNewSession({ worktree: "a", had: false }, none, { active: null, body, panel })).toBe(false);
		expect(refocusesNewSession(had, { worktree: "a", sessionCount: 1 }, { active: null, body, panel })).toBe(false);
	});
});

describe("savesRename", () => {
	test("renames only when saved, with a name that is not blank and not the one it has", () => {
		expect(savesRename(true, "build", "shell")).toBe(true);
		expect(savesRename(false, "build", "shell")).toBe(false);
		expect(savesRename(true, "  ", "shell")).toBe(false);
		expect(savesRename(true, "shell", "shell")).toBe(false);
	});
});

describe("where the + menu opens", () => {
	const wide = { width: 1200, height: 800 };

	test("below +, from its left edge, when the widest menu fits the window", () => {
		expect(sessionMenuPlace({ top: 14, bottom: 40, left: 100, right: 126 }, wide)).toEqual({ top: 44, left: 100, maxHeight: 360 });
	});

	test("near the window's right edge it hangs to the left of +, from its right edge", () => {
		expect(sessionMenuPlace({ top: 44, bottom: 70, left: 400, right: 426 }, { width: 480, height: 800 })).toEqual({ top: 74, right: 54, maxHeight: 360 });
	});

	test("in a narrow window with + near the left, it stays inside the window's edges", () => {
		// The widest it gets here is 80% of 480: 384px. Neither from the left of + nor hanging from its right fits.
		expect(sessionMenuPlace({ top: 44, bottom: 70, left: 127, right: 153 }, { width: 480, height: 800 })).toEqual({ top: 74, left: 88, maxHeight: 360 });
		expect(sessionMenuPlace({ top: 44, bottom: 70, left: 100, right: 126 }, { width: 300, height: 800 })).toEqual({ top: 74, left: 52, maxHeight: 360 });
	});

	test("below, it is never taller than the room left above the window's bottom edge", () => {
		expect(sessionMenuPlace({ top: 474, bottom: 500, left: 100, right: 126 }, { width: 1200, height: 800 })).toEqual({ top: 504, left: 100, maxHeight: 288 });
	});

	test("with too little room below and more above, it opens above +", () => {
		expect(sessionMenuPlace({ top: 506, bottom: 532, left: 100, right: 126 }, { width: 1200, height: 700 })).toEqual({ bottom: 198, left: 100, maxHeight: 360 });
		expect(sessionMenuPlace({ top: 206, bottom: 232, left: 100, right: 126 }, { width: 1200, height: 400 })).toEqual({ bottom: 198, left: 100, maxHeight: 194 });
	});

	test("with too little room either way, it takes the side with more", () => {
		expect(sessionMenuPlace({ top: 100, bottom: 126, left: 100, right: 126 }, { width: 1200, height: 260 })).toEqual({ top: 130, left: 100, maxHeight: 122 });
	});
});

describe("when the + menu closes because + may have moved", () => {
	const button = {} as Node;
	const holds = { contains: (node: Node) => node === button };
	const other = { contains: () => false };

	test("the window changing size closes it", () => {
		expect(sessionMenuMoved("resize", null, button)).toBe(true);
	});

	test("a scroll of something that holds +, such as the chips or the page, closes it", () => {
		expect(sessionMenuMoved("scroll", holds, button)).toBe(true);
	});

	test("a scroll of something else, such as a terminal, the sidebar, or the menu's own list, leaves it open", () => {
		expect(sessionMenuMoved("scroll", other, button)).toBe(false);
		expect(sessionMenuMoved("scroll", null, button)).toBe(false);
		expect(sessionMenuMoved("scroll", holds, null)).toBe(false);
	});
});

describe('the keys of the "+" menu\'s "Run a command" form (issue 1472)', () => {
	test("Escape closes the menu from the field and from Run", () => {
		expect(runCommandKey("Escape", false, true)).toBe("close");
		expect(runCommandKey("Escape", false, false)).toBe("close");
	});

	test("ArrowDown, and Tab past Run, go to the first entry", () => {
		expect(runCommandKey("ArrowDown", false, true)).toBe("entries");
		expect(runCommandKey("Tab", false, false)).toBe("entries");
	});

	test("Shift+Tab from the field leaves the menu", () => {
		expect(runCommandKey("Tab", true, true)).toBe("leave");
	});

	test("Tab between the field and Run, and the keys that type, stay with the form", () => {
		expect(runCommandKey("Tab", false, true)).toBeNull();
		expect(runCommandKey("Tab", true, false)).toBeNull();
		for (const key of ["a", " ", "Enter", "Home", "End", "ArrowUp"]) expect(runCommandKey(key, false, true)).toBeNull();
	});
});

describe("whether a terminal drawn now finds the keyboard free", () => {
	const body = { id: "" };
	test("nowhere, on the page, or on the button that started a session is free", () => {
		expect(keyboardIsFree(null, body, "session-add")).toBe(true);
		expect(keyboardIsFree(body, body, "session-add")).toBe(true);
		expect(keyboardIsFree({ id: "session-add" }, body, "session-add")).toBe(true);
	});

	test("anything else that has it keeps it", () => {
		expect(keyboardIsFree({ id: "" }, body, "session-add")).toBe(false);
		expect(keyboardIsFree({ id: "palette-input" }, body, "session-add")).toBe(false);
	});
});

describe("Start fresh in place of a sleeping session (issue 1221)", () => {
	const agents = [{ name: "Codex", command: "codex" }];
	const found = [{ name: "Codex", command: "codex", lookup: { state: "found" as const, source: "path" as const, path: "/bin/codex" } }];
	const agent = { kind: "agent" as const, agent: "Gone" };

	test("an agent gives way to the repository's default agent, and a terminal or multiplexer to a shell", () => {
		expect(describeFreshStart(agent, agents, found, null, null)).toEqual({ agent: "Codex", off: false, title: "Start a new Codex session here" });
		expect(describeFreshStart({ kind: "multiplexer", multiplexer: "tmux" }, agents, found, null, null)).toEqual({ agent: null, off: false, title: "Start a new shell here" });
	});

	test("with no default agent it is off and says why, never a shell in an agent's place", () => {
		expect(describeFreshStart(agent, [], found, null, null)).toEqual({ agent: null, off: true, title: "No agent is saved in Settings, Agents." });
		expect(describeFreshStart(agent, agents, null, null, null)).toMatchObject({ off: true, title: "The app has not found out yet which agents are installed." });
	});

	test("it is off while the panel starts nothing", () => {
		expect(describeFreshStart({ kind: "terminal" }, agents, found, null, "The folder is missing.")).toEqual({ agent: null, off: true, title: "The folder is missing." });
	});
});

describe("a sleeping chip's words (issue 1221)", () => {
	const chip = { saved: { kind: "agent" as const, agent: "Codex" }, path: "/w" };
	const read = { index: 0, key: "k", name: "Codex", agent: "Codex", program: "codex" as const, what: "Codex, in a new conversation", note: "The saved conversation was not found, so Codex started fresh.", lost: true, command: "codex", problem: null };

	test("a lost conversation is never promised, and until it is read, or when it is there, the chip's words stand", () => {
		expect(describeSleeping(chip, false, read)).toEqual({ title: read.what, note: read.note, lost: true });
		const usual = describeSleeping(chip, false, undefined);
		expect(usual.lost).toBe(false);
		expect(describeSleeping(chip, false, { ...read, lost: false })).toEqual(usual);
	});
});
