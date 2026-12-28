import { flushPages } from "../../scripts/record/page";

/** The browsers of this test file started and not yet closed, each by its close (see ./browser.ts). */
export const openBrowsers = new Set<() => Promise<void>>();

/**
 * Close every browser a test file left open, such as when a test failed
 * before its own close. Run after each test file (see ./cleanup.ts).
 */
export async function closeOpenBrowsers(): Promise<void> {
	await flushPages();
	await Promise.all([...openBrowsers].map(close => close()));
}
