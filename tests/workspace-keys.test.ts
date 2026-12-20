import { describe, expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import type { AppState } from "../src/mainview/store/state";
import { runPaletteEntry } from "../src/mainview/palette-run";
import { createAppStore } from "../src/mainview/store/store";
import { terminalLeavesToApp } from "../src/mainview/terminal-app-keys";
import { newWorktreeTitle, withKeys, workspaceShortcutEntry, workspaceShortcutOf } from "../src/mainview/workspace-keys";

/**
 * The keys for New worktree, a new terminal or agent session, and Settings
 * (issue 446), without a window: which press each is, when the app takes
 * it, and what it runs. The keys in a real browser are in
 * workspace-keys-browser.test.ts.
 */

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const press = (key: string, modifiers: { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean } = {}) =>
	({ type: "keydown", key, ctrlKey: modifiers.metaKey ? false : true, shiftKey: false, metaKey: false, altKey: false, ...modifiers });

async function startedStore() {
	const store = createAppStore(createMockEngine(), () => () => {});
	store.start();
	await settle();
	return store;
}

describe("which key a press is, and when the app takes it", () => {
	test("each default is its key, Cmd on macOS, and the agent session has none until one is set", async () => {
		const state = (await startedStore()).getState();
		expect(workspaceShortcutOf(press("n"), state, false)).toBe("new-worktree");
		expect(workspaceShortcutOf(press("t"), state, false)).toBe("new-terminal");
		expect(workspaceShortcutOf(press(","), state, false)).toBe("settings");
		expect(workspaceShortcutOf(press("t", { metaKey: true }), state, true)).toBe("new-terminal");
		// On macOS Ctrl+T is the terminal program's.
		expect(workspaceShortcutOf(press("t"), state, true)).toBeNull();
		expect(workspaceShortcutOf(press("a", { shiftKey: true }), state, false)).toBeNull();
		expect(workspaceShortcutOf(press("e"), state, false)).toBeNull();
	});

	test("a key set in Settings is the one taken, and the default set aside is not", async () => {
		const store = await startedStore();
		await store.savePreferences({ shortcuts: { "new-terminal": "Ctrl+Shift+Y", "new-agent-session": "Ctrl+Shift+A" } });
		const state = store.getState();
		expect(workspaceShortcutOf(press("Y", { shiftKey: true }), state, false)).toBe("new-terminal");
		expect(workspaceShortcutOf(press("A", { shiftKey: true }), state, false)).toBe("new-agent-session");
		expect(workspaceShortcutOf(press("t"), state, false)).toBeNull();
		expect(terminalLeavesToApp(press("t"), state, false)).toBe(false);
		expect(terminalLeavesToApp(press("A", { shiftKey: true }), state, false)).toBe(true);
	});

	test("another dialog or the quit question keeps the key; the dialog a key opens does not", async () => {
		const state = (await startedStore()).getState();
		const settings = { ...state, dialog: { kind: "settings" } } as AppState;
		// A field of Settings, Shortcuts hears Ctrl+N and Ctrl+T, to set them.
		expect(workspaceShortcutOf(press("n"), settings, false)).toBeNull();
		expect(workspaceShortcutOf(press("t"), settings, false)).toBeNull();
		expect(workspaceShortcutOf(press(","), settings, false)).toBe("settings");
		const creating = { ...state, dialog: { kind: "new-worktree", repository: state.selection!.repository, mode: "new" } } as AppState;
		expect(workspaceShortcutOf(press("n"), creating, false)).toBe("new-worktree");
		expect(workspaceShortcutOf(press(","), creating, false)).toBeNull();
		expect(workspaceShortcutOf(press("n"), { ...state, dialog: { kind: "palette" } } as AppState, false)).toBeNull();
		expect(workspaceShortcutOf(press("t"), { ...state, quitRequest: { sessions: [] } } as unknown as AppState, false)).toBeNull();
	});

	test("a focused terminal leaves the key to the app even while it can do nothing, so the program never gets it", async () => {
		const state = (await startedStore()).getState();
		const worktree = state.selection!.worktree;
		const starting = { ...state, operations: [{ kind: "open-terminal", worktree, agent: null }] } as AppState;
		expect(terminalLeavesToApp(press("t"), starting, false)).toBe(true);
		expect(workspaceShortcutEntry("new-terminal", starting, false)).toBeNull();
		// Its dialog just opened: the same key is still the app's.
		expect(terminalLeavesToApp(press(","), { ...state, dialog: { kind: "settings" } } as AppState, false)).toBe(true);
		expect(terminalLeavesToApp(press("t"), { ...state, selection: null } as AppState, false)).toBe(true);
	});
});

describe("what a key runs", () => {
	test("each runs its palette row: New worktree for the selected worktree's repository, a shell or the default agent there, and Settings", async () => {
		const state = (await startedStore()).getState();
		const { repository, worktree } = state.selection!;
		expect(workspaceShortcutEntry("new-worktree", state, false)?.action).toEqual({ kind: "dialog", request: { kind: "new-worktree", repository, mode: "new" } });
		expect(workspaceShortcutEntry("new-terminal", state, false)?.action).toMatchObject({ kind: "terminal", repository, worktree, agent: null });
		// The repository names no agent, so the first saved one found.
		expect(workspaceShortcutEntry("new-agent-session", state, false)?.action).toMatchObject({ kind: "terminal", repository, worktree, agent: "Claude Code" });
		expect(workspaceShortcutEntry("new-agent-session", { ...state, repositoryAgents: { [repository]: "Codex" } }, false)?.action).toMatchObject({ agent: "Codex" });
		expect(workspaceShortcutEntry("settings", state, false)?.action).toEqual({ kind: "dialog", request: { kind: "settings" } });
	});

	test("with no worktree selected, no repository, or Timber not ready, a key that needs one does nothing; Settings still opens", async () => {
		const state = (await startedStore()).getState();
		const none = { ...state, selection: null } as AppState;
		for (const id of ["new-worktree", "new-terminal", "new-agent-session"] as const) {
			expect(workspaceShortcutEntry(id, none, false)).toBeNull();
			expect(workspaceShortcutEntry(id, { ...state, repositories: [] }, false)).toBeNull();
			expect(workspaceShortcutEntry(id, { ...state, repositories: state.repositories.map(repository => ({ ...repository, available: false })) } as AppState, false)).toBeNull();
			expect(workspaceShortcutEntry(id, { ...state, timber: null }, false)).toBeNull();
		}
		expect(workspaceShortcutEntry("settings", none, false)).not.toBeNull();
	});

	test("a session does not start where it cannot, and the agent session needs a default agent", async () => {
		const state = (await startedStore()).getState();
		const { repository, worktree } = state.selection!;
		const starting = { ...state, operations: [{ kind: "open-terminal", worktree, agent: null }] } as AppState;
		expect(workspaceShortcutEntry("new-terminal", starting, false)).toBeNull();
		expect(workspaceShortcutEntry("new-agent-session", starting, false)).toBeNull();
		const missing = { ...state, repositories: state.repositories.map(listed => ({ ...listed, worktrees: listed.worktrees.map(candidate => candidate.id === worktree ? { ...candidate, pathExists: false } : candidate) })) } as AppState;
		expect(workspaceShortcutEntry("new-terminal", missing, false)).toBeNull();
		const selected = state.repositories.flatMap(listed => listed.worktrees).find(candidate => candidate.id === worktree)!;
		const removing: AppState = { ...state, removals: [{ repository, worktree: selected, toast: "", status: { kind: "running" } }] };
		expect(workspaceShortcutEntry("new-terminal", removing, false)).toBeNull();
		// No agent saved, none found, or the one the repository names is not saved.
		expect(workspaceShortcutEntry("new-agent-session", { ...state, preferences: { ...state.preferences, agents: [] } }, false)).toBeNull();
		expect(workspaceShortcutEntry("new-agent-session", { ...state, agentLocations: null }, false)).toBeNull();
		expect(workspaceShortcutEntry("new-agent-session", { ...state, repositoryAgents: { [repository]: "Gone" } }, false)).toBeNull();
	});

	test("a key whose dialog is open, or with any dialog open, does nothing", async () => {
		const state = (await startedStore()).getState();
		expect(workspaceShortcutEntry("settings", { ...state, dialog: { kind: "settings" } } as AppState, false)).toBeNull();
		expect(workspaceShortcutEntry("new-worktree", { ...state, dialog: { kind: "new-worktree", repository: state.selection!.repository } } as AppState, false)).toBeNull();
	});

	test("over the store, the key's row opens New worktree and Settings, and starts a shell in the selected worktree", async () => {
		const store = await startedStore();
		const size = () => ({ cols: 80, rows: 24 });
		const { repository, worktree } = store.getState().selection!;
		runPaletteEntry(store, workspaceShortcutEntry("new-worktree", store.getState(), false)!, size);
		expect(store.getState().dialog).toMatchObject({ kind: "new-worktree", repository });
		store.closeDialog();
		runPaletteEntry(store, workspaceShortcutEntry("settings", store.getState(), false)!, size);
		expect(store.getState().dialog).toMatchObject({ kind: "settings" });
		store.closeDialog();
		const before = store.getState().terminals.length;
		runPaletteEntry(store, workspaceShortcutEntry("new-terminal", store.getState(), false)!, size);
		await settle();
		expect(store.getState().terminals.length).toBe(before + 1);
		expect(store.getState().terminals.at(-1)).toMatchObject({ worktree, kind: "terminal", name: "Terminal" });
		expect(store.getState().tab).toBe("workspace");
	});
});

describe("the key that hides the snoozed worktrees (issue 848)", () => {
	test("has no key until one is set, then is taken from the page and a terminal, and runs with nothing selected", async () => {
		const store = await startedStore();
		expect(workspaceShortcutOf(press("B"), store.getState(), false)).toBeNull();
		expect(await store.savePreferences({ shortcuts: { "hide-snoozed": "Ctrl+B" } })).toMatchObject({ outcome: "saved" });
		const state = store.getState();
		expect(workspaceShortcutOf(press("B"), state, false)).toBe("hide-snoozed");
		expect(terminalLeavesToApp(press("B"), state, false)).toBe(true);
		const none = { ...state, selection: null, timber: null } as AppState;
		expect(workspaceShortcutEntry("hide-snoozed", none, false)?.label).toBe("Hide snoozed worktrees");
	});

	test("its row hides the snoozed worktrees, and then says it shows them again", async () => {
		const store = await startedStore();
		const size = () => ({ cols: 80, rows: 24 });
		runPaletteEntry(store, workspaceShortcutEntry("hide-snoozed", store.getState(), false)!, size);
		expect(store.getState().layout.sidebarFilters.hideSnoozed).toBe(true);
		const entry = workspaceShortcutEntry("hide-snoozed", store.getState(), false)!;
		expect(entry.label).toBe("Show snoozed worktrees");
		expect(entry.shortcut).toBeUndefined();
		runPaletteEntry(store, entry, size);
		expect(store.getState().layout.sidebarFilters.hideSnoozed).toBe(false);
	});
});

describe("the tooltips that name the keys", () => {
	test("a key is named at the end, and a shortcut with no key adds nothing", () => {
		expect(withKeys("Settings", "Ctrl+,")).toBe("Settings (Ctrl+,)");
		expect(withKeys("Settings", undefined)).toBe("Settings");
	});

	test("only the selected worktree's repository's New worktree button names the key, as set", async () => {
		const store = await startedStore();
		const state = store.getState();
		const [selected, other] = state.repositories;
		expect(newWorktreeTitle(state, selected!, `New worktree in ${selected!.name}`, false)).toBe(`New worktree in ${selected!.name} (Ctrl+N)`);
		expect(newWorktreeTitle(state, selected!, `New worktree in ${selected!.name}`, true)).toBe(`New worktree in ${selected!.name} (Cmd+N)`);
		expect(newWorktreeTitle(state, other!, `New worktree in ${other!.name}`, false)).toBe(`New worktree in ${other!.name}`);
		await store.savePreferences({ shortcuts: { "new-worktree": "Ctrl+Shift+Y" } });
		expect(newWorktreeTitle(store.getState(), selected!, `New worktree in ${selected!.name}`, false)).toBe(`New worktree in ${selected!.name} (Ctrl+Shift+Y)`);
	});
});
