import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { editProblem, editedRunText, runChopListStep, runChopPlace } from "../src/mainview/components/run-chop-dialog-parts";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { runChopModel } from "../src/mainview/run-chop-format";
import { createAppStore } from "../src/mainview/store/store";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const FEATURE = sampleRepositories[0]!.worktrees[1]!;

/** A store with the feature worktree selected and a command and a prompt saved as personal chops. */
async function chopStore() {
	const store = createAppStore(createMockEngine(), () => () => {});
	store.start();
	await settle();
	expect(await store.savePreferences({
		chops: [
			{ name: "Typecheck", kind: "command", text: "bun run typecheck && bun run typecheck:desktop", description: "", agent: null, repository: null, sound: null },
			{ name: "Ask", kind: "prompt", text: "Write the tests.\nThen run them.", description: "", agent: null, repository: null, sound: null },
		],
	})).toMatchObject({ outcome: "saved" });
	store.select(FEATURE.id);
	await store.readChops(TIMBER);
	await settle();
	return store;
}

describe("the keys of the chop search box", () => {
	test("Enter runs and Ctrl+Enter edits, whatever the list", () => {
		expect(runChopListStep("run", "Enter", "", 0, -1)).toEqual({ kind: "run" });
		expect(runChopListStep("edit", "Enter", "ty", 3, 1)).toEqual({ kind: "edit" });
	});

	test("Tab and Shift+Tab change the filter forward and back", () => {
		expect(runChopListStep("next-filter", "Tab", "", 3, 0)).toEqual({ kind: "filter", back: false });
		expect(runChopListStep("previous-filter", "Tab", "", 3, 0)).toEqual({ kind: "filter", back: true });
	});

	test("arrows move the highlight, and Home and End move it only while the box is empty", () => {
		expect(runChopListStep(null, "ArrowDown", "ty", 3, 0)).toEqual({ kind: "move", index: 1 });
		expect(runChopListStep(null, "End", "", 3, 0)).toEqual({ kind: "move", index: 2 });
		expect(runChopListStep(null, "End", "ty", 3, 0)).toBeNull();
		expect(runChopListStep(null, "Home", "ty", 3, 2)).toBeNull();
	});

	test("other keys, and any key over an empty list, are the box's own", () => {
		expect(runChopListStep(null, "a", "", 3, 0)).toBeNull();
		expect(runChopListStep(null, "ArrowDown", "", 0, -1)).toBeNull();
	});
});

describe("where a chop runs", () => {
	test("needs both the listed repository and a selected worktree", () => {
		expect(runChopPlace(TIMBER, { repository: TIMBER, worktree: FEATURE.id })).toEqual({ repository: TIMBER, worktree: FEATURE.id });
		expect(runChopPlace(null, { repository: TIMBER, worktree: FEATURE.id })).toBeNull();
		expect(runChopPlace(TIMBER, null)).toBeNull();
	});
});

describe("editing a chop's text for one run", () => {
	test("unchanged text runs the chop as saved, and changed text runs as edited", async () => {
		const store = await chopStore();
		const row = runChopModel(store.getState(), "", "all").rows.find(candidate => candidate.chop.name === "Typecheck")!;
		expect(editedRunText({ row, text: row.chop.text })).toBeUndefined();
		expect(editedRunText({ row, text: "bun run typecheck" })).toBe("bun run typecheck");
	});

	test("blank text says what to type only once a run was tried", async () => {
		const store = await chopStore();
		const rows = runChopModel(store.getState(), "", "all").rows;
		const command = rows.find(candidate => candidate.chop.kind === "command")!;
		const prompt = rows.find(candidate => candidate.chop.kind === "prompt")!;
		expect(editProblem({ row: command, text: "  ", tried: false })).toBeNull();
		expect(editProblem({ row: command, text: "bun test", tried: true })).toBeNull();
		expect(editProblem({ row: command, text: "  ", tried: true })).toBe("Type the command.");
		expect(editProblem({ row: prompt, text: "", tried: true })).toBe("Type the prompt.");
	});
});

describe("the chop search as drawn", () => {
	test("lists the chops, the first highlighted with its whole text under the list", async () => {
		const store = await chopStore();
		store.toggleRunChop();
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain('aria-label="Run a chop"');
		expect(markup).toContain('role="listbox"');
		expect(markup).toContain(">Typecheck<");
		expect(markup).toContain(">Ask<");
		expect(markup).toContain('class="palette-row run-chop-row active"');
		expect(markup).toContain('<kbd class="palette-shortcut">Enter</kbd>');
		expect(markup).toContain('class="run-chop-preview"');
	});
});
