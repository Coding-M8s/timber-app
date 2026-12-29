// How the test choice measurement decides what was caught, missed, escaped,
// or flaky (issue 1505), against a pretend checkout.
import { describe, expect, test } from "bun:test";
import type { Mutant } from "../scripts/test-choice/plant";
import { type Bench, WHOLE_FILE, check, scoreAlone, scoreGroup, scorePast, scoreSurvivors } from "../scripts/test-choice/score";

const bug = (id: string): Mutant => ({ id, path: `src/${id}.ts`, line: 1, column: 1, kind: "removed-call", from: 0, to: 1, original: "a", replacement: "b" });

/** A checkout where `fails` says what fails of a file with these bugs planted, by their ids. */
function pretend(fails: (file: string, planted: Set<string>) => string[], clean: Record<string, string[]> = {}) {
	let planted = new Set<string>();
	const runs: string[] = [];
	const bench: Bench = {
		plant: async bugs => { planted = new Set(bugs.map(bug => bug.id)); },
		run: async file => {
			runs.push(file);
			return fails(file, planted);
		},
		runClean: async file => clean[file] ?? [],
	};
	return { bench, runs };
}

/** Fails `test` in a file when its bug is planted. */
const catches = (tests: Record<string, string>) => (file: string, planted: Set<string>) => (tests[file] && planted.has(tests[file]) ? ["test"] : []);

const never = () => false;
const flat = () => 1;

describe("a real failure", () => {
	test("repeats with the change and passes without it", async () => {
		const { bench } = pretend(() => ["test"]);
		expect(await check(bench, "a")).toEqual({ real: ["test"], flaky: [] });
	});

	test("one that does not repeat is flaky", async () => {
		let run = 0;
		const { bench } = pretend(() => (run++ === 0 ? ["test"] : []));
		expect(await check(bench, "a")).toEqual({ real: [], flaky: [{ file: "a", why: "did not repeat", names: ["test"] }] });
	});

	test("one that fails without the change too is listed apart", async () => {
		const { bench } = pretend(() => ["old", "new"], { a: ["old"] });
		expect(await check(bench, "a")).toEqual({ real: ["new"], flaky: [{ file: "a", why: "fails without the change", names: ["old"] }] });
	});

	test("none counts in a file that does not run without the change", async () => {
		const { bench } = pretend(() => ["new"], { a: [WHOLE_FILE] });
		expect((await check(bench, "a")).real).toEqual([]);
	});
});

describe("one planted bug", () => {
	test("is caught by the choices that picked a failing file, and stops once all have", async () => {
		const { bench, runs } = pretend(catches({ needed: "x" }));
		await bench.plant([bug("x")]);
		const later = Array.from({ length: 40 }, (_, at) => `z${at}`);
		const alone = await scoreAlone(bench, { wide: ["needed", ...later], narrow: ["needed"], none: [] }, file => (file === "needed" ? 0 : 1));
		expect(alone.caughtBy).toEqual(["wide", "narrow"]);
		expect(alone.failures).toEqual([{ file: "needed", names: ["test"] }]);
		expect(new Set(runs).size).toBeLessThan(10);
	});

	test("is missed by a choice that leaves the needed test out", async () => {
		const { bench } = pretend(catches({ needed: "x" }));
		await bench.plant([bug("x")]);
		const alone = await scoreAlone(bench, { careless: ["other"], careful: ["needed"] }, flat);
		expect(alone.caughtBy).toEqual(["careful"]);
	});
});

describe("bugs no choice caught", () => {
	const files = ["a", "b", "c", "d", "e", "f"];
	const group = ["x", "y", "z", "w"].map(bug);
	const ids = (bugs: Mutant[]) => bugs.map(bug => bug.id);

	test("are planted together, and a failing file is narrowed to its bug", async () => {
		const { bench } = pretend(catches({ c: "y", e: "w" }));
		const outcome = await scoreGroup(bench, group, files, never);
		expect(outcome.found.map(found => [found.bug.id, found.failure.file])).toEqual([["y", "c"], ["w", "e"]]);
		expect(ids(outcome.escaped)).toEqual(["x", "z"]);
		expect(outcome.unresolved).toEqual([]);
	});

	test("finds a bug another one hid, in a file that had passed", async () => {
		// With x planted, y never runs; `a` passes until x is found and gone.
		const { bench } = pretend((file, planted) => {
			if (file === "a") return planted.has("y") && !planted.has("x") ? ["hidden"] : [];
			return file === "f" && planted.has("x") ? ["shown"] : [];
		});
		const outcome = await scoreGroup(bench, group, files, never);
		expect(outcome.found.map(found => found.bug.id).sort()).toEqual(["x", "y"]);
		expect(ids(outcome.escaped)).toEqual(["z", "w"]);
	});

	test("counts bugs that fail only together as neither caught nor escaped", async () => {
		const { bench, runs } = pretend((file, planted) => (file === "b" && planted.has("x") && planted.has("w") ? ["both"] : []));
		const outcome = await scoreGroup(bench, group, files, never);
		expect(outcome.found).toEqual([]);
		expect(outcome.escaped).toEqual([]);
		expect(ids(outcome.unresolved)).toEqual(["x", "y", "z", "w"]);
		expect(runs.length).toBeLessThan(60);
	});

	test("runs a file that failed only together again once the group has changed", async () => {
		const { bench } = pretend((file, planted) => {
			if (file === "a") return planted.has("x") && planted.has("w") ? ["both"] : [];
			return file === "f" && planted.has("x") ? ["alone"] : [];
		});
		const outcome = await scoreGroup(bench, group, files, never);
		expect(outcome.found.map(found => found.bug.id)).toEqual(["x"]);
		expect(ids(outcome.escaped)).toEqual(["y", "z", "w"]);
	});

	test("tell what each settles as they go, so a run that stops has kept it", async () => {
		const bench = pretend((file, planted) => {
			if (planted.has("c")) throw new Error("the runner broke");
			return catches({ "a.test.ts": "a" })(file, planted);
		}).bench;
		const found: string[] = [];
		const run = scoreSurvivors(bench, [bug("a"), bug("b"), bug("c")], ["a.test.ts"], 2, never, news => {
			found.push(...(news.found ?? []).map(entry => `found ${entry.bug.id}`), ...(news.escaped ?? []).map(entry => `escaped ${entry.id}`));
		});
		await expect(run).rejects.toThrow("the runner broke");
		expect(found).toEqual(["found a", "escaped b"]);
	});

	test("are not finished, rather than escaped, when the time is up", async () => {
		const { bench } = pretend(() => []);
		const outcome = await scoreSurvivors(bench, group, files, 2, () => true);
		expect(ids(outcome.unfinished)).toEqual(["x", "y", "z", "w"]);
		expect(outcome.escaped).toEqual([]);
	});

	test("escape when every file passes with them, group after group", async () => {
		const { bench } = pretend(() => []);
		expect(ids((await scoreSurvivors(bench, group, files, 2, never)).escaped)).toEqual(["x", "y", "z", "w"]);
	});
});

test("a past run keeps the files that fail again", async () => {
	const { bench } = pretend(file => (file === "passes" ? [] : ["test"]), { broken: ["test"] });
	const past = await scorePast(bench, ["real", "passes", "broken"]);
	expect(past.failures).toEqual([{ file: "real", names: ["test"] }]);
	expect(past.flaky).toEqual([{ file: "broken", why: "fails without the change", names: ["test"] }]);
});
