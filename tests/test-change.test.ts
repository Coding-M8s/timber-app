// `bun run test:change` on a small real repository (issue 1509): it lists and runs what a change can break,
// runs more with a missing or old map, never less, and changes no file or ref. Linux only, as records are.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { choose, listing, main, testArguments } from "../scripts/test-change";
import { changesSince, git, haveCommit } from "../scripts/test-change/git";
import { fetchMap, keptMap, readMap } from "../scripts/test-change/map";
import { Tier } from "../scripts/test-change/choice";
import { QUICK_MS, quickCut } from "../scripts/test-change/quick";

const CLI = join(import.meta.dir, "../scripts/test-change.ts");

let root = "";
let repository = "";
let start = "";
let mapFile = "";

const write = (path: string, text: string) => {
	mkdirSync(dirname(join(repository, path)), { recursive: true });
	writeFileSync(join(repository, path), text);
};
const commit = (message: string) => {
	git(repository, "add", "-A");
	git(repository, "-c", "user.name=t", "-c", "user.email=t@localhost", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", message);
	return git(repository, "rev-parse", "HEAD").trim();
};
const restore = () => {
	git(repository, "reset", "--quiet", "--hard", start);
	git(repository, "clean", "--quiet", "-fd");
};

const testOf = (name: string, imports: string, body: string) => `import { expect, test } from "bun:test";\n${imports}\ntest("${name}", () => { ${body} });\n`;
const half = "export const half = (n: number) => n / 2;\n";
const double = "export const double = (n: number) => n * 2;\n";

const mapOf = (more: object = {}) => ({
	version: 1, commit: start, platform: "linux", versions: {}, builds: {},
	source: { "src/half.ts": [], "src/double.ts": [] },
	tests: {
		"tests/half.test.ts": { ran: { "src/half.ts": [0, 1] }, files: ["tests/half.test.ts"] },
		"tests/double.test.ts": { ran: { "src/double.ts": [0, 1] }, files: ["tests/double.test.ts"] },
	},
	...more,
});

const options = (more: object = {}) => ({ list: false, paths: false, base: "HEAD", map: mapFile, fetch: false, "as-recorded": false, ...more });
const files = (more?: object) => choose(repository, options(more), "linux").picked.map(pick => pick.file);
const run = (...args: string[]) => {
	// Results of the fixture stay in the fixture, not in this machine's store.
	const env = { ...process.env, TIMBER_TEST_RESULTS: join(root, "results") };
	const result = Bun.spawnSync([process.execPath, CLI, "--map", mapFile, ...args], { cwd: repository, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	return { code: result.exitCode, out: result.stdout.toString(), err: result.stderr.toString() };
};

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "test-change-fixture-"));
	repository = join(root, "repository");
	mkdirSync(repository);
	git(repository, "init", "--quiet");
	write("src/half.ts", half);
	write("src/double.ts", double);
	write("tests/half.test.ts", testOf("halves", 'import { half } from "../src/half";', "expect(half(4)).toBe(2);"));
	write("tests/double.test.ts", testOf("doubles", 'import { double } from "../src/double";', "expect(double(4)).toBe(8);"));
	// Together they pass the time of a quick run.
	write("tests/timings.json", JSON.stringify({ files: { "tests/half.test.ts": 70_000, "tests/double.test.ts": 90_000 } }));
	start = commit("start");
	mapFile = join(root, "map.json");
	writeFileSync(mapFile, JSON.stringify(mapOf()));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("how far down the list --quick goes", () => {
	const times: Record<string, number> = { "a.test.ts": 50_000, "b.test.ts": 60_000, "c.test.ts": 20_000, "d.test.ts": 1_000 };
	const picked = Object.keys(times).map(file => ({ file, tier: Tier.direct, reasons: [] }));
	const cut = (changed: string[] = [], weights = times) => {
		const { run, left } = quickCut(picked, new Set(changed), file => weights[file]!);
		return [run.map(pick => pick.file[0]).join(""), left.map(pick => pick.file[0]).join("")];
	};

	test("stops at the first file that would pass 2 minutes, and runs none below it", () => {
		expect(QUICK_MS).toBe(120_000);
		expect(cut()).toEqual(["ab", "cd"]);
		expect(cut([], { ...times, "c.test.ts": 10_000 })).toEqual(["abc", "d"]);
		expect(cut([], { ...times, "a.test.ts": 121_000 })).toEqual(["", "abcd"]);
	});

	test("counts a changed test first, wherever it is in the list, and keeps the list's order", () => {
		expect(cut(["c.test.ts"])).toEqual(["ac", "bd"]);
		expect(cut(["d.test.ts", "b.test.ts"])).toEqual(["abd", "c"]);
	});

	test("runs every changed test, past 2 minutes too", () => {
		expect(cut(["a.test.ts", "b.test.ts", "c.test.ts"])).toEqual(["abc", "d"]);
	});

	test("gives a test main changed, which something else picks too, the turn it would have unchanged", () => {
		const list = [{ file: "b.test.ts", tier: Tier.changed, otherwise: Tier.direct, reasons: [] }, ...["c.test.ts", "a.test.ts"].map(file => ({ file, tier: Tier.direct, reasons: [] }))];
		const { run, left } = quickCut(list, new Set(), file => ({ ...times, "a.test.ts": 70_000 })[file]!);
		// By its time among the direct picks: after c, before a.
		expect([run.map(pick => pick.file), left.map(pick => pick.file)]).toEqual([["b.test.ts", "c.test.ts"], ["a.test.ts"]]);
	});

	test("gives a test that differs from the map but was not changed here, with no other reason, time last", () => {
		const theirs = [{ file: "b.test.ts", tier: Tier.changed, reasons: [] }, ...picked.filter(pick => pick.file !== "b.test.ts")];
		const names = (known: boolean, weights = times) => quickCut(theirs, new Set(), file => weights[file]!, known).run.map(pick => pick.file[0]).join("");
		expect(names(true)).toBe("acd");
		// Where all the others fit, it takes what is left, at its place in the list.
		expect(names(true, { ...times, "a.test.ts": 30_000 })).toBe("bacd");
		// Where the branch's own tests cannot be told apart, none waits.
		expect(names(false)).toBe("ba");
	});
});

describe.if(process.platform === "linux")("test:change", () => {
	test("picks nothing for no change, and says what it compared", () => {
		restore();
		expect(files()).toEqual([]);
		expect(run()).toMatchObject({ code: 0, out: expect.stringContaining("Running 0 of 2 test files.") });
	});

	test("--list says what it picks and why, and runs nothing", () => {
		restore();
		write("src/half.ts", half.replace("/ 2", "/ 3"));
		const listed = run("--list");
		expect(listed.out).toContain("1 of 2 test files");
		expect(listed.out).toContain("tests/half.test.ts");
		expect(listed.out).toContain("    runs half() in src/half.ts");
		expect(listed.err).not.toContain("Ran ");
		expect(run("--paths").out).toBe("tests/half.test.ts\n");
	});

	test("lists, prints paths, and runs nothing for no change, in this process too", async () => {
		restore();
		const said: string[] = [];
		const call = (...args: string[]) => main(["--map", mapFile, ...args], repository, line => said.push(line));
		expect(await call()).toBe(0);
		write("src/half.ts", half.replace("/ 2", "/ 3"));
		expect(await call("--list")).toBe(0);
		expect(await call("--paths")).toBe(0);
		expect(said).toEqual([expect.stringContaining("Running 0 of 2"), expect.stringContaining("half() in src/half.ts"), "tests/half.test.ts"]);
	});

	test("runs what it picked, and fails as it does", () => {
		restore();
		write("src/half.ts", half.replace("/ 2", "/ 3"));
		const failed = run();
		expect(failed.code).toBe(1);
		expect(failed.err).toContain("(fail) halves");
		expect(failed.err).toContain("Ran 1 test across 1 file.");
	});

	test("an old map runs what changed since it too", () => {
		restore();
		write("src/double.ts", double.replace("* 2", "* 3"));
		commit("another's change");
		write("src/half.ts", half.replace("/ 2", "/ 3"));
		expect(files().sort()).toEqual(["tests/double.test.ts", "tests/half.test.ts"]);
		// Taken to describe the base, it picks for the change alone.
		expect(files({ "as-recorded": true })).toEqual(["tests/half.test.ts"]);
	});

	test.each([
		["no map", () => join(root, "none.json"), "there is no test map at"],
		["a broken one", () => { writeFileSync(join(root, "broken.json"), "{"); return join(root, "broken.json"); }, "cannot be read"],
		["one of another version", () => saved("version.json", { version: 0 }), "the test map is of version 0"],
		["one of a changed tree", () => saved("changed.json", { commit: `${start}-changed` }), "on a tree with changes of its own"],
		["one of another system", () => saved("system.json", { platform: "darwin" }), "was recorded on darwin"],
		["one without records", () => saved("empty.json", { tests: null }), "lacks its records"],
		["one of a commit that is not here", () => saved("commit.json", { commit: "1".repeat(40) }), "is not here"],
	])("%s runs every test", (_name, path, why) => {
		restore();
		const chosen = choose(repository, options({ map: path() }), "linux");
		expect(chosen.everything).toContain(why);
		expect(chosen.picked).toHaveLength(2);
		expect(listing(chosen)).toContain("Every test runs:");
		expect(testArguments(chosen, [])).toEqual(["--parallel=4", "--timeout=30000", "--timings", "tests/timings.json"]);
	});

	function saved(name: string, more: object): string {
		writeFileSync(join(root, name), JSON.stringify(mapOf(more)));
		return join(root, name);
	}

	test("another system runs every test", () => {
		expect(choose(repository, options(), "win32").everything).toContain("records are made on Linux");
	});

	test("the files to run are given in order, by path", () => {
		restore();
		write("src/half.ts", half.replace("/ 2", "/ 3"));
		expect(testArguments(choose(repository, options(), "linux"), ["--bail"])).toEqual(["--parallel=4", "--timeout=30000", "--bail", "./tests/half.test.ts"]);
	});

	test("sees staged, untracked and deleted files, and writes nothing", () => {
		restore();
		write("src/new.ts", "export const n = 1;\n");
		git(repository, "rm", "--quiet", "--cached", "src/double.ts");
		rmSync(join(repository, "src/half.ts"));
		const index = join(repository, ".git/index");
		const state = () => [git(repository, "for-each-ref"), git(repository, "rev-parse", "HEAD"), readFileSync(index, "base64"), statSync(index).mtimeMs];
		const before = state();
		expect(changesSince(repository, start)).toEqual([{ path: "src/half.ts", status: "removed" }, { path: "src/new.ts", status: "added" }]);
		expect(run("--list").code).toBe(0);
		expect(state()).toEqual(before);
	});

	test("a commit that is not here and cannot be fetched is told", () => {
		expect(haveCommit(repository, "2".repeat(40))).toBe(false);
		expect(haveCommit(repository, start)).toBe(true);
	});

	test("the map is kept in the Git folder, and a failed download says why", () => {
		restore();
		expect(keptMap(repository)).toBe(join(repository, ".git/timber-test-map.json.gz"));
		expect(fetchMap(repository, keptMap(repository))).toContain("gh could not list the recordings");
		writeFileSync(keptMap(repository), Bun.gzipSync(JSON.stringify(mapOf())));
		expect(typeof readMap(keptMap(repository))).toBe("object");
		rmSync(keptMap(repository));
	});

	const bothSources = () => {
		write("src/half.ts", half.replace("/ 2", "/ 2 + 0"));
		write("src/double.ts", double.replace("* 2", "* 2 + 0"));
	};
	const quickly = async (...args: string[]) => {
		const said: string[] = [];
		const code = await main(["--map", mapFile, "--base", "HEAD", "--quick", ...args], repository, line => said.push(line), { results: join(root, "results") });
		return { code, said: said.join("\n") };
	};

	test("--quick runs the top of the list, and says before and after what it left out", () => {
		restore();
		bothSources();
		const quick = run("--quick", "--base", "HEAD", "--fresh");
		expect(quick.code).toBe(0);
		expect(quick.err).toContain("Ran 1 test across 1 file.");
		expect(quick.out).toContain("--quick takes 1 of the 2 picked test files, 70.0 s of usual test time.\nIt leaves out 1 file, 90.0 s.");
		expect(quick.out.trimEnd().split("\n").at(-1)).toBe("NOT every picked test ran: --quick left out 1 file, 90.0 s of usual test time. CI runs every test.");
	});

	test("--quick ends the same way when what it ran failed", async () => {
		restore();
		bothSources();
		write("src/half.ts", half.replace("/ 2", "/ 3"));
		const quick = await quickly("--fresh");
		expect(quick.code).toBe(1);
		expect(quick.said).toEndWith("--quick left out 1 file, 90.0 s of usual test time. CI runs every test.");
	});

	test("--list --quick shows what runs and what is left out, and --paths --quick what runs", async () => {
		restore();
		bothSources();
		const listed = (await quickly("--list")).said;
		expect(listed).toMatch(/Run with --quick: 1 file, 70\.0 s\.\ntests\/half\.test\.ts[^]*Left out by --quick: 1 file, 90\.0 s\.\ntests\/double\.test\.ts \(90\.0 s\)\n    runs double\(\)/);
		expect(listed).not.toContain("NOT every picked test ran");
		expect((await quickly("--paths")).said).toBe("tests/half.test.ts");
	});

	test("--quick that leaves nothing out says so, and no more", async () => {
		restore();
		write("src/half.ts", half.replace("/ 2", "/ 2 + 0"));
		const quick = await quickly();
		expect(quick.said).toContain("It leaves none out.");
		expect(quick.said).not.toContain("NOT every");
	});

	test("--quick runs the branch's new and changed tests, committed or not, past 2 minutes", async () => {
		restore();
		write("tests/double.test.ts", testOf("doubles", 'import { double } from "../src/double";', "expect(double(2)).toBe(4);"));
		write("src/half.ts", half.replace("/ 2", "/ 2 + 0"));
		const paths = async (base: string) => (await quickly("--paths", "--base", base)).said;
		expect(await paths("HEAD")).toBe("tests/double.test.ts");
		commit("this branch's test");
		expect(await paths(start)).toBe("tests/double.test.ts");
		write("tests/half.test.ts", testOf("halves", 'import { half } from "../src/half";', "expect(half(2)).toBe(1);"));
		expect(await paths(start)).toBe("tests/half.test.ts\ntests/double.test.ts");
	});

	test("--quick runs a test main changed that covers the branch's change in its turn", async () => {
		restore();
		write("tests/half.test.ts", testOf("halves", 'import { half } from "../src/half";', "expect(half(2)).toBe(1);"));
		const main = commit("main edited the test of half");
		restore();
		bothSources();
		const map = saved("main-half.json", { commit: main });
		expect((await quickly("--paths", "--map", map, "--base", main)).said).toBe("tests/half.test.ts");
	});

	test("--quick gives main's changed tests no time before the branch's picks, with a map recorded on main", async () => {
		restore();
		write("tests/double.test.ts", testOf("doubles", 'import { double } from "../src/double";', "expect(double(2)).toBe(4);"));
		const main = commit("main moved on after the branch forked");
		restore();
		write("src/half.ts", half.replace("/ 2", "/ 2 + 0"));
		const map = saved("main.json", { commit: main });
		expect((await quickly("--paths", "--map", map, "--base", main)).said).toBe("tests/half.test.ts");
		expect((await quickly("--list", "--map", map, "--base", main)).said).toContain("Left out by --quick: 1 file, 90.0 s.\ntests/double.test.ts");
	});

	test("--quick runs a test the branch changed though the map already holds it", async () => {
		restore();
		write("tests/double.test.ts", testOf("doubles", 'import { double } from "../src/double";', "expect(double(2)).toBe(4);"));
		const branch = commit("this branch's test, which the map was recorded with");
		const map = saved("branch.json", { commit: branch });
		expect((await quickly("--paths", "--map", map, "--base", start)).said).toBe("tests/double.test.ts");
		expect((await quickly("--list", "--map", map, "--base", start)).said).toContain("1 of 2 test files, 90.0 s of test time.\nRun with --quick: 1 file, 90.0 s.\ntests/double.test.ts (90.0 s)\n    changed on this branch");
	});

	test("--quick warns when there is no merge base to tell the branch's tests by", () => {
		restore();
		expect(run("--quick", "--list", "--base", "no-such-branch").err).toContain("No merge base with no-such-branch");
	});

	test("--quick cuts the list of every test too, and shows both groups", () => {
		restore();
		const listed = run("--quick", "--list", "--base", "HEAD", "--map", join(root, "none.json"));
		expect(listed.out).toContain("Every test is picked: there is no test map at");
		expect(listed.out).not.toContain("Every test runs");
		expect(listed.out).toMatch(/Run with --quick: 1 file, 70\.0 s\.\ntests\/half\.test\.ts \(70\.0 s\)\nLeft out by --quick: 1 file, 90\.0 s\.\ntests\/double\.test\.ts/);
		const ran = run("--quick", "--base", "HEAD", "--map", join(root, "none.json"));
		expect(ran.err).toContain("Ran 1 test across 1 file.");
		expect(ran.out).toContain("NOT every picked test ran");
	});
});
