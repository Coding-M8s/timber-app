import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { windows } from "../support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, realTimber } from "../support/timber";
import { bunEngine, phoneEngine } from "./engines";
import { backupsSuite } from "./suites/backups";
import { changesSuite } from "./suites/changes";
import { overlapsSuite } from "./suites/overlaps";
import { crewSuite } from "./suites/crew";
import { conflictsSuite } from "./suites/conflicts";
import { dispatchesSuite, phoneDispatchesSuite } from "./suites/dispatches";
import { speechSuite } from "./suites/speech";
import { historySuite } from "./suites/history";
import { listedWorktreeSuite } from "./suites/listed-worktrees";
import { reportsSuite } from "./suites/reports";
import { repositorySuite } from "./suites/repositories";
import { terminalSuite } from "./suites/terminals";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

// The engine contract suites over the main process's engine (src/bun/engine-core.ts), the window's build and a phone's. ./mock.test.ts runs the same
// suites over the mock engine, and ./desktop.test.ts the events suite, since this engine only sends events. They need
// the installed Timber, which the Windows job of CI does not have.
describe.skipIf(windows)("the main process's engine", () => {
	test("finds the installed Timber, so its suites are not skipped", () => {
		expect(realTimber).not.toBeNull();
	});
});

if (realTimber !== null) {
	repositorySuite("main process's engine", bunEngine);
	backupsSuite("main process's engine", bunEngine);
	reportsSuite("main process's engine", bunEngine);
	changesSuite("main process's engine", bunEngine);
	overlapsSuite("main process's engine", bunEngine);
	// No session gets a crew folder on Windows (`add` in src/bun/crew.ts), so none can ask there.
	crewSuite("main process's engine", bunEngine, { noCrewFolders: windows });
	conflictsSuite("main process's engine", bunEngine);
	dispatchesSuite("main process's engine", bunEngine);
	speechSuite("main process's engine", bunEngine);
	historySuite("main process's engine", bunEngine);
	listedWorktreeSuite("main process's engine", bunEngine);
	// A shell of its own, /bin/sh, as tests/editor-session.test.ts runs: not on Windows.
	terminalSuite("main process's engine", bunEngine, { skip: windows, listens: true });
	// The phone's build of the same handler set, over the same parts (issue 1036).
	repositorySuite("phone's engine", phoneEngine);
	changesSuite("phone's engine", phoneEngine);
	conflictsSuite("phone's engine", phoneEngine);
	historySuite("phone's engine", phoneEngine);
	phoneDispatchesSuite("phone's engine", phoneEngine);
	terminalSuite("phone's engine", phoneEngine, { skip: windows, listens: true });
}
