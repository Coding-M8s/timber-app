import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { handleWaitingKey } from "../src/mainview/components/WaitingShortcut";
import { ShortcutsSectionView, TERMINAL_NOTE, fixedKeys, listedShortcuts, pressedShortcutProblem } from "../src/mainview/components/settings/ShortcutsSection";
import { changesButtonHint, takesChangesPanelKey } from "../src/mainview/changes-panel-format";
import { chopsButtonHint, takesChopsPanelKey } from "../src/mainview/chops-panel-format";
import { createMockEngine } from "../src/mainview/engine/mock";
import { filesButtonHint, takesFilesPanelKey } from "../src/mainview/files-panel-format";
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

const view = (shortcuts: ShortcutSettings, more: { useChops?: boolean; mac?: boolean; canSave?: boolean } = {}) => renderToStaticMarkup(
	<ShortcutsSectionView
		mac={more.mac ?? false} shortcuts={shortcuts} useChops={more.useChops ?? true} canSave={more.canSave ?? false} save={{ state: "idle" }} onChange={() => {}} onSave={() => {}}
	/>,
);

describe("Settings, Shortcuts", () => {
	test("is listed under Workflow, after Chops", () => {
		expect(SETTINGS_SECTION_LABELS.shortcuts).toBe("Shortcuts");
		expect(SETTINGS_NAV_GROUPS.find(group => group.label === "Workflow")?.sections).toEqual(["editor", "agents", "chops", "shortcuts"]);
	});

	test("lists every app shortcut with its key as set, and Reset only for one that is not its default", () => {
		const markup = view({ palette: "Ctrl+Shift+O", "run-chop": "Ctrl+Shift+R" });
		for (const label of ["Open the command palette", "Show the next session that needs you", "Go to the session chips from a terminal", "Show or hide the files", "Show or hide the changes", "Show or hide the chops panel", "Search and run a chop"]) {
			expect(markup).toContain(label);
		}
		for (const keys of ["Ctrl+Shift+O", "Ctrl+Shift+J", "Ctrl+Shift+S", "Ctrl+Shift+E", "Ctrl+Shift+G", "Ctrl+Shift+K", "Ctrl+Shift+R"]) expect(markup).toContain(`value="${keys}"`);
		expect(markup).toContain("Reset Open the command palette to Ctrl+Shift+P");
		expect(markup).toContain("Reset Search and run a chop to Ctrl+Shift+T");
		expect(markup).toContain("The default is Ctrl+Shift+P.");
		expect(markup).not.toContain("Reset Show or hide the files");
		expect(markup.match(/>Reset</g)?.length).toBe(2);
	});

	test("names the keys with Cmd on macOS", () => {
		const markup = view({}, { mac: true });
		expect(markup).toContain('value="Cmd+Shift+P"');
		expect(markup).toContain("Cmd+C and Cmd+V");
	});

	test("does not list the chop shortcuts while Use chops is off, and says where they went", () => {
		expect(listedShortcuts(true)).toEqual([...SHORTCUT_IDS]);
		expect(listedShortcuts(false)).toEqual(["palette", "next-waiting", "session-chips", "files-panel", "changes-panel"]);
		const markup = view({}, { useChops: false });
		expect(markup).not.toContain("Search and run a chop");
		expect(markup).not.toContain("Show or hide the chops panel");
		expect(markup).toContain("Open the command palette");
		expect(markup).toContain("The chop shortcuts are listed here while Use chops is on, in Settings, Chops.");
	});

	test("says a shortcut is Ctrl and a letter or digit, and that each is taken from a terminal program too", () => {
		const markup = view({});
		expect(markup).toContain("each Ctrl and a letter or digit, with or without Shift. They work anywhere in the window, a terminal included.");
		expect(markup.split(TERMINAL_NOTE).length - 1).toBe(SHORTCUT_IDS.length - 1);
		// The session chips' key works only from a terminal, so its field says nothing more.
		expect(markup).toContain("The default.</span>");
		expect(view({}, { mac: true })).toContain("each Cmd and a letter or digit, with or without Shift.");
		expect(view({ "run-chop": "Ctrl+T" })).toContain('value="Ctrl+T"');
		expect(view({ "run-chop": "Ctrl+T" }, { mac: true })).toContain('value="Cmd+T"');
	});

	test("a pressed key is refused with the reason, or taken", () => {
		const context = { mac: false, useChops: true };
		expect(pressedShortcutProblem(press("Ctrl+T"), "run-chop", {}, context)).toBeNull();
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

	test("lists the keys that stay as they are, for this platform", () => {
		expect(fixedKeys(false).map(entry => entry.keys)).toEqual(["Ctrl+PageUp and Ctrl+PageDown", "Ctrl+Shift+C and Ctrl+Shift+V", "Ctrl+=, Ctrl+-, and Ctrl+0"]);
		expect(view({})).toContain("Keys that stay as they are");
	});
});

describe("the shortcuts as set, over the mock engine", () => {
	test("are saved through the engine, read back on the next start, and a clash is refused", async () => {
		const { engine, store } = await startedStore();
		const moved = { palette: "Ctrl+Shift+O", "files-panel": "Ctrl+Shift+P" };
		expect(await store.savePreferences({ shortcuts: moved })).toMatchObject({ outcome: "saved" });
		expect((await engine.loadPreferences()).shortcuts).toEqual(moved);
		// A key another has, or a terminal's copy, is refused and nothing changes.
		expect(await store.savePreferences({ shortcuts: { ...moved, "changes-panel": "Ctrl+Shift+O" } })).toMatchObject({ outcome: "failed" });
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
		const moved = { palette: "Ctrl+T", "files-panel": "Ctrl+5", "chops-panel": "Ctrl+Shift+8" };
		expect(await store.savePreferences({ shortcuts: moved })).toMatchObject({ outcome: "saved" });
		expect((await engine.loadPreferences()).shortcuts).toEqual(moved);
		const again = createAppStore(engine, () => () => {});
		again.start();
		await settle();
		expect(again.getState().preferences.shortcuts).toEqual(moved);
		const markup = renderToStaticMarkup(<App store={again} />);
		for (const hint of [paletteHint(false, "Ctrl+T"), filesButtonHint(false, false, "Ctrl+5"), chopsButtonHint(false, false, "Ctrl+Shift+8")]) expect(markup).toContain(hint);
		expect(paletteHint(true, "Ctrl+T")).toBe("Command palette (Cmd+T)");
		expect(takesPaletteKey(press("Ctrl+T"), again.getState(), false)).toBe(true);
		expect(takesFilesPanelKey(press("Ctrl+5"), again.getState(), false)).toBe(true);
		expect(takesChopsPanelKey(press("Ctrl+Shift+8"), again.getState(), false)).toBe(true);
		expect(takesPaletteKey(press("Ctrl+Shift+P"), again.getState(), false)).toBe(false);
	});

	test("every tooltip names the key as set, and the window takes it and leaves the default it set aside", async () => {
		const { store } = await startedStore();
		const moved = { palette: "Ctrl+Shift+O", "next-waiting": "Ctrl+Shift+N", "files-panel": "Ctrl+Shift+X", "changes-panel": "Ctrl+Shift+P", "chops-panel": "Ctrl+Shift+L" };
		expect(await store.savePreferences({ shortcuts: moved })).toMatchObject({ outcome: "saved" });
		const state = store.getState();
		const markup = renderToStaticMarkup(<App store={store} />);
		for (const hint of [paletteHint(false, "Ctrl+Shift+O"), filesButtonHint(false, false, "Ctrl+Shift+X"), changesButtonHint(false, false, "Ctrl+Shift+P"), chopsButtonHint(false, false, "Ctrl+Shift+L")]) {
			expect(markup).toContain(hint);
		}
		expect(markup).not.toContain("(Ctrl+Shift+E)");
		expect(markup).not.toContain("(Ctrl+Shift+G)");
		// The next session's item shows only with a session to visit; its tooltip is drawn from the same key.
		expect(waitingHint(false, "Ctrl+Shift+N")).toBe("Show next session that needs you or is done (Ctrl+Shift+N)");
		expect(takesPaletteKey(chord("O"), state, false)).toBe(true);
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
	test("leaves each key as set to the app, and sends each default set aside to the program", async () => {
		const { store } = await startedStore();
		// Each moved to a letter no default has, so every default is set aside at once.
		const moved: ShortcutSettings = { palette: "Ctrl+Shift+O", "next-waiting": "Ctrl+Shift+N", "session-chips": "Ctrl+Shift+A", "files-panel": "Ctrl+Shift+X", "changes-panel": "Ctrl+Shift+D", "chops-panel": "Ctrl+Shift+L", "run-chop": "Ctrl+Shift+Y" };
		expect(Object.keys(moved).sort()).toEqual([...SHORTCUT_IDS].sort());
		const before = store.getState();
		for (const id of SHORTCUT_IDS.filter(id => id !== "session-chips")) expect(terminalLeavesToApp(press(DEFAULT_SHORTCUTS[id]), before, false)).toBe(true);
		expect(await store.savePreferences({ shortcuts: moved })).toMatchObject({ outcome: "saved" });
		const state = store.getState();
		for (const id of SHORTCUT_IDS) {
			const set = shortcutChord(state.preferences.shortcuts, id);
			if (id === "session-chips") {
				expect(sessionKey(press(set), false, set)).toBe("chips");
				expect(sessionKey(press(DEFAULT_SHORTCUTS[id]), false, set)).toBeNull();
				continue;
			}
			expect(terminalLeavesToApp(press(set), state, false)).toBe(true);
			expect(terminalLeavesToApp(press(DEFAULT_SHORTCUTS[id]), state, false)).toBe(false);
		}
	});

	test("leaves Ctrl and a letter or digit, without Shift, to the app once it is a shortcut, and sends it to the program otherwise", async () => {
		const { store } = await startedStore();
		const moved: ShortcutSettings = { palette: "Ctrl+T", "next-waiting": "Ctrl+N", "session-chips": "Ctrl+B", "files-panel": "Ctrl+1", "changes-panel": "Ctrl+Shift+2", "chops-panel": "Ctrl+L", "run-chop": "Ctrl+R" };
		for (const id of SHORTCUT_IDS.filter(id => id !== "session-chips")) expect(terminalLeavesToApp(press(moved[id]!), store.getState(), false)).toBe(false);
		expect(sessionKey(press("Ctrl+B"), false)).toBeNull();
		expect(await store.savePreferences({ shortcuts: moved })).toMatchObject({ outcome: "saved" });
		const state = store.getState();
		for (const id of SHORTCUT_IDS) {
			if (id === "session-chips") continue;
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
