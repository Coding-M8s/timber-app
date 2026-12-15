import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type SessionsOwner, createSessionsOwner, ownerAddress } from "../src/bun/sessions-owner";

let root: string;
let made: SessionsOwner[];

beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-owner-")));
	made = [];
});
afterEach(() => {
	for (const owner of made) owner.release();
	rmSync(root, { recursive: true, force: true });
});

/** An owner of a sessions file in this test's folder; on Linux at an abstract name only this test uses. */
function owner(options: { address?: string; platform?: string; retry?: number } = {}): SessionsOwner {
	const created = createSessionsOwner({ file: join(root, "sessions.json"), warn: () => undefined, ...options });
	made.push(created);
	return created;
}

/** Wait until `check` holds, or fail after two seconds. */
async function until(check: () => boolean): Promise<void> {
	const end = Date.now() + 2000;
	while (!check()) {
		if (Date.now() > end) throw new Error("timed out");
		await Bun.sleep(10);
	}
}

describe("ownerAddress", () => {
	test("is named after the file, in the abstract namespace on Linux, as a pipe on Windows, and beside the file elsewhere", () => {
		const linux = ownerAddress("/home/a/.config/timber-app/sessions.json", "linux");
		expect(linux).toMatch(/^\0timber-app-sessions-[0-9a-f]{16}$/);
		expect(ownerAddress("/home/b/.config/timber-app/sessions.json", "linux")).not.toBe(linux);
		expect(ownerAddress("C:\\Users\\a\\AppData\\Roaming\\timber-app\\sessions.json", "win32")).toMatch(/^\\\\\.\\pipe\\timber-app-sessions-[0-9a-f]{16}$/);
		expect(ownerAddress("/Users/a/Library/Application Support/timber-app/sessions.json", "darwin")).toBe("/Users/a/Library/Application Support/timber-app/sessions.sock");
	});
});

describe.skipIf(process.platform !== "linux")("one running copy owns the saved sessions", () => {
	test("the first copy owns them and the second is a guest", async () => {
		const first = owner();
		const second = owner();
		expect(await first.claim()).toBe(true);
		expect(await second.claim()).toBe(false);
		expect([first.owns(), second.owns()]).toEqual([true, false]);
		// Claiming again changes nothing.
		expect(await first.claim()).toBe(true);
	});

	test("the guest takes over once the owner lets go", async () => {
		const first = owner();
		const second = owner();
		await first.claim();
		await second.claim();
		let heard = 0;
		second.onOwned(() => heard++);
		first.release();
		await until(() => heard === 1);
		expect(second.owns()).toBe(true);
		// The copy that let go does not get them back.
		expect(await owner().claim()).toBe(false);
	});

	test("the guest takes over when the owner's process is killed", async () => {
		const address = ownerAddress(join(root, "sessions.json"), "linux");
		// A copy in another process, killed with SIGKILL: it removes nothing, and the kernel frees its socket.
		const child = Bun.spawn(["bun", "-e", `require("node:net").createServer().listen(${JSON.stringify(address)}, () => console.log("ready"))`], { stdout: "pipe", stderr: "inherit" });
		const reader = child.stdout.getReader();
		const { value } = await reader.read();
		expect(new TextDecoder().decode(value)).toContain("ready");
		const guest = owner();
		expect(await guest.claim()).toBe(false);
		let heard = 0;
		guest.onOwned(() => heard++);
		child.kill("SIGKILL");
		await child.exited;
		await until(() => heard === 1);
		expect(guest.owns()).toBe(true);
	});
});

describe("a socket file beside the sessions file, where there is no abstract namespace", () => {
	test("a socket file nobody answers on is taken over", async () => {
		const address = join(root, "sessions.sock");
		// What an owner that was killed leaves: a file where nothing listens.
		const left = createServer();
		await new Promise<void>(settle => left.listen(address, () => settle()));
		await new Promise<void>(settle => left.close(() => settle()));
		writeFileSync(address, "");
		const next = owner({ address, platform: "darwin" });
		expect(await next.claim()).toBe(true);
		next.release();
		expect(existsSync(address)).toBe(false);
	});

	test("a socket file someone answers on keeps the second copy a guest", async () => {
		const address = join(root, "sessions.sock");
		const first = owner({ address, platform: "darwin" });
		const second = owner({ address, platform: "darwin" });
		expect(await first.claim()).toBe(true);
		expect(await second.claim()).toBe(false);
		let heard = 0;
		second.onOwned(() => heard++);
		first.release();
		await until(() => heard === 1);
		expect(second.owns()).toBe(true);
	});
});
