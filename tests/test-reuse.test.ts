// What `test:change` keeps and takes (issue 1510): only passed results, checked by running a share of them,
// kept where several worktrees write at once, and removed when old. On a small real repository whose tests run.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileResults, skippedTests } from "../scripts/record/junit";
import { main } from "../scripts/test-change";
import { git } from "../scripts/test-change/git";
import type { Machine } from "../scripts/test-reuse/machine";
import { noReuse } from "../scripts/test-reuse/reuse";
import { KEPT_FOR, type Passed, prune, readResult, storeFolder, writeResult } from "../scripts/test-reuse/store";

let root = "";
let repository = "";
let other = "";
let results = "";
let ran = "";
let start = "";
let mapFile = "";

const write = (path: string, text: string, under = repository) => {
	mkdirSync(dirname(join(under, path)), { recursive: true });
	writeFileSync(join(under, path), text);
};

/** A test that notes that it ran, outside the repository, where no key looks. */
const testOf = (name: string, body: string) => [
	'import { expect, test } from "bun:test";',
	'import { appendFileSync, writeFileSync } from "node:fs";',
	`import { value } from "../src/${name}";`,
	`appendFileSync(${JSON.stringify(ran)}, "${name}\\n");`,
	`test("${name}", () => { ${body} });`,
	"",
].join("\n");
const source = (value: number) => `export const value = ${value};\n`;
const NAMES = ["one", "two"];

const mapOf = (records: Record<string, object> = {}) => ({
	version: 1, commit: start, platform: "linux", versions: {}, builds: {},
	source: Object.fromEntries(NAMES.map(name => [`src/${name}.ts`, []])),
	tests: Object.fromEntries(NAMES.map(name => [`tests/${name}.test.ts`, { ran: { [`src/${name}.ts`]: [0] }, files: [`tests/${name}.test.ts`], ...records[name] }])),
});

const machine = (): Machine => ({
	platform: "linux", arch: "x64", home: join(root, "home"), env: { PATH: process.env.PATH, HOME: join(root, "home") },
	versions: () => ({ bun: Bun.version }), which: () => null,
});

/** `test:change` in a repository, with what it said and which test files really ran. */
async function change(args: string[] = [], { in: folder = repository, random = () => 0, env = {} } = {}) {
	rmSync(ran, { force: true });
	const said: string[] = [];
	const on = machine();
	const code = await main(["--map", mapFile, ...args], folder, line => said.push(line), { machine: { ...on, env: { ...on.env, ...env } }, results, random });
	const files = existsSync(ran) ? readFileSync(ran, "utf8").trim().split("\n").sort() : [];
	return { code, ran: files, said: said.join("\n") };
}

const kept = (): Passed[] => (existsSync(results) ? readdirSync(results) : []).map(name => JSON.parse(readFileSync(join(results, name), "utf8")) as Passed);

/** Both sources changed, so that both tests are picked, and nothing kept yet. */
function reset(bodies: Record<string, string> = {}, records: Record<string, object> = {}): void {
	git(repository, "reset", "--quiet", "--hard", start);
	git(repository, "clean", "--quiet", "-fd");
	rmSync(results, { recursive: true, force: true });
	for (const name of NAMES) {
		write(`src/${name}.ts`, source(2));
		if (bodies[name]) write(`tests/${name}.test.ts`, testOf(name, bodies[name]));
	}
	writeFileSync(mapFile, JSON.stringify(mapOf(records)));
}

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "test-reuse-"));
	repository = join(root, "repository");
	other = join(root, "other");
	results = join(root, "results");
	ran = join(root, "ran");
	mapFile = join(root, "map.json");
	mkdirSync(repository);
	mkdirSync(join(root, "home"));
	git(repository, "init", "--quiet");
	for (const name of NAMES) {
		write(`src/${name}.ts`, source(1));
		write(`tests/${name}.test.ts`, testOf(name, "expect(value).toBeGreaterThan(0);"));
	}
	git(repository, "add", "-A");
	git(repository, "-c", "user.name=t", "-c", "user.email=t@localhost", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "start");
	start = git(repository, "rev-parse", "HEAD").trim();
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe.if(process.platform === "linux")("reusing results in test:change", () => {
	test("does not run in a second worktree what passed in the first, and says so", async () => {
		reset();
		expect(await change()).toMatchObject({ code: 0, ran: NAMES });
		rmSync(other, { recursive: true, force: true });
		git(root, "clone", "--quiet", repository, other);
		for (const name of NAMES) write(`src/${name}.ts`, source(2), other);
		// One is run anyway, the first here.
		const second = await change([], { in: other });
		expect(second).toMatchObject({ code: 0, ran: ["one"] });
		expect(second.said).toContain("Not run, passed before with the same files, programs, and settings: 1.");
		expect(second.said).toContain(`tests/two.test.ts, passed `);
		expect(second.said).toContain(`in ${repository}`);
		expect(second.said).toContain("Run anyway to check the kept result: tests/one.test.ts");
	});

	test("--list says what would be reused, and runs nothing", async () => {
		reset();
		await change();
		const listed = await change(["--list"]);
		expect(listed.ran).toEqual([]);
		expect(listed.said).toContain("Not run, passed before");
	});

	test("--fresh runs everything chosen", async () => {
		reset();
		await change();
		const again = await change(["--fresh"]);
		expect(again).toMatchObject({ code: 0, ran: NAMES });
		expect(again.said).not.toContain("Not run");
		expect(kept()).toHaveLength(2);
	});

	test("never reuses a test with something unknown in its record", async () => {
		reset({}, { two: { unknown: ["reached the network"] } });
		await change();
		expect(kept().map(one => one.test)).toEqual(["tests/one.test.ts"]);
		expect((await change()).ran).toEqual(NAMES);
	});

	test("keeps nothing of a run that failed, so a failure always runs again", async () => {
		reset({ two: "expect(value).toBe(0);" });
		expect(await change()).toMatchObject({ code: 1, ran: NAMES });
		expect(kept()).toEqual([]);
		expect(await change()).toMatchObject({ code: 1, ran: NAMES });
	});

	test("--quick keeps what it ran and passed, and nothing of what it left out", async () => {
		reset();
		// Only the first of the two fits in a quick run.
		write("tests/timings.json", JSON.stringify({ files: { "tests/one.test.ts": 100_000, "tests/two.test.ts": 110_000 } }));
		const first = await change(["--quick", "--base", "HEAD"]);
		expect(first.ran).toEqual(["one"]);
		expect(kept().map(passed => passed.test)).toEqual(["tests/one.test.ts"]);
		// What passed before does not make room for what was left out.
		const again = await change(["--quick", "--base", "HEAD"], { random: () => 0 });
		expect(again.ran).toEqual(["one"]);
		expect(again.said).toContain("NOT every picked test ran");
	});

	test("--quick keeps nothing of a run that failed, or one of every test", async () => {
		reset({ one: "expect(value).toBe(3);" });
		expect((await change(["--quick", "--base", "HEAD"])).code).toBe(1);
		expect(kept()).toEqual([]);
		reset();
		writeFileSync(mapFile, "{");
		expect((await change(["--quick", "--base", "HEAD"])).code).toBe(0);
		expect(kept()).toEqual([]);
	});

	test("says loudly when a test fails that a kept result said passed, and removes the result", async () => {
		const flag = join(root, "fail");
		reset({ one: `expect(require("node:fs").existsSync(${JSON.stringify(flag)})).toBe(false);` });
		await change();
		writeFileSync(flag, "");
		const failed = await change();
		rmSync(flag);
		expect(failed).toMatchObject({ code: 1, ran: ["one"] });
		expect(failed.said).toContain("A KEPT RESULT WAS WRONG");
		expect(failed.said).toContain("tests/one.test.ts, passed ");
		expect(kept().map(one => one.test)).toEqual(["tests/two.test.ts"]);
	});

	test("says so too under --fresh, and for a file that no longer loads", async () => {
		const flag = join(root, "fail");
		reset({ one: "expect(value).toBeGreaterThan(0);" });
		write("tests/one.test.ts", `${testOf("one", "")}if (require("node:fs").existsSync(${JSON.stringify(flag)})) throw new Error("load");\n`);
		await change();
		writeFileSync(flag, "");
		const failed = await change(["--fresh"]);
		rmSync(flag);
		expect(failed.code).toBe(1);
		expect(failed.said).toContain("A KEPT RESULT WAS WRONG");
		expect(kept().map(one => one.test)).toEqual(["tests/two.test.ts"]);
	});

	test("says so when the only file that runs no longer loads", async () => {
		const flag = join(root, "fail");
		reset();
		write("tests/one.test.ts", `${testOf("one", "")}if (require("node:fs").existsSync(${JSON.stringify(flag)})) throw new Error("load");\n`);
		await change();
		writeFileSync(flag, "");
		const failed = await change();
		rmSync(flag);
		expect(failed).toMatchObject({ code: 1, ran: ["one"] });
		expect(failed.said).toContain("A KEPT RESULT WAS WRONG");
		expect(kept().map(one => one.test)).toEqual(["tests/two.test.ts"]);
	});

	test("runs everything, and ends as the tests do, where the results cannot be kept", async () => {
		reset();
		writeFileSync(results, "a file where the folder would be");
		const ran = await change();
		rmSync(results);
		expect(ran).toMatchObject({ code: 0, ran: NAMES });
		expect(ran.said).toContain("Could not keep the results");
	});

	test("runs everything where no key can be made", async () => {
		reset();
		await change();
		write("home/.gitconfig", "[broken", root);
		const ran = await change();
		rmSync(join(root, "home/.gitconfig"));
		expect(ran).toMatchObject({ code: 0, ran: NAMES });
		expect(ran.said).toContain("No result is reused: ");
	});

	test.each([
		["every test runs", () => writeFileSync(join(repository, ".bun-version"), "0\n"), []],
		["--as-recorded", () => {}, ["--as-recorded", "--base", "HEAD"]],
	])("keeps nothing when %s", async (_name, make, args) => {
		reset();
		make();
		expect(await change(args)).toMatchObject({ code: 0, ran: NAMES });
		expect(kept()).toEqual([]);
	});

	test("does not keep a test skipped here that ran where it was recorded", async () => {
		reset();
		write("tests/two.test.ts", `${testOf("two", "")}test.skip("left out", () => {});\n`);
		await change();
		expect(kept().map(one => one.test)).toEqual(["tests/one.test.ts"]);
		reset({}, { two: { skipped: ["left out"] } });
		write("tests/two.test.ts", `${testOf("two", "")}test.skip("left out", () => {});\n`);
		await change();
		expect(kept()).toHaveLength(2);
	});

	test("does not keep a result whose files changed while it ran", async () => {
		reset({ two: 'writeFileSync("src/two.ts", "export const value = 3;\\n");' });
		await change();
		expect(kept()).toEqual([]);
	});

	test.each([
		["arguments for bun test", ["--", "--bail"], {}],
		["WebKit", [], { TIMBER_APP_TEST_BROWSER: "webkit" }],
		["screens being updated", [], { TIMBER_UPDATE_SCREENS: "1" }],
	])("neither takes nor keeps a result with %s", async (_name, args, env) => {
		reset();
		await change();
		const before = kept();
		const again = await change(args, { env });
		expect(again.ran).toEqual(NAMES);
		expect(kept()).toEqual(before);
		rmSync(results, { recursive: true, force: true });
		await change(args, { env });
		expect(kept()).toEqual([]);
	});
});

const passed = (key: string, more: Partial<Passed> = {}): Passed => ({ key, test: "tests/x.test.ts", at: new Date().toISOString(), worktree: "/w", duration: 1, ...more });

describe("the folder of passed results", () => {
	test("is under the user's cache, or where TIMBER_TEST_RESULTS says", () => {
		expect(storeFolder({ XDG_CACHE_HOME: "/c" }, "/h")).toBe(join("/c", "timber-app-tests", "results"));
		expect(storeFolder({}, "/h")).toBe(join("/h", ".cache", "timber-app-tests", "results"));
		expect(storeFolder({ TIMBER_TEST_RESULTS: "/r" }, "/h")).toBe("/r");
	});

	test("takes a result of the same test and key, for 14 days after it passed", () => {
		const folder = mkdtempSync(join(tmpdir(), "test-results-"));
		const one = passed("k");
		writeResult(folder, one);
		const at = Date.parse(one.at);
		expect(readResult(folder, "k", one.test, at)).toEqual(one);
		expect(readResult(folder, "k", one.test, at - 1)).toBeNull();
		expect(readResult(folder, "k", one.test, at + KEPT_FOR)).toBeNull();
		expect(readResult(folder, "k", "tests/y.test.ts", at)).toBeNull();
		expect(readResult(folder, "none", one.test, at)).toBeNull();
		writeFileSync(join(folder, "broken.json"), "{");
		expect(readResult(folder, "broken", one.test, at)).toBeNull();
		rmSync(folder, { recursive: true, force: true });
	});

	test("loses results and leftovers as old as that, and nothing else", () => {
		const folder = mkdtempSync(join(tmpdir(), "test-results-"));
		const now = Date.now();
		const old = new Date(now - KEPT_FOR - 1000);
		for (const name of ["old.json", "old.json.1.tmp", "new.json", "note"]) writeFileSync(join(folder, name), "");
		for (const name of ["old.json", "old.json.1.tmp", "note"]) utimesSync(join(folder, name), old, old);
		prune(folder, now);
		expect(readdirSync(folder).sort()).toEqual(["new.json", "note"]);
		prune(join(folder, "none"), now);
		rmSync(folder, { recursive: true, force: true });
	});

	test("leaves no temporary file behind where a result cannot be kept", () => {
		const folder = mkdtempSync(join(tmpdir(), "test-results-"));
		mkdirSync(join(folder, "k.json", "in-the-way"), { recursive: true });
		expect(() => writeResult(folder, passed("k"))).toThrow();
		expect(readdirSync(folder)).toEqual(["k.json"]);
		rmSync(folder, { recursive: true, force: true });
	});

	test("takes writes from several processes at once, each result whole", async () => {
		const folder = mkdtempSync(join(tmpdir(), "test-results-"));
		const store = join(import.meta.dir, "../scripts/test-reuse/store.ts");
		const script = `import { writeResult } from ${JSON.stringify(store)};
for (let at = 0; at < 100; at += 1) writeResult(${JSON.stringify(folder)}, { key: "k" + (at % 5), test: "t", at: new Date().toISOString(), worktree: "x".repeat(5000), duration: at });`;
		const writers = [1, 2, 3, 4].map(() => Bun.spawn([process.execPath, "-e", script], { stdout: "inherit", stderr: "inherit" }));
		expect(await Promise.all(writers.map(writer => writer.exited))).toEqual([0, 0, 0, 0]);
		expect(readdirSync(folder).sort()).toEqual(["k0.json", "k1.json", "k2.json", "k3.json", "k4.json"]);
		for (let at = 0; at < 5; at += 1) expect(readResult(folder, `k${at}`, "t", Date.now())?.worktree).toHaveLength(5000);
		rmSync(folder, { recursive: true, force: true });
	});
});

describe("what a run's report says", () => {
	test("is read for each file", () => {
		const report = `<testsuites><testsuite name="a" file="a.test.ts" failures="1" skipped="1" time="0.5">
<testsuite name="inner" file="a.test.ts" failures="0" time="0.1">
<testcase name="x &amp; y" classname="" file="a.test.ts">
  <skipped />
</testcase></testsuite></testsuite></testsuites>`;
		expect(fileResults(report)).toEqual(new Map([["a.test.ts", { failures: 1, skipped: ["x & y"], duration: 500 }]]));
		expect(skippedTests(report)).toEqual(["x & y"]);
	});

	test("reuse is off where a run does more than test", () => {
		expect(noReuse({})).toBeNull();
		expect(noReuse({ SHOTS: "x" })).toBe("SHOTS is set");
	});
});
