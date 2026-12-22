import { describe, expect, test } from "bun:test";
import { createPhoneAttempts } from "../src/bun/phone-attempts";

/** The issues and comments phones asked for (issue 1166), each run once whatever happens to the phone's connection. */
const made = { outcome: "unsupported" } as const;

describe("an attempt", () => {
	test("runs once: the same one again, while it runs and after, is the first one's answer", async () => {
		const attempts = createPhoneAttempts();
		const answer = Promise.withResolvers<typeof made>();
		let ran = 0;
		const work = () => {
			ran += 1;
			return answer.promise;
		};
		const both = [attempts.run("a", work), attempts.run("a", work)];
		const asked = attempts.read("a");
		answer.resolve(made);
		expect(await Promise.all(both)).toEqual([made, made]);
		expect(await asked).toEqual({ state: "ended", result: made });
		expect(await attempts.run("a", work)).toEqual(made);
		expect(ran).toBe(1);
		await attempts.run("b", work);
		expect(ran).toBe(2);
	});

	test("one that threw says why, and does not run again", async () => {
		const attempts = createPhoneAttempts();
		const work = async () => {
			throw new Error("No Timber.");
		};
		await expect(attempts.run("a", work)).rejects.toThrow("No Timber.");
		await expect(attempts.run("a", async () => made)).rejects.toThrow("No Timber.");
		expect(await attempts.read("a")).toEqual({ state: "failed", message: "No Timber." });
	});

	test("one never asked for is unknown", async () => {
		expect(await createPhoneAttempts().read("a")).toEqual({ state: "unknown" });
	});

	test("the oldest that ended is forgotten past the limit, and never one that runs", async () => {
		const attempts = createPhoneAttempts(2);
		const running = Promise.withResolvers<typeof made>();
		void attempts.run("running", () => running.promise);
		for (const id of ["a", "b", "c"]) await attempts.run(id, async () => made);
		expect(await Promise.all(["a", "b"].map(id => attempts.read(id)))).toEqual([{ state: "unknown" }, { state: "unknown" }]);
		expect(await attempts.read("c")).toEqual({ state: "ended", result: made });
		running.resolve(made);
		expect(await attempts.read("running")).toEqual({ state: "ended", result: made });
	});
});
