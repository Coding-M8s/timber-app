import { browserSampleRepositories, createMockEngine } from "../../src/mainview/engine/mock";
import { mountTestApp } from "./mount-test-app";

/**
 * The app over the mock engine with every sample repository that
 * `bun run dev:web` lists, merged pull requests among them, for the browser
 * tests that need those rows. Otherwise as ./sidebar-page.tsx.
 */
const engine = createMockEngine(browserSampleRepositories);
await mountTestApp(engine);
