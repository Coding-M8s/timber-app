import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { keyboardInset, keyboardIsOpen, keyboardMark } from "../src/phone/keyboard";
import { SIDEWAYS_QUERY, fittingColumns, wantsToLend } from "../src/phone/sideways";
import { MAX_LENT_COLUMNS } from "../src/shared/phone/methods";

describe("the sideways query", () => {
	test("is the very one the stylesheet uses", () => {
		const css = readFileSync(join(import.meta.dirname, "../src/phone/styles.css"), "utf8");
		expect(css).toContain(`@media ${SIDEWAYS_QUERY} {`);
	});

	test("lends only turned sideways and followed", () => {
		expect([wantsToLend(true, true), wantsToLend(false, true), wantsToLend(true, false)]).toEqual([true, false, false]);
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

	test("counts as an open keyboard above 60 pixels", () => {
		expect([keyboardIsOpen(60), keyboardIsOpen(61)]).toEqual([false, true]);
		expect([keyboardMark(60), keyboardMark(61)]).toEqual([undefined, "open"]);
	});
});
