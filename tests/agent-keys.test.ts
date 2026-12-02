import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentKeysFilePath, createAgentKeys } from "../src/bun/agent-keys";
import { cleanAgentKey } from "../src/shared/agent-usage";

let folder: string;
let file: string;
beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "timber-app-agent-keys-"));
	file = agentKeysFilePath(join(folder, "settings.json"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe("the keys file", () => {
	test("starts with no key and writes nothing", () => {
		const keys = createAgentKeys(file);
		expect(keys.problem()).toBeNull();
		expect(keys.key("cursor")).toBeNull();
		expect(keys.agents()).toEqual([]);
		expect(readdirSync(folder)).toEqual([]);
	});

	test("a saved key is kept beside the settings, for this user only, and read again after a restart", () => {
		expect(createAgentKeys(file).set("cursor", "  key_abc  ")).toBeNull();
		expect(readdirSync(folder)).toEqual(["agent-keys.json"]);
		if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
		const again = createAgentKeys(file);
		expect(again.key("cursor")).toBe("key_abc");
		expect(again.agents()).toEqual(["cursor"]);
	});

	test("removed, the key is gone from the file", () => {
		const keys = createAgentKeys(file);
		keys.set("cursor", "key_abc");
		expect(keys.set("cursor", null)).toBeNull();
		expect(keys.key("cursor")).toBeNull();
		expect(readFileSync(file, "utf8")).not.toContain("key_abc");
		expect(createAgentKeys(file).agents()).toEqual([]);
	});

	test("something that is not a key is refused and keeps the saved one", () => {
		const keys = createAgentKeys(file);
		keys.set("cursor", "key_abc");
		for (const bad of ["", "   ", "two words", "line\nbreak", "x".repeat(4097)]) {
			expect(keys.set("cursor", bad)).toBe("That is not a key: paste it as one line, without spaces.");
			expect(keys.key("cursor")).toBe("key_abc");
		}
		expect(cleanAgentKey(" key_abc\n")).toBe("key_abc");
	});

	test("a file readable by others is made private when read", () => {
		if (process.platform === "win32") return;
		writeFileSync(file, JSON.stringify({ v: 1, keys: { cursor: "key_abc" } }));
		chmodSync(file, 0o644);
		expect(createAgentKeys(file).key("cursor")).toBe("key_abc");
		expect(statSync(file).mode & 0o777).toBe(0o600);
	});

	test("a file it cannot read is left as it is and no key is used, until a key is saved or removed, which replaces it", () => {
		const text = JSON.stringify({ v: 2, keys: { cursor: "key_abc" } });
		writeFileSync(file, text);
		const keys = createAgentKeys(file);
		expect(keys.problem()).toBe("agent-keys.json is not one this version of Timber can read. Saving or removing a key replaces it.");
		expect(keys.key("cursor")).toBeNull();
		expect(readFileSync(file, "utf8")).toBe(text);
		expect(keys.set("cursor", null)).toBeNull();
		expect(keys.problem()).toBeNull();
		expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ v: 1, keys: {} });
		for (const other of ["not json", JSON.stringify({ v: 1, keys: { nobody: "key" } }), JSON.stringify({ v: 1, keys: { cursor: 4 } }), JSON.stringify({ v: 1, keys: { claude: "key" } })]) {
			writeFileSync(file, other);
			const again = createAgentKeys(file);
			expect(again.problem()).not.toBeNull();
			expect(again.set("cursor", "key_new")).toBeNull();
			expect(createAgentKeys(file).key("cursor")).toBe("key_new");
		}
	});

	test("only an agent whose limits are read with a key may have one", () => {
		const keys = createAgentKeys(file);
		expect(keys.set("claude", "key_abc")).toBe("That agent's plan limits are not read with a key.");
		expect(readdirSync(folder)).toEqual([]);
	});

	test("saved before the settings folder exists, the folder is made", () => {
		const nested = agentKeysFilePath(join(folder, "not-yet", "settings.json"));
		expect(createAgentKeys(nested).set("cursor", "key_abc")).toBeNull();
		expect(createAgentKeys(nested).key("cursor")).toBe("key_abc");
	});

	test("a folder it cannot write to: the key is not saved, and says so", () => {
		if (process.platform === "win32" || process.getuid?.() === 0) return;
		const locked = join(folder, "locked");
		mkdirSync(locked);
		chmodSync(locked, 0o500);
		try {
			const keys = createAgentKeys(agentKeysFilePath(join(locked, "settings.json")));
			expect(keys.set("cursor", "key_abc")).toBe("agent-keys.json cannot be written.");
			expect(keys.key("cursor")).toBeNull();
			expect(readdirSync(locked)).toEqual([]);
		} finally {
			chmodSync(locked, 0o700);
		}
	});
});
