import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { handleWaitingKey } from "../src/mainview/components/WaitingShortcut";
import { CHOPS_OFF_NOTE, ShortcutsSectionView, TERMINAL_FIND_NOTE, TERMINAL_NOTE, fixedKeys, pressedShortcutChange, pressedShortcutProblem, resetShortcutChange } from "../src/mainview/components/settings/ShortcutsSection";
import { shortcutGroups } from "../src/shared/shortcuts";
import { takesChangesPanelKey } from "../src/mainview/changes-panel-format";
import { takesChopsPanelKey } from "../src/mainview/chops-panel-format";
import { createMockEngine } from "../src/mainview/engine/mock";
import { takesFilesPanelKey } from "../src/mainview/files-panel-format";
import { sidePanelButtonHint } from "../src/mainview/side-panel-format";
import { paletteHint, takesPaletteKey } from "../src/mainview/palette";
import { SETTINGS_NAV_GROUPS, SETTINGS_SECTION_LABELS } from "../src/mainview/shell";
import { createAppStore } from "../src/mainview/store/store";
import { terminalLeavesToApp } from "../src/mainview/terminal-app-keys";
import { sessionKey } from "../src/mainview/terminal-format";
import { waitingHint } from "../src/mainview/waiting";
import { type Chord, DEFAULT_SHORTCUTS, SHORTCUT_IDS, type ShortcutSettings, shortcutChord } from "../src/shared/shortcuts";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const chord = (key: string) => ({ type: "keydown", key, ctrlKey: true, shiftKey: true, metaKey: false, altKey: false });
/** The key press a chord is, as Linux and Windows send it: a digit by its physical key, typing its symbol with Shift. */
const press = (text: Chord, mac = false) => {
	const found = /^Ctrl\+(Shift\+)?(.)$/.exec(text)!;
	const shiftKey = found[1] !== undefined;
	const last = found[2]!;
	const digit = /[0-9]/.test(last);
	const key = digit ? (shiftKey ? ")!@#$%^&*("[Number(last)]! : last) : shiftKey ? last : last.toLowerCase();
	return { type: "keydown", key, code: digit ? `Digit${last}` : `Key${last}`, ctrlKey: !mac, shiftKey, metaKey: mac, altKey: false };
};

async function startedStore() {
	const engine = createMockEngine();
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { engine, store };
}

const view = (shortcuts: ShortcutSettings, more: { useChops?: boolean; mac?: boolean; canSave?: boolean; ctrlCopyPaste?: boolean; terminalFind?: boolean } = {}) => renderToStaticMarkup(
	<ShortcutsSectionView
		mac={more.mac ?? false} shortcuts={shortcuts} useChops={more.useChops ?? true} ctrlCopyPaste={more.ctrlCopyPaste ?? false} terminalFind={more.terminalFind ?? false} canSave={more.canSave ?? false} save={{ state: "idle" }} onChange={() => {}} onSave={() => {}}
	/>,
);

describe("Settings, Shortcuts", () => {
	test("is listed under Workflow, after Chops", () => {
		expect(SETTINGS_SECTION_LABELS.shortcuts).toBe("Shortcuts");
		expect(SETTINGS_NAV_GROUPS.find(group => group.label === "Workflow")?.sections).toEqual(["editor", "agents", "orchestration", "multiplexers", "chops", "shortcuts", "phone", "computers", "speech"]);
	});

	test("lists every app shortcut with its key as set, and Reset only for one that is not its default", () => {
		const markup = view({ palette: "Ctrl+Shift+O", "run-chop": "Ctrl+Shift+R" });
		for (const label of ["Open the command palette", "Show the next session that needs you", "Go to the session chips from a terminal", "Show or hide the files", "Show or hide the changes", "Show or hide the chops panel", "Search and run a chop",
			"New worktree in the selected worktree&#x27;s repository", "New terminal session in the selected worktree", "New agent session in the selected worktree, with the default agent", "Open Settings"]) {
			expect(markup).toContain(label);
		}
		for (const keys of ["Ctrl+N", "Ctrl+T", "None", "Ctrl+,"]) expect(markup).toContain(`value="${keys}"`);
		// The agent session has no key until one is set.
		expect(markup).toContain("No key by default. Press one to set it.");
		for (const keys of ["Ctrl+Shift+O", "Ctrl+Shift+J", "Ctrl+Shift+S", "Ctrl+Shift+E", "Ctrl+Shift+G", "Ctrl+Shift+K", "Ctrl+Shift+R"]) expect(markup).toContain(`value="${keys}"`);
		expect(markup).toContain("Reset Open the command palette to Ctrl+Shift+P");
		expect(markup).toContain("Reset Search and run a chop to Ctrl+Shift+T");
		expect(markup).toContain("The default is Ctrl+Shift+P.");
		expect(markup).not.toContain("Reset Show or hide the files");
		expect(markup.match(/>Reset</g)?.length).toBe(2);
	});

	test("a shortcut with no default key shows the key set, and Reset gives it none again", () => {
		const markup = view({ "new-agent-session": "Ctrl+Shift+A" });
		expect(markup).toContain('value="Ctrl+Shift+A"');
		expect(markup).toContain("Reset New agent session in the selected worktree, with the default agent to no key");
		expect(markup).toContain("The default is no key.");
		expect(view({ "new-agent-session": "Ctrl+Shift+A" }, { mac: true })).toContain('value="Cmd+Shift+A"');
	});

	test("the Terminal group says when its key works: only while finding is on in Settings, Terminal (issue 1126)", () => {
		expect(view({})).toContain('value="Ctrl+F"');
		expect(view({})).toContain("Until then the program in a terminal gets the key.");
		expect(view({}, { terminalFind: true })).toContain(TERMINAL_FIND_NOTE);
		expect(view({}, { terminalFind: true })).not.toContain("Until then the program");
	});

	test("names the keys with Cmd on macOS", () => {
		const markup = view({}, { mac: true });
		expect(markup).toContain('value="Cmd+Shift+P"');
		expect(markup).toContain("Cmd+C and Cmd+V");
	});

	test("sets the keys in groups, General, Panels, Terminal, Sidebar, New, Chops, and Fixed keys, each shortcut in exactly one", () => {
		expect(shortcutGroups(true).map(group => [group.title, [...group.ids]])).toEqual([
			["General", ["palette", "quick-open", "search-files", "settings", "next-waiting", "next-working", "session-chips"]],
			["Panels", ["files-panel", "changes-panel", "bots-panel", "workflows-panel", "containers-panel"]],
			["Terminal", ["terminal-find"]],
			["Sidebar", ["hide-snoozed"]],
			["New", ["new-worktree", "new-terminal", "new-agent-session"]],
			["Chops", ["chops-panel", "run-chop"]],
		]);
		// A shortcut added later cannot go missing from Settings.
		const grouped = shortcutGroups(true).flatMap(group => group.ids);
		expect([...grouped].sort()).toEqual([...SHORTCUT_IDS].sort());
		expect(new Set(grouped).size).toBe(grouped.length);
		const markup = view({});
		const titles = [...markup.matchAll(/class="settings-group-title">([^<]*)</g)].map(found => found[1]);
		expect(titles).toEqual(["General", "Panels", "Terminal", "Sidebar", "New", "Chops", "Fixed keys"]);
		// Each field follows its group's heading, in the group's order.
		const order = [...markup.matchAll(/data-shortcut="([^"]*)"/g)].map(found => found[1]);
		expect(order).toEqual(grouped);
		expect(markup).not.toContain("timber-block-title");
		expect(markup).not.toContain("Keys that stay as they are");
	});

	test("does not list the chop shortcuts while Use chops is off, and says where they went in the Chops group", () => {
		expect(shortcutGroups(false).find(group => group.title === "Chops")?.ids).toEqual([]);
		const markup = view({}, { useChops: false });
		expect(markup).not.toContain("Search and run a chop");
		expect(markup).not.toContain("Show or hide the chops panel");
		expect(markup).toContain("Open the command palette");
		expect(markup.split(CHOPS_OFF_NOTE).length - 1).toBe(1);
		// The note is the Chops group's line, with no empty panel under it.
		expect(markup).toMatch(new RegExp(`>Chops</h4><p [^>]*class="settings-group-text">${RegExp.escape(CHOPS_OFF_NOTE)}</p></div></div>`));
		expect(view({})).not.toContain(CHOPS_OFF_NOTE);
	});

	test("says a shortcut is Ctrl and a letter or digit in two sentences, and once that each is taken from a terminal program too", () => {
		const markup = view({});
		expect(markup).toContain("each Ctrl and a letter or digit, with or without Shift, or Ctrl and a comma. To change one, focus its field and press the new key; a key that is taken is refused with the reason.");
		expect(markup).not.toContain("a terminal included");
		expect(markup.split(TERMINAL_NOTE).length - 1).toBe(1);
		expect(markup).not.toContain("It works in a terminal too");
		// The note is General's line, which the group is described by.
		expect(markup).toMatch(new RegExp(`>General</h4><p [^>]*class="settings-group-text">${RegExp.escape(TERMINAL_NOTE)}</p>`));
		expect(markup).toContain("The default.</span>");
		expect(view({}, { mac: true })).toContain("each Cmd and a letter or digit, with or without Shift, or Cmd and a comma.");
		expect(view({ "run-chop": "Ctrl+R" })).toContain('value="Ctrl+R"');
		expect(view({ "run-chop": "Ctrl+R" }, { mac: true })).toContain('value="Cmd+R"');
	});

	test("a pressed key is refused with the reason, or taken", () => {
		const context = { mac: false, useChops: true };
		expect(pressedShortcutProblem(press("Ctrl+R"), "run-chop", {}, context)).toBeNull();
		expect(pressedShortcutProblem(press("Ctrl+T"), "run-chop", {}, context)).toBe("Ctrl+T already opens a new terminal session. Change that one first.");
		expect(pressedShortcutProblem(press("Ctrl+,"), "run-chop", {}, context)).toBe("Ctrl+, already opens Settings. Change that one first.");
		expect(pressedShortcutProblem(press("Ctrl+Shift+A"), "new-agent-session", {}, context)).toBeNull();
		expect(pressedShortcutProblem(press("Ctrl+N"), "new-agent-session", {}, context)).toBe("Ctrl+N already opens New worktree. Change that one first.");
		expect(pressedShortcutProblem(press("Ctrl+5"), "run-chop", {}, context)).toBeNull();
		expect(pressedShortcutProblem(press("Ctrl+Shift+T"), "run-chop", {}, context)).toBeNull();
		expect(pressedShortcutProblem(press("Ctrl+C"), "run-chop", {}, context)).toBe("Ctrl+C stops the program in a terminal, so it cannot be the key that searches and runs a chop.");
		expect(pressedShortcutProblem(press("Ctrl+Shift+P"), "run-chop", {}, context)).toBe("Ctrl+Shift+P already opens the command palette. Change that one first.");
		expect(pressedShortcutProblem({ ...press("Ctrl+C"), key: "/", code: "Slash" }, "run-chop", {}, context)).toBe("Ctrl+/ comments or uncomments a line in the text editor, so it cannot be a shortcut.");
		// On AZERTY, Ctrl and the 6 key types Ctrl+-, which zooms out.
		expect(pressedShortcutProblem({ ...press("Ctrl+6"), key: "-" }, "run-chop", {}, context)).toBe("On this keyboard Ctrl+6 zooms out, so it cannot be the key that searches and runs a chop.");
		// A zoom key that is no kept chord, as Ctrl+Shift+= types +, says it zooms.
		expect(pressedShortcutProblem({ ...press("Ctrl+C"), key: "+", code: "Equal", shiftKey: true }, "run-chop", {}, context)).toBe("That key zooms in, so it cannot be a shortcut.");
		// The key it has already is no problem.
		expect(pressedShortcutProblem(press("Ctrl+5"), "run-chop", { "run-chop": "Ctrl+5" }, context)).toBeNull();
	});

	test("a press in a field sets the key, says why not, or lets Tab, Escape, and a modifier alone pass", () => {
		const context = { mac: false, useChops: true };
		expect(pressedShortcutChange({ ...press("Ctrl+R"), key: "Tab" }, "run-chop", {}, context)).toBeNull();
		expect(pressedShortcutChange({ ...press("Ctrl+R"), key: "Escape" }, "run-chop", {}, context)).toBeNull();
		expect(pressedShortcutChange({ ...press("Ctrl+R"), key: "Control" }, "run-chop", {}, context)).toBeNull();
		expect(pressedShortcutChange(press("Ctrl+R"), "run-chop", {}, context)).toEqual({ problem: null, next: { "run-chop": "Ctrl+R" } });
		expect(pressedShortcutChange(press("Ctrl+Shift+A"), "new-agent-session", {}, context)).toEqual({ problem: null, next: { "new-agent-session": "Ctrl+Shift+A" } });
		// The key it has already changes nothing.
		expect(pressedShortcutChange(press("Ctrl+Shift+T"), "run-chop", {}, context)).toEqual({ problem: null, next: null });
		expect(pressedShortcutChange(press("Ctrl+T"), "run-chop", {}, context)).toEqual({ problem: "Ctrl+T already opens a new terminal session. Change that one first.", next: null });
	});

	test("Reset goes back to the default, to no key for the agent session, or says why not", () => {
		const context = { mac: false, useChops: true };
		expect(resetShortcutChange("new-agent-session", { "new-agent-session": "Ctrl+Shift+A", palette: "Ctrl+R" }, context)).toEqual({ problem: null, next: { palette: "Ctrl+R" } });
		expect(resetShortcutChange("palette", { palette: "Ctrl+R" }, context)).toEqual({ problem: null, next: {} });
		// Another has the default now.
		expect(resetShortcutChange("new-terminal", { "new-terminal": "Ctrl+Shift+Y", palette: "Ctrl+T" }, context)).toEqual({ problem: "Ctrl+T already opens the command palette. Change that one first.", next: null });
	});

	test("lists the keys that stay as they are, for this platform", () => {
		expect(fixedKeys(false).map(entry => entry.keys).slice(0, 3)).toEqual(["Ctrl+PageUp and Ctrl+PageDown", "Ctrl+Shift+C and Ctrl+Shift+V", "Ctrl+=, Ctrl+-, and Ctrl+0"]);
		// The tab groups' keys follow, as this platform has them.
		expect(fixedKeys(false).map(entry => entry.keys)).toContain("Ctrl+Shift+D");
		expect(fixedKeys(false).map(entry => entry.keys)).toContain("Alt+1 to Alt+9");
		expect(fixedKeys(true).map(entry => entry.keys)).toEqual(expect.arrayContaining(["Cmd+D", "Cmd+Shift+D", "Ctrl+1 to Ctrl+9"]));
		expect(fixedKeys(true).map(entry => entry.keys)).not.toContain("Alt+1 to Alt+9");
		const markup = view({});
		expect(markup).toContain('<dl class="settings-rows shortcut-fixed-list">');
		expect(markup).toContain("These follow the ways of terminals and browsers.");
	});
});

describe("Ctrl+C and Ctrl+V in Fixed keys (issue 901)", () => {
	test("are listed only while they copy and paste in a terminal, and never on macOS", () => {
		const ROW = ">Ctrl+C and Ctrl+V</dt>";
		expect(view({})).not.toContain(ROW);
		expect(view({}, { ctrlCopyPaste: true })).toContain(ROW);
		expect(view({}, { ctrlCopyPaste: true })).toContain(">Ctrl+Shift+C and Ctrl+Shift+V</dt>");
		expect(view({}, { ctrlCopyPaste: true, mac: true })).not.toContain(ROW);
	});
});

describe("the shortcuts as set, over the mock engine", () => {
	test("are saved through the engine, read back on the next start, and a clash is refused", async () => {
		const { engine, store } = await startedStore();
		const moved = { palette: "Ctrl+Shift+Q", "files-panel": "Ctrl+Shift+P" };
		expect(await store.savePreferences({ shortcuts: moved })).toMatchObject({ outcome: "saved" });
		expect((await engine.loadPreferences()).shortcuts).toEqual(moved);
		// A key another has, or a terminal's copy, is refused and nothing changes.
		expect(await store.savePreferences({ shortcuts: { ...moved, "changes-panel": "Ctrl+Shift+Q" } })).toMatchObject({ outcome: "failed" });
		expect(await store.savePreferences({ shortcuts: { "session-chips": "Ctrl+Shift+C" } })).toMatchObject({ outcome: "failed" });
		expect(await store.savePreferences({ shortcuts: { "session-chips": "Ctrl+C" } })).toMatchObject({ outcome: "failed" });
		expect(await store.savePreferences({ shortcuts: { "session-chips": "Ctrl+0" } })).toMatchObject({ outcome: "failed" });
		expect(store.getState().preferences.shortcuts).toEqual(moved);
		// A store started again on the same engine is what a restarted window has.
		const again = createAppStore(engine, () => () => {});
		again.start();
		await settle();
		expect(again.getState().preferences.shortcuts).toEqual(moved);
	});

	test("Ctrl and a letter or a digit, without Shift, is saved, stays set after a restart, and every tooltip and the palette name it", async () => {
		const { engine, store } = await startedStore();
		const moved = { palette: "Ctrl+R", "files-panel": "Ctrl+5", "chops-panel": "Ctrl+Shift+8" };
		expect(await store.savePreferences({ shortcuts: moved })).toMatchObject({ outcome: "saved" });
		expect((await engine.loadPreferences()).shortcuts).toEqual(moved);
		const again = createAppStore(engine, () => () => {});
		again.start();
		await settle();
		expect(again.getState().preferences.shortcuts).toEqual(moved);
		const markup = renderToStaticMarkup(<App store={again} />);
		for (const hint of [paletteHint(false, "Ctrl+R"), sidePanelButtonHint("files", false, false, "Ctrl+5"), sidePanelButtonHint("chops", false, false, "Ctrl+Shift+8")]) expect(markup).toContain(hint);
		expect(paletteHint(true, "Ctrl+R")).toBe("Command palette (Cmd+R)");
		expect(takesPaletteKey(press("Ctrl+R"), again.getState(), false)).toBe(true);
		expect(takesFilesPanelKey(press("Ctrl+5"), again.getState(), false)).toBe(true);
		expect(takesChopsPanelKey(press("Ctrl+Shift+8"), again.getState(), false)).toBe(true);
		expect(takesPaletteKey(press("Ctrl+Shift+P"), again.getState(), false)).toBe(false);
	});

	test("every tooltip names the key as set, and the window takes it and leaves the default it set aside", async () => {
		const { store } = await startedStore();
		const moved = { palette: "Ctrl+Shift+Q", "next-waiting": "Ctrl+Shift+N", "files-panel": "Ctrl+Shift+X", "changes-panel": "Ctrl+Shift+P", "chops-panel": "Ctrl+Shift+L" };
		expect(await store.savePreferences({ shortcuts: moved })).toMatchObject({ outcome: "saved" });
		const state = store.getState();
		const markup = renderToStaticMarkup(<App store={store} />);
		for (const hint of [paletteHint(false, "Ctrl+Shift+Q"), sidePanelButtonHint("files", false, false, "Ctrl+Shift+X"), sidePanelButtonHint("changes", false, false, "Ctrl+Shift+P"), sidePanelButtonHint("chops", false, false, "Ctrl+Shift+L")]) {
			expect(markup).toContain(hint);
		}
		expect(markup).not.toContain("(Ctrl+Shift+E)");
		expect(markup).not.toContain("(Ctrl+Shift+G)");
		// The next session's item shows only with a session to visit; its tooltip is drawn from the same key.
		expect(waitingHint(false, "Ctrl+Shift+N")).toBe("Show next session that needs you or is done (Ctrl+Shift+N)");
		expect(takesPaletteKey(chord("Q"), state, false)).toBe(true);
		expect(takesPaletteKey(chord("P"), state, false)).toBe(false);
		expect(takesChangesPanelKey(chord("P"), state, false)).toBe(true);
		expect(takesChangesPanelKey(chord("G"), state, false)).toBe(false);
		expect(takesFilesPanelKey(chord("X"), state, false)).toBe(true);
		expect(takesFilesPanelKey(chord("E"), state, false)).toBe(false);
		expect(takesChopsPanelKey(chord("L"), state, false)).toBe(true);
		expect(takesChopsPanelKey(chord("K"), state, false)).toBe(false);
	});

	test("the next session's key follows the one set, and the old one reaches the page", () => {
		let jumps = 0;
		const press = (key: string) => {
			let prevented = false;
			const taken = handleWaitingKey({ ...chord(key), repeat: false, preventDefault: () => { prevented = true; } }, () => (jumps += 1, true), false, "Ctrl+Shift+N");
			return { taken, prevented };
		};
		expect(press("N")).toEqual({ taken: true, prevented: true });
		expect(press("J")).toEqual({ taken: false, prevented: false });
		expect(jumps).toBe(1);
	});
});

describe("a focused terminal and the shortcuts as set", () => {
	/** The keys a terminal handles itself: the session chips', and find's (tests/terminal-find.test.ts). */
	const OWN_KEYS: readonly string[] = ["session-chips", "terminal-find"];

	test("leaves each key as set to the app, and sends each default set aside to the program", async () => {
		const { store } = await startedStore();
		// Each moved to a key no default has, so every default is set aside at once.
		const moved: ShortcutSettings = { palette: "Ctrl+E", "quick-open": "Ctrl+Shift+Q", "search-files": "Ctrl+Shift+8", "next-waiting": "Ctrl+Shift+N", "next-working": "Ctrl+Shift+9", "session-chips": "Ctrl+Shift+A", "files-panel": "Ctrl+Shift+X", "changes-panel": "Ctrl+Shift+R", "bots-panel": "Ctrl+Shift+1", "workflows-panel": "Ctrl+Shift+2", "containers-panel": "Ctrl+Shift+6", "chops-panel": "Ctrl+Shift+L", "run-chop": "Ctrl+Shift+Y", "terminal-find": "Ctrl+K",
			"new-worktree": "Ctrl+Shift+7", "new-terminal": "Ctrl+6", "new-agent-session": "Ctrl+Shift+I", "hide-snoozed": "Ctrl+B", settings: "Ctrl+7",
		};
		expect(Object.keys(moved).sort()).toEqual([...SHORTCUT_IDS].sort());
		const before = store.getState();
		// The agent session's key and Hide snoozed worktrees' have no default, so there is none to set aside.
		const keyed = SHORTCUT_IDS.filter(id => !OWN_KEYS.includes(id) && DEFAULT_SHORTCUTS[id] !== null);
		for (const id of keyed) expect(terminalLeavesToApp(press(DEFAULT_SHORTCUTS[id]!), before, false)).toBe(true);
		expect(await store.savePreferences({ shortcuts: moved })).toMatchObject({ outcome: "saved" });
		const state = store.getState();
		const chips = shortcutChord(state.preferences.shortcuts, "session-chips");
		expect(sessionKey(press(chips), false, chips)).toBe("chips");
		expect(sessionKey(press(DEFAULT_SHORTCUTS["session-chips"]), false, chips)).toBeNull();
		for (const id of SHORTCUT_IDS.filter(id => !OWN_KEYS.includes(id))) expect(terminalLeavesToApp(press(shortcutChord(state.preferences.shortcuts, id)!), state, false)).toBe(true);
		for (const id of keyed) expect(terminalLeavesToApp(press(DEFAULT_SHORTCUTS[id]!), state, false)).toBe(false);
	});

	test("leaves Ctrl and a letter or digit, without Shift, to the app once it is a shortcut, and sends it to the program otherwise", async () => {
		const { store } = await startedStore();
		const moved: ShortcutSettings = {
			palette: "Ctrl+O", "quick-open": "Ctrl+4", "search-files": "Ctrl+6", "next-waiting": "Ctrl+K", "next-working": "Ctrl+5", "session-chips": "Ctrl+B", "files-panel": "Ctrl+1", "changes-panel": "Ctrl+Shift+2", "bots-panel": "Ctrl+7", "workflows-panel": "Ctrl+8", "containers-panel": "Ctrl+Shift+1", "chops-panel": "Ctrl+L", "run-chop": "Ctrl+R", "terminal-find": "Ctrl+Shift+L",
			"new-worktree": "Ctrl+J", "new-terminal": "Ctrl+3", "new-agent-session": "Ctrl+I", "hide-snoozed": "Ctrl+9", settings: "Ctrl+U",
		};
		for (const id of SHORTCUT_IDS.filter(id => !OWN_KEYS.includes(id))) expect(terminalLeavesToApp(press(moved[id]!), store.getState(), false)).toBe(false);
		expect(sessionKey(press("Ctrl+B"), false)).toBeNull();
		expect(await store.savePreferences({ shortcuts: moved })).toMatchObject({ outcome: "saved" });
		const state = store.getState();
		for (const id of SHORTCUT_IDS) {
			if (OWN_KEYS.includes(id)) continue;
			expect(terminalLeavesToApp(press(moved[id]!), state, false)).toBe(true);
			expect(terminalLeavesToApp(press(moved[id]!, true), state, true)).toBe(true);
			// On macOS the program keeps Ctrl and the key; the shortcut is Cmd and the key.
			if (!moved[id]!.includes("Shift")) expect(terminalLeavesToApp(press(moved[id]!), state, true)).toBe(false);
		}
		expect(sessionKey(press("Ctrl+B"), false, shortcutChord(state.preferences.shortcuts, "session-chips"))).toBe("chips");
		expect(sessionKey(press("Ctrl+B", true), true, shortcutChord(state.preferences.shortcuts, "session-chips"))).toBe("chips");
		// Keys no shortcut has, such as Ctrl+E, still reach the program.
		expect(terminalLeavesToApp(press("Ctrl+E"), state, false)).toBe(false);
	});
});
