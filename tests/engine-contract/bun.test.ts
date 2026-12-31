import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { windows } from "../support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, realTimber } from "../support/timber";
import { bunEngine } from "./engines";
import { backupsSuite } from "./suites/backups";
import { branchDeleteSuite } from "./suites/branch-delete";
import { mergeSuite } from "./suites/merge";
import { changesSuite } from "./suites/changes";
import { computersSuite } from "./suites/computers";
import { overlapsSuite } from "./suites/overlaps";
import { containersSuite } from "./suites/containers";
import { crewSuite } from "./suites/crew";
import { conflictsSuite } from "./suites/conflicts";
import { dispatchesSuite } from "./suites/dispatches";
import { speechSuite } from "./suites/speech";
import { historySuite, remoteBranchesSuite } from "./suites/history";
import { landingsSuite } from "./suites/landings";
import { listedWorktreeSuite } from "./suites/listed-worktrees";
import { reportsSuite } from "./suites/reports";
import { reviewsSuite } from "./suites/reviews";
import { repositorySuite } from "./suites/repositories";
import { searchSuite } from "./suites/search";
import { terminalSuite } from "./suites/terminals";
import { upkeepSuite } from "./suites/upkeep";
import { watchSuite } from "./suites/watch";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

// The engine contract suites over the main process's engine (src/bun/engine-core.ts), the window's build. ./phone.test.ts runs them over a phone's
// build, ./mock.test.ts over the mock engine, and ./desktop.test.ts the events suite, since this engine only sends events. They need
// the installed Timber, which the Windows job of CI does not have.
describe.skipIf(windows)("the main process's engine", () => {
	test("finds the installed Timber, so its suites are not skipped", () => {
		expect(realTimber).not.toBeNull();
	});
});

if (realTimber !== null) {
	repositorySuite("main process's engine", bunEngine);
	upkeepSuite("main process's engine", bunEngine);
	backupsSuite("main process's engine", bunEngine);
	branchDeleteSuite("main process's engine", bunEngine);
	mergeSuite("main process's engine", bunEngine);
	reportsSuite("main process's engine", bunEngine);
	computersSuite("main process's engine", bunEngine);
	changesSuite("main process's engine", bunEngine);
	overlapsSuite("main process's engine", bunEngine);
	containersSuite("main process's engine", bunEngine);
	watchSuite("main process's engine", bunEngine);
	// No session gets a crew folder on Windows (`add` in src/bun/crew.ts), so none can ask there.
	crewSuite("main process's engine", bunEngine, { noCrewFolders: windows });
	conflictsSuite("main process's engine", bunEngine);
	dispatchesSuite("main process's engine", bunEngine);
	speechSuite("main process's engine", bunEngine);
	historySuite("main process's engine", bunEngine);
	remoteBranchesSuite("main process's engine", bunEngine);
	listedWorktreeSuite("main process's engine", bunEngine);
	reviewsSuite("main process's engine", bunEngine);
	searchSuite("main process's engine", bunEngine);
	// A check runs in /bin/sh: not on Windows, as the terminal suite.
	if (!windows) landingsSuite("main process's engine", bunEngine);
	// A shell of its own, /bin/sh, as tests/editor-session.test.ts runs: not on Windows.
	terminalSuite("main process's engine", bunEngine, { skip: windows, listens: true });
}
