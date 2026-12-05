import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";

/**
 * The service worker (issue 460) is built beside the page as sw.js at its root. A classic worker cannot import, so
 * nothing in it may: it must be one file with no shared chunk.
 */
test("the phone build has sw.js at its root, unhashed and with no import, and the page's files hashed under assets", async () => {
	const out = mkdtempSync(join(tmpdir(), "timber-phone-build-"));
	try {
		await build({ configFile: resolve(import.meta.dirname, "../vite.phone.config.ts"), logLevel: "silent", build: { outDir: out, emptyOutDir: true } });
		expect(existsSync(join(out, "sw.js"))).toBe(true);
		const worker = readFileSync(join(out, "sw.js"), "utf8");
		expect(worker).not.toMatch(/\bimport\b\s*[({"'*\w{]/);
		expect(worker).not.toMatch(/^\s*export\b/m);
		expect(worker).toContain("showNotification");
		expect(readdirSync(join(out, "assets")).filter(name => name.endsWith(".js")).every(name => /-[\w-]{6,}\.js$/.test(name))).toBe(true);
		expect(readFileSync(join(out, "index.html"), "utf8")).not.toContain("sw.js");
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
}, 60_000);
