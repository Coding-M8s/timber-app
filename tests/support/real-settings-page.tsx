import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../../src/mainview/App";
import { createMockEngine } from "../../src/mainview/engine/mock";
import { createAppStore } from "../../src/mainview/store/store";
import type { Repository } from "../../src/shared/model";
import "../../src/mainview/stylesheets";

/**
 * The app over one real repository, for the tests that drive a real browser
 * against it (see ./browser.ts). The repository, Timber's settings, the
 * named workflows, and `timber new` are the main process's own code run by
 * the test (its routes); everything else is the mock engine's. The store and
 * the engine are on the window, as in ./sidebar-page.tsx.
 */
const call = async <Answer,>(name: string, body: unknown = null): Promise<Answer> => {
	const response = await fetch(`/timber-test-api/${name}`, { method: "POST", body: JSON.stringify(body) });
	if (!response.ok) throw new Error(`${name} failed: ${await response.text()}`);
	return await response.json() as Answer;
};

const repository = await call<Repository>("repository");
const engine = createMockEngine([repository]);
engine.readTimberSettings = request => call("readTimberSettings", request);
engine.saveTimberSettings = request => call("saveTimberSettings", request);
engine.listWorkflows = path => call("listWorkflows", path);
engine.newWorktree = request => call("newWorktree", request);
const store = createAppStore(engine);
store.start();
Object.assign(window, { timberTestStore: store, timberTestEngine: engine });
createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<App store={store} />
	</StrictMode>,
);
