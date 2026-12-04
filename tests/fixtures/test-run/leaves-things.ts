import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";

/**
 * Copied as a test file by tests/test-run.test.ts and run through
 * scripts/test.ts. It leaves a folder in the temporary folder and two
 * processes running: one in the tests' process group, and one in a session
 * of its own, as a terminal's shell is, tied to the run only by working in
 * that folder. It writes their pids to $LEAVES_THINGS_REPORT, and then
 * passes, fails, or waits to be interrupted, as $LEAVES_THINGS says.
 */
test("leaves a folder and a process behind", async () => {
	const folder = mkdtempSync(join(tmpdir(), "left-behind-"));
	writeFileSync(join(folder, "file.txt"), "left");
	const inGroup = spawn("sleep", ["300"], { stdio: "ignore" });
	// Detached is a session of its own (setsid).
	const ownSession = spawn("sleep", ["300"], { stdio: "ignore", detached: true, cwd: folder, env: { PATH: process.env.PATH } });
	writeFileSync(process.env.LEAVES_THINGS_REPORT!, `${inGroup.pid} ${ownSession.pid}`);
	if (process.env.LEAVES_THINGS === "wait") await Bun.sleep(60_000);
	expect(process.env.LEAVES_THINGS).toBe("pass");
}, 70_000);
