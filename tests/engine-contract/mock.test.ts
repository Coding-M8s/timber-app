import { createMockEngine } from "../../src/mainview/engine/mock";
import { mockEngine } from "./engines";
import { backupsSuite } from "./suites/backups";
import { branchDeleteSuite } from "./suites/branch-delete";
import { changesSuite } from "./suites/changes";
import { overlapsSuite } from "./suites/overlaps";
import { containersSuite } from "./suites/containers";
import { crewSuite } from "./suites/crew";
import { conflictsSuite } from "./suites/conflicts";
import { dispatchesSuite } from "./suites/dispatches";
import { speechSuite } from "./suites/speech";
import { eventsSuite } from "./suites/events";
import { historySuite, remoteBranchesSuite } from "./suites/history";
import { landingsSuite } from "./suites/landings";
import { listedWorktreeSuite } from "./suites/listed-worktrees";
import { reportsSuite } from "./suites/reports";
import { repositorySuite } from "./suites/repositories";
import { reviewsSuite } from "./suites/reviews";
import { terminalSuite } from "./suites/terminals";
import { upkeepSuite } from "./suites/upkeep";
import { watchSuite } from "./suites/watch";
import { searchSuite } from "./suites/search";

// The engine contract suites over the mock engine. ./bun.test.ts runs the same suites over the main process's engine,
// and ./desktop.test.ts the events suite over the desktop engine's side of the events.
repositorySuite("mock engine", mockEngine);
upkeepSuite("mock engine", mockEngine);
backupsSuite("mock engine", mockEngine);
branchDeleteSuite("mock engine", mockEngine);
reportsSuite("mock engine", mockEngine);
changesSuite("mock engine", mockEngine);
overlapsSuite("mock engine", mockEngine);
containersSuite("mock engine", mockEngine);
watchSuite("mock engine", mockEngine);
crewSuite("mock engine", mockEngine);
conflictsSuite("mock engine", mockEngine);
dispatchesSuite("mock engine", mockEngine);
speechSuite("mock engine", mockEngine);
historySuite("mock engine", mockEngine);
remoteBranchesSuite("mock engine", mockEngine);
reviewsSuite("mock engine", mockEngine);
searchSuite("mock engine", mockEngine);
terminalSuite("mock engine", mockEngine);
listedWorktreeSuite("mock engine", mockEngine);
landingsSuite("mock engine", mockEngine);
eventsSuite("mock engine", () => {
	const engine = createMockEngine();
	return { engine, handOff: (repository, { agent, ...named }) => engine.typeTimberNew(repository, "feat/contract-handoff", agent, named)! };
});
