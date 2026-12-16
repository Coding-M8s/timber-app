import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../../src/mainview/App";
import type { MockEngine } from "../../src/mainview/engine/mock";
import { createAppStore } from "../../src/mainview/store/store";
import { setTerminalAppearance } from "../../src/mainview/terminal-look";
import { applySavedTheme } from "../../src/mainview/theme-apply";
import "../../src/mainview/stylesheets";

/**
 * Start the app over `engine` in a test page (./*-page.tsx), as
 * src/mainview/main.tsx starts it: the saved theme and terminal look put on
 * the page before the first draw (the app draws the theme again only when the
 * choice changes, so without this the theme's colors are missing, and a
 * dialog has no background or border), then the store, started. The store and
 * the engine are on the window, so a test can read what the interface did to
 * the store and choose how an acted-out command ends.
 */
export async function mountTestApp(engine: MockEngine): Promise<void> {
	const preferences = await engine.loadPreferences();
	applySavedTheme(preferences.theme, preferences.customThemes);
	setTerminalAppearance(preferences.terminal);
	const store = createAppStore(engine);
	store.start();
	Object.assign(window, { timberTestStore: store, timberTestEngine: engine });
	createRoot(document.getElementById("root")!).render(
		<StrictMode>
			<App store={store} />
		</StrictMode>,
	);
}
