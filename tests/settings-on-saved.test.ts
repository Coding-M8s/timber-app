import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSettingsHolder } from "../src/bun/settings";
import { type Settings, emptySettings } from "../src/shared/settings";

let root: string;
let cases = 0;
beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "timber-app-on-saved-"));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const holder = () => createSettingsHolder(join(root, `case-${cases++}`, "settings.json"), () => {});
const withRepository = (settings: Settings, path: string): Settings => ({ ...settings, repositories: [...settings.repositories, { path, commonDir: `${path}/.git` }] });

describe("SettingsHolder.onSaved", () => {
	test("is called after a save worked, with the settings before and after", async () => {
		const settings = holder();
		const calls: [Settings, Settings][] = [];
		settings.onSaved((before, after) => calls.push([before, after]));
		const start = await settings.current();
		const next = withRepository(start, "/r/one");
		await settings.save(next);
		expect(calls).toEqual([[start, next]]);
		const third = withRepository(next, "/r/two");
		await settings.save(third);
		expect(calls[1]).toEqual([next, third]);
	});

	test("is not called when the save failed, and memory stays", async () => {
		const bad = createSettingsHolder(join(root, "file", "\0", "settings.json"), () => {});
		let called = 0;
		bad.onSaved(() => void called++);
		const start = await bad.current();
		await expect(bad.save(withRepository(start, "/r/one"))).rejects.toThrow();
		expect(called).toBe(0);
		expect(await bad.current()).toEqual(emptySettings());
	});

	test("a listener that throws never fails the save, and the others still hear it", async () => {
		const settings = holder();
		let heard = 0;
		settings.onSaved(() => {
			throw new Error("listener broke");
		});
		settings.onSaved(() => void heard++);
		const next = withRepository(await settings.current(), "/r/one");
		await settings.save(next);
		expect(heard).toBe(1);
		expect(await settings.current()).toEqual(next);
	});

	test("the returned function stops listening", async () => {
		const settings = holder();
		let heard = 0;
		const stop = settings.onSaved(() => void heard++);
		stop();
		await settings.save(withRepository(await settings.current(), "/r/one"));
		expect(heard).toBe(0);
	});
});
