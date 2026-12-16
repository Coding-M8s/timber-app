import { browserSampleRepositories, browserSampleTags, createMockEngine } from "../../src/mainview/engine/mock";
import { mountTestApp } from "./mount-test-app";

/**
 * The app over the mock engine with the browser build's sidebar: worktrees
 * of every tag, the timber header colored, and a colored group, Clients
 * (issue 409). Otherwise as ./sidebar-page.tsx.
 */
const engine = createMockEngine(browserSampleRepositories, undefined, { sidebar: browserSampleTags });
await mountTestApp(engine);
