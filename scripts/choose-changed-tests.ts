// The baseline choice of tests (issue 1505): the files `bun test --changed`
// would run against CHOICE_BASE, one a line, without running their tests.
//   CHOICE_BASE=origin/main bun scripts/choose-changed-tests.ts
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readTimings, writeTimings } from "./test";

/**
 * The files `bun test --changed=<base>` runs in the checkout at `cwd`. No
 * test name matches the pattern, so none runs, and Bun writes a duration for
 * every file it loaded: also one with no tests or one that fails to load,
 * which its JUnit reporter leaves out.
 */
export function changedTests(cwd: string, base: string): string[] {
	const folder = mkdtempSync(join(tmpdir(), "choose-changed-"));
	try {
		const timings = join(folder, "timings.json");
		writeTimings(timings, {});
		const result = Bun.spawnSync(
			[process.execPath, "test", `--changed=${base}`, "--test-name-pattern=(?!)", "--pass-with-no-tests", "--parallel=4", "--timings", timings, "--update-timings"],
			{ cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe" },
		);
		const said = result.stderr.toString();
		if (!said.includes("--changed:")) throw new Error(`bun test --changed did not say what it chose: ${said.slice(-2000)}`);
		return Object.keys(readTimings(timings)).sort();
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

if (import.meta.main) {
	for (const file of changedTests(process.cwd(), process.env.CHOICE_BASE || "HEAD")) console.log(file);
}
