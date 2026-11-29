import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { NetworkInterfaceInfo } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import nacl from "tweetnacl";
import { type PhoneBridge, type PhoneHandlers, bridgeStatus, checkHandlers, phoneHost, startedBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { phoneHandlers } from "../src/bun/phone-handlers";
import { type PhonePairing, createPhonePairing } from "../src/bun/phone-pairing";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { readOffer } from "../src/shared/phone/offer";
import { otherReads } from "./support/phone";
import { MAX_MESSAGE_BYTES, MAX_READS_IN_FLIGHT, PHONE_CLOSE } from "../src/shared/phone/protocol";
import { type Channel, type SessionKeys, b64, createChannel, makeHello, openWelcome } from "../src/shared/phone/secure-channel";

/*
 * The bridge on a real socket: a real Bun.serve on 127.0.0.1 at a free port, a real page folder, a real pairing store
 * in a temporary folder, and Bun's own WebSocket as the phone, which makes its frames with the shared secure-channel
 * module. The handlers are stand-ins, since what they answer is the main process's business.
 */

let pageFolder: string;
let storeFolder: string;
let clock: number;

beforeAll(() => {
	pageFolder = mkdtempSync(join(tmpdir(), "timber-app-phone-page-"));
	mkdirSync(join(pageFolder, "assets"));
	writeFileSync(join(pageFolder, "index.html"), "<!doctype html><title>Timber</title>");
	writeFileSync(join(pageFolder, "assets", "index.js"), "console.log(1)");
	writeFileSync(join(pageFolder, "phone-build.json"), JSON.stringify({ build: "page-1" }));
	writeFileSync(join(tmpdir(), "timber-app-phone-secret.txt"), "outside");
});

afterAll(() => rmSync(pageFolder, { recursive: true, force: true }));

beforeEach(() => {
	storeFolder = mkdtempSync(join(tmpdir(), "timber-app-phone-store-"));
	clock = 1_000_000;
});

const handlers: PhoneHandlers = {
	listRepositories: async () => [],
	listTerminals: async () => [],
	...otherReads,
};

const bridges: PhoneBridge[] = [];
afterEach(() => {
	for (const bridge of bridges.splice(0)) bridge.stop();
	rmSync(storeFolder, { recursive: true, force: true });
});

function start(options: Partial<Parameters<typeof startPhoneBridge>[0]> & { pairing?: PhonePairing } = {}) {
	const logged: string[] = [];
	const changes: number[] = [];
	const pairing = options.pairing ?? createPhonePairing({ file: join(storeFolder, "phone.json"), now: () => clock, desktopName: "desk" });
	const bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: text => logged.push(text), onChange: () => changes.push(1), ...options, pairing,
	});
	bridges.push(bridge);
	return { bridge, pairing, logged, changes, origin: `http://127.0.0.1:${bridge.port}`, socketUrl: `ws://127.0.0.1:${bridge.port}/ws` };
}

type Started = ReturnType<typeof start>;

/** What a phone holds after pairing or scanning: the pinned desktop key, its own keys, and the device id and token. */
interface Pairing {
	desktopKey: Uint8Array;
	phoneKeys: nacl.BoxKeyPair;
	deviceId: string;
	token: string;
	link: string;
}

/** Scans a new offer, as the page does. */
function scan(started: Started): Pairing {
	const { link } = started.bridge.newOffer();
	const read = readOffer(link);
	if (!read.ok) throw new Error(read.reason);
	return { desktopKey: read.offer.publicKey, phoneKeys: nacl.box.keyPair(), deviceId: read.offer.deviceId, token: read.offer.token, link };
}

/** A phone: a real WebSocket that keeps what it was sent and how it was closed. */
async function connect(socketUrl: string, held: Pairing, extra: { name?: string; build?: string; ready?: boolean; frame?: string } = {}) {
	const socket = new WebSocket(socketUrl);
	const frames: string[] = [];
	let closed: { code: number } | null = null;
	const ended = new Promise<{ code: number }>(resolve => socket.addEventListener("close", event => resolve(closed = { code: event.code })));
	socket.addEventListener("message", event => frames.push(String(event.data)));
	await new Promise<void>((opened, failed) => {
		socket.addEventListener("open", () => opened(), { once: true });
		socket.addEventListener("error", () => failed(new Error("no socket")), { once: true });
	});
	const made = makeHello({ ...held, name: extra.name ?? "Test phone", build: extra.build ?? "page-1" });
	const sentHello = extra.frame ?? made.frame;
	socket.send(sentHello);
	const next = async (): Promise<string | null> => {
		for (let round = 0; round < 200; round += 1) {
			const frame = frames.shift();
			if (frame !== undefined) return frame;
			if (closed) return null;
			await Bun.sleep(5);
		}
		return null;
	};
	const first = await next();
	const welcome = first === null ? null : openWelcome(first, held.desktopKey, held.phoneKeys.secretKey, made.session);
	let channel: Channel | null = null;
	if (welcome?.t === "welcome") channel = createChannel(made.session, welcome.session, "phone");
	const messages: unknown[] = [];
	let nextId = 0;
	const read = async (): Promise<unknown | null> => {
		const frame = await next();
		if (frame === null || channel === null) return null;
		const payload = channel.open(frame);
		if (payload !== null) messages.push(payload);
		return payload;
	};
	let readyAnswer: unknown = null;
	if (channel !== null && extra.ready !== false) {
		socket.send(channel.seal({ t: "ready" }));
		readyAnswer = await read();
	}
	async function ask(method: string, params?: unknown): Promise<unknown> {
		nextId += 1;
		const id = nextId;
		socket.send(channel!.seal({ id, method, params }));
		for (let round = 0; round < 200; round += 1) {
			const answer = messages.find(message => (message as { id?: number }).id === id);
			if (answer) return answer;
			if (closed) break;
			const got = await read();
			if (got === null && closed) break;
		}
		throw new Error(`No answer to ${method}`);
	}
	return { socket, welcome, readyAnswer, channel, session: made.session as SessionKeys, hello: sentHello, ended, ask, read, closed: () => closed, frames };
}

describe("the bridge's own words", () => {
	test("logs one line, never the link, a token, or a key", async () => {
		const started = start();
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		await client.ask("listTerminals");
		expect(started.logged).toEqual([`Phone bridge on at 127.0.0.1:${started.bridge.port}.`]);
		const everything = started.logged.join("\n");
		for (const secret of [held.link, held.token, b64(held.desktopKey), b64(started.pairing.secretKey()), b64(held.phoneKeys.secretKey)]) expect(everything).not.toContain(secret);
	});

	test("stopped, nothing listens", async () => {
		const { bridge, origin } = start();
		bridge.stop();
		expect(fetch(`${origin}/`)).rejects.toThrow();
	});

	test("a port in use is said so", () => {
		const first = start();
		expect(() => start({ port: first.bridge.port })).toThrow(`Port ${first.bridge.port} is in use by another program.`);
	});

	test("an offer link names this address and the desktop key", () => {
		const started = start();
		const offer = started.bridge.newOffer();
		const read = readOffer(offer.link);
		expect(read.ok && read.origin).toBe(started.origin);
		expect(read.ok && read.offer.publicKey).toEqual(started.pairing.publicKey());
		expect(offer.expiresAt).toBe(clock + 10 * 60 * 1000);
	});
});

describe("choosing the address and the handlers", () => {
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
		expect(() => start({ handlers: { ...handlers, removeRepository: async () => null } as unknown as PhoneHandlers }).bridge).toThrow();
	});

	test("the two Changes reads are on the allowlist and write nothing", () => {
		expect(PHONE_METHODS.readFileChanges.writes).toBe(false);
		expect(PHONE_METHODS.readFileDiff.writes).toBe(false);
	});

	test("refuses a handler table that leaves out a method of the allowlist", () => {
		expect(() => checkHandlers({ listRepositories: handlers.listRepositories } as unknown as PhoneHandlers)).toThrow("listTerminals is on the phone allowlist but has no handler");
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

describe("pairing", () => {
	test("an offer pairs a phone, which then calls the reads", async () => {
		const repositories = [{ path: "/r", name: "r" }];
		const started = start({ handlers: { ...handlers, listRepositories: async () => repositories as never } });
		const held = scan(started);
		const client = await connect(started.socketUrl, held, { name: "  My iPhone\u0007  " });
		expect(client.welcome).toMatchObject({ t: "welcome", build: "page-1", stale: false });
		expect(client.readyAnswer).toEqual({ t: "ready" });
		expect(started.bridge.connectedIds().has(held.deviceId)).toBe(true);
		expect(started.pairing.list()).toMatchObject([{ id: held.deviceId, name: "My iPhone" }]);
		expect(await client.ask("listRepositories")).toEqual({ id: 1, result: repositories });
		expect(await client.ask("listTerminals")).toEqual({ id: 2, result: [] });
		expect(started.changes.length).toBeGreaterThan(0);
	});

	test("a known device reconnects with its token, and the bridge keeps no record of the clear token", async () => {
		const started = start();
		const held = scan(started);
		const first = await connect(started.socketUrl, held);
		first.socket.close();
		await first.ended;
		const second = await connect(started.socketUrl, held);
		expect(second.readyAnswer).toEqual({ t: "ready" });
		expect(started.pairing.list()).toHaveLength(1);
	});

	test("a phone that pinned another desktop key gets nothing it can open", async () => {
		const started = start();
		const held = scan(started);
		const client = await connect(started.socketUrl, { ...held, desktopKey: nacl.box.keyPair().publicKey });
		expect(client.welcome).toBeNull();
		expect((await client.ended).code).toBe(PHONE_CLOSE.refused);
		expect(started.pairing.list()).toEqual([]);
	});

	test("a wrong token is refused with a box only the phone opens, and an offer is not spent", async () => {
		const started = start();
		const held = scan(started);
		const wrong = await connect(started.socketUrl, { ...held, token: `${held.token.slice(0, -1)}${held.token.endsWith("A") ? "B" : "A"}` });
		expect(wrong.welcome).toEqual({ t: "refused", revoked: false });
		expect((await wrong.ended).code).toBe(PHONE_CLOSE.refused);
		const right = await connect(started.socketUrl, held);
		expect(right.readyAnswer).toEqual({ t: "ready" });
	});

	test("a wrong token for a known device is an authenticated refusal", async () => {
		const started = start();
		const held = scan(started);
		(await connect(started.socketUrl, held)).socket.close();
		const wrong = await connect(started.socketUrl, { ...held, token: "wrong" });
		expect(wrong.welcome).toEqual({ t: "refused", revoked: false });
	});

	test("an unknown device id whose box does not open is closed bare, with nothing sent", async () => {
		const started = start();
		const held = scan(started);
		const client = await connect(started.socketUrl, { ...held, deviceId: "AAAAAAAAAAAAAAAA", desktopKey: nacl.box.keyPair().publicKey });
		expect(client.welcome).toBeNull();
		expect(client.frames).toEqual([]);
		expect((await client.ended).code).toBe(PHONE_CLOSE.refused);
	});

	test("a used offer is refused for a second phone, even with the same token", async () => {
		const started = start();
		const held = scan(started);
		const first = await connect(started.socketUrl, held);
		expect(first.readyAnswer).toEqual({ t: "ready" });
		const second = await connect(started.socketUrl, { ...held, phoneKeys: nacl.box.keyPair() });
		expect(second.welcome).toEqual({ t: "refused", revoked: false });
		expect((await second.ended).code).toBe(PHONE_CLOSE.refused);
		expect(started.pairing.list()).toHaveLength(1);
	});

	test("an offer that was voided by a new one is refused", async () => {
		const started = start();
		const old = scan(started);
		scan(started);
		const client = await connect(started.socketUrl, old);
		expect(client.welcome).toEqual({ t: "refused", revoked: false });
		expect((await client.ended).code).toBe(PHONE_CLOSE.refused);
	});

	test("an expired offer is refused", async () => {
		const started = start();
		const held = scan(started);
		clock += 10 * 60 * 1000;
		const client = await connect(started.socketUrl, held);
		expect(client.welcome).toEqual({ t: "refused", revoked: false });
		expect((await client.ended).code).toBe(PHONE_CLOSE.refused);
	});

	test("an offer used by another phone while this one waited for ready is refused after welcome", async () => {
		const started = start();
		const held = scan(started);
		const slow = await connect(started.socketUrl, held, { ready: false });
		expect(slow.welcome).toMatchObject({ t: "welcome" });
		const fast = await connect(started.socketUrl, { ...held, phoneKeys: nacl.box.keyPair() });
		expect(fast.readyAnswer).toEqual({ t: "ready" });
		slow.socket.send(slow.channel!.seal({ t: "ready" }));
		expect(await slow.read()).toEqual({ t: "refused" });
		expect((await slow.ended).code).toBe(PHONE_CLOSE.refused);
	});

	test("a page of another build is told so and let go, and the offer is not spent", async () => {
		const started = start({ build: "desktop-2" });
		const held = scan(started);
		const stale = await connect(started.socketUrl, held, { build: "page-1" });
		expect(stale.welcome).toMatchObject({ t: "welcome", build: "desktop-2", stale: true });
		expect((await stale.ended).code).toBe(PHONE_CLOSE.stale);
		expect(started.pairing.offerFor(held.deviceId)).not.toBeNull();
		const fresh = await connect(started.socketUrl, held, { build: "desktop-2" });
		expect(fresh.readyAnswer).toEqual({ t: "ready" });
	});

	test("an older page's clear hello is closed as stale, and no token is ever taken in clear", async () => {
		const started = start();
		const held = scan(started);
		const client = await connect(started.socketUrl, held, { frame: JSON.stringify({ id: 1, method: "hello", params: { token: held.token, build: "old" } }) });
		expect((await client.ended).code).toBe(PHONE_CLOSE.stale);
		expect(started.pairing.offerFor(held.deviceId)).not.toBeNull();
		expect(started.pairing.list()).toEqual([]);
	});

	test("a replayed hello gets a welcome but never counts as connected without ready", async () => {
		const started = start();
		const held = scan(started);
		const first = await connect(started.socketUrl, held);
		first.socket.close();
		await first.ended;
		const replay = await connect(started.socketUrl, held, { frame: first.hello, ready: false });
		expect(started.bridge.connectedIds().size).toBe(0);
		replay.socket.close();
		await replay.ended;
		// The replayer cannot say ready: the welcome answers the first session key, which only the first phone holds.
		expect(started.bridge.connectedIds().size).toBe(0);
	});

	test("a hello that comes late finds the socket closed", async () => {
		const { socketUrl } = start({ helloTimeoutMs: 100 });
		const socket = new WebSocket(socketUrl);
		const code = await new Promise<number>(resolve => socket.addEventListener("close", event => resolve(event.code)));
		expect(code).toBe(PHONE_CLOSE.lateHello);
	});

	test("a welcomed phone that never says ready is closed late too", async () => {
		const started = start({ helloTimeoutMs: 150 });
		const client = await connect(started.socketUrl, scan(started), { ready: false });
		expect((await client.ended).code).toBe(PHONE_CLOSE.lateHello);
		expect(started.pairing.list()).toEqual([]);
	});

	test("only a few sockets may wait", async () => {
		const { socketUrl } = start();
		const open = () => new Promise<WebSocket>(resolve => {
			const socket = new WebSocket(socketUrl);
			socket.addEventListener("open", () => resolve(socket));
		});
		const waiting = await Promise.all([1, 2, 3, 4].map(open));
		const extra = new WebSocket(socketUrl);
		const code = await new Promise<number>(resolve => extra.addEventListener("close", event => resolve(event.code)));
		expect(code).toBe(PHONE_CLOSE.busy);
		expect(waiting.every(socket => socket.readyState === WebSocket.OPEN)).toBe(true);
		for (const socket of waiting) socket.close();
	});

	test("many phones are connected at once, and one socket per device: a second of the same device replaces the first", async () => {
		const started = start();
		const one = scan(started);
		const first = await connect(started.socketUrl, one);
		const two = scan(started);
		const other = await connect(started.socketUrl, two);
		expect(started.bridge.connectedIds()).toEqual(new Set([one.deviceId, two.deviceId]));
		const again = await connect(started.socketUrl, one);
		expect((await first.ended).code).toBe(PHONE_CLOSE.replaced);
		expect(await again.ask("listTerminals")).toEqual({ id: 1, result: [] });
		expect(await other.ask("listTerminals")).toEqual({ id: 1, result: [] });
		expect(started.bridge.connectedIds()).toEqual(new Set([one.deviceId, two.deviceId]));
	});
});

describe("the encrypted session", () => {
	async function paired(options: Parameters<typeof start>[0] = {}) {
		const started = start(options);
		const client = await connect(started.socketUrl, scan(started));
		return { started, client };
	}

	test("a tampered frame closes the socket", async () => {
		const { client } = await paired();
		const frame = JSON.parse(client.channel!.seal({ id: 1, method: "listTerminals" })) as { n: number; b: string };
		client.socket.send(JSON.stringify({ n: frame.n, b: `${frame.b.slice(0, 4)}${frame.b[4] === "A" ? "B" : "A"}${frame.b.slice(5)}` }));
		expect((await client.ended).code).toBe(PHONE_CLOSE.badMessage);
	});

	test("a repeated frame closes the socket", async () => {
		const { client } = await paired();
		const frame = client.channel!.seal({ id: 1, method: "listTerminals" });
		client.socket.send(frame);
		await client.read();
		client.socket.send(frame);
		expect((await client.ended).code).toBe(PHONE_CLOSE.badMessage);
	});

	test("a frame with a lower or skipped counter closes the socket", async () => {
		const { client } = await paired();
		const skipped = JSON.parse(client.channel!.seal({ id: 1, method: "listTerminals" })) as { n: number; b: string };
		client.socket.send(JSON.stringify({ ...skipped, n: skipped.n + 1 }));
		expect((await client.ended).code).toBe(PHONE_CLOSE.badMessage);
	});

	test("a clear request, which is not a frame, closes the socket", async () => {
		const { client } = await paired();
		client.socket.send(JSON.stringify({ id: 1, method: "listTerminals" }));
		expect((await client.ended).code).toBe(PHONE_CLOSE.badMessage);
	});

	test("a first frame that is not ready closes the socket", async () => {
		const started = start();
		const client = await connect(started.socketUrl, scan(started), { ready: false });
		client.socket.send(client.channel!.seal({ id: 1, method: "listTerminals" }));
		expect((await client.ended).code).toBe(PHONE_CLOSE.badMessage);
		expect(started.pairing.list()).toEqual([]);
	});

	test("a method off the allowlist is refused, and the phone stays", async () => {
		const { client } = await paired();
		for (const method of ["addRepository", "openTerminal", "toString", "__proto__", "hello"]) {
			expect(await client.ask(method)).toMatchObject({ error: method === "hello" ? "This phone is paired already." : `${method} is not allowed from a phone.` });
		}
		expect(await client.ask("listTerminals")).toMatchObject({ result: [] });
		expect(client.closed()).toBeNull();
	});

	test("a handler that fails answers its message", async () => {
		const { client } = await paired({ handlers: { ...handlers, listTerminals: async () => { throw new Error("broken"); } } });
		expect(await client.ask("listTerminals")).toMatchObject({ error: "broken" });
	});

	test("reads asked at once share one call", async () => {
		let calls = 0;
		let answer = () => {};
		const held = new Promise<void>(resolve => answer = resolve);
		const { client } = await paired({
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
		expect(await both).toEqual([{ id: 1, result: [] }, { id: 2, result: [] }]);
		expect(calls).toBe(1);
		await client.ask("listRepositories");
		expect(calls).toBe(2);
	});

	test("the Changes reads answer through the handlers, and a refused shape answers an error and keeps the socket", async () => {
		const seen: unknown[] = [];
		const table = phoneHandlers({
			listRepositories: async () => [],
			listTerminals: async () => [],
			listSidebarTags: () => otherReads.listSidebarTags(undefined),
			listTags: () => otherReads.listTags(undefined),
			includes: async () => false,
			loadRepository: async () => null,
			fileChanges: {
				read: async request => {
					seen.push(request);
					return { outcome: "not-listed", message: "none" };
				},
				diff: async request => {
					seen.push(request);
					return { outcome: "failed", message: "none" };
				},
			},
		});
		const { client } = await paired({ handlers: table });
		const list = { repository: "/r", worktree: "/w", compare: "uncommitted" };
		expect(await client.ask("readFileChanges", list)).toMatchObject({ result: { outcome: "not-listed", message: "none" } });
		const file = { area: "staged", path: "a.txt", previousPath: null };
		expect(await client.ask("readFileDiff", { ...list, file })).toMatchObject({ result: { outcome: "failed" } });
		expect(seen).toEqual([list, { ...list, file }]);
		expect(await client.ask("readFileChanges", { ...list, compare: "base" })).toMatchObject({ error: expect.stringContaining("uncommitted") });
		expect(await client.ask("readFileDiff", { ...list, file: { ...file, area: "base" } })).toMatchObject({ error: expect.stringContaining("area") });
		expect(await client.ask("readFileChanges", "nope")).toMatchObject({ error: expect.any(String) });
		expect(seen).toHaveLength(2);
		expect(client.closed()).toBeNull();
		expect(await client.ask("listTerminals")).toMatchObject({ result: [] });
	});

	test("a phone with too many reads running is told to wait, the handler is not called, and the socket stays, also after it connects again", async () => {
		const calls: unknown[] = [];
		const releases: Array<() => void> = [];
		// Each in a worktree of its own, so no two share one read.
		const changesOf = (index: number) => ({ repository: "/r", worktree: `/w/${index}`, compare: "uncommitted" });
		const started = start({
			handlers: {
				...handlers,
				readFileChanges: params => {
					calls.push(params);
					return new Promise(resolve => releases.push(() => resolve({ outcome: "failed", message: "done" })));
				},
			},
		});
		const held = scan(started);
		const first = await connect(started.socketUrl, held);
		// The replaced socket never hears these answers; its asks end unanswered.
		const asked = Array.from({ length: MAX_READS_IN_FLIGHT }, (_, index) => first.ask("readFileChanges", changesOf(index)).catch(() => null));
		await Bun.sleep(50);
		// Connecting again does not start afresh: the reads of the socket it replaced still run.
		const client = await connect(started.socketUrl, held);
		await Bun.sleep(50);
		expect(calls).toHaveLength(MAX_READS_IN_FLIGHT);
		expect(await client.ask("readFileChanges", changesOf(99))).toMatchObject({ error: "Timber is busy with this phone's other reads. Try again in a moment." });
		expect(await client.ask("listTerminals")).toMatchObject({ error: expect.stringContaining("busy") });
		expect(calls).toHaveLength(MAX_READS_IN_FLIGHT);
		expect(client.closed()).toBeNull();
		for (const release of releases) release();
		await Bun.sleep(50);
		const again = client.ask("readFileChanges", changesOf(100));
		await Bun.sleep(50);
		expect(calls).toHaveLength(MAX_READS_IN_FLIGHT + 1);
		releases.at(-1)?.();
		expect(await again).toMatchObject({ result: { outcome: "failed" } });
		await Promise.all(asked);
	});

	test("a message over the size limit closes the socket", async () => {
		const { client } = await paired();
		client.socket.send(JSON.stringify({ n: 1, b: "x".repeat(MAX_MESSAGE_BYTES) }));
		expect((await client.ended).code).not.toBe(1000);
	});
});

describe("saving pairing", () => {
	test("a pairing that cannot be saved is refused and leaves the offer unspent", async () => {
		const started = start();
		const held = scan(started);
		const client = await connect(started.socketUrl, held, { ready: false });
		expect(client.welcome?.t).toBe("welcome");
		const warn = console.warn;
		const warned: string[] = [];
		console.warn = (text: string) => void warned.push(text);
		try {
			rmSync(storeFolder, { recursive: true, force: true });
			client.socket.send(client.channel!.seal({ t: "ready" }));
			expect(await client.read()).toEqual({ t: "refused" });
			expect((await client.ended).code).toBe(PHONE_CLOSE.refused);
		} finally {
			console.warn = warn;
		}
		expect(warned).toHaveLength(1);
		for (const secret of [held.token, b64(held.phoneKeys.secretKey)]) expect(warned.join("\n")).not.toContain(secret);
		expect(started.pairing.list()).toEqual([]);
		expect(started.bridge.connectedIds().size).toBe(0);
		// The folder is back, and the same code still pairs.
		mkdirSync(storeFolder);
		const again = await connect(started.socketUrl, held);
		expect(again.readyAnswer).toEqual({ t: "ready" });
		expect(started.pairing.list()).toHaveLength(1);
	});

	test("stopping the bridge records when each connected phone was last seen", async () => {
		const started = start();
		const held = scan(started);
		await connect(started.socketUrl, held);
		expect(started.pairing.list()[0]!.lastSeen).toBe(clock);
		clock += 5_000;
		started.bridge.stop();
		expect(started.pairing.list()[0]!.lastSeen).toBe(clock);
	});
});

describe("removing a phone", () => {
	test("tells a connected one in an encrypted frame, closes it at once, and refuses its next hello as removed", async () => {
		const started = start();
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		expect(started.bridge.revoke(held.deviceId)).toBe(true);
		expect(await client.read()).toEqual({ t: "revoked" });
		expect((await client.ended).code).toBe(PHONE_CLOSE.revoked);
		expect(started.bridge.connectedIds().size).toBe(0);
		expect(started.pairing.list()).toEqual([]);
		const again = await connect(started.socketUrl, held);
		expect(again.welcome).toEqual({ t: "refused", revoked: true });
		expect((await again.ended).code).toBe(PHONE_CLOSE.refused);
	});

	test("an id that is no device changes nothing", () => {
		expect(start().bridge.revoke("nobody")).toBe(false);
	});

	test("another phone stays connected", async () => {
		const started = start();
		const one = scan(started);
		await connect(started.socketUrl, one);
		const two = scan(started);
		const other = await connect(started.socketUrl, two);
		started.bridge.revoke(one.deviceId);
		expect(await other.ask("listTerminals")).toEqual({ id: 1, result: [] });
	});
});


describe("the bridge's status and start", () => {
	const store = (problem: string | null) => ({ enabled: () => true, problem: () => problem, fingerprint: () => "AAAA" });

	test("a running bridge says where it listens and its key", () => {
		expect(bridgeStatus(store(null), { host: "10.0.0.2", port: 7420 }, "old")).toEqual({
			enabled: true, running: true, address: "10.0.0.2:7420", problem: null, fingerprint: "AAAA",
		});
	});

	test("an off bridge says why: the file's problem first, else the start's", () => {
		expect(bridgeStatus(store("file"), null, "start")).toEqual({ enabled: true, running: false, address: null, problem: "file", fingerprint: null });
		expect(bridgeStatus(store(null), null, "start").problem).toBe("start");
		expect(bridgeStatus(store(null), null, null).problem).toBeNull();
	});

	test("a start gives the bridge, a host problem without a warning, or a thrown problem with one", () => {
		const warned: string[] = [];
		const made = { host: "10.0.0.2" } as PhoneBridge;
		expect(startedBridge({ ok: true, host: "10.0.0.2" }, () => made, text => warned.push(text))).toEqual({ bridge: made });
		expect(startedBridge({ ok: false, reason: "no address" }, () => made, text => warned.push(text))).toEqual({ problem: "no address" });
		expect(warned).toEqual([]);
		const failed = startedBridge({ ok: true, host: "10.0.0.2" }, () => {
			throw new Error("port taken");
		}, text => warned.push(text));
		expect(failed).toEqual({ problem: "port taken" });
		expect(warned).toEqual(["The phone bridge is off: port taken"]);
	});
});

describe("live events (issue 452)", () => {
	const change = { id: "s1", session: null };

	/** The messages a phone was sent after `count` of them, waiting a moment for them to arrive. */
	async function heard(client: Awaited<ReturnType<typeof connect>>, count: number) {
		for (let round = 0; round < 100 && client.frames.length < count; round += 1) await Bun.sleep(5);
		const got: unknown[] = [];
		while (client.frames.length > 0) got.push(await client.read());
		return got;
	}

	test("go sealed to every paired phone, never to a socket still pairing, and never in clear", async () => {
		const started = start();
		const one = await connect(started.socketUrl, scan(started));
		const two = await connect(started.socketUrl, scan(started));
		const pairing = await connect(started.socketUrl, scan(started), { ready: false });
		started.bridge.send("terminalChanged", change);
		started.bridge.send("repositoryChanged", { path: "/work/sample" });
		const events = [{ event: "terminalChanged", data: change }, { event: "repositoryChanged", data: { path: "/work/sample" } }];
		expect(one.frames.join("")).not.toContain("/work/sample");
		expect(await heard(one, 2)).toEqual(events);
		expect(await heard(two, 2)).toEqual(events);
		await Bun.sleep(20);
		expect(pairing.frames).toEqual([]);
	});

	test("with no phone paired, sending does nothing", () => {
		const { bridge } = start();
		expect(() => bridge.send("repositoryChanged", { path: "/work/sample" })).not.toThrow();
	});

	test("a phone pairing and going are each a change, which is how the app counts phones watching", async () => {
		const started = start();
		const client = await connect(started.socketUrl, scan(started));
		const afterPairing = started.changes.length;
		expect(afterPairing).toBeGreaterThan(0);
		expect(started.bridge.connectedIds().size).toBe(1);
		client.socket.close();
		await client.ended;
		for (let round = 0; round < 100 && started.changes.length === afterPairing; round += 1) await Bun.sleep(5);
		expect(started.changes.length).toBeGreaterThan(afterPairing);
		expect(started.bridge.connectedIds().size).toBe(0);
	});
});

describe("what a request carries", () => {
	test("loadRepository takes a path, and anything else is refused without calling its handler", async () => {
		const asked: unknown[] = [];
		const started = start({ handlers: { ...handlers, loadRepository: async path => (asked.push(path), null) } });
		const client = await connect(started.socketUrl, scan(started));
		expect(await client.ask("loadRepository", "/work/sample")).toEqual({ id: 1, result: null });
		for (const [index, wrong] of [{ path: "/work/sample" }, 1, "", null, ["/work/sample"]].entries()) {
			expect(await client.ask("loadRepository", wrong)).toEqual({ id: 2 + index, error: "loadRepository was asked with what it does not take." });
		}
		expect(asked).toEqual(["/work/sample"]);
		expect(client.closed()).toBeNull();
	});

	test("the tags answer what their handlers answer", async () => {
		const started = start();
		const client = await connect(started.socketUrl, scan(started));
		expect(await client.ask("listSidebarTags")).toEqual({ id: 1, result: { worktrees: {}, repositories: {}, groups: {} } });
		expect(await client.ask("listTags")).toEqual({ id: 2, result: [{ id: "work", name: "Work", color: 1 }, { id: "review", name: "Review", color: 2 }] });
	});
});
