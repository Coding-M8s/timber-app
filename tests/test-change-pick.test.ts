// Each rule `bun run test:change` picks tests by (issue 1509), on made-up projects and maps.
import { describe, expect, test } from "bun:test";
import { type Files, type Scene, choose, picked } from "./support/change-scene";

const math = "export const half = (n) => n / 2;\nexport const double = (n) => n * 2;\nexport const LIMIT = 10;\nexport const over = (n) => n > LIMIT;";
const app = "import { LIMIT, double } from './math';\nexport function show() { return double(LIMIT); }\nexport function hide() { return 0; }";

/** `half` and `double` each have a test, and the app has one that shows and one that hides. */
const project = (change: Scene["change"], more: Partial<Scene> = {}): Scene => ({
	before: { "src/math.ts": math, "src/app.ts": app },
	change,
	tests: {
		"tests/half.test.ts": { ran: { "src/math.ts": ["half"] } },
		"tests/double.test.ts": { ran: { "src/math.ts": ["double"] } },
		"tests/show.test.ts": { ran: { "src/app.ts": ["show"], "src/math.ts": ["double"] } },
		"tests/hide.test.ts": { ran: { "src/app.ts": ["hide"] } },
		"tests/other.test.ts": {},
	},
	weights: { "tests/half.test.ts": 5, "tests/double.test.ts": 3, "tests/show.test.ts": 9, "tests/hide.test.ts": 7, "tests/other.test.ts": 1 },
	...more,
});

describe("code", () => {
	test("a changed function picks the tests that ran it, and the quickest that loads its file", () => {
		expect(picked(project({ "src/math.ts": math.replace("n / 2", "n / 3") }))).toEqual(["tests/double.test.ts", "tests/half.test.ts"]);
		expect(picked(project({ "src/math.ts": math.replace("n * 2", "n * 3") }))).toEqual(["tests/double.test.ts", "tests/show.test.ts"]);
	});

	test.each([
		["what calls it", "export const run = () => 1;\nexport function outer() { return run(); }", "tests/outer.test.ts"],
		["what it is inside", "export function outer() { return [1].map(function run() { return 1; }); }", "tests/outer.test.ts"],
		["everything that loads its file", "export const run = () => 1;", "tests/load.test.ts"],
	])("a function a map recorded elsewhere does not have picks %s", (_name, source, expected) => {
		const scene: Scene = {
			before: { "src/a.ts": source },
			change: { "src/a.ts": source.replace("return 1", "return 2").replace("() => 1", "() => 2") },
			tests: { "tests/outer.test.ts": {}, "tests/load.test.ts": {} },
		};
		// The map was recorded where the function had another name.
		const recorded = { "src/a.ts": source.replaceAll("run", "go") };
		scene.tests["tests/outer.test.ts"] = { ran: { "src/a.ts": source.includes("outer") ? ["outer"] : [] } };
		scene.tests["tests/load.test.ts"] = { ran: { "src/a.ts": [] } };
		expect(picked(scene, [], recorded)).toContain(expected);
	});

	test("two unnamed functions that change places pick the tests of both", () => {
		const view = "export function pick(on) { return on ? () => 1 : () => 2; }";
		const scene: Scene = {
			before: { "src/v.ts": view },
			change: { "src/v.ts": view.replace("() => 1 : () => 2", "() => 2 : () => 1") },
			tests: { "tests/first.test.ts": { ran: { "src/v.ts": ["pick/#0"] } }, "tests/second.test.ts": { ran: { "src/v.ts": ["pick/#1"] } } },
		};
		expect(picked(scene)).toEqual(["tests/first.test.ts", "tests/second.test.ts"]);
	});

	test("a swap beside an addition elsewhere in the file picks the tests of both", () => {
		const view = "export const l = [() => 1, () => 2];\nexport const m = [() => 3];";
		const scene: Scene = {
			before: { "src/v.ts": view },
			change: { "src/v.ts": "export const l = [() => 2, () => 1];\nexport const m = [() => 3, () => 4];" },
			tests: { "tests/second.test.ts": { ran: { "src/v.ts": ["#1"] } } },
		};
		expect(picked(scene)).toEqual(["tests/second.test.ts"]);
	});

	test.each([
		["a sheet moving past a module that brings its own", "import './own.css';\nimport { b } from './b';", "import { b } from './b';\nimport './own.css';"],
		["an effect moving past what needs it", "import './setup';\nimport { b } from './b';", "import { b } from './b';\nimport './setup';"],
	])("%s is a change", (_name, before, after) => {
		const scene: Scene = {
			before: { "src/app.ts": `${before}\nb();`, "src/b.ts": "import './b.css';\nexport const b = () => 1;", "src/b.css": ".b {}", "src/own.css": ".o {}", "src/setup.ts": "globalThis.x = 1;" },
			change: { "src/app.ts": `${after}\nb();` },
			tests: { "tests/a.test.ts": { ran: { "src/app.ts": [] }, sheets: ["src/own.css", "src/b.css"] } },
		};
		expect(picked(scene)).toEqual(["tests/a.test.ts"]);
	});

	test("comments and types alone pick nothing", () => {
		expect(picked(project({ "src/math.ts": `// halves\ntype N = number;\n${math}` }))).toEqual([]);
	});

	test("says why", () => {
		const [first] = choose(project({ "src/math.ts": math.replace("n / 2", "n / 3") })).picked;
		expect(first).toMatchObject({ file: "tests/half.test.ts", reasons: ["runs half() in src/math.ts"] });
	});

	test("a changed value picks what runs the functions that read it, in the files that import it", () => {
		expect(picked(project({ "src/math.ts": math.replace("10", "11") }))).toEqual(["tests/double.test.ts", "tests/show.test.ts"]);
	});

	test("a test that imports the value is picked", () => {
		const scene = project({ "src/math.ts": math.replace("10", "11") });
		scene.before["tests/limit.test.ts"] = "import { LIMIT } from '../src/math';";
		scene.tests["tests/limit.test.ts"] = { ran: { "src/math.ts": [] } };
		expect(picked(scene)).toContain("tests/limit.test.ts");
	});

	test("a value passed on by an export is followed, and one read with import()", () => {
		const scene: Scene = {
			before: { "src/a.ts": "export const A = 1;", "src/b.ts": "export { A as B } from './a';", "src/c.ts": "import { B } from './b';\nexport function f() { return B; }\nexport function g() { return import('./a'); }" },
			change: { "src/a.ts": "export const A = 2;" },
			tests: { "tests/f.test.ts": { ran: { "src/c.ts": ["f"] } }, "tests/g.test.ts": { ran: { "src/c.ts": ["g"] } }, "tests/c.test.ts": { ran: { "src/c.ts": [] } } },
		};
		expect(picked(scene)).toEqual(expect.arrayContaining(["tests/f.test.ts", "tests/g.test.ts"]));
	});

	test("code that runs on load picks everything that loads the file", () => {
		expect(picked(project({ "src/app.ts": `${app}\nwindow.addEventListener('x', hide);` }))).toEqual(["tests/hide.test.ts", "tests/show.test.ts"]);
	});

	test("a removed function picks what ran it, and a removed file what ran any of it", () => {
		expect(picked(project({ "src/app.ts": app.replace("export function hide() { return 0; }", "") }))).toContain("tests/hide.test.ts");
		expect(picked(project({ "src/app.ts": null }))).toEqual(["tests/hide.test.ts", "tests/show.test.ts"]);
	});

	test("a file that no longer parses picks everything that loads it", () => {
		expect(picked(project({ "src/app.ts": "export function (" }))).toEqual(["tests/hide.test.ts", "tests/show.test.ts"]);
	});

	test("a module that is loaded for the first time and does something picks what loads its importer", () => {
		const scene = project({ "src/app.ts": `import { start } from './start';\n${app.replace("return 0", "return start()")}`, "src/start.ts": "register();\nexport const start = () => 1;" });
		expect(picked(scene)).toEqual(["tests/hide.test.ts", "tests/show.test.ts"]);
	});

	test("a new file picks what its importers' changes do, and one quick test of them", () => {
		const scene = project({ "src/app.ts": `import { start } from './start';\n${app.replace("return 0", "return start()")}`, "src/start.ts": "export const start = () => 1;" });
		expect(picked(scene)).toEqual(["tests/hide.test.ts"]);
	});

	test("a change in a built page picks the quickest test of the build", () => {
		const scene = project({ "src/math.ts": math.replace("n / 2", "n / 3") });
		scene.tests["tests/half.test.ts"]!.builds = ["pages"];
		scene.tests["tests/double.test.ts"]!.builds = ["pages"];
		expect(choose(scene).picked.find(pick => pick.file === "tests/double.test.ts")!.reasons).toContain("the quickest test of the pages build, which the change is in");
	});
});

describe("other files", () => {
	const data = (path: string, uses: Scene["tests"], change: Scene["change"], before: Files = { [path]: "old" }, more: Partial<Scene> = {}): string[] =>
		picked({ before, change, tests: { "tests/other.test.ts": {}, ...uses }, ...more });

	test("a test that reads a changed file is picked, comments and all for a source read as text", () => {
		expect(data("docs/a.md", { "tests/a.test.ts": { files: ["docs/a.md"] } }, { "docs/a.md": "new" })).toEqual(["tests/a.test.ts"]);
		expect(data("src/a.ts", { "tests/a.test.ts": { files: ["src/a.ts"] } }, { "src/a.ts": "// more\nconst a = 1;" }, { "src/a.ts": "const a = 1;" })).toEqual(["tests/a.test.ts"]);
	});

	test("a support file changed only in comments picks only what reads code as text", () => {
		const support = "tests/support/a.ts";
		const sweep = Array.from({ length: 20 }, (_at, at) => `src/${at}.ts`);
		const uses = { "tests/a.test.ts": { files: [support] }, "tests/all.test.ts": { files: [support, ...sweep] } };
		expect(data(support, uses, { [support]: "// more\nexport const a = 1;" }, { [support]: "export const a = 1;" })).toEqual(["tests/all.test.ts"]);
		expect(data(support, uses, { [support]: "export const a = 2;" }, { [support]: "export const a = 1;" })).toEqual(["tests/a.test.ts", "tests/all.test.ts"]);
	});

	test("a new or changed test is picked, a removed one is not", () => {
		expect(data("x", {}, { "tests/new.test.ts": "" }, {})).toEqual(["tests/new.test.ts"]);
		expect(data("x", { "tests/a.test.ts": {} }, { "tests/a.test.ts": null }, { "tests/a.test.ts": "" })).toEqual([]);
	});

	test("a new file picks what looked for it or listed its folder, a removed one what asked after it", () => {
		expect(data("x", { "tests/a.test.ts": { absent: ["docs/b"] }, "tests/b.test.ts": { listed: ["docs"] }, "tests/c.test.ts": { checked: ["docs/b/c.md"] } }, { "docs/b/c.md": "new" }, {})).toEqual(["tests/a.test.ts", "tests/b.test.ts"]);
		expect(data("docs/c.md", { "tests/c.test.ts": { checked: ["docs/c.md"] }, "tests/r.test.ts": { listed: ["."] } }, { "docs/c.md": null })).toEqual(["tests/c.test.ts", "tests/r.test.ts"]);
		expect(data("docs/c.md", { "tests/c.test.ts": { checked: ["docs/c.md"] } }, { "docs/c.md": "new" })).toEqual([]);
	});

	test("what a build read, looked for, or listed reaches the tests of its pages", () => {
		const uses = { "tests/page.test.ts": { builds: ["pages"] } };
		const builds = { pages: { files: ["vite.config.ts"], absent: ["new.config.ts"], listed: ["public"] } };
		expect(data("vite.config.ts", uses, { "vite.config.ts": "new" }, { "vite.config.ts": "old" }, { builds })).toEqual(["tests/page.test.ts"]);
		expect(data("x", uses, { "new.config.ts": "new" }, {}, { builds })).toEqual(["tests/page.test.ts"]);
		expect(data("x", uses, { "public/a.png": "new" }, {}, { builds })).toEqual(["tests/page.test.ts"]);
	});
});

describe("unknown and missing records", () => {
	const scene = (unknown: string[], change: Scene["change"], more: Scene["tests"][string] = {}): Scene => ({
		before: { "src/a.ts": "export const a = () => 1;", "src/b.ts": "export const b = () => 1;", "docs/a.md": "old" },
		change,
		tests: { "tests/u.test.ts": { unknown, ran: { "src/a.ts": [] }, ...more }, "tests/b.test.ts": { ran: { "src/b.ts": ["b"] } } },
	});

	test("a test unknown for what its record cannot bound is picked by any change", () => {
		for (const reason of ["read the project's Git data", "reached the network: 1.1.1.1 (git)", "did not pass while recorded", "something new"]) {
			expect(picked(scene([reason], { "docs/a.md": "new" }))).toEqual(["tests/u.test.ts"]);
		}
		expect(picked(scene(["did not end"], {}))).toEqual([]);
	});

	test("one that lost only a window or a browser's last words is picked when the change touches what it names", () => {
		const narrow = ["a page opened a window, which is not followed"];
		expect(picked(scene(narrow, { "docs/a.md": "new" }))).toEqual([]);
		expect(picked(scene(narrow, { "src/a.ts": "export const a = () => 2;" }))).toContain("tests/u.test.ts");
		expect(picked(scene(narrow, { "src/new.ts": "export const n = 1;" }))).toContain("tests/u.test.ts");
		// What any page of its build runs, its window may run too.
		const shared = scene(narrow, { "src/b.ts": "export const b = () => 2;" }, { builds: ["pages"] });
		shared.tests["tests/b.test.ts"]!.builds = ["pages"];
		expect(picked(shared)).toContain("tests/u.test.ts");
	});

	test("a test the map does not have is picked by any change", () => {
		expect(picked(scene([], { "docs/a.md": "new" }), ["tests/unrecorded.test.ts"])).toContain("tests/unrecorded.test.ts");
	});
});

describe("packages and pins", () => {
	const manifest = (more: object) => JSON.stringify({ name: "a", version: "1", scripts: { one: "x" }, type: "module", ...more });
	const scene = (path: string, before: string, after: string, more: Partial<Scene> = {}): Scene => ({
		before: { [path]: before, "tests/reads.test.ts": "readFileSync('package.json')", "tests/runs.test.ts": "Bun.spawn(['bun', 'run', 'one'])", "src/v.ts": "import pkg from '../package.json';\nexport const version = () => pkg.version;" },
		change: { [path]: after },
		tests: {
			"tests/reads.test.ts": {}, "tests/runs.test.ts": {}, "tests/other.test.ts": {},
			"tests/version.test.ts": { ran: { "src/v.ts": ["version"] } },
			"tests/pack.test.ts": { packages: ["react"] },
			"tests/page.test.ts": { builds: ["pages"] },
		},
		builds: { pages: { files: ["package.json"], packages: ["@x/y"] } },
		...more,
	});

	test("a changed script picks what names it or package.json", () => {
		expect(picked(scene("package.json", manifest({}), manifest({ scripts: { one: "y" } })))).toEqual(["tests/reads.test.ts", "tests/runs.test.ts"]);
	});

	test("a changed version also picks what runs on it", () => {
		expect(picked(scene("package.json", manifest({}), manifest({ version: "2" })))).toEqual(["tests/page.test.ts", "tests/reads.test.ts", "tests/version.test.ts"]);
	});

	test.each([["type", manifest({ type: "commonjs" }), 'package.json changed "type"'], ["text", "{", "package.json could not be read"]])("another key or a broken file runs everything (%s)", (_name, after, why) => {
		const chosen = choose(scene("package.json", manifest({}), after));
		expect(chosen.everything).toBe(why);
		expect(chosen.picked).toHaveLength(6);
	});

	test("a changed locked package picks what read it, and the builds that did", () => {
		const lock = (react: string, y: string) => `{ "packages": { "react": ["react@${react}"], "a/@x/y": ["@x/y@${y}"], }, }`;
		expect(picked(scene("bun.lock", lock("1", "1"), lock("2", "1")))).toEqual(["tests/pack.test.ts"]);
		expect(picked(scene("bun.lock", lock("1", "1"), lock("1", "2")))).toEqual(["tests/page.test.ts"]);
	});

	test("the pinned Bun runs everything", () => {
		expect(choose(scene(".bun-version", "1.0.0", "1.0.1")).everything).toBe("the pinned Bun changed (.bun-version)");
	});

	test("a changed data file the app imports picks what reads its value", () => {
		const data: Scene = {
			before: { "src/d.json": "[1]", "src/u.ts": "import d from './d.json';\nexport const first = () => d[0];" },
			change: { "src/d.json": "[2]" },
			tests: { "tests/u.test.ts": { ran: { "src/u.ts": ["first"] } } },
		};
		expect(picked(data)).toEqual(["tests/u.test.ts"]);
	});
});

describe("style sheets", () => {
	const view = "export const view = () => '<i class=\"new row\">';\nexport const bare = () => 'cell';";
	const sheet = ":root { --gap: 1px; --wide: var(--gap); }\n.row { margin: var(--wide); }\n.cell { top: 0; }";
	const scene = (after: string | null, more: Scene["tests"] = {}): Scene => ({
		before: { "src/app.css": sheet, "src/view.ts": view, "src/entry.ts": "import './app.css';" },
		change: { "src/app.css": after },
		tests: {
			"tests/row.test.ts": { sheets: ["src/app.css"], rules: [".row"], ran: { "src/view.ts": ["view"] } },
			"tests/cell.test.ts": { sheets: ["src/app.css"], rules: [".cell"], ran: { "src/view.ts": ["bare"] } },
			"tests/root.test.ts": { sheets: ["src/app.css"], rules: [":root"] },
			...more,
		},
	});

	test("a changed or removed rule picks what used it", () => {
		expect(picked(scene(sheet.replace("top: 0", "top: 1px")))).toEqual(["tests/cell.test.ts"]);
		expect(picked(scene(sheet.replace(".cell { top: 0; }", "")))).toEqual(["tests/cell.test.ts"]);
	});

	test("a new rule picks what could show its classes", () => {
		expect(picked(scene(`${sheet}\n.new { top: 0; }`))).toEqual(["tests/row.test.ts"]);
		expect(picked(scene(`${sheet}\n.new.cell { top: 0; }`))).toEqual([]);
	});

	test("a new rule for an element, or for a class no source spells, picks every page with the sheet", () => {
		for (const rule of ["button", ".nowhere", ".cm-line"]) expect(picked(scene(`${sheet}\n${rule} { top: 0; }`))).toHaveLength(3);
	});

	test("a changed custom property picks what uses what reads it", () => {
		expect(picked(scene(sheet.replace("--gap: 1px", "--gap: 2px")))).toEqual(["tests/row.test.ts"]);
	});

	test("an at-rule picks every page with the sheet", () => {
		expect(picked(scene(`@font-face { font-family: x; }\n${sheet}`))).toHaveLength(3);
	});

	test("a short record of rules is asked for the classes instead", () => {
		const partial = { "tests/short.test.ts": { sheets: ["src/app.css"], rulesPartial: "reloaded", ran: { "src/view.ts": ["view"] } } };
		expect(picked(scene(sheet.replace("margin: var(--wide)", "margin: 0"), partial))).toEqual(["tests/row.test.ts", "tests/short.test.ts"]);
		expect(picked(scene(sheet.replace("top: 0", "top: 1px"), partial))).toEqual(["tests/cell.test.ts"]);
	});

	test("a new sheet picks what could show it among the pages of what imports it", () => {
		const added: Scene = {
			before: { "src/view.ts": view, "src/entry.ts": "import './view';" },
			change: { "src/entry.ts": "import './view';\nimport './new.css';", "src/new.css": ".row { top: 0; }" },
			tests: { "tests/row.test.ts": { ran: { "src/entry.ts": [], "src/view.ts": ["view"] } }, "tests/other.test.ts": { ran: { "src/entry.ts": [] } } },
		};
		expect(picked(added)).toContain("tests/row.test.ts");
		expect(picked(added)).not.toContain("tests/elsewhere.test.ts");
	});

	test("a sheet no longer imported picks what used its rules", () => {
		const dropped: Scene = { ...scene(sheet), change: { "src/entry.ts": "" } };
		dropped.tests["tests/row.test.ts"]!.ran = { "src/entry.ts": [] };
		expect(picked(dropped)).toContain("tests/row.test.ts");
	});

	test("so does one that leaves with the module that imported it", () => {
		const indirect: Scene = {
			before: { "src/app.ts": "import './part';", "src/part.ts": "import './part.css';", "src/part.css": ".s { top: 0; }" },
			change: { "src/app.ts": "", "src/part.ts": null },
			tests: { "tests/s.test.ts": { sheets: ["src/part.css"], rules: [".s"], ran: { "src/app.ts": [] } } },
		};
		expect(choose(indirect).picked[0]!.reasons).toContain("uses the rule .s of src/part.css");
	});

	test("imports that change places pick the pages of the sheets that did", () => {
		const two: Scene = {
			before: { "src/app.ts": "import './a';\nimport './b';", "src/a.ts": "import './a.css';", "src/b.ts": "import './b.css';", "src/a.css": ".a {}", "src/b.css": ".b {}" },
			change: { "src/app.ts": "import './b';\nimport './a';" },
			tests: { "tests/a.test.ts": { sheets: ["src/a.css"] }, "tests/b.test.ts": { sheets: ["src/b.css"] } },
		};
		expect(picked(two).length).toBeGreaterThan(0);
	});

	test("a property read in an animation picks every page with that sheet", () => {
		const animated: Scene = {
			before: { "src/a.css": ":root { --x: 1px; }", "src/b.css": "@keyframes k { to { top: var(--x); } }" },
			change: { "src/a.css": ":root { --x: 2px; }" },
			tests: { "tests/k.test.ts": { sheets: ["src/a.css", "src/b.css"] } },
		};
		expect(picked(animated)).toEqual(["tests/k.test.ts"]);
	});

	test("a class that only a test page or a test page's source spells is looked up there", () => {
		const page: Scene = {
			before: { "src/a.css": ".x {}", "src/a.ts": "export const a = () => 'row';", "tests/support/p-page.tsx": "export const p = () => 'row';" },
			change: { "src/a.css": ".x {}\n.row { top: 0; }" },
			tests: { "tests/p.test.ts": { sheets: ["src/a.css"], ran: { "tests/support/p-page.tsx": ["p"] } }, "tests/q.test.ts": { sheets: ["src/a.css"] } },
		};
		expect(choose(page).picked.map(pick => pick.file)).toEqual(["tests/p.test.ts"]);
	});

	test("a class is looked up under the key its function had", () => {
		const moved: Scene = {
			before: { "src/a.css": ".x {}", "src/t.ts": "export const t = [() => 'p', () => 'q'];\nexport const u = [() => 'row'];" },
			change: { "src/a.css": ".x {}\n.row { top: 0; }", "src/t.ts": "export const t = [() => 'p'];\nexport const u = [() => 'row'];" },
			tests: { "tests/row.test.ts": { sheets: ["src/a.css"], ran: { "src/t.ts": ["#2"] } }, "tests/other.test.ts": { sheets: ["src/a.css"] } },
		};
		expect(picked(moved)).toEqual(["tests/row.test.ts"]);
	});

	test("a class spelled by a new function alone brings in no other test", () => {
		const fresh: Scene = {
			before: { "src/a.css": ".x {}", "src/v.ts": "export const v = () => 1;" },
			change: { "src/a.css": ".x {}\n.row { top: 0; }", "src/v.ts": "const part = () => 'row';\nexport const v = () => part();" },
			tests: { "tests/v.test.ts": { sheets: ["src/a.css"], ran: { "src/v.ts": ["v"] } }, "tests/other.test.ts": { sheets: ["src/a.css"], ran: { "src/v.ts": [] } } },
			// The quickest test that loads the file is run as well.
			weights: { "tests/other.test.ts": 2 },
		};
		expect(picked(fresh)).toEqual(["tests/v.test.ts"]);
	});

	test("nor does one spelled deep in a new file", () => {
		const fresh: Scene = {
			before: { "src/a.css": ".x {}", "src/v.ts": "export const v = () => 1;" },
			change: { "src/a.css": ".x {}\n.row { top: 0; }", "src/new.ts": "const part = () => [1].map(() => 'row');\nexport const rare = () => part();", "src/v.ts": "import { rare } from './new';\nexport const v = () => rare();" },
			tests: { "tests/v.test.ts": { sheets: ["src/a.css"], ran: { "src/v.ts": ["v"] } }, "tests/other.test.ts": { sheets: ["src/a.css"], ran: { "src/v.ts": [] } } },
			weights: { "tests/other.test.ts": 2 },
		};
		expect(picked(fresh)).toEqual(["tests/v.test.ts"]);
	});

	test("a file no record has reaches the tests of all its importers", () => {
		const two: Scene = {
			before: { "src/c.ts": "export const c = 1;\nwindow.c = c;", "src/a.ts": "import './c';\nexport const a = 1;", "src/b.ts": "import './c';\nexport const b = 1;" },
			change: { "src/c.ts": "export const c = 2;\nwindow.c = c;" },
			tests: { "tests/a.test.ts": { ran: { "src/a.ts": [] } }, "tests/b.test.ts": { ran: { "src/b.ts": [] } } },
		};
		expect(picked(two)).toEqual(["tests/a.test.ts", "tests/b.test.ts"]);
	});

	test("looking a class up does not take its constants for changed", () => {
		const looked: Scene = {
			before: { "src/a.css": ".x {}", "src/names.ts": "export const names = ['badge'];", "src/u.ts": "import { names } from './names';\nexport const u = () => names;" },
			change: { "src/a.css": ".x {}\n.badge { top: 0; }" },
			tests: { "tests/page.test.ts": { sheets: ["src/a.css"], ran: { "src/u.ts": ["u"] } }, "tests/unit.test.ts": { ran: { "src/u.ts": ["u"] } } },
		};
		expect(picked(looked)).toEqual(["tests/page.test.ts"]);
	});
});

test("the picks come with the most likely to fail first, then the quickest", () => {
	const chosen = choose(project({ "src/math.ts": math.replace("n * 2", "n * 3").replace("n / 2", "n / 3"), "tests/other.test.ts": "new" }));
	expect(chosen.picked.map(pick => pick.file)).toEqual(["tests/other.test.ts", "tests/double.test.ts", "tests/half.test.ts", "tests/show.test.ts"]);
});
