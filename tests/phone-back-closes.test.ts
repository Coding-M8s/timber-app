import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { holdBack } from "../src/phone/use-back-closes";

/* The phone's back gesture over several shown sheets (issues 807 and 1188), over a stand-in history whose popstate comes later, as a browser's does. */

const names = ["window", "history", "location"] as const;
const real = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));

let entries: number;
let hash: string;
let window: EventTarget;
const releases: (() => void)[] = [];

const settle = async () => {
	for (let turn = 0; turn < 20; turn++) await new Promise(resolve => setTimeout(resolve));
};
/** The browser goes back one entry, by the gesture or by history.back(). */
const back = () => void setTimeout(() => {
	entries -= 1;
	window.dispatchEvent(new Event("popstate"));
});

beforeEach(() => {
	entries = 0;
	hash = "";
	window = new EventTarget();
	const stand = { window, history: { pushState: () => void (entries += 1), back }, location: { get hash() { return hash; } } };
	for (const name of names) Object.defineProperty(globalThis, name, { configurable: true, value: stand[name] });
});

afterEach(async () => {
	for (const release of releases.splice(0)) release();
	await settle();
	names.forEach((name, at) => {
		const was = real[at];
		if (was === undefined) delete (globalThis as Record<string, unknown>)[name];
		else Object.defineProperty(globalThis, name, was);
	});
});

/** A shown sheet: what the gesture asked of it, and whether it refuses. */
function sheet(refuses = false) {
	const held = { asked: 0, release: () => {} };
	held.release = holdBack(() => {
		held.asked += 1;
		if (refuses) return false;
		held.release();
		return true;
	});
	releases.push(held.release);
	return held;
}

describe("the back gesture over sheets", () => {
	test("is the one's opened last, then the one's under it", async () => {
		const under = sheet();
		const over = sheet();
		await settle();
		expect(entries).toBe(2);
		back();
		await settle();
		expect([under.asked, over.asked, entries]).toEqual([0, 1, 1]);
		back();
		await settle();
		expect([under.asked, over.asked, entries]).toEqual([1, 1, 0]);
	});

	test("is the report's alone after a sheet under it closed by itself, which takes one entry", async () => {
		const under = sheet();
		const over = sheet();
		await settle();
		under.release();
		await settle();
		expect([under.asked, over.asked, entries]).toEqual([0, 0, 1]);
		back();
		await settle();
		expect([over.asked, entries]).toEqual([1, 0]);
	});

	test("is caught again by a top sheet that refuses, and never reaches the one under it", async () => {
		const under = sheet();
		const over = sheet(true);
		await settle();
		back();
		await settle();
		back();
		await settle();
		expect([under.asked, over.asked, entries]).toEqual([0, 2, 2]);
	});

	test("two sheets closing together take both entries, and one opened after them has its own", async () => {
		const first = sheet();
		const second = sheet();
		await settle();
		second.release();
		first.release();
		const next = sheet();
		await settle();
		expect(entries).toBe(1);
		back();
		await settle();
		expect([first.asked, second.asked, next.asked, entries]).toEqual([0, 0, 1, 0]);
	});

	test("a link's # is no gesture, and then no sheet takes an entry off as it closes", async () => {
		const under = sheet();
		const over = sheet();
		await settle();
		hash = "#offer";
		entries += 1;
		window.dispatchEvent(new Event("popstate"));
		under.release();
		over.release();
		await settle();
		expect([under.asked, over.asked, entries]).toEqual([0, 0, 3]);
	});
});
