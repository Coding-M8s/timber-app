import { describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createRepository, createSandbox, isRunning, pollUntil, removeSandbox, sessionHosts } from "./support/desktop-app";
import { processesOf } from "../scripts/test";

/* The desktop test's launcher (tests/support/desktop-app.ts), without the app: its waits, its sandbox, and its cleanup. */

describe("pollUntil", () => {
	test("answers the first value that is not undefined", async () => {
		let asked = 0;
		const found = await pollUntil(async () => (++asked === 3 ? "ready" : undefined), 5000, () => new Error("late"), 5);
		expect(found).toBe("ready");
		expect(asked).toBe(3);
	});

	test("throws the failure once the time is up", async () => {
		await expect(pollUntil(async () => undefined, 30, () => new Error("never ready"), 5)).rejects.toThrow("never ready");
	});

	test("an attempt that throws ends the wait with its error", async () => {
		await expect(pollUntil(async () => { throw new Error("the app quit"); }, 5000, () => new Error("late"), 5)).rejects.toThrow("the app quit");
	});
});

describe.skipIf(process.platform !== "linux")("the sandbox", () => {
	test("holds a private runtime folder and a real repository saved in its settings, and leaves nothing running once removed", async () => {
		const sandbox = createSandbox();
		expect(statSync(sandbox.runtime).mode & 0o777).toBe(0o700);
		const repository = createRepository(sandbox);
		expect(existsSync(join(repository, ".git"))).toBe(true);
		expect(JSON.parse(readFileSync(sandbox.settingsFile, "utf8")).repositories[0].path).toBe(repository);

		// Started outside the sandbox, as the launcher starts the app, and found by its TMPDIR.
		const child = spawn("sleep", ["30"], { cwd: "/", env: { PATH: process.env.PATH, TMPDIR: join(sandbox.root, "tmp") }, stdio: "ignore" });
		const gone = new Promise(resolve => child.on("exit", resolve));
		await pollUntil(async () => processesOf(sandbox.root).includes(child.pid!) || undefined, 5000, () => new Error("not found"), 20);

		removeSandbox(sandbox);
		await gone;
		expect(existsSync(sandbox.root)).toBe(false);
	});

	test("saves the preferences it is given on top of the defaults, and none when given none", () => {
		const sandbox = createSandbox();
		try {
			createRepository(sandbox, { preferences: { keepSessions: true } });
			const saved = JSON.parse(readFileSync(sandbox.settingsFile, "utf8")).preferences;
			expect(saved.keepSessions).toBe(true);
			expect(Object.keys(saved).length).toBeGreaterThan(1);
			createRepository(sandbox, { name: "plain" });
			expect(JSON.parse(readFileSync(sandbox.settingsFile, "utf8")).preferences).toBeUndefined();
		} finally {
			removeSandbox(sandbox);
		}
	});

	test("finds a session host running from it, with its socket and the processes under it", async () => {
		const sandbox = createSandbox();
		try {
			const socket = join(sandbox.runtime, "timber-app-host-dev-00000000", "host.sock");
			// Stands in for the host: its command line names session-host.js and its socket, and it has a child.
			const host = spawn("sh", ["-c", "sleep 30 & wait", "session-host.js", "--socket", socket], { cwd: sandbox.home, env: { PATH: process.env.PATH, TMPDIR: join(sandbox.root, "tmp") }, stdio: "ignore" });
			const found = await pollUntil(async () => sessionHosts(sandbox).find(each => each.descendants.length > 0), 5000, () => new Error("no host found"), 20);
			expect(found.pid).toBe(host.pid!);
			expect(found.socket).toBe(socket);
			expect(found.descendants.every(isRunning)).toBe(true);
			expect(found.descendants).not.toContain(host.pid!);
		} finally {
			removeSandbox(sandbox);
		}
		expect(sessionHosts(sandbox)).toEqual([]);
	});
});
