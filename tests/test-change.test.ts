// `bun run test:change` on a small real repository (issue 1509): it lists and runs what a change can break,
// runs more with a missing or old map, never less, and changes no file or ref. Linux only, as records are.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { choose, listing, main, testArguments } from "../scripts/test-change";
import { changesSince, git, haveCommit } from "../scripts/test-change/git";
import { fetchMap, keptMap, readMap } from "../scripts/test-change/map";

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
	const result = Bun.spawnSync([process.execPath, CLI, "--map", mapFile, ...args], { cwd: repository, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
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
	start = commit("start");
	mapFile = join(root, "map.json");
	writeFileSync(mapFile, JSON.stringify(mapOf()));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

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
});
