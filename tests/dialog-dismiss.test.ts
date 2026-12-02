import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { backdropDismisses, onBackdrop } from "../src/mainview/components/dialog-dismiss";

/**
 * The shared rule for closing a dialog on a click outside it, without a
 * window: where a press lands, and when the backdrop closes. The same in a real browser: dialog-dismiss-browser.test.ts.
 */

const BOX = { left: 100, top: 50, right: 400, bottom: 300 };
const dialog = { name: "dialog" };
const at = (clientX: number, clientY: number, target: unknown = dialog) => ({ target, currentTarget: dialog, clientX, clientY });

describe("a press on the backdrop", () => {
	test("is one on the dialog element itself, outside its box", () => {
		expect(onBackdrop(at(20, 20), BOX)).toBe(true);
		expect(onBackdrop(at(450, 200), BOX)).toBe(true);
		expect(onBackdrop(at(200, 320), BOX)).toBe(true);
	});

	test("is not one inside the box, as on the dialog's own scrollbar or padding", () => {
		expect(onBackdrop(at(390, 200), BOX)).toBe(false);
		expect(onBackdrop(at(100, 50), BOX)).toBe(false);
	});

	test("is not one on anything inside the dialog, nor on a dialog shown over it", () => {
		expect(onBackdrop(at(20, 20, { name: "button" }), BOX)).toBe(false);
		expect(onBackdrop(at(20, 20, { name: "inner dialog" }), BOX)).toBe(false);
	});
});

describe("closing on the backdrop", () => {
	const calm = { pressed: true, released: true, busy: false };

	test("closes when the press and the release were both on the backdrop", () => {
		expect(backdropDismisses(calm)).toBe(true);
	});

	test("does not close for a press that started inside and ended outside, or the other way round", () => {
		expect(backdropDismisses({ ...calm, pressed: false })).toBe(false);
		expect(backdropDismisses({ ...calm, released: false })).toBe(false);
	});

	test("does not close while an operation runs", () => {
		expect(backdropDismisses({ ...calm, busy: true })).toBe(false);
	});
});

describe("every dialog", () => {
	const root = join(import.meta.dir, "../src/mainview");
	const files = (folder: string): string[] =>
		readdirSync(folder, { withFileTypes: true }).flatMap(entry => (entry.isDirectory() ? files(join(folder, entry.name)) : entry.name.endsWith(".tsx") ? [join(folder, entry.name)] : []));

	test("closes through the shared rule, so Escape and a click outside always agree", () => {
		const dialogs = files(root).filter(file => readFileSync(file, "utf8").includes("<dialog"));
		expect(dialogs.length).toBeGreaterThan(10);
		const apart = dialogs.filter(file => {
			const text = readFileSync(file, "utf8");
			const opened = text.split("<dialog").length - 1;
			const shared = text.split("{...dismiss").length - 1;
			return shared < opened || /<dialog[^>]*\bonCancel=/s.test(text) || /<dialog[^>]*\bonClick=/s.test(text);
		});
		expect(apart.map(file => file.slice(root.length + 1))).toEqual([]);
	});
});
