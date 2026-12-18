import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { windows } from "../support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, realTimber } from "../support/timber";
import { bunEngine } from "./engines";
import { changesSuite } from "./suites/changes";
import { conflictsSuite } from "./suites/conflicts";
import { historySuite } from "./suites/history";
import { repositorySuite } from "./suites/repositories";
import { terminalSuite } from "./suites/terminals";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

// The engine contract suites over the main process's engine (src/bun/engine-core.ts). ./mock.test.ts runs the same
// suites over the mock engine, and ./desktop.test.ts the events suite, since this engine only sends events. They need
// the installed Timber, which the Windows job of CI does not have.
describe.skipIf(windows)("the main process's engine", () => {
	test("finds the installed Timber, so its suites are not skipped", () => {
		expect(realTimber).not.toBeNull();
	});
});

if (realTimber !== null) {
	repositorySuite("main process's engine", bunEngine);
	changesSuite("main process's engine", bunEngine);
	conflictsSuite("main process's engine", bunEngine);
	historySuite("main process's engine", bunEngine);
	// A shell of its own, /bin/sh, as tests/editor-session.test.ts runs: not on Windows.
	terminalSuite("main process's engine", bunEngine, { skip: windows });
}
