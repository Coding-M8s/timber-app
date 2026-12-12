import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import {
	type WorkflowFormDraft, cancelNewWorkflow, changeNewWorkflow, openNewWorkflow, readNewWorkflowAgain, readNewWorkflowDrafts, saveNewWorkflow, setNewWorkflowDraft,
	subscribeNewWorkflows, takeClosedNewWorkflow, typeInNewWorkflow,
} from "../src/mainview/new-workflow";
import { createAppStore } from "../src/mainview/store/store";
import { newWorkflowFields } from "../src/mainview/workflow-settings-format";

/**
 * Add a workflow in the side panel's Workflows view (issue 831) over the
 * mock engine, without a window: opening, typing, saving, and canceling its
 * form, and how it is drawn. The keyboard is in workflows-browser.test.ts.
 */

// Git tracks timber's file, and not api-server's.
const TIMBER = "/work/timber";
const API = "/work/api-server";
const here = () => false;

const settle = async () => {
	for (let round = 0; round < 8; round += 1) await Bun.sleep(0);
};

async function started() {
	const engine = createMockEngine();
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	const saved = async (repository: string) => {
		const read = await engine.readTimberSettings({ scope: "repository", repository });
		return read.outcome === "read" ? read.settings.values.workflows : null;
	};
	return { engine, store, saved };
}

const draftOf = (repository: string) => readNewWorkflowDrafts()[repository];
const formOf = (repository: string) => draftOf(repository) as WorkflowFormDraft;
const named = (name: string) => ({ fields: { ...newWorkflowFields(), name } });

// The forms are kept for the run, so each test leaves none.
afterEach(() => {
	for (const repository of [TIMBER, API]) {
		setNewWorkflowDraft(repository, null);
		takeClosedNewWorkflow(repository);
	}
});

describe("opening the form", () => {
	test("reads the repository's settings once, and keeps what is typed when asked again", async () => {
		const { store } = await started();
		const first = openNewWorkflow(store, TIMBER, here);
		expect(draftOf(TIMBER)).toEqual({ state: "opening" });
		await Promise.all([first, openNewWorkflow(store, TIMBER, here)]);
		expect(draftOf(TIMBER)).toMatchObject({ state: "form", fields: newWorkflowFields(), editTracked: false, takesKeyboard: true });
		typeInNewWorkflow(TIMBER, named("ship"));
		await openNewWorkflow(store, TIMBER, here);
		expect(formOf(TIMBER).fields.name).toBe("ship");
	});

	test("leaves the keyboard where the person took it meanwhile", async () => {
		const { store } = await started();
		await openNewWorkflow(store, TIMBER, () => true);
		expect(formOf(TIMBER).takesKeyboard).toBe(false);
	});

	test("not for a file Timber cannot read, or one that hides every workflow", async () => {
		const { engine, store } = await started();
		engine.breakTimberConfig(API, "Invalid TOML");
		await openNewWorkflow(store, API, here);
		expect(draftOf(API)).toMatchObject({ state: "failed", failure: { diagnostic: "Invalid TOML" } });
		engine.breakTimberConfig(API, null);
		engine.setTimberConfig(API, { workflows: false });
		await openNewWorkflow(store, API, here);
		expect(draftOf(API)).toEqual({ state: "hidden" });
	});
});

describe("saving the form", () => {
	test("adds the workflow, lists it, then closes the form and says once which it added", async () => {
		const { store, saved } = await started();
		await openNewWorkflow(store, API, here);
		typeInNewWorkflow(API, named("ship"));
		await saveNewWorkflow(store, API);
		expect(await saved(API)).toEqual({ ship: { post_create: [] } });
		expect(store.getState().workflowLists[API]).toMatchObject({ ok: true, workflows: [{ name: "ship" }] });
		expect(draftOf(API)).toBeUndefined();
		expect(takeClosedNewWorkflow(TIMBER)).toBeUndefined();
		expect(takeClosedNewWorkflow(API)).toBe("ship");
		expect(takeClosedNewWorkflow(API)).toBeUndefined();
	});

	test("nothing without a form, with no name, or while a tracked file has no say-so", async () => {
		const { store, saved } = await started();
		const before = await saved(TIMBER);
		await saveNewWorkflow(store, TIMBER);
		await openNewWorkflow(store, TIMBER, here);
		await saveNewWorkflow(store, TIMBER);
		typeInNewWorkflow(TIMBER, named("ship"));
		await saveNewWorkflow(store, TIMBER);
		expect(await saved(TIMBER)).toEqual(before);
		typeInNewWorkflow(TIMBER, { editTracked: true });
		await saveNewWorkflow(store, TIMBER);
		expect(Object.keys((await saved(TIMBER)) as object)).toEqual(["review", "triage", "explore", "ship"]);
	});

	test("while it runs, it takes no typing, no cancel, and no second save", async () => {
		const { store, saved } = await started();
		await openNewWorkflow(store, API, here);
		typeInNewWorkflow(API, named("ship"));
		const saving = saveNewWorkflow(store, API);
		expect(formOf(API).outcome.state).toBe("saving");
		typeInNewWorkflow(API, named("other"));
		cancelNewWorkflow(API);
		await Promise.all([saving, saveNewWorkflow(store, API)]);
		expect(await saved(API)).toEqual({ ship: { post_create: [] } });
	});

	test("a field Timber refuses keeps the form and its message while it is corrected", async () => {
		const { store } = await started();
		await openNewWorkflow(store, API, here);
		typeInNewWorkflow(API, { fields: { ...newWorkflowFields(), name: "ship", setup: [" "] } });
		await saveNewWorkflow(store, API);
		typeInNewWorkflow(API, { fields: { ...newWorkflowFields(), name: "ship", setup: ["x"] } });
		expect(formOf(API).outcome).toMatchObject({ state: "invalid", fields: ["workflows.ship.post_create.0 is invalid"] });
	});

	test("after a change outside the app, Read again keeps what was typed and what the file has now", async () => {
		const { engine, store, saved } = await started();
		await openNewWorkflow(store, API, here);
		typeInNewWorkflow(API, named("ship"));
		engine.setTimberConfig(API, { workflows: { other: { post_create: [] } } });
		await saveNewWorkflow(store, API);
		expect(formOf(API).outcome.state).toBe("conflict");
		engine.breakTimberConfig(API, "Invalid TOML");
		await readNewWorkflowAgain(store, API);
		expect(formOf(API)).toMatchObject({ fields: { name: "ship" }, outcome: { state: "failed" } });
		// Typing puts a failed read away.
		typeInNewWorkflow(API, named("ship-it"));
		expect(formOf(API).outcome.state).toBe("idle");
		engine.breakTimberConfig(API, null);
		await readNewWorkflowAgain(store, API);
		await saveNewWorkflow(store, API);
		expect(await saved(API)).toEqual({ other: { post_create: [] }, "ship-it": { post_create: [] } });
	});
});

test("canceling closes the form, tells the view, and adds nothing", async () => {
	const { store } = await started();
	let told = 0;
	const stop = subscribeNewWorkflows(() => { told += 1; });
	await openNewWorkflow(store, API, here);
	cancelNewWorkflow(API);
	stop();
	setNewWorkflowDraft(API, null);
	expect(told).toBe(3);
	expect(draftOf(API)).toBeUndefined();
	expect(takeClosedNewWorkflow(API)).toBeNull();
});

describe("how the view draws it", () => {
	async function shown(repository: string) {
		const { engine, store } = await started();
		store.select(sampleRepositories.find(candidate => candidate.path === repository)!.worktrees[0]!.id);
		store.toggleSidePanel("workflows");
		await store.readWorkflowList(repository);
		return { engine, store, markup: () => renderToStaticMarkup(<App store={store} />) };
	}

	test("the form in place of the button, with the file, the tracked file's say-so, and the command", async () => {
		const { store, markup } = await shown(TIMBER);
		expect(markup()).toContain(">Add a workflow</button>");
		await openNewWorkflow(store, TIMBER, here);
		typeInNewWorkflow(TIMBER, named("ship"));
		const form = markup();
		expect(form).not.toContain(">Add a workflow</button>");
		expect(form).toContain(">New workflow</h3>");
		expect(form).toContain("/work/timber/.timber.toml");
		expect(form).toContain("Git tracks this .timber.toml");
		expect(form).toContain("above to save.");
		expect(form).toContain("__app-config apply --scope repository");
		expect(form).not.toContain("--edit-tracked");
		typeInNewWorkflow(TIMBER, { editTracked: true });
		expect(markup()).toContain("--edit-tracked");
		changeNewWorkflow(TIMBER, { outcome: { state: "saving" } });
		expect(markup()).toContain(">Saving</button>");
	});

	test("alone in a repository with no workflows, with Timber's words once it refused the save", async () => {
		const { store, markup } = await shown(API);
		expect(markup()).toContain("No workflows in this repository");
		await openNewWorkflow(store, API, here);
		expect(markup()).not.toContain("No workflows in this repository");
		typeInNewWorkflow(API, { fields: { ...newWorkflowFields(), name: "ship", setup: [" "] } });
		await saveNewWorkflow(store, API);
		expect(markup()).toContain("Timber refused these settings");
	});

	test("why it did not open: the file cannot be read, or hides every workflow, with Open Settings", async () => {
		const { engine, store, markup } = await shown(API);
		engine.setTimberConfig(API, { workflows: false });
		await openNewWorkflow(store, API, here);
		expect(markup()).toContain("This repository hides every workflow");
		expect(markup()).toContain(">Open Settings</button>");
		setNewWorkflowDraft(API, null);
		engine.breakTimberConfig(API, "Invalid TOML");
		await openNewWorkflow(store, API, here);
		expect(markup()).toContain("Could not read this repository&#x27;s settings");
	});
});
