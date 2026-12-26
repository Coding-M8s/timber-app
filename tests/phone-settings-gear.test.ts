import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/*
 * "Settings on every screen" (issue 1192): a screen added later needs the gear too. What the gear does is in
 * ./phone-settings-gear-browser.test.ts.
 */

const screens = join(import.meta.dir, "../src/phone/screens");
/** Workspace has its own gear, Settings is where it goes, and the connection log and a problem report lie over a screen that has one. */
const WITHOUT = ["WorkspaceScreen.tsx", "SettingsScreen.tsx", "ConnectionLogScreen.tsx", "ReportScreen.tsx"];

describe("the phone's headers", () => {
	test("each has the Settings gear", () => {
		const missing = readdirSync(screens).filter(name => !WITHOUT.includes(name)).flatMap(name => {
			const source = readFileSync(join(screens, name), "utf8");
			return [...source.matchAll(/<header className="header[\s\S]*?<\/header>/g)].filter(([header]) => !header.includes("<SettingsGear")).map(() => name);
		});
		expect(missing).toEqual([]);
	});
});
