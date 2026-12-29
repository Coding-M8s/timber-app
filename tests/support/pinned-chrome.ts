/**
 * The one Chrome the screenshot tests run on (issue 1270): a pinned Chrome for
 * Testing build, so a screen taken on a developer's machine is the screen CI
 * takes. chrome-pin.json names its version and the SHA-256 of its Linux x64
 * zip; scripts/fetch-chrome.ts downloads it into a cache of the user's, shared
 * by every worktree. Every other browser test runs on the installed browser.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

export interface ChromePin {
	version: string;
	/** Of chrome-linux64.zip, as downloaded. */
	sha256: string;
}

export const PIN_FILE = resolve(import.meta.dirname, "../../chrome-pin.json");

/** The command that fetches the pinned Chrome. */
export const FETCH_CHROME = "bun run fetch:chrome";

export function readChromePin(file = PIN_FILE): ChromePin {
	return JSON.parse(readFileSync(file, "utf8")) as ChromePin;
}

export function chromeZipUrl(version: string): string {
	return `https://storage.googleapis.com/chrome-for-testing-public/${version}/linux64/chrome-linux64.zip`;
}

/** Where the tests keep what every worktree shares: under XDG_CACHE_HOME when it is an absolute path, else ~/.cache. */
export function testsCache(env: Record<string, string | undefined> = process.env, home: string = homedir()): string {
	const named = env.XDG_CACHE_HOME;
	return join(named && isAbsolute(named) ? named : join(home, ".cache"), "timber-app-tests");
}

/** Where fetched Chromes are kept. */
export function chromeCache(env: Record<string, string | undefined> = process.env, home: string = homedir()): string {
	return join(testsCache(env, home), "chrome");
}

/** The folder of one pin. Part of the hash is in its name, so a pin whose hash changes for the same version is fetched again. */
export function pinnedChromeFolder(pin: ChromePin, cache = chromeCache()): string {
	return join(cache, `${pin.version}-${pin.sha256.slice(0, 12)}`);
}

export function pinnedChromeExecutable(folder: string): string {
	return join(folder, "chrome-linux64", "chrome");
}

/** The pinned Chrome's executable when it has been fetched, else null. */
export function fetchedChrome(pin = readChromePin(), cache = chromeCache()): string | null {
	const executable = pinnedChromeExecutable(pinnedChromeFolder(pin, cache));
	return existsSync(executable) ? executable : null;
}

/** Whether the screenshot tests can run on this system: the kept images are Linux x64's. */
export function screensSupported(platform: string, arch: string): boolean {
	return platform === "linux" && arch === "x64";
}

/** Whether the screenshot tests run, are skipped on this system, or lack the pinned Chrome. */
export type ScreensState = "run" | "skip" | "missing";

export function screensStateFor(platform: string, arch: string, fetched: boolean): ScreensState {
	if (!screensSupported(platform, arch)) return "skip";
	return fetched ? "run" : "missing";
}

/** Why a describe of screenshot tests fails instead of running or being skipped, or null. */
export function screensProblem(state: ScreensState, updating: boolean): string | null {
	if (state === "missing") return `The screenshot tests need the pinned Chrome, which is not fetched. Run ${FETCH_CHROME}.`;
	// An update never ends green having written nothing.
	if (state === "skip" && updating) return "The kept images are made on Linux x64 only. Update them there, or copy them from CI's screen-diffs artifact.";
	return null;
}
