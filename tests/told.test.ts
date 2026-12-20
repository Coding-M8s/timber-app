import { describe, expect, test } from "bun:test";
import { told } from "../src/mainview/store/told";

/** A told value whose engine call records what it was told, and throws while the bridge is down. */
function setup<T>(key?: (value: T) => string) {
	const calls: T[] = [];
	const bridge = { up: true };
	const value = told<T>(each => {
		if (!bridge.up) throw new Error("bridge not up");
		calls.push(each);
	}, key);
	return { value, calls, bridge };
}

describe("telling the engine a value", () => {
	test("tells the first value, then only a changed one", () => {
		const t = setup<{ folders: string[] }>();
		t.value.update({ folders: [""] });
		t.value.update({ folders: [""] });
		t.value.update({ folders: ["", "src"] });
		expect(t.calls).toEqual([{ folders: [""] }, { folders: ["", "src"] }]);
	});

	test("tells null too, the first time", () => {
		const t = setup<string | null>();
		t.value.update(null);
		t.value.update(null);
		expect(t.calls).toEqual([null]);
	});

	test("the bridge throws, then comes up, and the value is sent again", () => {
		const t = setup<string>();
		t.bridge.up = false;
		t.value.update("shown");
		expect(t.calls).toEqual([]);
		t.bridge.up = true;
		t.value.update("shown");
		t.value.update("shown");
		expect(t.calls).toEqual(["shown"]);
	});

	test("compares by the key it is given", () => {
		const t = setup<{ name: string; at: number }>(each => each.name);
		t.value.update({ name: "a", at: 1 });
		t.value.update({ name: "a", at: 2 });
		t.value.update({ name: "b", at: 3 });
		expect(t.calls.map(each => each.at)).toEqual([1, 3]);
	});

	test("forgotten, it tells the same value again", () => {
		const t = setup<string>();
		t.value.update("shown");
		t.value.forget();
		t.value.update("shown");
		expect(t.calls).toEqual(["shown", "shown"]);
	});

	test("a change the call sets off is not told twice", () => {
		const calls: number[] = [];
		const value = told<number>(each => {
			calls.push(each);
			if (calls.length === 1) value.update(each);
		});
		value.update(1);
		expect(calls).toEqual([1]);
	});
});
