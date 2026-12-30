// The check command a repository's files name (issue 1538).
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suggestedCheckIn } from "../src/bun/landing-check-files";
import { type CheckFiles, suggestedCheck } from "../src/shared/landing-check-suggestion";

const tests = '{ "scripts": { "test": "vitest", "check": "tsc" } }';

describe("the suggested check", () => {
	test.each<[CheckFiles, string | null]>([
		[{ "package.json": tests, "bun.lock": "" }, "bun run test"],
		[{ "package.json": tests, "bun.lockb": "" }, "bun run test"],
		[{ "package.json": tests, "pnpm-lock.yaml": "" }, "pnpm test"],
		[{ "package.json": tests, "yarn.lock": "" }, "yarn test"],
		[{ "package.json": tests }, "npm test"],
		[{ "package.json": '{ "scripts": { "test": "echo \\"Error: no test specified\\" && exit 1" } }' }, null],
		[{ "package.json": '{ "scripts": { "check": "tsc" } }' }, null],
		[{ "package.json": "not JSON", "Cargo.toml": "" }, "cargo test"],
		[{ "go.mod": "module a" }, "go test ./..."],
		[{ "pyproject.toml": "[tool.pytest.ini_options]" }, "pytest"],
		[{ "tox.ini": "[testenv]\ncommands = pytest" }, "pytest"],
		[{ "pytest.ini": "[pytest]" }, "pytest"],
		[{ "pyproject.toml": "[project]" }, null],
		[{ "composer.json": '{ "scripts": { "test": ["phpunit"] } }' }, "composer test"],
		[{ Makefile: "build:\n\tcc\ntest: build\n\t./run\n" }, "make test"],
		[{ Makefile: "test := 1\nbuild:\n" }, null],
		[{}, null],
	])("of %j is %p", (files, check) => {
		expect(suggestedCheck(files)).toBe(check);
	});

	test("reads the files of a folder, and takes what is not a file as absent", async () => {
		const folder = mkdtempSync(join(tmpdir(), "timber-check-"));
		try {
			mkdirSync(join(folder, "package.json"));
			expect(await suggestedCheckIn(folder)).toBeNull();
			writeFileSync(join(folder, "Makefile"), "test:\n\ttrue\n");
			expect(await suggestedCheckIn(folder)).toBe("make test");
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});
});
