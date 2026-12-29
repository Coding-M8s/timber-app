import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { cssImports, cssRules, ruleAt } from "../scripts/record/css";
import { compareMaps, mergeMaps, summarize, unite, withMissing, type TestMap } from "../scripts/record/format";
import { instrument, isSource } from "../scripts/record/functions";
import { HIT, JOURNAL_VARIABLE, RECORD_VARIABLE, type Entry } from "../scripts/record/journal";
import { endPage, pageRecorder, recordingFlags } from "../scripts/record/page";
import { makeRecord, type Places } from "../scripts/record/record";
import { skippedTests } from "../scripts/record/junit";
import { parseOptions, shardOf } from "../scripts/record/run";
import { runEvents, traceEvents, unescapeTraced } from "../scripts/record/trace";
import { recordingConfig, recordPlugin, type BuildNotes } from "../scripts/record/vite";
import { cachedBuild, filesUnder } from "./support/build-cache";

const root = resolve(import.meta.dirname, "..");

/** Run instrumented code, and answer what it reported. */
function reported(source: string, call = ""): number[] {
	const done = instrument(source, "a.ts")!;
	const ran: number[] = [];
	const code = new Bun.Transpiler({ loader: "ts" }).transformSync(done.code);
	const globals = globalThis as unknown as Record<string, unknown>;
	const before = globals[HIT];
	globals[HIT] = (_: string, number: number) => ran.push(number);
	try {
		new Function(`${code}\n${call}`)();
	} catch {
		// What ran before it threw is the point.
	} finally {
		globals[HIT] = before;
	}
	return ran;
}

describe("instrumenting a source file", () => {
	test("numbers each function body, and says which ran and that the file loaded", () => {
		const source = `const one = () => 1;\nfunction two() { return [1].map(x => x + 1); }\nclass Three { value = 3; four() {} get five() { return 5; } }`;
		expect(reported(source, "two()")).toEqual([0, 2, 3]);
		expect(reported(source, "new Three().five")).toEqual([0, 5]);
		expect(instrument(source, "a.ts")!.functions.map(range => range[4])).toEqual(["one", "two", "", "four", "five"]);
	});

	test("counts a function whose parameters throw with what is around it, not as never run", () => {
		const source = `const fail = () => { throw new Error(); };\nfunction f(x = fail()) { return x; }`;
		const [, body] = instrument(source, "a.ts")!.functions;
		// The parameters are before the body's range.
		expect(body).toEqual([2, 24, 2, 37, "f"]);
		expect(reported(source, "f()")).toEqual([0, 1]);
	});

	test("says the file loaded before anything in it can throw, after its comments and directives", () => {
		expect(reported(`throw new Error("no");\nfunction f() {}`)).toEqual([0]);
		const code = instrument(`/** @jsxImportSource react */\n"use client";\nexport const x = 1;`, "a.ts")!.code;
		expect(code.startsWith(`/** @jsxImportSource react */\n"use client";\n`)).toBe(true);
		expect(code.split("\n")).toHaveLength(3);
	});

	test("leaves a file it cannot parse to be followed as a whole", () => {
		expect(instrument("const = ;", "a.ts")).toBeNull();
		expect(instrument(".a {}", "a.css")).toBeNull();
	});

	test("handles every source of the app and keeps it readable to Bun", () => {
		const unreadable = filesUnder(resolve(root, "src")).filter(isSource).filter(path => {
			const done = instrument(readFileSync(path, "utf8"), relative(root, path));
			if (!done) return true;
			new Bun.Transpiler({ loader: path.endsWith("x") ? "tsx" : "ts" }).transformSync(done.code);
			return false;
		});
		expect(unreadable).toEqual([]);
	}, 60_000);
});

describe("the rules of a style sheet", () => {
	const sheet = `@import "./b.css" layer(x);\n/* .no { } */\n@layer components { .a::before { content: "}"; } }\n@media (max-width: 640px) {\n  .b,\n  .c { color: red; & .d { color: blue } }\n}\n@keyframes k { from { opacity: 0 } }\n@font-face { font-family: F }`;

	test("are keyed by their at-rules and selector, the same with or without a layer around them", () => {
		expect(cssRules(sheet).map(rule => rule.key)).toEqual([
			".a::before",
			"@media (max-width: 640px) | .b, .c | & .d",
			"@media (max-width: 640px) | .b, .c",
		]);
		expect(cssImports(sheet)).toEqual(["./b.css"]);
	});

	test("are found again from where Chrome says a used rule starts", () => {
		const rules = cssRules(sheet);
		expect(ruleAt(rules, sheet.indexOf("& .d"))!.key).toBe("@media (max-width: 640px) | .b, .c | & .d");
		expect(ruleAt(rules, sheet.indexOf("@media"))).toBeUndefined();
	});
});

const openat = (cwd: string, path: string, flags = "O_RDONLY", result = "3") => `openat(AT_FDCWD<${cwd}>, "${path}", ${flags}) = ${result}`;
const exec = (program: string, ...args: string[]) => `execve("${program}", [${[program, ...args].map(arg => `"${arg}"`).join(", ")}], 0x7ff /* 9 vars */) = 0`;

describe("reading a trace", () => {
	test("finds what was read, looked for, missing, listed, and run", () => {
		const trace = [
			openat("/p", "a.ts", "O_RDONLY|O_CLOEXEC", "3</p/a.ts>"),
			openat("/p", "out.log", "O_WRONLY|O_CREAT"),
			openat("/p", "none", "O_RDONLY", "-1 ENOENT (No such file or directory)"),
			openat("/p", "dir", "O_RDONLY|O_DIRECTORY"),
			`newfstatat(AT_FDCWD</p>, "b.ts", {st_mode=S_IFREG|0644, st_size=1, ...}, 0) = 0`,
			`newfstatat(AT_FDCWD</p>, "dir", {st_mode=S_IFDIR|0755, st_size=1, ...}, 0) = 0`,
			`newfstatat(3</p/a.ts>, "", {st_mode=S_IFREG|0644, ...}, AT_EMPTY_PATH) = 0`,
			openat("/p", "\\303\\251.txt"),
			exec("/usr/bin/git", "log"),
		].join("\n");
		expect(traceEvents(trace, "/p")).toEqual([
			{ kind: "read", path: "/p/a.ts" },
			{ kind: "missing", path: "/p/none" },
			{ kind: "list", path: "/p/dir" },
			{ kind: "check", path: "/p/b.ts" },
			{ kind: "read", path: "/p/é.txt" },
			{ kind: "run", path: "/usr/bin/git", args: ["/usr/bin/git", "log"] },
		]);
		expect(unescapeTraced('a\\"b\\n')).toBe('a"b\n');
	});

	test("names where a link led, as well as the link", () => {
		expect(traceEvents(openat("/tmp/x", "link/a.md", "O_RDONLY", "3</p/docs/a.md>"), "/p")).toEqual([
			{ kind: "read", path: "/tmp/x/link/a.md" },
			{ kind: "read", path: "/p/docs/a.md" },
		]);
	});

	test("leaves out a name server Chrome only asks the route to, and no other program's", () => {
		const probe = `connect(5<UDP:[1]>, {sa_family=AF_INET, sin_port=htons(53), sin_addr=inet_addr("8.8.8.8")}, 16) = 0`;
		const found = (program: string) => runEvents(new Map([[1, `${exec(program)}\n${probe}`]]), "/p", new Set()).filter(event => event.kind === "connect").length;
		expect([found("/opt/google/chrome/chrome"), found("/usr/bin/git")]).toEqual([0, 1]);
		// Chrome's helpers are Chrome.
		expect(runEvents(new Map([[1, `${exec("/opt/google/chrome/chrome")}\n${exec("/proc/self/exe")}\n${probe}`]]), "/p", new Set()).some(event => event.kind === "connect")).toBe(false);
	});

	test("resolves a path that names no folder from where the process is, which a child takes from its parent", () => {
		const traces = new Map([
			[1, [`chdir("/p/sub") = 0`, "vfork() = 2", `fchdir(4</p/other>) = 0`, `access("c", F_OK) = 0`].join("\n")],
			[2, `access("d", F_OK) = 0`],
		]);
		expect(runEvents(traces, "/p", new Set()).flatMap(event => ("path" in event ? [event.path] : []))).toEqual(["/p/sub/d", "/p/other/c"]);
	});

	test("leaves out the folders a Bun process opened only when it tells its own listings, its threads too", () => {
		const listed = openat("/p", "src", "O_RDONLY|O_DIRECTORY");
		const traces = new Map([
			[1, [exec("/usr/bin/bun"), "clone3({flags=CLONE_THREAD}, 88) = 2", listed, "vfork() = 3"].join("\n")],
			[2, listed],
			[3, [exec("/usr/bin/find"), listed].join("\n")],
		]);
		const count = (told: number[]) => runEvents(traces, "/p", new Set(told)).filter(event => event.kind === "list").length;
		expect(count([1])).toBe(1);
		expect(count([])).toBe(3);
	});

	test("tells a socket that leaves the machine or looks a name up, and io_uring", () => {
		const connect = (kind: string, address: string, port = 443) => `connect(5<${kind}:[1]>, {sa_family=AF_INET, sin_port=htons(${port}), sin_addr=inet_addr("${address}")}, 16) = 0`;
		const trace = [
			connect("TCP", "127.0.0.1"),
			connect("TCP", "93.184.216.34"),
			connect("UDP", "93.184.216.34"),
			connect("UDP", "127.0.0.53", 53),
			connect("UDP", "8.8.8.8", 53),
			`connect(5<UNIX:[2]>, {sa_family=AF_UNIX, sun_path="/run/x"}, 110) = 0`,
			`io_uring_setup(8, {flags=0}) = 3`,
		].join("\n");
		expect(traceEvents(trace, "/p")).toEqual([
			{ kind: "connect", address: "93.184.216.34" },
			{ kind: "connect", address: "127.0.0.53" },
			{ kind: "connect", address: "8.8.8.8", probe: true },
			{ kind: "socket", path: "/run/x" },
			{ kind: "unseen", call: "io_uring" },
		]);
	});
});

const places: Places = {
	root: "/p",
	home: "/home/u",
	temporary: ["/tmp"],
	gitFolders: ["/main/.git"],
	mirrored: new Set(["src/a.ts"]),
	isFolder: path => path === "/p/src",
	pinnedChrome: "/p/node_modules/.cache/chrome/chrome",
};

describe("a test file's record", () => {
	const read = (path: string) => ({ kind: "read" as const, path });
	const run = (path: string, ...args: string[]) => ({ kind: "run" as const, path, args: [path, ...args] });

	test("names the downloaded Timber as a program, not by its files", () => {
		const timber = "/p/vendor/timber/v1/linux-x64/timber";
		expect(makeRecord([run(timber), read(timber), { kind: "missing", path: "/p/vendor/timber/v1/linux-x64/dirname" }], [], places))
			.toEqual({ programs: ["timber"] });
	});

	test("leaves out names that are new in every run", () => {
		expect(makeRecord([read("/p/.fallow/cache.bin.LNNmtL.tmp"), { kind: "missing", path: "/p/http_127.0.0.1_34243.indexeddb.blob" }, read("/p/.fallowrc.json")], [], places))
			.toEqual({ files: [".fallowrc.json"] });
	});

	test("sorts paths into files, packages, what is outside, and programs", () => {
		const record = makeRecord([
			read("/p/tests/a.test.ts"), read("/p/src"), read("/p/node_modules/@a/b/index.js"), read("/p/node_modules/.cache/x"),
			read("/home/u/.gitconfig"), read("/home/u/.cache/fonts"), read("/tmp/x/made"), read("/usr/lib/libc.so"),
			{ kind: "check", path: "/p/src/a.ts" }, { kind: "check", path: "/p/src/b.css" },
			run("/usr/bin/git"), run("/tmp/x/bin/timber"), run("/p/node_modules/.cache/chrome/chrome", "--type=renderer"),
		], [["ran", "src/a.ts", 2], ["ran", "src/a.ts", 0], ["rule", ".a"]], places);
		expect(record).toEqual({
			ran: { "src/a.ts": [0, 2] },
			files: ["src/b.css", "tests/a.test.ts"],
			checked: ["src/a.ts"],
			packages: ["@a/b"],
			outside: ["~/.gitconfig"],
			programs: ["chrome-pinned", "git"],
			rules: [".a"],
		});
	});

	test("is unknown for what cannot be followed", () => {
		const unknown = (...events: Parameters<typeof makeRecord>[0]) => makeRecord(events, [["browser", "/tmp/followed"]], places).unknown;
		expect(unknown(read("/p/.git"))).toEqual(["read the project's Git data"]);
		expect(unknown(read("/main/.git/index"))).toEqual(["read the project's Git data"]);
		expect(unknown({ kind: "connect", address: "1.2.3.4", by: "git" })).toEqual(["reached the network: 1.2.3.4 (git)"]);
		const browser = ["started a browser whose pages were not followed"];
		expect(unknown(run("/opt/google/chrome/chrome", "--user-data-dir=/tmp/other"))).toEqual(browser);
		expect(unknown(run("/usr/bin/chromium"))).toEqual(browser);
		expect(unknown(run("/opt/google/chrome/chrome", "--user-data-dir=/tmp/followed"), run("/usr/bin/chromium", "--version"))).toBeUndefined();
	});
});

const map = (tests: TestMap["tests"], changes: Partial<TestMap> = {}): TestMap => ({ version: 1, commit: "c", platform: "linux", versions: { bun: "1" }, source: {}, builds: {}, tests, ...changes });

describe("maps", () => {
	test("unite shards and recordings, keeping everything either saw", () => {
		const one = map({ "a.test.ts": { ran: { "src/a.ts": [0, 2] }, files: ["x"] } });
		const two = map({ "a.test.ts": { ran: { "src/a.ts": [1] }, unknown: ["why"] }, "b.test.ts": {} });
		const merged = mergeMaps([one, two]);
		expect(merged.tests["a.test.ts"]).toEqual({ ran: { "src/a.ts": [0, 1, 2] }, files: ["x"], unknown: ["why"] });
		expect(unite({}, { rulesPartial: "p" })).toEqual({ rulesPartial: "p" });
		expect(() => mergeMaps([one, map({}, { commit: "d" })])).toThrow("different commit");
		expect(() => mergeMaps([one, map({}, { versions: { bun: "2" } })])).toThrow("different programs");
	});

	test("say so for a test file nothing recorded, and count what is unknown", () => {
		const full = withMissing(map({ "a.test.ts": { ran: { "src/a.ts": [0, 1] } } }), ["a.test.ts", "b.test.ts"]);
		expect(full.tests["b.test.ts"]).toEqual({ unknown: ["was not recorded"] });
		expect(summarize(full)).toMatchObject({ tests: 2, unknown: { "was not recorded": 1 } });
	});

	test("are compared by what each test file holds", () => {
		const one = map({ "a.test.ts": { ran: { "src/a.ts": [0, 1] } }, "same.test.ts": { files: ["x"] } });
		const two = map({ "a.test.ts": { ran: { "src/a.ts": [0] }, files: ["y"] }, "same.test.ts": { files: ["x"] } });
		expect(compareMaps(one, two)).toEqual([{ test: "a.test.ts", first: ["ran src/a.ts 1"], second: ["files y"] }]);
	});
});

describe("the recording runner", () => {
	test("reads its options", () => {
		expect(parseOptions(["--record", "out", "--shard=2/8"])).toMatchObject({ out: "out", shard: { index: 2, count: 8 }, files: [] });
		expect(() => parseOptions(["--record", "out", "--coverage"])).toThrow("--coverage");
		expect(() => parseOptions(["--record", "out", "--shard=9/8"])).toThrow("1 to n");
	});

	test("gives each shard about as much time, and every file to one", () => {
		const files = ["a", "b", "c", "d", "e"];
		const timings = { a: 100, b: 60, c: 50, d: 10 };
		const shards = [1, 2].map(index => shardOf({ files, durations: timings }, { index, count: 2 }));
		expect(shards.flat().sort()).toEqual(files);
		expect(shards[0]).toContain("a");
		expect(shards[1]).not.toContain("a");
	});

	test("names the skipped tests of a JUnit report", () => {
		const report = `<testcase name="ran" time="1" />\n<testcase name="left out" time="0">\n <skipped />\n</testcase>`;
		expect(skippedTests(report)).toEqual(["left out"]);
	});
});

// A recording itself runs these files with the recording's environment.
test.skipIf(process.env[JOURNAL_VARIABLE] !== undefined)("outside a recording nothing is recorded or changed", () => {
	expect(pageRecorder()).toBeNull();
	const flags = ["--a", "--host-resolver-rules=MAP timber.test 127.0.0.1"];
	expect(recordingFlags(flags)).toEqual(flags);
	const config = { logLevel: "silent" as const };
	expect(recordingConfig(config)).toBe(config);
});

test.skipIf(process.env[JOURNAL_VARIABLE] !== undefined)("a recording's browser keeps a test's own resolver rules beside its own", () => {
	process.env[JOURNAL_VARIABLE] = "journal";
	try {
		expect(recordingFlags(["--a", "--host-resolver-rules=MAP timber.test 127.0.0.1"])).toEqual([
			"--a", "--host-resolver-rules=MAP timber.test 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
		]);
	} finally {
		delete process.env[JOURNAL_VARIABLE];
	}
});

describe("the build and the page of a recording", () => {
	const folder = mkdtempSync(join(tmpdir(), "record-build-"));
	afterAll(() => rmSync(folder, { recursive: true, force: true }));

	/** A build of one module and two sheets, one importing the other, with a service worker of its own. */
	function built(): BuildNotes {
		mkdirSync(join(folder, "src"), { recursive: true });
		mkdirSync(join(folder, "builds", "pages"), { recursive: true });
		mkdirSync(join(folder, "node_modules/x"), { recursive: true });
		writeFileSync(join(folder, "src/a.css"), `@import "./b.css";\n.a { color: red }`);
		writeFileSync(join(folder, "src/b.css"), ".b { color: red }");
		writeFileSync(join(folder, "node_modules/x/x.css"), ".x { color: red }");
		const plugin = recordPlugin(folder) as unknown as {
			transform(code: string, id: string): { code: string } | null;
			generateBundle(options: { dir: string }, bundle: object): void;
			writeBundle(options: { dir: string }, bundle: object): void;
		};
		for (const file of ["src/a.ts", "src/sw.ts"]) expect(plugin.transform("export const a = 1;", join(folder, file))!.code).toContain(HIT);
		for (const left of ["src/a.ts?worker", "node_modules/x/y.ts", "src/a.json"]) expect(plugin.transform("export const a = 1;", join(folder, left))).toBeNull();
		const bundle = {
			"index.js": { type: "chunk", name: "index", fileName: "index.js", moduleIds: [join(folder, "src/a.ts"), join(folder, "src/a.css")], viteMetadata: { importedCss: new Set(["assets/index-1.css"]) } },
			// A chunk of styles alone, which Vite takes out of the bundle afterwards.
			"x.js": { type: "chunk", name: "x", fileName: "x.js", moduleIds: [join(folder, "node_modules/x/x.css")], viteMetadata: { importedCss: new Set(["assets/x-1.css"]) } },
			"sw.js": { type: "chunk", name: "sw", fileName: "sw.js", moduleIds: [join(folder, "src/sw.ts")] },
		};
		const options = { dir: join(folder, "builds", "pages") };
		plugin.generateBundle(options, bundle);
		plugin.writeBundle(options, { "a.css": { type: "asset", fileName: "assets/index-1.css" } });
		expect(() => plugin.writeBundle(options, { "b.css": { type: "asset", fileName: "assets/lost-1.css" } })).toThrow("lost-1.css");
		return JSON.parse(readFileSync(join(folder, "builds", "pages.json"), "utf8")) as BuildNotes;
	}

	test("names each built sheet's sources and rules, and not the service worker as instrumented", () => {
		expect(built()).toEqual({
			instrumented: ["src/a.ts"],
			sheets: { "index-1.css": ["src/a.css", "src/b.css"], "x-1.css": [] },
			rules: [".a", ".b"],
			others: [".x"],
		});
	});

	test("says a browser that is gone leaves the record unknown", async () => {
		built();
		const told: Entry[] = [];
		const recorder = pageRecorder(folder, (...entry) => void told.push(entry))!;
		await recorder.start(<Result>(method: string) => method === "CSS.takeCoverageDelta" ? Promise.reject(new Error("The browser closed its connection.")) : Promise.resolve({} as Result));
		await endPage(recorder);
		expect(told).toEqual([["unknown", "a browser was gone before it told all it ran"]]);
	});

	test("leaves a kept build as it was outside a recording", async () => {
		const cacheRoot = join(folder, "timber-test-pages");
		const built = cachedBuild({ cacheRoot, inputs: () => [], marker: "done", build: async out => void (mkdirSync(out, { recursive: true }), writeFileSync(join(out, "done"), "")) });
		if (process.env[RECORD_VARIABLE] === undefined) expect((await built()).startsWith(cacheRoot)).toBe(true);
	});

	test("tells what a page ran and styled, and when the rules may be short", async () => {
		built();
		const told: Entry[] = [];
		const recorder = pageRecorder(folder, (...entry) => void told.push(entry))!;
		const text = ".a { color: red }\n.x { color: red }\n.new { color: red }";
		let coverage = [0, text.indexOf(".x"), text.indexOf(".new")].map(startOffset => ({ styleSheetId: "1", startOffset, used: true }));
		await recorder.start(<Result>(method: string) => Promise.resolve((method === "CSS.takeCoverageDelta" ? { coverage } : { text }) as Result));
		recorder.heard({ method: "CSS.styleSheetAdded", params: { header: { styleSheetId: "1", sourceURL: "http://127.0.0.1/assets/index-1.css" } } });
		recorder.heard({ method: "CSS.styleSheetAdded", params: { header: { styleSheetId: "2", sourceURL: "" } } });
		recorder.heard({ method: "Runtime.bindingCalled", params: { name: "__timberRecord", payload: "src/a.ts#2" } });
		// A document the support asked for, and then one it did not, as after going back.
		await recorder.leave();
		coverage = [];
		for (const frame of [{}, { parentId: "1" }, {}]) recorder.heard({ method: "Page.frameNavigated", params: { frame } });
		recorder.heard({ method: "CSS.styleSheetAdded", params: { header: { styleSheetId: "3", sourceURL: "http://127.0.0.1/assets/other-1.css" } } });
		recorder.heard({ method: "Runtime.bindingCalled", params: { name: "__timberRecord", payload: "worker" } });
		recorder.heard({ method: "Page.windowOpen", params: {} });
		await endPage(recorder);
		await recorder.flush();
		expect(told).toEqual([
			["sheet", "src/a.css"],
			["sheet", "src/b.css"],
			["ran", "src/a.ts", 2],
			["rule", ".a"],
			["rulesPartial", "a used rule matches no rule of a source file"],
			["rulesPartial", "a page left its document by itself"],
			["unknown", "a page loaded a built style sheet of another build"],
			["unknown", "a page started a Worker, which the recorder cannot follow"],
			["unknown", "a page opened a window, which is not followed"],
		]);
	});
});
