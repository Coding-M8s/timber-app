import { mock } from "bun:test";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { retryingRemove } from "./retry-remove";

/**
 * Loaded before the test files (see bunfig.toml). It changes nothing on
 * Linux or macOS.
 *
 * On Windows the temporary folder can be given in its short 8.3 form, such
 * as `C:\Users\RUNNER~1\AppData\Local\Temp` on GitHub's runners. Git and
 * Timber print the long form, and `realpathSync` keeps the short one, so a
 * test would compare two spellings of one folder. The long form is put in
 * TEMP and TMP, which `tmpdir()` reads.
 *
 * Windows also holds a program's file for a moment after it ran, so a test
 * file that removes its folder then fails with EBUSY, at random. `rmSync`
 * tries a folder again instead, in every file the tests load.
 */
if (process.platform === "win32") {
	const long = fs.realpathSync.native(tmpdir());
	process.env.TEMP = long;
	process.env.TMP = long;

	const real = { ...fs };
	const rmSync = retryingRemove(real.rmSync);
	mock.module("node:fs", () => ({ ...real, rmSync, default: { ...real, rmSync } }));
}
