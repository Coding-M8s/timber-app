import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/*
 * "Settings on every screen" (issue 1192) and "Plan limits on every screen" (issue 1193): a screen added later needs
 * both buttons too. What they do is in ./phone-settings-gear-browser.test.ts and ./phone-plan-limits-browser.test.ts.
 */

const screens = join(import.meta.dir, "../src/phone/screens");
/** Workspace has its own gear, Settings is where it goes, and the connection log and a problem report lie over a screen that has one. */
const WITHOUT = ["WorkspaceScreen.tsx", "SettingsScreen.tsx", "ConnectionLogScreen.tsx", "ReportScreen.tsx"];

const headers = (name: string) => [...readFileSync(join(screens, name), "utf8").matchAll(/<header className="header[\s\S]*?<\/header>/g)].map(([header]) => header);

describe("the phone's headers", () => {
	test("each has the Settings gear and the plan limits' button", () => {
		const missing = readdirSync(screens).filter(name => !WITHOUT.includes(name)).flatMap(name => headers(name).filter(header => !header.includes("<HeaderButtons")).map(() => name));
		expect(missing).toEqual([]);
	});

	test("Workspace and Settings, with no gear to add, have the plan limits' button", () => {
		for (const name of ["WorkspaceScreen.tsx", "SettingsScreen.tsx"]) expect([name, headers(name).every(header => header.includes("<PlanLimitsButton"))]).toEqual([name, true]);
	});
});
