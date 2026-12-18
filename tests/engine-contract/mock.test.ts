import { mockEngine } from "./engines";
import { changesSuite } from "./suites/changes";
import { conflictsSuite } from "./suites/conflicts";
import { historySuite } from "./suites/history";
import { repositorySuite } from "./suites/repositories";
import { terminalSuite } from "./suites/terminals";

// The engine contract suites over the mock engine. ./bun.test.ts runs the same suites over the main process's engine.
repositorySuite("mock engine", mockEngine);
changesSuite("mock engine", mockEngine);
conflictsSuite("mock engine", mockEngine);
historySuite("mock engine", mockEngine);
terminalSuite("mock engine", mockEngine);
