import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { auditMeasured, type Steps } from "../scripts/audit-measured";
import { git, makeRepository } from "./support/timber";

let folder: string;
let root: string;
let base: string;
let commands: string[][];
let audited: unknown;
let coverageFile: string;
let printed: string[];

beforeEach(() => {
	folder = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-audit-test-")));
	root = makeRepository(folder, "sample", { "src/a.ts": "export const a = 1;\n", "README.md": "Sample\n" });
	base = git(root, "rev-parse", "HEAD").trim();
	git(root, "update-ref", "refs/remotes/origin/main", base);
	git(root, "switch", "-c", "feature");
	commands = [];
	audited = undefined;
	coverageFile = "";
	printed = [];
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));

function write(path: string, text: string): void {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), text);
}

const argument = (command: string[], name: string) => command[command.indexOf(name) + 1]!;
const testCommand = () => commands.find(command => command.includes("test"));
const auditCommand = () => commands.find(command => command.includes("audit"))!;

/** Stand-ins for the tests and the audit: the tests write `lcov`, and the audit's coverage map is kept. */
function steps({ tests = 0, audit = 0, lcov = "TN:\nSF:src/a.ts\nDA:1,3\nend_of_record\n" }: { tests?: number | null; audit?: number | null; lcov?: string | null } = {}): Steps {
	return {
		run: async command => {
			commands.push(command);
			if (command.includes("audit")) {
				coverageFile = argument(command, "--coverage");
				audited = JSON.parse(readFileSync(coverageFile, "utf8"));
				return audit;
			}
			const dir = command.find(part => part.startsWith("--coverage-dir="))!.slice("--coverage-dir=".length);
			if (lcov !== null) writeFileSync(join(dir, "lcov.info"), lcov);
			return tests;
		},
		functions: () => [{ path: "src/a.ts", name: "a", line: 1, col: 0, lineCount: 1 }],
		log: line => printed.push(line),
	};
}

const output = () => printed.join("\n");

describe("a change with source files", () => {
	for (const [how, change] of [
		["committed", () => { write("src/a.ts", "export const a = 2;\n"); git(root, "commit", "-am", "Change"); }],
		["uncommitted", () => write("src/a.ts", "export const a = 2;\n")],
		["untracked", () => write("src/new.tsx", "export const b = 1;\n")],
		["deleted", () => rmSync(join(root, "src/a.ts"))],
	] as const) {
		test(`runs the related tests with coverage when it is ${how}, and audits with that coverage`, async () => {
			change();
			expect(await auditMeasured(root, steps())).toBe(0);

			expect(testCommand()!.slice(1, 4)).toEqual(["run", "test", `--changed=${base}`]);
			expect(testCommand()).toContain("--path-ignore-patterns=**/*-browser.test.ts");
			expect(testCommand()).toContain("--coverage-reporter=lcov");
			expect(auditCommand().slice(1, 7)).toEqual(["x", "--no-install", "fallow", "audit", "--base", "origin/main"]);
			expect(Object.keys(audited as object)).toEqual(["src/a.ts"]);
			expect(output()).toBe("");
		});
	}

	test("compares the tests with where the branch left origin/main, not with a main that moved on", async () => {
		write("src/a.ts", "export const a = 2;\n");
		git(root, "commit", "-am", "Change");
		git(root, "switch", "-c", "moved", base);
		write("src/other.ts", "export const other = 1;\n");
		git(root, "add", "src/other.ts");
		git(root, "commit", "-m", "Main moved");
		git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
		git(root, "switch", "feature");

		expect(await auditMeasured(root, steps())).toBe(0);
		expect(testCommand()).toContain(`--changed=${base}`);
	});

	test("says the scores are estimated when the tests wrote no coverage", async () => {
		write("src/a.ts", "export const a = 2;\n");
		expect(await auditMeasured(root, steps({ lcov: null }))).toBe(0);
		expect(audited).toEqual({});
		expect(output()).toContain("no coverage");
		expect(output()).toContain("estimates");
	});

	test("that fails a test still audits, fails, and says the scores may be low", async () => {
		write("src/a.ts", "export const a = 2;\n");
		expect(await auditMeasured(root, steps({ tests: 1 }))).toBe(1);
		expect(audited).toBeDefined();
		expect(output()).toContain("tests failed");
		expect(output()).not.toContain("--no-verify");
	});

	test("that fails the audit says which tests the coverage came from and how to check further", async () => {
		write("src/a.ts", "export const a = 2;\n");
		expect(await auditMeasured(root, steps({ audit: 1 }))).toBe(1);
		expect(output()).toContain("browser tests left out");
		expect(output()).toContain("bun run coverage");
		expect(output()).toContain("bun run check:fallow");
		expect(output()).toContain("git push --no-verify");
	});

	test("that Fallow cannot audit fails with its exit code and no advice about coverage", async () => {
		write("src/a.ts", "export const a = 2;\n");
		expect(await auditMeasured(root, steps({ audit: 2 }))).toBe(2);
		expect(output()).toBe("");
	});

	test("that is interrupted while the tests run does not audit", async () => {
		write("src/a.ts", "export const a = 2;\n");
		expect(await auditMeasured(root, steps({ tests: null }))).toBe(1);
		expect(auditCommand()).toBeUndefined();
		expect(output()).toBe("");
	});
});

test("a change with no source files runs no tests, and audits with an empty map", async () => {
	write("README.md", "Sample, changed\n");
	write("docs/new.md", "New\n");
	expect(await auditMeasured(root, steps())).toBe(0);
	expect(testCommand()).toBeUndefined();
	expect(audited).toEqual({});
	expect(output()).toBe("");
});

test("coverage goes to a temporary folder that is removed, and the working tree is left as it was", async () => {
	write("src/a.ts", "export const a = 2;\n");
	write("coverage/coverage-final.json", "old\n");
	const before = git(root, "status", "--porcelain", "--untracked-files=all");

	for (const exits of [{}, { tests: 1 }, { audit: 1 }, { tests: null }]) {
		await auditMeasured(root, steps(exits));
	}

	expect(coverageFile.startsWith(root)).toBe(false);
	expect(existsSync(dirname(coverageFile))).toBe(false);
	expect(git(root, "status", "--porcelain", "--untracked-files=all")).toBe(before);
	expect(readFileSync(join(root, "coverage/coverage-final.json"), "utf8")).toBe("old\n");
});

test("without an origin/main to compare with it fails and says so, running nothing", async () => {
	git(root, "update-ref", "-d", "refs/remotes/origin/main");
	await expect(auditMeasured(root, steps())).rejects.toThrow("origin/main");
	expect(commands).toEqual([]);
});
