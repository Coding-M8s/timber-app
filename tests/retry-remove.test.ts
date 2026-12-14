import { describe, expect, test } from "bun:test";
import { retryingRemove } from "./support/retry-remove";

/** A removal that fails with `code` the first `times` times, and how often it was asked and paused. */
function failing(code: string, times: number) {
	const seen = { asked: 0, paused: 0 };
	const remove = retryingRemove(() => {
		seen.asked += 1;
		if (seen.asked <= times) throw Object.assign(new Error(code), { code });
	}, () => void (seen.paused += 1));
	return { seen, remove };
}

describe("removing a test's folder on Windows", () => {
	test("is tried again while a file in it is held", () => {
		const { seen, remove } = failing("EBUSY", 3);
		remove("folder", { recursive: true, force: true });
		expect(seen).toEqual({ asked: 4, paused: 3 });
	});

	test("throws when the file stays held", () => {
		const { seen, remove } = failing("EBUSY", Infinity);
		expect(() => remove("folder", { recursive: true })).toThrow("EBUSY");
		expect(seen).toEqual({ asked: 20, paused: 19 });
	});

	test("throws another error, and one for a single file, at once", () => {
		const other = failing("EACCES", 1);
		expect(() => other.remove("folder", { recursive: true })).toThrow("EACCES");
		const file = failing("EBUSY", 1);
		expect(() => file.remove("file")).toThrow("EBUSY");
		expect([other.seen.asked, file.seen.asked]).toEqual([1, 1]);
	});
});
