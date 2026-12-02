import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { backdropDismisses, editScope, isKeyPick, isPick, onBackdrop } from "../src/mainview/components/dialog-dismiss";

/**
 * The shared rule for closing a dialog on a click outside it, without a
 * window: where a press lands, what counts as unsaved input, and when the
 * backdrop closes. The same in a real browser: dialog-dismiss-browser.test.ts.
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
	const calm = { pressed: true, released: true, edited: false, busy: false };

	test("closes when the press and the release were both on the backdrop", () => {
		expect(backdropDismisses(calm)).toBe(true);
	});

	test("does not close for a press that started inside and ended outside, or the other way round", () => {
		expect(backdropDismisses({ ...calm, pressed: false })).toBe(false);
		expect(backdropDismisses({ ...calm, released: false })).toBe(false);
	});

	test("does not close with unsaved input or an operation running", () => {
		expect(backdropDismisses({ ...calm, edited: true })).toBe(false);
		expect(backdropDismisses({ ...calm, busy: true })).toBe(false);
	});
});

describe("unsaved input", () => {
	const element = (form: unknown, owner: unknown, header: unknown = null) => ({
		closest: (selector: string) => (selector === "dialog" ? owner : selector === "form" ? form : selector === "dialog header" ? header : null),
		getAttribute: () => null,
	});

	test("is kept by the form it was typed in, or by the dialog when there is no form", () => {
		expect(editScope(element("section form", dialog), dialog)).toBe("section form");
		expect(editScope(element(null, dialog), dialog)).toBe(dialog);
	});

	test("typed in a dialog shown over this one is that dialog's, not this one's", () => {
		expect(editScope(element("inner form", { name: "inner dialog" }), dialog)).toBeNull();
	});

	test("never comes from the dialog's header, which only switches views, such as New worktree's modes", () => {
		expect(editScope(element("form", dialog, "header"), dialog)).toBeNull();
	});

	test("includes a click on an option of a list, such as a suggested name, but not on a plain button", () => {
		const target = (match: string | null) => ({ closest: (selector: string) => (selector === '[role="option"]' ? match : null), getAttribute: () => null });
		expect(isPick(target("option"))).toBe(true);
		expect(isPick(target(null))).toBe(false);
	});

	test("includes Enter on a field with an option marked in its list, but not Enter with none marked, nor another key", () => {
		const field = (marked: string | null) => ({ closest: () => null, getAttribute: (name: string) => (name === "aria-activedescendant" ? marked : null) });
		expect(isKeyPick("Enter", field("list-2"))).toBe(true);
		expect(isKeyPick("Enter", field(null))).toBe(false);
		expect(isKeyPick("Enter", field(""))).toBe(false);
		expect(isKeyPick("ArrowDown", field("list-2"))).toBe(false);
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
