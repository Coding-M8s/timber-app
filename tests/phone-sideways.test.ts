import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NO_KEYBOARD, keyboardInset, keyboardIsOpen, keyboardMark, viewportReader, visiblePart } from "../src/phone/keyboard";
import { SIDEWAYS_QUERY, fittingColumns, wantsToLend } from "../src/phone/sideways";
import { MAX_LENT_COLUMNS } from "../src/shared/phone/methods";
import { appRule, phoneStyles } from "./support/phone-app-rule";

describe("the sideways query", () => {
	test("is the very one the stylesheet uses", () => {
		const css = readFileSync(join(import.meta.dirname, "../src/phone/styles.css"), "utf8");
		expect(css).toContain(`@media ${SIDEWAYS_QUERY} {`);
	});

	test("lends only turned sideways and followed", () => {
		expect([wantsToLend(true, true), wantsToLend(false, true), wantsToLend(true, false)]).toEqual([true, false, false]);
		// With this phone's own width wanted (issue 1161), upright too.
		expect([wantsToLend(false, true, true), wantsToLend(false, false, true)]).toEqual([true, false]);
	});
});

describe("the home-screen app's height (issue 1187)", () => {
	test("is 100vh on the root, only where the browser is iOS's and the page is an app, and the screens stay 100dvh", () => {
		expect(appRule().replace(/\s+/g, " ").trim()).toBe("html, body { height: 100vh; overflow: hidden; }");
		// Nowhere else: a Safari tab and Android keep the height they had.
		const rest = phoneStyles().replace(appRule(), "").replace(/\/\*[\s\S]*?\*\//g, "");
		expect(rest).not.toContain("100vh");
		expect(rest).toContain(".screen {\n\tdisplay: flex;\n\tflex-direction: column;\n\theight: 100dvh;");
	});
});

describe("the columns that fit", () => {
	test("are whole cells of the width left after the padding", () => {
		expect(fittingColumns({ paneWidth: 844, hostPadding: 110, cellWidth: 7.2 })).toBe(101);
	});

	test("are never fewer than one nor more than a phone may lend, and null before the cell is measured", () => {
		expect(fittingColumns({ paneWidth: 5, hostPadding: 110, cellWidth: 7 })).toBe(1);
		expect(fittingColumns({ paneWidth: 9000, hostPadding: 0, cellWidth: 7 })).toBe(MAX_LENT_COLUMNS);
		expect(fittingColumns({ paneWidth: 844, hostPadding: 0, cellWidth: 0 })).toBeNull();
	});
});

describe("the keyboard's inset", () => {
	const reading = { innerHeight: 390, height: 390, offsetTop: 0, scale: 1 };

	test("is the layout's height less the visible part's and its offset", () => {
		expect(keyboardInset(reading, 0)).toBe(0);
		expect(keyboardInset({ ...reading, height: 170 }, 0)).toBe(220);
		expect(keyboardInset({ ...reading, height: 150, offsetTop: 20 }, 0)).toBe(220);
		expect(keyboardInset({ ...reading, height: 400 }, 0)).toBe(0);
	});

	test("stays what it was while pinch zoomed, since a zoom shrinks the visible part and is no keyboard", () => {
		expect(keyboardInset({ ...reading, height: 200, scale: 1.5 }, 0)).toBe(0);
		expect(keyboardInset({ ...reading, height: 200, scale: 1.5 }, 220)).toBe(220);
		expect(keyboardInset({ ...reading, height: 200, scale: 1.01 }, 0)).toBe(190);
	});

	test("a page turned while pinch zoomed is measured the new way, not kept with the other way's keyboard (issue 954)", () => {
		const page = { innerWidth: 390, innerHeight: 844, document: { documentElement: { clientWidth: 390, clientHeight: 844 } } };
		const viewport = { height: 544, offsetTop: 0, scale: 1 };
		const read = viewportReader(page, viewport);
		const upright = keyboardInset(read(), 0);
		expect(upright).toBe(300);
		// Zoomed, and not turned: the last inset stands.
		Object.assign(viewport, { height: 272, scale: 2 });
		expect(keyboardInset(read(), upright)).toBe(300);
		// Turned, the keyboard gone. The browser says its own sizes in zoomed pixels, as some do.
		Object.assign(page, { innerWidth: 422, innerHeight: 195, document: { documentElement: { clientWidth: 844, clientHeight: 390 } } });
		Object.assign(viewport, { height: 195, offsetTop: 40 });
		expect(keyboardInset(read(), upright)).toBe(0);
		expect(visiblePart(read(), { width: 390, tallest: 844, part: { top: 0, height: 544, open: true } }).part).toEqual({ top: 0, height: null, open: false });
		// Its bars are no keyboard, and a keyboard that is open is measured.
		viewport.height = 170;
		expect(keyboardInset(read(), upright)).toBe(0);
		viewport.height = 90;
		expect(keyboardInset(read(), upright)).toBe(210);
		const sideways = visiblePart(read(), NO_KEYBOARD);
		expect(sideways.part).toEqual({ top: 0, height: 180, open: true });
		// Turned back, still zoomed: the upright keyboard's height, and none once it closed.
		Object.assign(page, { innerWidth: 390, innerHeight: 844, document: { documentElement: { clientWidth: 390, clientHeight: 844 } } });
		viewport.height = 272;
		expect(keyboardInset(read(), 210)).toBe(300);
		expect(visiblePart(read(), sideways).part).toEqual({ top: 0, height: 544, open: true });
		viewport.height = 422;
		expect(keyboardInset(read(), 300)).toBe(0);
		// Zoomed out and in again, a zoom says nothing of the keyboard once more.
		Object.assign(viewport, { height: 844, offsetTop: 0, scale: 1 });
		expect(keyboardInset(read(), 0)).toBe(0);
		Object.assign(viewport, { height: 272, scale: 2 });
		expect(keyboardInset(read(), 0)).toBe(0);
	});

	test("a page zoomed from the start keeps what it had", () => {
		const page = { innerWidth: 390, innerHeight: 844, document: { documentElement: { clientWidth: 390, clientHeight: 844 } } };
		expect(keyboardInset(viewportReader(page, { height: 300, offsetTop: 0, scale: 2 })(), 0)).toBe(0);
	});

	test("counts as an open keyboard above 60 pixels", () => {
		expect([keyboardIsOpen(60), keyboardIsOpen(61)]).toEqual([false, true]);
		expect([keyboardMark(60), keyboardMark(61)]).toEqual([undefined, "open"]);
	});
});
