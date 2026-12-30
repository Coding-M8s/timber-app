import { describe, expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import type { PersonalChop } from "../src/shared/chops";

const TIMBER = "/work/timber";
const settle = async () => {
	for (let round = 0; round < 10; round += 1) await Bun.sleep(0);
};
const chop = (name: string): PersonalChop => ({ name, kind: "command", text: "true", description: "", agent: null, repository: null, sound: null });

async function startedStore(engine = createMockEngine()) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	const worktree = store.getState().repositories[0]!.worktrees[1]!.path;
	/** Straight to the engine, as the palette, a worktree's menu, or a phone ends up asking it. */
	const run = async (name: string) => {
		const result = await engine.runChop({ repository: TIMBER, worktree, chop: name, cols: 80, rows: 24 });
		await settle();
		return result.outcome;
	};
	return { engine, store, run, saved: () => store.getState().preferences.recentChops };
}

describe("remembering the chops that ran", () => {
	test("wherever one was run from, the last first and once; one that waits for approval did not run", async () => {
		const { store, run, saved } = await startedStore();
		await store.savePreferences({ chops: [chop("Lint"), chop("Build")] });
		expect(await run("Lint")).toBe("opened");
		expect(await run("Build")).toBe("opened");
		expect(saved()).toEqual({ [TIMBER]: ["Build", "Lint"] });
		await run("lint");
		expect(saved()).toEqual({ [TIMBER]: ["Lint", "Build"] });
		expect(await run("Test")).toBe("needs-approval");
		expect(saved()).toEqual({ [TIMBER]: ["Lint", "Build"] });
		expect(store.getState().shownFirst.recentChops).toBeUndefined();
	});

	test("a group opened or closed is kept for its repository", async () => {
		const { store } = await startedStore();
		store.setChopGroupOpen(TIMBER, "deploy", true);
		store.setChopGroupOpen("/work/other", "deploy", false);
		expect(store.getState().layout.chopGroups).toEqual({ [TIMBER]: { deploy: true }, "/work/other": { deploy: false } });
	});
});
