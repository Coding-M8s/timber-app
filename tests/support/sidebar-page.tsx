import { createMockEngine } from "../../src/mainview/engine/mock";
import { mountTestApp } from "./mount-test-app";

/**
 * The app over the mock engine with no acted-out delays, for the tests that
 * drive a real browser (see ./browser.ts), started by ./mount-test-app.tsx.
 */
const engine = createMockEngine();
await mountTestApp(engine);
