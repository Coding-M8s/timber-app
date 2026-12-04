import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";

/**
 * Copied as a test file by tests/test-run.test.ts and run through
 * scripts/test.ts. It leaves a folder in the temporary folder and a process
 * running, writes the process's pid to $LEAVES_THINGS_REPORT, and then
 * passes, fails, or waits to be interrupted, as $LEAVES_THINGS says.
 */
test("leaves a folder and a process behind", async () => {
	const folder = mkdtempSync(join(tmpdir(), "left-behind-"));
	writeFileSync(join(folder, "file.txt"), "left");
	const sleeper = spawn("sleep", ["300"], { stdio: "ignore" });
	writeFileSync(process.env.LEAVES_THINGS_REPORT!, String(sleeper.pid));
	if (process.env.LEAVES_THINGS === "wait") await Bun.sleep(60_000);
	expect(process.env.LEAVES_THINGS).toBe("pass");
}, 70_000);
