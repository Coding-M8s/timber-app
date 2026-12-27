import { describe, expect, test } from "bun:test";
import { type SelectingPage, afterSelecting } from "../src/mainview/selection-hold";

/**
 * Holding a change to a diff's text while a selection is being made or is
 * made in it (issue 1377), without a window. A real drag as the colors arrive
 * is in ./copy-on-select-browser.test.ts.
 */

/** A page with one diff, whose selection the test sets. */
function fakePage() {
	const window = new EventTarget();
	const body = {};
	const document = Object.assign(new EventTarget(), {
		selected: "nothing" as "nothing" | "caret" | "diff" | "elsewhere",
		getSelection() {
			return {
				isCollapsed: this.selected === "nothing" || this.selected === "caret",
				containsNode: (node: unknown) => node === body && (this.selected === "diff" || this.selected === "caret"),
			};
		},
		querySelectorAll: () => [body],
	});
	const pointer = (type: string, button = 0) => window.dispatchEvent(Object.assign(new Event(type), { button }));
	const select = (selected: typeof document.selected) => {
		document.selected = selected;
		document.dispatchEvent(new Event("selectionchange"));
	};
	return { page: { window, document } as unknown as SelectingPage, pointer, select };
}

/** Start waiting, run `before`, then resolve `ready`, and count the runs. */
async function waiting(fake: ReturnType<typeof fakePage>, before: () => void = () => {}) {
	const ready = Promise.withResolvers<void>();
	const runs = { count: 0 };
	const stop = afterSelecting(ready.promise, () => runs.count++, fake.page);
	before();
	ready.resolve();
	await ready.promise;
	return { runs, stop };
}

describe("waiting until no selection is being made in a diff", () => {
	test("runs at once with nothing selected, and only once", async () => {
		const fake = fakePage();
		const { runs } = await waiting(fake);
		expect(runs.count).toBe(1);
		fake.select("nothing");
		fake.pointer("pointerup");
		expect(runs.count).toBe(1);
	});

	test("waits while the left button is held, from a press made before it was ready", async () => {
		const fake = fakePage();
		const { runs } = await waiting(fake, () => fake.pointer("pointerdown"));
		fake.select("caret");
		expect(runs.count).toBe(0);
		fake.pointer("pointerup");
		expect(runs.count).toBe(1);
	});

	test("another button held does not hold it", async () => {
		const fake = fakePage();
		const { runs } = await waiting(fake, () => fake.pointer("pointerdown", 2));
		expect(runs.count).toBe(1);
	});

	test("waits for a selection made in a diff to be cleared", async () => {
		const fake = fakePage();
		const { runs } = await waiting(fake, () => fake.select("diff"));
		fake.pointer("pointerup");
		expect(runs.count).toBe(0);
		fake.select("caret");
		expect(runs.count).toBe(1);
	});

	test("a selection outside every diff does not hold it", async () => {
		const fake = fakePage();
		const { runs } = await waiting(fake, () => fake.select("elsewhere"));
		expect(runs.count).toBe(1);
	});

	test("a press that ends in pointercancel, as a drag of selected text does, holds nothing after", async () => {
		const fake = fakePage();
		const { runs } = await waiting(fake, () => {
			fake.select("diff");
			fake.pointer("pointerdown");
		});
		fake.pointer("pointercancel");
		expect(runs.count).toBe(0);
		fake.select("nothing");
		expect(runs.count).toBe(1);
	});

	test("stopped before it is ready, or while it waits, runs nothing", async () => {
		const fake = fakePage();
		let runs = 0;
		const ready = Promise.resolve();
		afterSelecting(ready, () => runs++, fake.page)();
		await ready;
		const held = await waiting(fake, () => fake.select("diff"));
		held.stop();
		fake.select("nothing");
		expect(runs + held.runs.count).toBe(0);
	});

	test("a load that fails runs nothing", async () => {
		const fake = fakePage();
		let runs = 0;
		const ready = Promise.reject(new Error("no parser"));
		afterSelecting(ready, () => runs++, fake.page);
		await ready.catch(() => {});
		fake.select("nothing");
		expect(runs).toBe(0);
	});
});
