import { setCommandStyle } from "../../shared/command-style";
import type { Engine } from "../../shared/engine";
import { isWindows } from "../platform";

/**
 * Pick the engine for where the interface is running. Electrobun injects
 * `__electrobunWebviewId` into its webviews before any script runs; a plain
 * browser tab has no such value and gets sample data instead.
 */
export async function createEngine(): Promise<Engine> {
	if ("__electrobunWebviewId" in window) {
		// The main process writes them the same way: it compares some of them with what the window showed.
		if (isWindows()) setCommandStyle("powershell");
		const { createDesktopEngine } = await import("./desktop");
		return createDesktopEngine();
	}
	// The mock engine and its sample data are loaded only here, so the desktop window's script is smaller (issue 1697).
	const { createBrowserEngine } = await import("./browser");
	return createBrowserEngine();
}
