import { describe, expect, test } from "bun:test";
import { DEFAULT_KEY_ROW, addKey, addableKeys, footKeyName, footKeySign, keyBefore, moveKey, readKeyRow, removeKey, stepKey, usableKeys, writeKeyRow } from "../src/phone/key-row";
import { edgeSpeed } from "../src/phone/move-drag";
import { readSwitch, writeSwitch } from "../src/phone/terminal-switches";
import { FOOT_KEYS, type FootKey } from "../src/phone/terminal-keys";

/* The phone's key row as a person arranged it (issue 1158), without a page. */

const ROW: readonly FootKey[] = ["esc", "tab", "enter", "keyboard"];

describe("the saved row", () => {
	test("is the default one, which can be arranged, until something is saved (issue 1223)", () => {
		expect(readKeyRow(null)).toEqual(DEFAULT_KEY_ROW);
		expect(DEFAULT_KEY_ROW).toEqual({ on: true, keys: FOOT_KEYS });
		expect(readKeyRow('{"on":false}').on).toBe(false);
	});

	test("comes back as it was saved, switched off too", () => {
		for (const on of [true, false]) expect(readKeyRow(writeKeyRow({ on, keys: ROW }))).toEqual({ on, keys: ROW });
	});

	test("saves no keys while they are the default ones, so a later version's new keys come to it", () => {
		expect(writeKeyRow({ on: true, keys: FOOT_KEYS })).toBe('{"on":true}');
		expect(readKeyRow('{"on":true}')).toEqual({ on: true, keys: FOOT_KEYS });
	});

	test("drops doubles and names it does not know, and is the default one when none are left or it cannot be read", () => {
		expect(readKeyRow('{"on":true,"keys":["tab","nope","tab",7,"esc"]}')).toEqual({ on: true, keys: ["tab", "esc"] });
		expect(readKeyRow('{"on":true,"keys":["nope"]}').keys).toEqual(FOOT_KEYS);
		for (const text of ["{", "7", '"x"', "[]", '{"on":"yes","keys":{}}']) expect(readKeyRow(text)).toEqual(DEFAULT_KEY_ROW);
	});
});

describe("the phone's switches (issue 1223)", () => {
	test("are on until turned off, also where there is no store, and a kept off stays off", () => {
		for (const nothing of [null, undefined, ""]) expect(readSwitch(nothing)).toBe(true);
		expect(readSwitch(writeSwitch(true))).toBe(true);
		expect(readSwitch(writeSwitch(false))).toBe(false);
	});
});

describe("changing the row", () => {
	test("moves a key before another or to the end", () => {
		expect(moveKey(ROW, "enter", "esc")).toEqual(["enter", "esc", "tab", "keyboard"]);
		expect(moveKey(ROW, "esc", null)).toEqual(["tab", "enter", "keyboard", "esc"]);
		expect(moveKey(ROW, "esc", "esc")).toEqual(ROW);
	});

	test("moves a key one place, and not past an end", () => {
		expect(stepKey(ROW, "tab", -1)).toEqual(["tab", "esc", "enter", "keyboard"]);
		expect(stepKey(ROW, "tab", 1)).toEqual(["esc", "enter", "tab", "keyboard"]);
		expect(stepKey(ROW, "enter", 1)).toEqual(["esc", "tab", "keyboard", "enter"]);
		expect(stepKey(ROW, "esc", -1)).toEqual(ROW);
		expect(stepKey(ROW, "keyboard", 1)).toEqual(ROW);
	});

	test("removes any key but the last one that shows", () => {
		expect(removeKey(ROW, "keyboard")).toEqual(["esc", "tab", "enter"]);
		expect(removeKey(["esc"], "esc")).toEqual(["esc"]);
		expect(removeKey(["voice", "esc"], "esc", ["esc"])).toEqual(["voice", "esc"]);
	});

	test("adds a key at the end, but before a keyboard button that ends the row", () => {
		expect(addKey(ROW, "paste")).toEqual(["esc", "tab", "enter", "paste", "keyboard"]);
		expect(addKey(["keyboard", "esc"], "paste")).toEqual(["keyboard", "esc", "paste"]);
	});

	test("offers the keys the row does not have, in the default order", () => {
		// Settings (issue 1192) is never in the default row, so the default row can always take it.
		expect(addableKeys(FOOT_KEYS)).toEqual(["settings"]);
		expect(addableKeys(FOOT_KEYS.filter(key => !["paste", "attach"].includes(key)))).toEqual(["attach", "paste", "settings"]);
	});
});

test("the Settings key (issue 1192) is added before the keyboard button, kept, and gone after Reset", () => {
	expect(FOOT_KEYS).not.toContain("settings");
	const keys = addKey(FOOT_KEYS, "settings");
	expect(keys.slice(-2)).toEqual(["settings", "keyboard"]);
	expect(readKeyRow(writeKeyRow({ on: true, keys }))).toEqual({ on: true, keys });
	expect([footKeyName("settings"), footKeySign("settings")]).toEqual(["Settings", null]);
});

test("a page that cannot dictate leaves voice out, and has the default row when that leaves none", () => {
	expect(usableKeys(["voice", "esc"], true).shown).toEqual(["voice", "esc"]);
	expect(usableKeys(["voice", "esc"], false)).toEqual({ keys: ["voice", "esc"], shown: ["esc"] });
	const none = usableKeys(["voice"], false);
	expect(none.keys).toEqual(FOOT_KEYS);
	expect(none.shown).toEqual(FOOT_KEYS.filter(key => key !== "voice"));
});

test("a dragged key goes before the first other key whose middle is right of the finger", () => {
	const boxes = [{ key: "esc", left: 0, width: 40 }, { key: "tab", left: 50, width: 40 }, { key: "enter", left: 100, width: 40 }] as const;
	expect(keyBefore(boxes, "enter", 10)).toBe("esc");
	expect(keyBefore(boxes, "enter", 30)).toBe("tab");
	expect(keyBefore(boxes, "esc", 60)).toBe("tab");
	expect(keyBefore(boxes, "esc", 75)).toBe("enter");
	expect(keyBefore(boxes, "esc", 130)).toBeNull();
});

test("the row scrolls only close to its ends", () => {
	expect(edgeSpeed(40, 0, 200, 28)).toBe(0);
	expect(edgeSpeed(14, 0, 200, 28)).toBeLessThan(0);
	expect(edgeSpeed(186, 0, 200, 28)).toBeGreaterThan(0);
	expect(edgeSpeed(40, 0, 200)).toBeLessThan(0);
});

test("every key has a name of its own, and a sign where the name does not say it", () => {
	expect(new Set(FOOT_KEYS.map(footKeyName)).size).toBe(FOOT_KEYS.length);
	expect((["attach", "ctrl-c", "up", "esc", "keyboard"] as const).map(key => [footKeyName(key), footKeySign(key)])).toEqual([["File", null], ["Control C", "^C"], ["Up arrow", "↑"], ["Escape", null], ["Keyboard button", null]]);
});
