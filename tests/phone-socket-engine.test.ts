import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import type { Repository } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import { type Connection, createSocketEngine } from "../src/phone/socket-engine";

/*
 * The page's Engine over the WebSocket, against the real bridge on 127.0.0.1. Bun's WebSocket stands in for the
 * phone browser's. Bun's crypto cannot be taken away, so the phone page's browser test (tests/phone-page-browser.test.ts)
 * proves the page works without crypto.subtle and crypto.randomUUID.
 */

let pageFolder: string;

beforeAll(() => {
	pageFolder = mkdtempSync(join(tmpdir(), "timber-app-phone-engine-"));
	writeFileSync(join(pageFolder, "index.html"), "<!doctype html>");
	writeFileSync(join(pageFolder, "phone-build.json"), JSON.stringify({ build: "b1" }));
});

afterAll(() => {
	rmSync(pageFolder, { recursive: true, force: true });
});

const repositories = [{ path: "/work/sample", name: "sample", worktrees: [] }] as unknown as Repository[];
const sessions = [{ id: "s1", name: "Terminal 1" }] as unknown as TerminalSession[];
const handlers: PhoneHandlers = { listRepositories: async () => repositories, listTerminals: async () => sessions };

const bridges: PhoneBridge[] = [];
afterEach(() => {
	for (const bridge of bridges.splice(0)) bridge.stop();
});

function start(options: Partial<Parameters<typeof startPhoneBridge>[0]> = {}) {
	const bridge = startPhoneBridge({ host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {}, ...options });
	bridges.push(bridge);
	const url = new URL(bridge.url);
	return { bridge, origin: url.origin, token: url.hash.slice(1) };
}

describe("the page's Engine over the socket", () => {
	test("says hello, then answers what the desktop's handlers answer", async () => {
		const { origin, token } = start();
		const engine = createSocketEngine({ origin, token, build: "b1" });
		const seen: Connection["state"][] = [];
		engine.onChange(connection => seen.push(connection.state));
		expect(await engine.connect()).toEqual({ state: "connected" });
		expect(await engine.listRepositories()).toEqual(repositories);
		expect(await engine.listTerminals()).toEqual(sessions);
		expect(seen).toEqual(["connecting", "connected"]);
		engine.close();
	});

	test("a refused token says so", async () => {
		const { origin } = start();
		const engine = createSocketEngine({ origin, token: "A".repeat(43), build: "b1" });
		expect(await engine.connect()).toEqual({ state: "refused", message: "Timber refused this pairing code." });
		expect(engine.connection().state).toBe("refused");
	});

	test("a page of another build hears the desktop's build", async () => {
		const { origin, token } = start({ build: "b2" });
		const engine = createSocketEngine({ origin, token, build: "b1" });
		expect(await engine.connect()).toEqual({ state: "stale", build: "b2" });
	});

	test("a desktop that is not there is unreachable", async () => {
		const { origin, bridge } = start();
		bridge.stop();
		const engine = createSocketEngine({ origin, token: "A".repeat(43), build: "b1" });
		expect(await engine.connect()).toEqual({ state: "unreachable" });
	});

	test("a lost desktop fails what was asked, and the engine connects again", async () => {
		let release = () => {};
		const held = new Promise<void>(resolve => release = resolve);
		const first = start({ handlers: { ...handlers, listTerminals: async () => { await held; return sessions; } } });
		const engine = createSocketEngine({ origin: first.origin, token: first.token, build: "b1" });
		await engine.connect();
		const asked = engine.listTerminals();
		first.bridge.stop();
		expect(asked).rejects.toThrow("Not connected to Timber.");
		await Bun.sleep(20);
		expect(engine.connection()).toEqual({ state: "lost", replaced: false });
		expect(engine.listRepositories()).rejects.toThrow("Not connected to Timber.");
		release();
	});

	test("a phone let go for another one knows why", async () => {
		const { origin, token } = start();
		const one = createSocketEngine({ origin, token, build: "b1" });
		await one.connect();
		const other = createSocketEngine({ origin, token, build: "b1" });
		await other.connect();
		for (let round = 0; round < 100 && one.connection().state === "connected"; round += 1) await Bun.sleep(10);
		expect(one.connection()).toEqual({ state: "lost", replaced: true });
		other.close();
	});

	test("a desktop that never answers hello is unreachable, the socket is closed, and nothing is said about the token", async () => {
		let closed = false;
		const silent = Bun.serve({
			hostname: "127.0.0.1",
			port: 0,
			fetch: (request, server) => server.upgrade(request) ? undefined : new Response("no", { status: 400 }),
			websocket: { message() {}, close() { closed = true; } },
		});
		try {
			const engine = createSocketEngine({ origin: `http://127.0.0.1:${silent.port}`, token: "A".repeat(43), build: "b1", timeoutMs: 100 });
			expect(await engine.connect()).toEqual({ state: "unreachable" });
			for (let round = 0; round < 100 && !closed; round += 1) await Bun.sleep(10);
			expect(closed).toBe(true);
		} finally {
			silent.stop(true);
		}
	});

	test("a desktop busy with other sockets says so", async () => {
		const { origin } = start();
		const waiting = await Promise.all([1, 2, 3, 4].map(() => new Promise<WebSocket>(opened => {
			const socket = new WebSocket(`${origin.replace("http", "ws")}/ws`);
			socket.addEventListener("open", () => opened(socket), { once: true });
		})));
		const engine = createSocketEngine({ origin, token: "A".repeat(43), build: "b1" });
		expect(await engine.connect()).toEqual({ state: "busy" });
		for (const socket of waiting) socket.close();
	});
});
