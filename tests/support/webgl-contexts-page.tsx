import { createMockEngine } from "../../src/mainview/engine/mock";
import { sessionTerminal, terminalView, webglLender } from "../../src/mainview/terminal-view";
import { mountTestApp } from "./mount-test-app";

/**
 * The app over the mock engine's usual sample, with the drawn terminals and
 * the WebGL lender on the window, for ../webgl-contexts-browser.test.ts: the
 * test shows terminals in places of its own and lowers the budget.
 */
await mountTestApp(createMockEngine());
Object.assign(window, { timberTestWebgl: { sessionTerminal, terminalView, webglLender } });
