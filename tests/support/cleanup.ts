import { afterAll } from "bun:test";
import { closeOpenBrowsers } from "./open-browsers";

/**
 * Loaded before each test file (see bunfig.toml). After the file's own
 * afterAll hooks, it closes the browsers the file left open, so a failed
 * test does not leave Chrome running for the rest of the run.
 */
afterAll(closeOpenBrowsers);
