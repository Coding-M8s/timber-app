import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { NetworkInterfaceInfo } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PhoneBridge, type PhoneHandlers, bridgeWanted, checkHandlers, phoneHost, startPhoneBridge } from "../src/bun/phone-bridge";
import { MAX_MESSAGE_BYTES, PHONE_CLOSE } from "../src/shared/phone/protocol";

/*
 * The bridge on a real socket: a real Bun.serve on 127.0.0.1 at a free port, a real page folder, and Bun's own
 * WebSocket as the phone. The handlers are stand-ins, since what they answer is the main process's business.
 */

let pageFolder: string;

beforeAll(() => {
	pageFolder = mkdtempSync(join(tmpdir(), "timber-app-phone-page-"));
	mkdirSync(join(pageFolder, "assets"));
	writeFileSync(join(pageFolder, "index.html"), "<!doctype html><title>Timber</title>");
	writeFileSync(join(pageFolder, "assets", "index.js"), "console.log(1)");
	writeFileSync(join(pageFolder, "phone-build.json"), JSON.stringify({ build: "page-1" }));
	writeFileSync(join(tmpdir(), "timber-app-phone-secret.txt"), "outside");
});

afterAll(() => rmSync(pageFolder, { recursive: true, force: true }));

const handlers: PhoneHandlers = {
	listRepositories: async () => [],
	listTerminals: async () => [],
};

const bridges: PhoneBridge[] = [];
afterEach(() => {
	for (const bridge of bridges.splice(0)) bridge.stop();
});

function start(options: Partial<Parameters<typeof startPhoneBridge>[0]> = {}) {
	const logged: string[] = [];
	const bridge = startPhoneBridge({ host: "127.0.0.1", port: 0, pageFolder, handlers, log: text => logged.push(text), ...options });
	bridges.push(bridge);
	const url = new URL(bridge.url);
	return { bridge, logged, token: url.hash.slice(1), origin: url.origin, socketUrl: `ws://${url.host}/ws` };
}

/** A phone: a real WebSocket that keeps what it was sent and how it was closed. */
async function phone(socketUrl: string) {
	const socket = new WebSocket(socketUrl);
	const messages: unknown[] = [];
	let closed: { code: number } | null = null;
	const ended = new Promise<{ code: number }>(resolve => socket.addEventListener("close", event => resolve(closed = { code: event.code })));
	socket.addEventListener("message", event => messages.push(JSON.parse(String(event.data))));
	await new Promise<void>((opened, failed) => {
		socket.addEventListener("open", () => opened(), { once: true });
		socket.addEventListener("error", () => failed(new Error("no socket")), { once: true });
	});
	let next = 0;
	async function ask(method: string, params?: unknown): Promise<unknown> {
		next += 1;
		const id = next;
		socket.send(JSON.stringify({ id, method, params }));
		for (let round = 0; round < 200; round += 1) {
			const answer = messages.find(message => (message as { id?: number }).id === id);
			if (answer) return answer;
			if (closed) break;
			await Bun.sleep(5);
		}
		throw new Error(`No answer to ${method}`);
	}
	return { socket, messages, ended, ask, closed: () => closed };
}

describe("turning the bridge on", () => {
	test("only TIMBER_PHONE_BRIDGE=1 turns it on", () => {
		expect(bridgeWanted({})).toBe(false);
		expect(bridgeWanted({ TIMBER_PHONE_BRIDGE: "0" })).toBe(false);
		expect(bridgeWanted({ TIMBER_PHONE_BRIDGE: "true" })).toBe(false);
		expect(bridgeWanted({ TIMBER_PHONE_BRIDGE: "1" })).toBe(true);
	});

	const card = (address: string, internal = false, family: "IPv4" | "IPv6" = "IPv4") =>
		({ address, internal, family, netmask: "", mac: "", cidr: null }) as NetworkInterfaceInfo;

	test("binds TIMBER_PHONE_HOST only when it is an address of this computer, so never every address", () => {
		const here = { lo: [card("127.0.0.1", true), card("::1", true, "IPv6")], wlan0: [card("192.168.1.20")] };
		expect(phoneHost({ TIMBER_PHONE_HOST: "127.0.0.1" }, here)).toEqual({ ok: true, host: "127.0.0.1" });
		expect(phoneHost({ TIMBER_PHONE_HOST: "192.168.1.20" }, here)).toEqual({ ok: true, host: "192.168.1.20" });
		for (const every of ["0.0.0.0", "0", "00.0.0.0", "0x0", "::", "::0", "0:0:0:0:0:0:0:0", "[::]", "192.168.1.99"]) {
			expect(phoneHost({ TIMBER_PHONE_HOST: every }, here)).toEqual({
				ok: false, reason: `TIMBER_PHONE_HOST is ${every}, which is not an address of this computer. Name one of its addresses, such as 192.168.1.20.`,
			});
		}
	});

	test("otherwise the first LAN IPv4 address, past loopback, IPv6, and virtual interfaces", () => {
		const interfaces = {
			lo: [card("127.0.0.1", true)],
			docker0: [card("172.17.0.1")],
			"br-3f2a": [card("172.18.0.1")],
			veth12: [card("169.254.1.1")],
			virbr0: [card("192.168.122.1")],
			vmnet8: [card("192.168.200.1")],
			vboxnet0: [card("192.168.56.1")],
			tailscale0: [card("100.64.0.2")],
			utun3: [card("10.8.0.2")],
			wg0: [card("10.9.0.2")],
			zt0: [card("10.147.17.2")],
			"vEthernet (WSL)": [card("172.29.0.1")],
			podman0: [card("10.88.0.1")],
			cni0: [card("10.22.0.1")],
			lxcbr0: [card("10.0.3.1")],
			lxdbr0: [card("10.0.4.1")],
			tun0: [card("10.10.0.2")],
			tap0: [card("10.11.0.2")],
			bridge100: [card("192.168.64.1")],
			awdl0: [card("169.254.2.2")],
			llw0: [card("169.254.3.3")],
			anpi0: [card("169.254.4.4")],
			ham0: [card("25.0.0.1")],
			wlan0: [card("fe80::1", false, "IPv6"), card("192.168.1.20")],
			eth1: [card("10.0.0.9")],
		};
		expect(phoneHost({}, interfaces)).toEqual({ ok: true, host: "192.168.1.20" });
		expect(phoneHost({}, { lo: interfaces.lo, docker0: interfaces.docker0 }).ok).toBe(false);
	});

	test("refuses a handler table with a method off the allowlist or one that writes", () => {
		expect(() => checkHandlers({ ...handlers, addRepository: async () => null } as unknown as PhoneHandlers)).toThrow("addRepository is not on the phone allowlist");
		expect(() => checkHandlers(handlers, { hello: { writes: false }, listRepositories: { writes: true }, listTerminals: { writes: false } })).toThrow("listRepositories writes");
		expect(() => start({ handlers: { ...handlers, removeRepository: async () => null } as unknown as PhoneHandlers })).toThrow();
	});

	test("refuses a handler table that leaves out a method of the allowlist", () => {
		expect(() => checkHandlers({ listRepositories: handlers.listRepositories } as unknown as PhoneHandlers)).toThrow("listTerminals is on the phone allowlist but has no handler");
	});

	test("prints the link and its QR code once, and the token nowhere else", async () => {
		const { logged, token, bridge } = start();
		expect(logged).toHaveLength(1);
		expect(logged[0]).toContain(bridge.url);
		expect(logged[0]).toContain("█");
		expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
		const client = await phone(start().socketUrl);
		client.socket.close();
		expect(logged).toHaveLength(1);
	});

	test("a new token each start", () => {
		expect(start().token).not.toBe(start().token);
	});

	test("stopped, nothing listens", async () => {
		const { bridge, origin } = start();
		bridge.stop();
		expect(fetch(`${origin}/`)).rejects.toThrow();
	});
});

describe("the page", () => {
	test("is served from the page folder, index.html never kept", async () => {
		const { origin } = start();
		const index = await fetch(`${origin}/`);
		expect(index.status).toBe(200);
		expect(index.headers.get("content-type")).toContain("text/html");
		expect(index.headers.get("cache-control")).toBe("no-store");
		expect(index.headers.get("x-content-type-options")).toBe("nosniff");
		expect(await index.text()).toContain("<title>Timber</title>");
		const script = await fetch(`${origin}/assets/index.js`);
		expect(script.headers.get("content-type")).toContain("javascript");
		expect(script.headers.get("x-content-type-options")).toBe("nosniff");
		expect(await script.text()).toBe("console.log(1)");
	});

	test("nothing outside it is served", async () => {
		const { origin } = start();
		expect((await fetch(`${origin}/../timber-app-phone-secret.txt`)).status).toBe(404);
		expect((await fetch(`${origin}/assets/%2e%2e/%2e%2e/timber-app-phone-secret.txt`)).status).toBe(404);
		expect((await fetch(`${origin}/missing.js`)).status).toBe(404);
	});

	test("a missing page folder stops the bridge from starting", () => {
		expect(() => start({ pageFolder: join(pageFolder, "nowhere") })).toThrow("The phone page is not built");
	});
});

describe("saying hello", () => {
	test("the right token and build are let in, and the reads answer", async () => {
		const repositories = [{ path: "/r", name: "r" }];
		const { socketUrl, token, bridge } = start({ handlers: { ...handlers, listRepositories: async () => repositories as never } });
		const client = await phone(socketUrl);
		expect(await client.ask("hello", { token, build: "page-1" })).toEqual({ id: 1, result: { build: "page-1", stale: false } });
		expect(bridge.connected()).toBe(true);
		expect(await client.ask("listRepositories")).toEqual({ id: 2, result: repositories });
		expect(await client.ask("listTerminals")).toEqual({ id: 3, result: [] });
	});

	test("a wrong token, of any length, is refused and the socket closed", async () => {
		const { socketUrl, token, bridge } = start();
		for (const wrong of [`${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`, "short", `${token}x`, ""]) {
			const client = await phone(socketUrl);
			expect(await client.ask("hello", { token: wrong, build: "page-1" })).toEqual({ id: 1, error: "Timber refused this pairing code." });
			expect((await client.ended).code).toBe(PHONE_CLOSE.refused);
		}
		expect(bridge.connected()).toBe(false);
	});

	test("a hello with no token is refused", async () => {
		const client = await phone(start().socketUrl);
		expect(await client.ask("hello", { build: "page-1" })).toEqual({ id: 1, error: "Timber refused this pairing code." });
		expect((await client.ended).code).toBe(PHONE_CLOSE.refused);
	});

	test("anything before hello is refused, the token never tried", async () => {
		const client = await phone(start().socketUrl);
		expect(await client.ask("listRepositories")).toEqual({ id: 1, error: "Say hello with the pairing code first." });
		expect((await client.ended).code).toBe(PHONE_CLOSE.refused);
	});

	test("a hello that comes late finds the socket closed", async () => {
		const { socketUrl } = start({ helloTimeoutMs: 100 });
		const client = await phone(socketUrl);
		expect((await client.ended).code).toBe(PHONE_CLOSE.lateHello);
	});

	test("a page of another build is told so after its token is checked, and let go", async () => {
		const { socketUrl, token } = start({ build: "desktop-2" });
		const client = await phone(socketUrl);
		expect(await client.ask("hello", { token, build: "page-1" })).toEqual({ id: 1, result: { build: "desktop-2", stale: true } });
		expect((await client.ended).code).toBe(PHONE_CLOSE.stale);
		const wrong = await phone(socketUrl);
		expect(await wrong.ask("hello", { token: "x", build: "page-1" })).toEqual({ id: 1, error: "Timber refused this pairing code." });
	});

	test("one phone at a time: a new hello lets the old phone go", async () => {
		const { socketUrl, token, bridge } = start();
		const first = await phone(socketUrl);
		await first.ask("hello", { token, build: "page-1" });
		const second = await phone(socketUrl);
		await second.ask("hello", { token, build: "page-1" });
		expect((await first.ended).code).toBe(PHONE_CLOSE.replaced);
		expect(await second.ask("listTerminals")).toEqual({ id: 2, result: [] });
		expect(bridge.connected()).toBe(true);
	});

	test("only a few sockets may wait for hello", async () => {
		const { socketUrl } = start();
		const waiting = await Promise.all([1, 2, 3, 4].map(() => phone(socketUrl)));
		const extra = await phone(socketUrl);
		expect((await extra.ended).code).toBe(PHONE_CLOSE.busy);
		expect(waiting.every(client => client.closed() === null)).toBe(true);
	});
});

describe("after hello", () => {
	async function paired(options: Partial<Parameters<typeof startPhoneBridge>[0]> = {}) {
		const { socketUrl, token } = start(options);
		const client = await phone(socketUrl);
		await client.ask("hello", { token, build: "page-1" });
		return client;
	}

	test("a method off the allowlist is refused, and the phone stays", async () => {
		const client = await paired();
		for (const method of ["addRepository", "openTerminal", "toString", "__proto__"]) {
			expect(await client.ask(method)).toMatchObject({ error: `${method} is not allowed from a phone.` });
		}
		expect(await client.ask("listTerminals")).toMatchObject({ result: [] });
		expect(client.closed()).toBeNull();
	});

	test("a handler that fails answers its message", async () => {
		const client = await paired({ handlers: { ...handlers, listTerminals: async () => { throw new Error("broken"); } } });
		expect(await client.ask("listTerminals")).toMatchObject({ error: "broken" });
	});

	test("reads asked at once share one call", async () => {
		let calls = 0;
		let answer = () => {};
		const held = new Promise<void>(resolve => answer = resolve);
		const client = await paired({
			handlers: {
				...handlers,
				listRepositories: async () => {
					calls += 1;
					await held;
					return [];
				},
			},
		});
		const both = Promise.all([client.ask("listRepositories"), client.ask("listRepositories")]);
		await Bun.sleep(50);
		answer();
		expect(await both).toEqual([{ id: 2, result: [] }, { id: 3, result: [] }]);
		expect(calls).toBe(1);
		await client.ask("listRepositories");
		expect(calls).toBe(2);
	});

	test("a message that is not a request closes the socket", async () => {
		const client = await paired();
		client.socket.send("not json");
		expect((await client.ended).code).toBe(PHONE_CLOSE.badMessage);
	});

	test("a message over the size limit closes the socket", async () => {
		const client = await paired();
		client.socket.send(JSON.stringify({ id: 9, method: "listTerminals", params: "x".repeat(MAX_MESSAGE_BYTES) }));
		expect((await client.ended).code).not.toBe(1000);
		expect(client.messages.some(message => (message as { id?: number }).id === 9)).toBe(false);
	});

	test("stopping lets the phone go, and the bridge starts again", async () => {
		const { bridge, socketUrl, token } = start();
		const client = await phone(socketUrl);
		await client.ask("hello", { token, build: "page-1" });
		bridge.stop();
		await client.ended;
		expect(bridge.connected()).toBe(false);
		const again = start();
		const next = await phone(again.socketUrl);
		expect(await next.ask("hello", { token: again.token, build: "page-1" })).toMatchObject({ result: { stale: false } });
	});
});
