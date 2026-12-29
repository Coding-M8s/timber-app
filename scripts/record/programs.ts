// The programs a test's result depends on, and their versions: a recording notes them, and the reuse of a result
// compares them (docs/test-records.md, docs/test-change.md).
import { spawnSync } from "node:child_process";
import { fetchedChrome } from "../../tests/support/pinned-chrome";

export const firstLine = (command: string[]): string => {
	const run = spawnSync(command[0]!, command.slice(1), { encoding: "utf8" });
	return run.status === 0 ? run.stdout.trim().split("\n")[0]! : "";
};

/** The programs the tests need, and the ones missing: without them a test skips what it would have used. */
export function programs(): { versions: Record<string, string>; missing: string[] } {
	const chrome = process.env.CHROME_BIN || ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"].map(name => Bun.which(name)).find(found => found !== null);
	const pinned = fetchedChrome();
	const found: Record<string, string> = {
		bun: Bun.version,
		git: firstLine(["git", "--version"]),
		timber: Bun.which("timber") ? firstLine(["timber", "--version"]) : "",
		chrome: chrome ? firstLine([chrome, "--version"]) : "",
		"chrome-pinned": pinned ? firstLine([pinned, "--version"]) : "",
	};
	return {
		versions: Object.fromEntries(Object.entries(found).filter(([, version]) => version !== "")),
		missing: Object.keys(found).filter(name => found[name] === ""),
	};
}
