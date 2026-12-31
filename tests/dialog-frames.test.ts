import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createMockEngine } from "../src/mainview/engine/mock";
import { type AppStore, createAppStore } from "../src/mainview/store/store";
import { DIALOG_KINDS, type DialogFrames, readDialogFrames, salvageDialogFrames, sameDialogFrames, sameFrame, withDialogFrame, writeDialogFrames } from "../src/shared/dialog-frames";
import type { Engine } from "../src/shared/engine";
import { type Preferences, readPreferences, writePreferences } from "../src/shared/preferences";

/**
 * Where each kind of dialog was left (issue 838), without a window: what is
 * read from the settings file, and what the store keeps once "Remember each
 * dialog's size and place" is on. The pull back into a smaller window and
 * what a drag leaves to remember are in dialog-frame.test.ts, and all of it in
 * a browser is in dialog-remember-browser.test.ts.
 */

const SETTINGS = { left: 40, top: 30, width: 900, height: 600 };
const DONE = { left: 200, top: 100, width: null, height: null };

describe("the frames in the settings file", () => {
	test("are read back as they were written, by kind", () => {
		const frames: DialogFrames = { settings: SETTINGS, "done-worktree": DONE };
		expect(readDialogFrames(JSON.parse(JSON.stringify(writeDialogFrames(frames))))).toEqual(frames);
		expect(readDialogFrames({})).toEqual({});
	});

	test("are whole pixels", () => {
		expect(readDialogFrames({ settings: { left: 1.4, top: 2.6, width: 500.5, height: null } })).toEqual({ settings: { left: 1, top: 3, width: 501, height: null } });
	});

	test("are refused whole when one cannot be read, and the file keeps the others", () => {
		const unreadable: unknown[] = [null, 7, [], { ...SETTINGS, left: "40" }, { ...SETTINGS, top: Number.NaN }, { ...SETTINGS, width: 0 }, { ...SETTINGS, width: 0.4 }, { ...SETTINGS, height: "tall" }, { left: 1, top: 1 }];
		for (const bad of unreadable) {
			expect(readDialogFrames({ settings: bad, "done-worktree": DONE })).toBeUndefined();
			expect(salvageDialogFrames({ settings: bad, "done-worktree": DONE })).toEqual({ "done-worktree": DONE });
		}
		expect(readDialogFrames([])).toBeUndefined();
		expect(salvageDialogFrames("frames")).toBeUndefined();
	});

	test("of a kind this version does not know are left out", () => {
		expect(readDialogFrames({ settings: SETTINGS, later: DONE })).toBeUndefined();
		expect(readPreferences({ dialogFrames: { settings: SETTINGS, later: DONE } }).dialogFrames).toEqual({ settings: SETTINGS });
	});

	test("come back with the other preferences after a restart, with none kept at first", () => {
		const saved = { ...readPreferences({}), rememberDialogs: true, dialogFrames: { settings: SETTINGS } };
		expect(readPreferences(JSON.parse(JSON.stringify(writePreferences(saved))))).toMatchObject({ rememberDialogs: true, dialogFrames: { settings: SETTINGS } });
		expect(readPreferences({})).toMatchObject({ rememberDialogs: true, dialogFrames: {} });
	});
});

describe("one kind's frame", () => {
	test("is put in or taken out, and the other kinds stay", () => {
		const both = withDialogFrame({ settings: SETTINGS }, "done-worktree", DONE);
		expect(both).toEqual({ settings: SETTINGS, "done-worktree": DONE });
		expect(withDialogFrame(both, "settings", null)).toEqual({ "done-worktree": DONE });
	});

	test("is compared in every part", () => {
		expect(sameFrame(null, null)).toBe(true);
		expect(sameFrame(SETTINGS, null)).toBe(false);
		expect(sameFrame(SETTINGS, { ...SETTINGS })).toBe(true);
		for (const part of ["left", "top", "width", "height"] as const) expect(sameFrame(SETTINGS, { ...SETTINGS, [part]: 1 })).toBe(false);
		expect(sameDialogFrames({ settings: SETTINGS }, { settings: { ...SETTINGS } })).toBe(true);
		expect(sameDialogFrames({ settings: SETTINGS }, { "done-worktree": SETTINGS })).toBe(false);
	});
});

describe("the store", () => {
	/** Start a store, and wait until it has read the preferences. */
	const start = (store: AppStore) => new Promise<void>(read => {
		const stop = store.subscribe(() => {
			if (store.getState().preferencesAtStart === null) return;
			stop();
			read();
		});
		store.start();
	});

	async function started(engine = createMockEngine()) {
		const store = createAppStore(engine);
		await start(store);
		return { engine, store };
	}

	/** A store with the switch in Settings on. */
	async function remembering() {
		const { engine, store } = await started();
		await store.savePreferences({ rememberDialogs: true });
		return { engine, store };
	}

	test("remembers nothing while the switch is off, and has the frames again once it is on", async () => {
		const { store } = await started();
		expect(store.remembersDialogs()).toBe(true);
		await store.savePreferences({ rememberDialogs: false });
		await store.keepDialogFrame("settings", SETTINGS);
		expect(store.getState().preferences.dialogFrames).toEqual({});
		await store.savePreferences({ rememberDialogs: true });
		await store.keepDialogFrame("settings", SETTINGS);
		await store.savePreferences({ rememberDialogs: false });
		expect(store.dialogFrame("settings")).toBeNull();
		await store.keepDialogFrame("settings", null);
		await store.savePreferences({ rememberDialogs: true });
		expect(store.dialogFrame("settings")).toEqual(SETTINGS);
	});

	test("remembers each kind on its own, and another run has them", async () => {
		const { engine, store } = await remembering();
		expect(store.dialogFrame("settings")).toBeNull();
		// The second starts before the first is answered, and keeps it.
		await Promise.all([store.keepDialogFrame("settings", SETTINGS), store.keepDialogFrame("done-worktree", DONE)]);
		expect(store.getState().preferences.dialogFrames).toEqual({ settings: SETTINGS, "done-worktree": DONE });
		expect(store.dialogFrame("new-worktree")).toBeNull();
		const again = await started(engine);
		expect(again.store.dialogFrame("settings")).toEqual(SETTINGS);
		expect(again.store.dialogFrame("done-worktree")).toEqual(DONE);
	});

	test("has a frame at once, before its save answers", async () => {
		const { store } = await remembering();
		const saving = store.keepDialogFrame("settings", SETTINGS);
		expect(store.dialogFrame("settings")).toEqual(SETTINGS);
		await saving;
	});

	test("forgets one kind on a reset", async () => {
		const { store } = await remembering();
		await store.keepDialogFrame("settings", SETTINGS);
		await store.keepDialogFrame("done-worktree", DONE);
		await store.keepDialogFrame("settings", null);
		expect(store.getState().preferences.dialogFrames).toEqual({ "done-worktree": DONE });
	});

	test("goes back to what was saved when a save fails, and says so", async () => {
		const { engine, store } = await remembering();
		await store.keepDialogFrame("settings", SETTINGS);
		engine.failPreferenceSaves("The disk is full.");
		await store.keepDialogFrame("settings", null);
		expect(store.dialogFrame("settings")).toEqual(SETTINGS);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual(["Could not remember the dialog's size and place. The disk is full."]);
	});

	/** A store over an engine whose answer to a read or a save is `parts`, with what it was asked to save. */
	function watched(parts: Partial<Engine>) {
		const saves: Partial<Preferences>[] = [];
		const engine = { ...createMockEngine(), ...parts };
		const store = createAppStore({ ...engine, savePreferences: (...args) => {
			saves.push(args[0]);
			return engine.savePreferences(...args);
		} });
		return { saves, store };
	}
	const loadPreferences = async () => readPreferences({ rememberDialogs: true });

	test("saves nothing when nothing changed, nor before the preferences were read", async () => {
		const { saves, store } = watched({ loadPreferences });
		await store.keepDialogFrame("settings", SETTINGS);
		await start(store);
		await store.keepDialogFrame("settings", null);
		expect(saves).toEqual([]);
		await store.keepDialogFrame("settings", SETTINGS);
		expect(saves).toEqual([{ dialogFrames: { settings: SETTINGS } }]);
	});

	test("saves nothing over preferences that could not be read", async () => {
		const { saves, store } = watched({ loadPreferences: async () => { throw new Error("No answer."); } });
		await start(store);
		await store.keepDialogFrame("settings", SETTINGS);
		expect(saves).toEqual([]);
	});
});

describe("every kind", () => {
	test("is one dialog's in the source, so no two share a size and place", () => {
		const root = join(import.meta.dir, "../src/mainview/components");
		const source = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(file => file.endsWith(".tsx")).map(file => readFileSync(join(root, file), "utf8")).join("\n");
		// Passed to the shared hook, to a dialog's frame, or New worktree's own by default.
		const used = [...source.matchAll(/\{ kind: "([a-z-]+)", dialog\b|<(?:OperationDialog|CleanUpFrame|WorktreeDialogFrame|ConflictsDialog)\s+kind="([a-z-]+)"|\{ kind = "([a-z-]+)"/g)].map(match => match[1] ?? match[2] ?? match[3]);
		expect(used.sort()).toEqual([...DIALOG_KINDS].sort());
	});
});
