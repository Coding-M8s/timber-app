import { mockEngine } from "./engines";
import { changesSuite } from "./suites/changes";
import { repositorySuite } from "./suites/repositories";
import { terminalSuite } from "./suites/terminals";

// The engine contract suites over the mock engine. ./bun.test.ts runs the same suites over the main process's engine.
repositorySuite("mock engine", mockEngine);
changesSuite("mock engine", mockEngine);
terminalSuite("mock engine", mockEngine);
