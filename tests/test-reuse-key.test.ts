// The key of a kept result (issue 1510): every kind of input, changed one at a time, gives another key, and a
// test whose record says too little has none. On a small real repository, with the machine stood in for.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestMap, TestRecord } from "../scripts/record/format";
import { git } from "../scripts/test-change/git";
import { keys, writtenByPrograms } from "../scripts/test-reuse/key";
import { environment, type Machine } from "../scripts/test-reuse/machine";

let root = "";
let repository = "";
let home = "";
let programs = "";

const TEST = "tests/a.test.ts";

const write = (path: string, text: string | Uint8Array, under = repository) => {
	mkdirSync(dirname(join(under, path)), { recursive: true });
	writeFileSync(join(under, path), text);
};
const installed = (name: string, version: string, code: string) => {
	write(`node_modules/${name}/package.json`, JSON.stringify({ name, version }));
	write(`node_modules/${name}/index.js`, code);
};

const record: TestRecord = {
	ran: { "src/a.ts": [0, 1] },
	files: [TEST, "tests/fixtures/a.json", "tests/support/help.ts", "dist/built.js"],
	checked: ["dist/asked"],
	absent: ["dist/override"],
	listed: ["docs", "out"],
	outside: ["~/.settings", "~/.config/google-chrome/Crash Reports/settings.dat"],
	packages: ["used"],
	programs: ["sh", "git"],
	builds: ["pages"],
};

const map = (more: Partial<TestRecord> = {}): TestMap => ({
	version: 1, commit: "1".repeat(40), platform: "linux", versions: {}, source: {},
	builds: { pages: { files: ["dist/config.js"], packages: ["built-with"], absent: ["dist/extra"], listed: ["public-out"] } },
	tests: { [TEST]: { ...record, ...more } },
});

const VERSIONS = { bun: "1.4.4", git: "git version 2", timber: "0.5.7", chrome: "Chrome 1", "chrome-pinned": "Chrome 2" };

const machine = (more: Partial<Machine> = {}): Machine => ({
	platform: "linux", arch: "x64", home,
	env: { PATH: "/usr/bin", HOME: home, TZ: "UTC" },
	versions: () => VERSIONS,
	which: name => (name === "sh" || name === "timber" ? join(programs, name) : null),
	...more,
});

const keyIn = (folder: string, on = machine()) => {
	const found = keys(folder, map(), on)(TEST);
	if (!("key" in found)) throw new Error(found.refused);
	return found.key;
};

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "test-reuse-key-"));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

let made = 0;
/** A project of its own for each case, so that one change is all that differs. */
function fresh(): string {
	made += 1;
	const folder = join(root, String(made));
	repository = join(folder, "repository");
	home = join(folder, "home");
	programs = join(folder, "programs");
	mkdirSync(repository, { recursive: true });
	git(repository, "init", "--quiet");
	write(".gitignore", "node_modules/\ndist/\nout/\npublic-out/\nvendor/\ncoverage/\n.fallow/\n.hutch/\n.env\n");
	write("src/a.ts", "export const a = 1;\n");
	write("src/unnamed.ts", "export const b = 2;\n");
	write(TEST, "test\n");
	write("tests/fixtures/a.json", "{}\n");
	write("tests/support/help.ts", "export {};\n");
	write("docs/one.md", "one\n");
	write("dist/built.js", "built\n");
	write("dist/asked", "");
	write("dist/config.js", "config\n");
	write("out/one", "");
	write("public-out/one", "");
	installed("used", "1.0.0", "used");
	installed("built-with", "1.0.0", "built");
	installed("other", "1.0.0", "other");
	write(".settings", "a", home);
	write(".config/google-chrome/Crash Reports/settings.dat", "a", home);
	write("sh", "sh 1", programs);
	write("timber", "timber 1", programs);
	return folder;
}

const append = (path: string, under?: string) => write(path, "changed\n", under);

describe.if(process.platform === "linux")("the key of a result", () => {
	test("is the same again, and in another worktree with the same content", () => {
		const folder = fresh();
		const first = keyIn(repository);
		expect(keyIn(repository)).toBe(first);
		const other = join(folder, "other");
		cpSync(repository, other, { recursive: true });
		expect(keyIn(other, machine({ env: { PATH: `${other}/node_modules/.bin:/usr/bin`, HOME: home, TZ: "UTC", PWD: other } }))).toBe(first);
	});

	test("tells binary files apart that read as the same text", () => {
		fresh();
		write("src/a.ts", new Uint8Array([0xfe]));
		const before = keyIn(repository);
		write("src/a.ts", new Uint8Array([0xff]));
		expect(keyIn(repository)).not.toBe(before);
	});

	test.each<[string, () => void]>([
		["source the record names", () => append("src/a.ts")],
		["source it does not name", () => append("src/unnamed.ts")],
		["the test file", () => append(TEST)],
		["a fixture", () => append("tests/fixtures/a.json")],
		["a support file", () => append("tests/support/help.ts")],
		["a new untracked file", () => append("src/new.ts")],
		["an ignored file no record names", () => append("dist/computed.js")],
		["the Electrobun devkit", () => append(".hutch/devkit/api/view.ts")],
		["a removed file", () => rmSync(join(repository, "docs/one.md"))],
		["whether a file can be run", () => chmodSync(join(repository, "src/a.ts"), 0o755)],
		["an ignored file it reads", () => append("dist/built.js")],
		["a file it asks about, gone", () => rmSync(join(repository, "dist/asked"))],
		["a file it looked for, there now", () => append("dist/override")],
		["a folder it lists", () => append("out/two")],
		["a file its page build reads", () => append("dist/config.js")],
		["a file its page build looked for", () => append("dist/extra")],
		["a folder its page build lists", () => append("public-out/two")],
		["a file outside the project", () => append(".settings", home)],
		["the content of a package it reads", () => write("node_modules/used/index.js", "patched")],
		["the content of a package its build reads", () => write("node_modules/built-with/index.js", "patched")],
		["the version of another installed package", () => installed("other", "2.0.0", "other")],
		["a package installed inside another", () => write("node_modules/used/node_modules/deep/package.json", `{"version":"1"}`)],
		["a program it starts", () => append("sh", programs)],
		["the Timber on PATH", () => append("timber", programs)],
		["the fetched Timber", () => append("vendor/timber/timber")],
		["an env file, ignored", () => append(".env")],
		["Git's settings", () => write(".gitconfig", "[core]\n\tautocrlf = true\n", home)],
		["Git's ignore list", () => append(".config/git/ignore", home)],
		["Timber's settings", () => append(".config/timber/config.toml", home)],
		["Bun's settings", () => append(".bunfig.toml", home)],
	])("changes with %s", (_kind, change) => {
		fresh();
		const before = keyIn(repository);
		change();
		expect(keyIn(repository)).not.toBe(before);
	});

	test.each<[string, Partial<Machine> | (() => Partial<Machine>)]>([
		["Bun", { versions: () => ({ ...VERSIONS, bun: "1.4.5" }) }],
		["Git", { versions: () => ({ ...VERSIONS, git: "git version 3" }) }],
		["Timber", { versions: () => ({ ...VERSIONS, timber: "0.5.8" }) }],
		["Chrome", { versions: () => ({ ...VERSIONS, chrome: "Chrome 9" }) }],
		["the pinned Chrome", { versions: () => ({ ...VERSIONS, "chrome-pinned": "Chrome 9" }) }],
		["the system", { platform: "darwin" }],
		["the processor", { arch: "arm64" }],
		["an environment variable", () => ({ env: { PATH: "/usr/bin", HOME: home, TZ: "CET" } })],
		["PATH", () => ({ env: { PATH: "/opt/bin:/usr/bin", HOME: home, TZ: "UTC" } })],
	])("changes with %s", (_kind, more) => {
		fresh();
		const before = keyIn(repository);
		expect(keyIn(repository, machine(typeof more === "function" ? more() : more))).not.toBe(before);
	});

	test("takes no notice of the folders tools write in the project", () => {
		fresh();
		const before = keyIn(repository);
		for (const path of ["coverage/lcov.info", ".fallow/cache", ".hutch/toolchains/lock"]) append(path);
		expect(keyIn(repository)).toBe(before);
	});

	test("takes no notice of what a program writes for itself", () => {
		fresh();
		const before = keyIn(repository);
		append(".config/google-chrome/Crash Reports/settings.dat", home);
		expect(keyIn(repository)).toBe(before);
		expect(writtenByPrograms("~/.local/share/pki/nssdb/cert9.db")).toBe(true);
		expect(writtenByPrograms("~/.gitconfig")).toBe(false);
	});

	test.each<[string, TestMap, string]>([
		["something unknown in its record", map({ unknown: ["reached the network"] }), "its record is unknown: reached the network"],
		["no record", { ...map(), tests: {} }, "it has no record"],
		["a build the map lacks", map({ builds: ["gone"] }), "its record names a page build the map lacks"],
		["a folder outside the project in place of a file", map({ outside: ["~/.config"] }), "it uses ~/.config, which is no file"],
	])("is refused for %s", (_kind, records, refused) => {
		fresh();
		expect(keys(repository, records, machine())(TEST)).toEqual({ refused });
	});

	test("holds a session's variables only as set, or not at all", () => {
		const env = { TIMBER_APP_STATUS: "/tmp/one", SHLVL: "2", npm_lifecycle_event: "test", CLAUDE_CODE_SESSION_ID: "x", CODEX_SESSION_ID: "s", CODEX_THREAD_ID: "t", CODEX_TOOL_CALL_ID: "c", CLAUDE_CONFIG_DIR: "/c", CODEX_HOME: "/x", CLAUDE_CODE_EFFORT_LEVEL: "max", npm_config_cache: "/n", UNSET: undefined };
		expect(environment(env, "/r")).toEqual([["CLAUDE_CODE_EFFORT_LEVEL", "max"], ["CLAUDE_CONFIG_DIR", "/c"], ["CODEX_HOME", "/x"], ["TIMBER_APP_STATUS", "set"], ["npm_config_cache", "/n"]]);
	});

	test.each<[string, string]>([
		["an ignore file Git's settings name", "[core]\n\texcludesFile = ~/named\n"],
		["a hooks folder Git's settings name", "[core]\n\thooksPath = ~/hooks\n"],
		["a file Git's settings include under a condition", "[includeIf \"gitdir:/nowhere/\"]\n\tpath = named\n"],
	])("changes with %s", (_kind, settings) => {
		fresh();
		write(".gitconfig", settings, home);
		write("named", "a", home);
		write("hooks/pre-commit", "a", home);
		const before = keyIn(repository);
		append(settings.includes("hooksPath") ? "hooks/pre-commit" : "named", home);
		expect(keyIn(repository)).not.toBe(before);
	});

	test("takes a session's folder on PATH for what it holds", () => {
		const folder = fresh();
		const guard = (id: string, text: string) => {
			write(`guard/${id}/rm`, text, folder);
			return machine({ env: { PATH: `${join(folder, "guard", id)}:/usr/bin`, HOME: home } });
		};
		const first = keyIn(repository, guard("0123456789abcdef0123", "guard"));
		expect(keyIn(repository, guard("fedcba98765432100000", "guard"))).toBe(first);
		expect(keyIn(repository, guard("00000000000000000000", "another guard"))).not.toBe(first);
	});

	// Codex puts a folder of its own programs on PATH, under a new name for each session.
	test.each(["arg0", "arg0-linux"])("takes Codex's folder in tmp/%s on PATH for what it holds", parent => {
		const folder = fresh();
		const codex = (name: string, text: string) => {
			const own = `.codex/tmp/${parent}/${name}`;
			write(`${own}/apply_patch`, text, folder);
			return machine({ env: { PATH: `${join(folder, own)}:/usr/bin`, HOME: home } });
		};
		const first = keyIn(repository, codex("codex-arg09zAb8S", "patch"));
		expect(keyIn(repository, codex("codex-arg0LNeJR9", "patch"))).toBe(first);
		expect(keyIn(repository, codex("codex-arg0Ne5BSt", "another patch"))).not.toBe(first);
	});

	test("is refused while the tree holds a repository of its own", () => {
		fresh();
		git(repository, "init", "--quiet", "inside");
		write("inside/file", "a");
		expect(keys(repository, map(), machine())(TEST)).toEqual({ refused: "the tree holds a repository of its own, inside/" });
	});

	test("cannot be made where Git's settings cannot be read", () => {
		fresh();
		write(".gitconfig", "[broken", home);
		expect(() => keys(repository, map(), machine())).toThrow("Git's settings could not be read");
	});
});
