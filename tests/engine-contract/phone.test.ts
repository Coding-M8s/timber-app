import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { windows } from "../support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, realTimber } from "../support/timber";
import { phoneEngine } from "./engines";
import { changesSuite } from "./suites/changes";
import { conflictsSuite } from "./suites/conflicts";
import { followUpsSuite } from "./suites/crew";
import { phoneDispatchesSuite } from "./suites/dispatches";
import { historySuite } from "./suites/history";
import { mergeSuite } from "./suites/merge";
import { repositorySuite } from "./suites/repositories";
import { reviewsSuite } from "./suites/reviews";
import { terminalSuite } from "./suites/terminals";
import { upkeepSuite } from "./suites/upkeep";
import { searchSuite } from "./suites/search";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

// The engine contract suites over a phone's build of the main process's handler set (src/bun/engine-core.ts). ./bun.test.ts runs them over the
// window's build. They need the installed Timber, which the Windows job of CI does not have.
describe.skipIf(windows)("the phone's engine", () => {
	test("finds the installed Timber, so its suites are not skipped", () => {
		expect(realTimber).not.toBeNull();
	});
});

if (realTimber !== null) {
	// The phone's build of the same handler set, over the same parts (issue 1036).
	repositorySuite("phone's engine", phoneEngine);
	upkeepSuite("phone's engine", phoneEngine);
	changesSuite("phone's engine", phoneEngine);
	conflictsSuite("phone's engine", phoneEngine);
	mergeSuite("phone's engine", phoneEngine);
	historySuite("phone's engine", phoneEngine);
	reviewsSuite("phone's engine", phoneEngine);
	searchSuite("phone's engine", phoneEngine);
	phoneDispatchesSuite("phone's engine", phoneEngine);
	followUpsSuite("phone's engine", phoneEngine);
	terminalSuite("phone's engine", phoneEngine, { skip: windows, listens: true });
}
