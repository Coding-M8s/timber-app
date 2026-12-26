import { createMockEngine } from "../../src/mainview/engine/mock";
import type { Layout } from "../../src/shared/layout";
import { mountTestApp } from "./mount-test-app";

/**
 * The app over the mock engine with its layout kept in localStorage, as the
 * main process keeps it in the settings file, for the tests that drive a real
 * browser (see ./browser.ts): a reload is a restart that reads the layout back.
 */
const KEY = "timber-app.test.layout";
const engine = createMockEngine();
const save = engine.saveLayout;
const kept = localStorage.getItem(KEY);
if (kept !== null) await save(JSON.parse(kept) as Layout);
engine.saveLayout = async layout => {
	const result = await save(layout);
	if (result.outcome === "saved") localStorage.setItem(KEY, JSON.stringify(layout));
	return result;
};
await mountTestApp(engine);
