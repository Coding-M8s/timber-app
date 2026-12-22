import { expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";

/** Issue 1161: when the window says that a session is used here, over the mock engine. */

const TIMBER = "/work/timber";
const settle = async () => {
	for (let round = 0; round < 16; round++) await Bun.sleep(0);
};

test("use of a session is told only while a phone has its width, and once more after the phone went", async () => {
	const engine = createMockEngine();
	const told: string[] = [];
	const { terminalUsed } = engine;
	engine.terminalUsed = id => {
		told.push(id);
		terminalUsed(id);
	};
	const store = createAppStore(engine);
	store.start();
	await settle();
	const opened = await engine.openTerminal({ repository: TIMBER, worktree: TIMBER, cols: 100, rows: 30 });
	if (opened.outcome !== "opened") throw new Error(opened.outcome);
	const { id } = opened.session;
	await settle();
	store.useTerminal(id);
	engine.widenTerminal(id, 140);
	await settle();
	store.useTerminal(id);
	expect(told).toEqual([]);

	engine.widenTerminal(id, 51, true);
	await settle();
	store.useTerminal(id);
	await settle();
	expect(told).toEqual([id]);
	expect(engine.terminalSize(id)).toEqual({ cols: 100, rows: 30 });

	// The phone lost its connection: one use after it is told, so the phone does not take the width as it comes back.
	engine.widenTerminal(id, 51, true);
	await settle();
	engine.widenTerminal(id, null);
	await settle();
	told.length = 0;
	store.useTerminal(id);
	store.useTerminal(id);
	expect(told).toEqual([id]);
});
