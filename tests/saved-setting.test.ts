import { describe, expect, test } from "bun:test";
import { savedSetting } from "../src/mainview/store/saved-setting";

describe("a saved setting", () => {
	test("a read with no change meanwhile is shown", () => {
		const setting = savedSetting();
		expect(setting.beginRead().current()).toBe(true);
	});

	test("a read that began before a change answered is dropped", async () => {
		const setting = savedSetting();
		const read = setting.beginRead();
		await setting.change(async () => "saved", () => {});
		expect(read.current()).toBe(false);
		// A read begun after the answer is current again.
		expect(setting.beginRead().current()).toBe(true);
	});

	test("a read that answers while a change is on its way is dropped", async () => {
		const setting = savedSetting();
		let answer!: () => void;
		const changing = setting.change(() => new Promise<void>(resolve => (answer = resolve)), () => {});
		const read = setting.beginRead();
		expect(read.current()).toBe(false);
		answer();
		await changing;
		expect(read.current()).toBe(false);
	});

	test("a change that fails counts as answered, and its error is the caller's", async () => {
		const setting = savedSetting();
		const read = setting.beginRead();
		await expect(setting.change(async () => { throw new Error("No disk."); }, () => {})).rejects.toThrow("No disk.");
		expect(read.current()).toBe(false);
		expect(setting.beginRead().current()).toBe(true);
	});

	test("the answer is shown in the same step as it is counted, and not when the change fails", async () => {
		const setting = savedSetting();
		const seen: string[] = [];
		const read = setting.beginRead();
		await setting.change(async () => "saved", answer => {
			seen.push(answer);
			// A read that began before the answer is already dropped while it is shown.
			expect(read.current()).toBe(false);
		});
		await setting.change(async () => { throw new Error("No disk."); }, () => seen.push("failed")).catch(() => {});
		expect(seen).toEqual(["saved"]);
	});

	test("an answer heard another way drops a read begun before it", () => {
		const setting = savedSetting();
		const read = setting.beginRead();
		setting.answered();
		expect(read.current()).toBe(false);
	});
});
