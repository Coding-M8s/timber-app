import { createPhoneAttempts } from "../src/bun/phone-attempts";
import { createPhoneClips } from "../src/bun/phone-clips";
import { createRemovals } from "../src/bun/removals";
import { doneOptionsOf } from "../src/phone/done-format";
import { PERMISSION_REFUSED, PHONE_PERMISSIONS } from "../src/shared/phone/settings";
import { createPhoneFileSaves } from "../src/bun/phone-file-saves";
import { textDigest } from "../src/shared/phone/file-saves";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import type { NetworkInterfaceInfo } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import nacl from "tweetnacl";
import { FILE_ICONS_PATH } from "../src/shared/file-icons-path";
import { createBotSwitch } from "../src/bun/bot-overviews";
import type { ListedBot } from "../src/shared/bots";
import { type PhoneBridge, type PhoneHandlers, bridgeStatus, cacheControlOf, checkHandlers, phoneHost, startedBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { type PhoneUploadStore, createPhoneUploads } from "../src/bun/phone-uploads";
import { createPhoneReports } from "../src/bun/phone-reports";
import { fakeEngineParts, phoneTable } from "./support/engine-parts";
import { phoneCore, phoneHandlers } from "../src/bun/phone-handlers";
import { type PhonePairing, createPhonePairing } from "../src/bun/phone-pairing";
import { spawnSync } from "node:child_process";
import { createECDH } from "node:crypto";
import { MAX_TYPED_LENGTH, PHONE_METHODS } from "../src/shared/phone/methods";
import { PHONE_SAMPLES } from "./support/phone-samples";
import { UPLOAD_PART_BYTES } from "../src/shared/phone/uploads";
import { ownIdAndToken, readOffer, readPublicOffer } from "../src/shared/phone/offer";
import { checkCode, commitment, commitmentHolds, makeCheckNonce } from "../src/shared/phone/check";
import { ASK_BUDGET, DOOR_LIFE_MS, MAX_ASKS } from "../src/bun/phone-asks";
import type { PhoneAsks } from "../src/shared/phone/settings";
import { ManualClock } from "./support/manual-clock";
import { noFileChanges, noTerminals, otherReads } from "./support/phone";
import { MAX_MESSAGE_BYTES, MAX_READS_IN_FLIGHT, PHONE_CLOSE, READS_BUSY } from "../src/shared/phone/protocol";
import { type Channel, type SessionKeys, b64, b64url, createChannel, fromB64, makeHello, openWelcome } from "../src/shared/phone/secure-channel";

/*
 * The bridge on a real socket: a real Bun.serve on 127.0.0.1 at a free port, a real page folder, a real pairing store
 * in a temporary folder, and Bun's own WebSocket as the phone, which makes its frames with the shared secure-channel
 * module. The handlers are stand-ins, since what they answer is the main process's business.
 */

/** The page folder and, beside it, a file outside the page that no request may reach. */
let pageRoot: string;
let pageFolder: string;
let storeFolder: string;
let clock: number;

beforeAll(() => {
	pageRoot = mkdtempSync(join(tmpdir(), "timber-app-phone-page-"));
	pageFolder = join(pageRoot, "page");
	mkdirSync(join(pageFolder, "assets"), { recursive: true });
	writeFileSync(join(pageFolder, "index.html"), "<!doctype html><title>Timber</title>");
	writeFileSync(join(pageFolder, "assets", "index.js"), "console.log(1)");
	writeFileSync(join(pageFolder, "manifest.webmanifest"), JSON.stringify({ name: "Timber" }));
	writeFileSync(join(pageFolder, "sw.js"), "self.addEventListener('push', () => {});");
	writeFileSync(join(pageFolder, "phone-build.json"), JSON.stringify({ build: "page-1" }));
	writeFileSync(join(pageRoot, "timber-app-phone-secret.txt"), "outside");
});

afterAll(() => rmSync(pageRoot, { recursive: true, force: true }));

beforeEach(() => {
	storeFolder = mkdtempSync(join(tmpdir(), "timber-app-phone-store-"));
	clock = 1_000_000;
});

type SampledMethod = keyof typeof PHONE_SAMPLES;
/** Every request the main process's handlers answer, in the table's order. */
const ENGINE_METHODS = (Object.keys(PHONE_SAMPLES) as SampledMethod[]).filter(method => PHONE_METHODS[method].kind === "engine");
/** What the bridge hands a handler for a method's sample: the sample as its entry's reader takes it. */
function readSample(method: SampledMethod): unknown {
	const read = PHONE_METHODS[method].params(PHONE_SAMPLES[method]);
	if (!read.ok) throw new Error(`The sample of ${method} is refused.`);
	return read.value;
}

/** A handler for every engine request a phone may ask, each noting its method and what it was handed (issue 1083). */
function recording() {
	const called: [string, unknown][] = [];
	const table = Object.fromEntries(ENGINE_METHODS.map(method => [method, async (params: unknown) => (called.push([method, params]), null)])) as unknown as PhoneHandlers;
	return { called, table };
}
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

/** Wait until `check` holds. It has no limit of its own: a condition that never holds ends with the test's own timeout, never early on a busy machine. */
async function until(check: () => boolean | Promise<boolean>): Promise<true> {
	while (!(await check())) await Bun.sleep(5);
	return true;
}

/** Let what is ready to run, promise callbacks and socket events, run. */
const flush = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

/** A promise and, apart from it, whether it has settled yet. */
function watch<T>(promise: Promise<T>) {
	const seen = { state: "pending" as "pending" | "resolved" | "rejected" };
	void promise.then(() => { seen.state = "resolved"; }, () => { seen.state = "rejected"; });
	return { seen, promise };
}

/** A WebSocket to the bridge. A test certificate is self-signed, so wss is opened without checking it. */
function openSocket(socketUrl: string): WebSocket {
	return socketUrl.startsWith("wss:") ? new WebSocket(socketUrl, { tls: { rejectUnauthorized: false } } as never) : new WebSocket(socketUrl);
}

/** A phone: a real WebSocket that keeps what it was sent and how it was closed. */
async function connect(socketUrl: string, held: Pairing, extra: { name?: string; build?: string; ready?: boolean; frame?: string } = {}) {
	const socket = openSocket(socketUrl);
	const frames: string[] = [];
	let closed: { code: number } | null = null;
	const ended = new Promise<{ code: number }>(resolve => socket.addEventListener("close", event => resolve(closed = { code: event.code })));
	/** Readers waiting for a frame or for the close: woken by those events themselves, never by a clock. */
	let wakers: (() => void)[] = [];
	const wake = () => {
		const waiting = wakers;
		wakers = [];
		for (const resume of waiting) resume();
	};
	socket.addEventListener("message", event => {
		frames.push(String(event.data));
		wake();
	});
	socket.addEventListener("close", wake);
	await new Promise<void>((opened, failed) => {
		socket.addEventListener("open", () => opened(), { once: true });
		socket.addEventListener("error", () => failed(new Error("no socket")), { once: true });
	});
	const made = makeHello({ ...held, name: extra.name ?? "Test phone", build: extra.build ?? "page-1" });
	const sentHello = extra.frame ?? made.frame;
	socket.send(sentHello);
	/** The next frame, waiting for it as long as the socket is open; null once the socket closed with none left. */
	const next = async (): Promise<string | null> => {
		for (;;) {
			const frame = frames.shift();
			if (frame !== undefined) return frame;
			if (closed) return null;
			await new Promise<void>(resume => wakers.push(resume));
		}
	};
	const first = await next();
	const welcome = first === null ? null : openWelcome(first, held.desktopKey, held.phoneKeys.secretKey, made.session);
	let channel: Channel | null = null;
	if (welcome?.t === "welcome") channel = createChannel(made.session, welcome.session, "phone");
	const messages: unknown[] = [];
	let nextId = 0;
	const open = (frame: string): unknown | null => {
		const payload = channel === null ? null : channel.open(frame);
		if (payload !== null) messages.push(payload);
		return payload;
	};
	const read = async (): Promise<unknown | null> => {
		const frame = await next();
		return frame === null ? null : open(frame);
	};
	/** Take in the frame that is there, if one is, without waiting: true when there was one. */
	const take = (): boolean => {
		const frame = frames.shift();
		if (frame === undefined) return false;
		open(frame);
		return true;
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
		// Asks may run side by side: each takes in whatever frame is there, then looks at what all of them took in.
		for (;;) {
			const answer = messages.find(message => (message as { id?: number }).id === id);
			if (answer) return answer;
			if (take()) continue;
			if (closed) break;
			await new Promise<void>(resume => wakers.push(resume));
		}
		throw new Error(`No answer to ${method}`);
	}
	return { socket, welcome, readyAnswer, channel, session: made.session as SessionKeys, hello: sentHello, ended, ask, read, closed: () => closed, frames, messages };
}

type Client = Awaited<ReturnType<typeof connect>>;
/** The events a phone got among what it read, in order. */
const eventsIn = (client: Client, from = 0) => client.messages.slice(from).filter(message => typeof (message as { event?: unknown }).event === "string");
/**
 * Every event a phone was sent up to now. A request's answer comes after the frames sent before it, so once it is
 * read, no earlier event is still on its way. Nothing is waited for by the clock.
 */
async function eventsSoFar(client: Client) {
	const from = client.messages.length;
	await client.ask("listTerminals");
	return eventsIn(client, from);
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

	test("refuses a handler table with a method off the allowlist, or one the bridge answers itself, and accepts the methods that write", () => {
		expect(() => checkHandlers({ ...handlers, addRepository: async () => null } as unknown as PhoneHandlers)).toThrow("addRepository is not on the phone allowlist");
		expect(() => checkHandlers({ ...handlers, subscribeTerminal: async () => null } as unknown as PhoneHandlers)).toThrow("subscribeTerminal is not on the phone allowlist as a call of the main process");
		expect(() => checkHandlers(handlers, { hello: { kind: "hello" }, listRepositories: { kind: "engine" }, listTerminals: { kind: "socket" } })).toThrow("listTerminals is not on the phone allowlist");
		expect(() => checkHandlers(handlers)).not.toThrow();
		for (const name of ["stageFiles", "unstageFiles", "commitStaged", "runSyncAction"] as const) {
			expect(PHONE_METHODS[name].writes).toBe(true);
			expect(Object.hasOwn(handlers, name)).toBe(true);
		}
		expect(PHONE_METHODS.readPullSetting.writes).toBe(false);
		expect(() => start({ handlers: { ...handlers, addRepository: async () => null } as unknown as PhoneHandlers }).bridge).toThrow();
	});

	test("the Changes reads and the terminal reads write nothing; typing, staging, committing, Pull and Push, the Actions, and a bot's switch write, and resizing is not allowed", () => {
		for (const name of ["readCommitHistory", "readCommitFiles", "readCommitFileDiff"] as const) expect(PHONE_METHODS[name]).toMatchObject({ kind: "engine", writes: false });
		expect(Object.entries(PHONE_METHODS).filter(([, entry]) => entry.writes).map(([name]) => name).sort()).toEqual(["actOnContainers", "addRepositoryFolder", "answerCrewQuestion", "answerTerminal", "applyDone", "changeCrewMerge", "changeDispatchQueue", "changeFollowUp", "clipPart", "closeTerminal", "commitStaged", "createIssue", "createPullRequest", "decideCrewPlan", "decideCrewTask", "decideReview", "discardFiles", "dismissRemovals", "dispatchIssues", "dropClip", "dropUpload", "fetchNow", "fileSavePart", "finishClip", "finishFileSave", "finishOperation", "mergeInBase", "moveRepositoryGroup", "newAppCode", "newWorktree", "openTerminal", "openWorktree", "pauseCrew", "pickArena", "placeRepository", "planWithOrchestrator", "previewDone", "rebaseWorktree", "refreshPlanLimits", "removeRepository", "renameTerminal", "reorderRepositories", "reorderWorktrees", "resolveConflict", "reviewSeen", "runChop", "runSyncAction", "seeTerminal", "sendProblemReport", "sendReviewDecisions", "sendUploads", "setBotEnabled", "setHeaderColor", "setPush", "setWorktreeTag", "stageFiles", "startClip", "startFileSave", "startRemovals", "startUpload", "syncReview", "unstageFiles", "updateIssue", "uploadPart", "useUsageReset", "wakeSession", "writeTerminal"]);
		expect(Object.hasOwn(PHONE_METHODS, "resizeTerminal")).toBe(false);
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

	test("only a file icon is cached, for a day; the page and the service worker are never kept, and the rest carries no header", () => {
		expect(cacheControlOf(`/${FILE_ICONS_PATH}/typescript.svg`, ".svg")).toBe("max-age=86400");
		expect(cacheControlOf("/index.html", ".html")).toBe("no-store");
		expect(cacheControlOf("/", ".html")).toBe("no-store");
		expect(cacheControlOf("/sw.js", ".js")).toBe("no-store");
		expect(cacheControlOf("/assets/index-3f9a1c.js", ".js")).toBeNull();
		expect(cacheControlOf("/manifest.webmanifest", ".webmanifest")).toBeNull();
		expect(cacheControlOf("/assets/other/typescript.svg", ".svg")).toBeNull();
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

	test("a computer's link pairs a computer under the name it says, which stays one after a restart and is refused once revoked (issue 1647)", async () => {
		const started = start();
		const read = readOffer(started.bridge.newOffer("computer").link);
		if (!read.ok) throw new Error(read.reason);
		expect(read.offer.device).toBe("computer");
		const held: Pairing = { desktopKey: read.offer.publicKey, phoneKeys: nacl.box.keyPair(), deviceId: read.offer.deviceId, token: read.offer.token, link: "" };
		const client = await connect(started.socketUrl, held, { name: "Work laptop" });
		expect(client.readyAnswer).toEqual({ t: "ready" });
		expect(await client.ask("listRepositories")).toEqual({ id: 1, result: [] });
		expect(started.pairing.list()).toMatchObject([{ id: held.deviceId, name: "Work laptop", kind: "computer" }]);

		const again = start({ pairing: createPhonePairing({ file: join(storeFolder, "phone.json"), now: () => clock, desktopName: "desk" }) });
		expect(again.pairing.list()).toMatchObject([{ name: "Work laptop", kind: "computer" }]);
		expect((await connect(again.socketUrl, held)).readyAnswer).toEqual({ t: "ready" });

		expect(again.bridge.revoke(held.deviceId)).toBe(true);
		const refused = await connect(again.socketUrl, held);
		expect(refused.welcome).toMatchObject({ t: "refused", revoked: true });
	});

	test("a computer's link lets nothing ask to be allowed, and ends an open ask (issue 1647)", async () => {
		const started = start();
		const offered = async () => (await fetch(`${started.origin}/offer`)).status;
		started.bridge.newOffer();
		expect(await offered()).toBe(200);
		started.bridge.newOffer("computer");
		expect(await offered()).toBe(404);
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
		expect(started.pairing.canPair(held.deviceId, held.token)).toBe(true);
		const fresh = await connect(started.socketUrl, held, { build: "desktop-2" });
		expect(fresh.readyAnswer).toEqual({ t: "ready" });
	});

	test("an older page's clear hello is closed as stale, and no token is ever taken in clear", async () => {
		const started = start();
		const held = scan(started);
		const client = await connect(started.socketUrl, held, { frame: JSON.stringify({ id: 1, method: "hello", params: { token: held.token, build: "old" } }) });
		expect((await client.ended).code).toBe(PHONE_CLOSE.stale);
		expect(started.pairing.canPair(held.deviceId, held.token)).toBe(true);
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

	test("a hello that comes late finds the socket closed, exactly at the limit", async () => {
		const manual = new ManualClock();
		const { socketUrl } = start({ helloTimeoutMs: 100, clock: manual });
		const socket = new WebSocket(socketUrl);
		const ended = watch(new Promise<number>(resolve => socket.addEventListener("close", event => resolve(event.code))));
		// The bridge has taken the socket in and is waiting for its hello, with the limit it was given.
		await until(() => manual.waits().length === 1);
		expect(manual.waits()).toEqual([100]);
		manual.advance(99);
		await flush();
		expect(ended.seen.state).toBe("pending");
		manual.advance(1);
		expect(await ended.promise).toBe(PHONE_CLOSE.lateHello);
	});

	test("a welcomed phone that never says ready is closed late too, exactly at the limit", async () => {
		const manual = new ManualClock();
		const started = start({ helloTimeoutMs: 150, clock: manual });
		const client = await connect(started.socketUrl, scan(started), { ready: false });
		expect(client.welcome).toMatchObject({ t: "welcome" });
		expect(manual.waits()).toEqual([150, DOOR_LIFE_MS]);
		manual.advance(149);
		await flush();
		expect(client.closed()).toBeNull();
		manual.advance(1);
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
		for (const method of ["addRepository", "resizeTerminal", "toString", "__proto__", "hello"]) {
			expect(await client.ask(method)).toMatchObject({ error: method === "hello" ? "This phone is paired already." : `${method} is not allowed from a paired device.` });
		}
		expect(await client.ask("listTerminals")).toMatchObject({ result: [] });
		expect(client.closed()).toBeNull();
	});

	test("a handler that fails answers its message", async () => {
		const { client } = await paired({ handlers: { ...handlers, listTerminals: async () => { throw new Error("broken"); } } });
		expect(await client.ask("listTerminals")).toMatchObject({ error: "broken" });
	});

	test("a phone without the removal permission stops a container and cannot remove one (issue 1621)", async () => {
		const asked: string[] = [];
		const { client, started } = await paired({ handlers: { ...handlers, actOnContainers: async request => (asked.push(request.action), { outcome: "ran" as const, done: [...request.ids], message: null }) } });
		started.pairing.setPermission("removal", false);
		const request = { repository: "/work/sample", ids: ["0123456789ab"] };
		expect(await client.ask("actOnContainers", { ...request, action: "remove" })).toMatchObject({ error: PERMISSION_REFUSED.removal });
		expect(await client.ask("actOnContainers", { ...request, action: "stop" })).toMatchObject({ result: { outcome: "ran" } });
		expect(asked).toEqual(["stop"]);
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
		// Frames are taken in the order sent, so once this is answered, both reads were asked.
		await client.ask("listTerminals");
		answer();
		expect(await both).toEqual([{ id: 1, result: [] }, { id: 2, result: [] }]);
		expect(calls).toBe(1);
		await client.ask("listRepositories");
		expect(calls).toBe(2);
	});

	test("the Changes reads answer through the handlers, and a refused shape answers an error and keeps the socket", async () => {
		const seen: unknown[] = [];
		const table = phoneTable({
			fileChanges: {
				...noFileChanges,
				read: async request => {
					seen.push(request);
					return { outcome: "not-listed", message: "none" };
				},
				diff: async request => {
					seen.push(request);
					return { outcome: "failed", message: "none" };
				},
				readChangedFile: async request => {
					seen.push(request);
					return { outcome: "unavailable", message: "none" };
				},
			},
			terminals: {
				...noTerminals,
				list: () => [],
				rename: () => null,
				sessionStarts: async () => ({ agents: [], multiplexers: [] }),
				locateAgents: async () => [],
			},
		});
		const { client } = await paired({ handlers: table });
		const list = { repository: "/r", worktree: "/w", compare: "uncommitted" };
		expect(await client.ask("readFileChanges", list)).toMatchObject({ result: { outcome: "not-listed", message: "none" } });
		const file = { area: "staged", path: "a.txt", previousPath: null };
		expect(await client.ask("readFileDiff", { ...list, file })).toMatchObject({ result: { outcome: "failed" } });
		expect(await client.ask("readChangedFile", { ...list, file })).toMatchObject({ result: { outcome: "unavailable" } });
		// The base comparison is allowed, in its own areas, and the diff read and the text read take the same request.
		const base = { ...list, compare: "base" };
		const baseFile = { ...file, area: "base" };
		expect(await client.ask("readFileChanges", base)).toMatchObject({ result: { outcome: "not-listed" } });
		expect(await client.ask("readFileDiff", { ...base, file: baseFile })).toMatchObject({ result: { outcome: "failed" } });
		expect(await client.ask("readChangedFile", { ...base, file: baseFile })).toMatchObject({ result: { outcome: "unavailable" } });
		expect(seen).toEqual([list, { ...list, file }, { ...list, file }, base, { ...base, file: baseFile }, { ...base, file: baseFile }]);
		seen.length = 0;
		// Anything else is refused before a handler runs.
		expect(await client.ask("readFileChanges", { ...list, compare: "origin/main" })).toMatchObject({ error: expect.stringContaining("base or uncommitted") });
		for (const method of ["readFileDiff", "readChangedFile"]) {
			expect(await client.ask(method, { ...list, file: baseFile })).toMatchObject({ error: expect.stringContaining("area") });
			expect(await client.ask(method, { ...base, file })).toMatchObject({ error: expect.stringContaining("area") });
		}
		expect(await client.ask("readFileChanges", "nope")).toMatchObject({ error: expect.any(String) });
		expect(seen).toHaveLength(0);
		expect(client.closed()).toBeNull();
		expect(await client.ask("listTerminals")).toMatchObject({ result: [] });
	});

	test("a conflict call of another shape is refused before its handler (issue 817)", async () => {
		const calls: unknown[] = [];
		const { client, started } = await paired({ handlers: { ...handlers, resolveConflict: async params => (calls.push(params), { outcome: "written", command: "git add" }) } });
		started.pairing.setPermission("conflicts", true);
		expect(await client.ask("resolveConflict", { ...PHONE_SAMPLES.resolveConflict as object, side: "both" })).toMatchObject({ error: expect.stringContaining("ours or theirs") });
		expect(calls).toEqual([]);
	});

	test("the commit history reads answer through the handlers, and a refused shape answers an error before a handler runs (issue 818)", async () => {
		const seen: unknown[] = [];
		const { client } = await paired({
			handlers: {
				...handlers,
				readCommitHistory: async request => (seen.push(request), { outcome: "empty" }),
				readCommitFiles: async request => (seen.push(request), { outcome: "read", message: "One", files: [], more: false }),
				readCommitFileDiff: async request => (seen.push(request), { outcome: "read", file: null, diff: { kind: "binary" } }),
			},
		});
		const place = { repository: "/r", worktree: "/w" };
		const commit = "0123456789abcdef0123456789abcdef01234567";
		const page = { ...place, scope: "branch", ref: null, tips: null, skip: 0 };
		const file = { kind: "renamed", path: "a.txt", previousPath: "b.txt" };
		expect(await client.ask("readCommitHistory", page)).toMatchObject({ result: { outcome: "empty" } });
		expect(await client.ask("readCommitHistory", { ...page, tips: [commit], skip: 50 })).toMatchObject({ result: { outcome: "empty" } });
		expect(await client.ask("readCommitFiles", { ...place, commit })).toMatchObject({ result: { message: "One" } });
		expect(await client.ask("readCommitFileDiff", { ...place, commit, file })).toMatchObject({ result: { outcome: "read" } });
		expect(seen).toEqual([page, { ...page, tips: [commit], skip: 50 }, { ...place, commit }, { ...place, commit, file }]);
		seen.length = 0;
		expect(await client.ask("readCommitHistory", { ...page, scope: "all" })).toMatchObject({ error: expect.stringContaining("own branch") });
		expect(await client.ask("readCommitHistory", { ...page, tips: ["HEAD"], skip: 50 })).toMatchObject({ error: expect.any(String) });
		expect(await client.ask("readCommitFiles", { ...place, commit: "--all" })).toMatchObject({ error: expect.stringContaining("full commit hash") });
		expect(await client.ask("readCommitFileDiff", { ...place, commit, file: { ...file, path: "../x" } })).toMatchObject({ error: expect.any(String) });
		expect(seen).toEqual([]);
		expect(client.closed()).toBeNull();
	});

	test("a write asked twice at once calls its handler twice, and a write with bad params is an error that does not call it", async () => {
		const calls: unknown[] = [];
		const releases: Array<() => void> = [];
		const { client } = await paired({
			handlers: {
				...handlers,
				stageFiles: params => {
					calls.push(params);
					return new Promise(resolve => releases.push(() => resolve({ outcome: "written", command: "git add" })));
				},
			},
		});
		const request = { repository: "/r", worktree: "/w", files: [{ area: "unstaged", path: "a.txt", previousPath: null }], shown: ["add", "--", "a.txt"] };
		const first = client.ask("stageFiles", request);
		const second = client.ask("stageFiles", request);
		await until(() => calls.length === 2);
		expect(calls).toEqual([request, request]);
		for (const release of releases) release();
		expect(await first).toMatchObject({ result: { outcome: "written" } });
		expect(await second).toMatchObject({ result: { outcome: "written" } });
		expect(await client.ask("stageFiles", { ...request, shown: [] })).toMatchObject({ error: expect.stringContaining("shown") });
		expect(await client.ask("stageFiles", { ...request, files: [] })).toMatchObject({ error: expect.stringContaining("files") });
		expect(await client.ask("commitStaged", { repository: "/r", worktree: "/w", message: "m" })).toMatchObject({ error: expect.stringContaining("shown") });
		expect(await client.ask("runSyncAction", { action: "rebase", repository: "/r", worktree: "/w", target: { kind: "no-upstream" } })).toMatchObject({ error: expect.stringContaining("pull or push") });
		expect(calls).toHaveLength(2);
		expect(client.closed()).toBeNull();
		expect(await client.ask("listTerminals")).toMatchObject({ result: [] });
	});

	test("setHeaderColor answers a bad shape as an error without calling its handler", async () => {
		const calls: unknown[] = [];
		const started = start({ handlers: { ...handlers, setHeaderColor: async params => (calls.push(params), { outcome: "unknown" }) } });
		const client = await connect(started.socketUrl, scan(started));
		const target = { kind: "repository", path: "/r" };
		expect(await client.ask("setHeaderColor", { target, color: 3 })).toMatchObject({ result: { outcome: "unknown" } });
		expect(calls).toEqual([{ target, color: 3 }]);
		for (const bad of [{ target, color: 6 }, { target, color: "#ABCDEF" }, { target, color: "red" }, { target, color: 3, extra: 1 }, { target: { kind: "worktree", path: "/r" }, color: 1 }, { target: { kind: "group", id: "g", path: "/r" }, color: 1 }, { target: "/r", color: 1 }, { target }, "/r"]) {
			expect(await client.ask("setHeaderColor", bad)).toMatchObject({ error: expect.any(String) });
		}
		expect(calls).toHaveLength(1);
		expect(client.closed()).toBeNull();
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
		await until(() => calls.length === MAX_READS_IN_FLIGHT);
		// Connecting again does not start afresh: the reads of the socket it replaced still run.
		const client = await connect(started.socketUrl, held);
		expect(calls).toHaveLength(MAX_READS_IN_FLIGHT);
		expect(await client.ask("readFileChanges", changesOf(99))).toMatchObject({ error: "Timber is busy with this phone's other reads. Try again in a moment." });
		expect(await client.ask("listTerminals")).toMatchObject({ error: expect.stringContaining("busy") });
		expect(calls).toHaveLength(MAX_READS_IN_FLIGHT);
		expect(client.closed()).toBeNull();
		// The answers finish in this one turn of the event loop, before the next frame is taken in, so the room they leave is there for the next ask.
		for (const release of releases) release();
		const again = client.ask("readFileChanges", changesOf(100));
		await until(() => calls.length === MAX_READS_IN_FLIGHT + 1);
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

describe("what Settings, Phone allows (issue 1083)", () => {
	test("a request with a permission is refused while it is off, whatever else is on and whatever it carries, answered once it is on, and refused again once it is off (issue 1083)", async () => {
		const { called, table } = recording();
		const started = start({ handlers: table });
		const client = await connect(started.socketUrl, scan(started));
		const allowed = async () => ((await client.ask("readPermissions")) as { result: unknown }).result;
		for (const permission of PHONE_PERMISSIONS) {
			const guarded = (Object.keys(PHONE_SAMPLES) as SampledMethod[]).filter(method => (PHONE_METHODS[method] as { permission?: string }).permission === permission);
			const refusedAll = async () => {
				for (const method of guarded) {
					expect({ method, answer: await client.ask(method, PHONE_SAMPLES[method]) }).toMatchObject({ method, answer: { error: PERMISSION_REFUSED[permission] } });
					// Asked before what the request carries: a malformed one is told only that it is off.
					expect(PHONE_METHODS[method].params(null).ok).toBe(false);
					expect({ method, answer: await client.ask(method, null) }).toMatchObject({ method, answer: { error: PERMISSION_REFUSED[permission] } });
				}
			};
			expect({ permission, guarded: guarded.length > 0 }).toEqual({ permission, guarded: true });
			for (const other of PHONE_PERMISSIONS) started.pairing.setPermission(other, other !== permission);
			expect(await allowed()).toEqual(Object.fromEntries(PHONE_PERMISSIONS.map(each => [each, each !== permission])));
			await refusedAll();
			expect(called).toEqual([]);

			started.pairing.setPermission(permission, true);
			expect(await allowed()).toMatchObject({ [permission]: true });
			for (const method of guarded) {
				// A save call and a queue of removals are the bridge's own: this bridge has neither, so once allowed it says that instead.
				const unavailable = method === "startRemovals" ? "Clean up merged is not available on this desktop." : "Saving files is not available on this desktop.";
				const answer = PHONE_METHODS[method].kind === "engine" ? { result: null } : { error: unavailable };
				expect({ method, answer: await client.ask(method, PHONE_SAMPLES[method]) }).toMatchObject({ method, answer });
			}
			expect(called.map(([method]) => method)).toEqual(guarded.filter(method => PHONE_METHODS[method].kind === "engine"));
			called.length = 0;

			started.pairing.setPermission(permission, false);
			expect(await allowed()).toMatchObject({ [permission]: false });
			await refusedAll();
			expect(called).toEqual([]);
		}
	});
});

describe("removing a phone", () => {
	const NOT_CONNECTED_AGAIN = "This phone is not connected. Connect again.";

	test("every engine request of a connected phone reaches its handler as read, and none of a phone removed behind the bridge's back, which is told it is not connected (issue 1083)", async () => {
		const { called, table } = recording();
		const started = start({ handlers: table });
		for (const permission of PHONE_PERMISSIONS) started.pairing.setPermission(permission, true);
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		// One at a time, so no two equal reads are in flight to share one call.
		for (const method of ENGINE_METHODS) {
			expect({ method, answer: await client.ask(method, PHONE_SAMPLES[method]) }).toMatchObject({ method, answer: { result: null } });
			expect(called.at(-1)).toEqual([method, readSample(method)]);
		}
		expect(called.map(([method]) => method)).toEqual(ENGINE_METHODS);
		called.length = 0;
		// Removed behind the bridge's back, as a request queued behind a removal is.
		started.pairing.revoke(held.deviceId);
		for (const method of ENGINE_METHODS) expect({ method, answer: await client.ask(method, PHONE_SAMPLES[method]) }).toMatchObject({ method, answer: { error: NOT_CONNECTED_AGAIN } });
		expect(called).toEqual([]);
	});

	test("a phone the bridge removed is told so and let go, hears nothing more, and is refused a new connection, so no engine request of it reaches a handler (issue 1083)", async () => {
		const { called, table } = recording();
		const started = start({ handlers: table });
		for (const permission of PHONE_PERMISSIONS) started.pairing.setPermission(permission, true);
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		expect(started.bridge.revoke(held.deviceId)).toBe(true);
		// Sent after the removal, as by a phone that has not heard of it yet.
		for (const [at, method] of ENGINE_METHODS.entries()) client.socket.send(client.channel!.seal({ id: 1000 + at, method, params: PHONE_SAMPLES[method] }));
		expect((await client.ended).code).toBe(PHONE_CLOSE.revoked);
		const told: unknown[] = [];
		for (let message = await client.read(); message !== null; message = await client.read()) told.push(message);
		expect(told).toEqual([{ t: "revoked" }]);
		expect((await connect(started.socketUrl, held)).welcome).toEqual({ t: "refused", revoked: true });
		expect(called).toEqual([]);
	});

	/** A table whose terminal handlers count their calls, for a phone that was removed (issue 813). */
	function counting() {
		const called: string[] = [];
		const table: PhoneHandlers = {
			...handlers,
			openTerminal: async () => (called.push("openTerminal"), { outcome: "not-listed", message: "none" }),
			closeTerminal: async id => void called.push(`closeTerminal ${id}`),
			renameTerminal: async ({ id, name }) => (called.push(`renameTerminal ${id} ${name}`), null),
		};
		return { called, table };
	}
	const startAgent = { repository: "/work/sample", worktree: "/work/sample-worktrees/a", cols: 80, rows: 24, agent: "Claude" };

	test("openTerminal refuses a typed command of more than one line, or beside an agent, before any handler runs (issue 950)", async () => {
		const { called, table } = counting();
		const started = start({ handlers: table });
		const client = await connect(started.socketUrl, scan(started));
		const { agent: _agent, ...shell } = startAgent;
		for (const bad of [{ ...shell, command: "ls\nrm -rf x" }, { ...shell, command: "" }, { ...startAgent, command: "ls" }, { ...shell, multiplexer: "tmux", command: "ls" }]) {
			expect(await client.ask("openTerminal", bad)).toMatchObject({ error: expect.any(String) });
		}
		expect(called).toEqual([]);
		expect(await client.ask("openTerminal", { ...shell, command: "npm run dev" })).toMatchObject({ result: { outcome: "not-listed" } });
		expect(called).toEqual(["openTerminal"]);
	});

	test("a folder list of a path with .. is refused before its handler, once Settings, Phone allows the folder list (issue 914)", async () => {
		const called: unknown[] = [];
		const started = start({ handlers: { ...handlers, listHostFolders: async request => (called.push(request), { outcome: "missing", message: "none" }) } });
		started.pairing.setPermission("repositories", true);
		const client = await connect(started.socketUrl, scan(started));
		expect(await client.ask("listHostFolders", { path: "/home/../x" })).toMatchObject({ error: expect.stringContaining('without ".."') });
		expect(called).toEqual([]);
	});

	test("an add and a remove that wait learn that their phone was removed or the bridge stopped, and no other write is given that question (issue 914)", async () => {
		for (const [method, request] of [["addRepositoryFolder", { folder: "/home/a/b" }], ["removeRepository", "/home/a/b"]] as const) {
			for (const end of ["removed", "stopped"] as const) {
				const asked = Promise.withResolvers<() => string | null>();
				const others: number[] = [];
				const waits = async (_: unknown, whyGone: () => string | null) => {
					asked.resolve(whyGone);
					return { outcome: "failed" as const, message: "none" };
				};
				const started = start({ handlers: { ...handlers, addRepositoryFolder: waits, removeRepository: waits, closeTerminal: async (...given: unknown[]) => void others.push(given.length) } });
				started.pairing.setPermission("repositories", true);
				const held = scan(started);
				const client = await connect(started.socketUrl, held);
				await client.ask("closeTerminal", "s1");
				expect(others).toEqual([1]);
				await client.ask(method, request);
				const whyGone = await asked.promise;
				expect(whyGone()).toBeNull();
				if (end === "removed") started.bridge.revoke(held.deviceId);
				else started.bridge.stop();
				expect([method, end, whyGone()]).toEqual([method, end, "This phone is not connected. Connect again."]);
			}
		}
	});

	test("a Dispatch that waits learns that its phone was removed or the bridge stopped, and goes on when the phone only disconnected (issue 1094)", async () => {
		for (const end of ["removed", "stopped", "disconnected"] as const) {
			const asked = Promise.withResolvers<() => string | null>();
			const started = start({ handlers: { ...handlers, dispatchIssues: async (_, whyGone) => {
				asked.resolve(whyGone);
				return { outcome: "started" as const };
			} } });
			const held = scan(started);
			const client = await connect(started.socketUrl, held);
			await client.ask("dispatchIssues", PHONE_SAMPLES.dispatchIssues);
			const whyGone = await asked.promise;
			expect(whyGone()).toBeNull();
			if (end === "removed") started.bridge.revoke(held.deviceId);
			else if (end === "stopped") started.bridge.stop();
			else {
				// A second connection takes the first one's place, so the first is known to be gone.
				await connect(started.socketUrl, held);
				await client.ended;
			}
			expect([end, whyGone()]).toEqual([end, end === "disconnected" ? null : "This phone is not connected. Connect again."]);
		}
	});

	test("a Keep that waits learns that its phone was removed or the bridge stopped, and no other write is given that question (issue 920)", async () => {
		for (const end of ["removed", "stopped"] as const) {
			const asked = Promise.withResolvers<() => string | null>();
			const others: number[] = [];
			const started = start({ handlers: {
				...handlers,
				pickArena: async (_, whyGone) => {
					asked.resolve(whyGone);
					return { outcome: "failed", ran: false, pick: null, failure: { command: null, diagnostic: "none", output: null } };
				},
				closeTerminal: async (...given: unknown[]) => void others.push(given.length),
			} });
			const held = scan(started);
			const client = await connect(started.socketUrl, held);
			await client.ask("closeTerminal", "s1");
			expect(others).toEqual([1]);
			await client.ask("pickArena", { repository: "/r", arena: "demo", winner: "codex-1", takeName: true });
			const whyGone = await asked.promise;
			expect(whyGone()).toBeNull();
			if (end === "removed") started.bridge.revoke(held.deviceId);
			else started.bridge.stop();
			expect([end, whyGone()]).toEqual([end, "This phone is not connected. Connect again."]);
		}
	});

	test("a phone removed while its bot's list is read, or a bridge stopped then, turns no bot on (issue 917)", async () => {
		for (const end of ["removed", "stopped"] as const) {
			const listing = Promise.withResolvers<void>();
			const asked = Promise.withResolvers<void>();
			const done = Promise.withResolvers<unknown>();
			const saved: boolean[] = [];
			const listed = { name: "bug-fixer", approval: "approved", settings: {} } as unknown as ListedBot;
			const bot = createBotSwitch({
				includes: async () => true,
				listBots: async () => (asked.resolve(), await listing.promise, { state: "listed", slack: false, bots: [listed] }),
				setEnabled: async (_repository, _name, on, whyNot) => {
					const refused = whyNot?.() ?? null;
					if (refused === null) saved.push(on);
					return refused === null ? { ok: true } : { ok: false, message: refused };
				},
				dropSlack: () => {},
				tellWindow: () => {},
			});
			const started = start({ handlers: { ...handlers, setBotEnabled: async ({ repository, name, on }, whyGone) => {
				const result = await bot.byPhone(repository, name, on, whyGone);
				done.resolve(result);
				return result;
			} } });
			const held = scan(started);
			const client = await connect(started.socketUrl, held);
			void client.ask("setBotEnabled", { repository: "/r", name: "bug-fixer", on: true }).catch(() => undefined);
			await asked.promise;
			if (end === "removed") started.bridge.revoke(held.deviceId);
			else started.bridge.stop();
			listing.resolve();
			expect([end, await done.promise]).toEqual([end, { ok: false, message: "This phone is not connected. Connect again." }]);
			expect(saved).toEqual([]);
		}
	});

	test("closeTerminal takes only a session's id, and answers null for one", async () => {
		const { called, table } = counting();
		const started = start({ handlers: table });
		const client = await connect(started.socketUrl, scan(started));
		for (const bad of [undefined, null, "", 3, {}, ["s1"]]) expect(await client.ask("closeTerminal", bad)).toMatchObject({ error: expect.any(String) });
		expect(called).toEqual([]);
		expect(await client.ask("closeTerminal", "s1")).toMatchObject({ result: null });
		expect(called).toEqual(["closeTerminal s1"]);
	});

	test("renameTerminal takes only a session's id and a name that is not empty (issue 1493)", async () => {
		const { called, table } = counting();
		const started = start({ handlers: table });
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		for (const bad of [undefined, null, "s1", ["s1", "Name"], { id: "s1" }, { name: "Name" }, { id: "s1", name: "  " }, { id: "s1", name: "\u200b" }, { id: "s1", name: 3 }, { id: "s1", name: "Name", extra: 1 }]) {
			expect([bad, await client.ask("renameTerminal", bad)]).toMatchObject([bad, { error: expect.any(String) }]);
		}
		expect(called).toEqual([]);
		expect(await client.ask("renameTerminal", { id: "s1", name: "Name" })).toMatchObject({ result: null });
		expect(called).toEqual(["renameTerminal s1 Name"]);
		// A phone that was removed renames nothing, also before it has heard of its removal.
		expect(started.bridge.revoke(held.deviceId)).toBe(true);
		client.socket.send(client.channel!.seal({ id: 900, method: "renameTerminal", params: { id: "s1", name: "Again" } }));
		expect((await client.ended).code).toBe(PHONE_CLOSE.revoked);
		expect(called).toEqual(["renameTerminal s1 Name"]);
	});

	test("a text search reaches the handler with the request as checked, and an empty one is refused", async () => {
		const searched: unknown[] = [];
		const started = start({ handlers: { ...handlers, searchWorktreeText: async request => (searched.push(request), { outcome: "found", matches: [], cut: null }) } });
		const client = await connect(started.socketUrl, scan(started));
		const place = { repository: "/r", worktree: "/w" };
		expect(await client.ask("searchWorktreeText", { ...place, query: "needle", extra: 1 })).toMatchObject({ result: { outcome: "found" } });
		expect(await client.ask("searchWorktreeText", { ...place, query: "" })).toMatchObject({ error: expect.stringContaining("Type some text") });
		expect(searched).toEqual([{ ...place, query: "needle" }]);
	});

	/** The three calls of issue 458, each with the request the page sends, and a table whose handlers count their calls. */
	const removals: [string, unknown][] = [
		["previewDone", { repository: "/work/sample", path: "/work/sample-worktrees/a", options: { ...doneOptionsOf({ keepBranch: false, keepIgnored: false, deleteReview: false }) } }],
		["applyDone", { repository: "/work/sample", path: "/work/sample-worktrees/a", preview: "p1" }],
		["discardFiles", { repository: "/work/sample", worktree: "/work/sample-worktrees/a", files: [{ area: "unstaged", path: "a.txt", previousPath: null }], shown: ["restore", "--", "a.txt"] }],
	];
	function countingRemovals() {
		const called: string[] = [];
		const table: PhoneHandlers = {
			...handlers,
			previewDone: async () => (called.push("previewDone"), { outcome: "failed", failure: { command: null, diagnostic: "none", output: null } }),
			applyDone: async () => (called.push("applyDone"), { outcome: "failed", ran: false, failure: { command: null, diagnostic: "none", output: null } }),
			discardFiles: async () => (called.push("discardFiles"), { outcome: "refused", message: "none" }),
		};
		return { called, table };
	}

	test("a Done of another base or review, or one that names no preview, is refused before its handler (issue 458)", async () => {
		const { called, table } = countingRemovals();
		const started = start({ handlers: table });
		started.pairing.setPermission("removal", true);
		const client = await connect(started.socketUrl, scan(started));
		const [, preview] = removals[0]!;
		// Another base, another end for the review, or no preview named: refused by the reader.
		for (const options of [{ base: "main", review: "keep" }, { base: null, review: "delete" }]) {
			expect(await client.ask("previewDone", { ...preview as object, options: { keepBranch: false, keepIgnored: false, ...options } })).toMatchObject({ error: expect.stringContaining("does not choose") });
		}
		expect(await client.ask("applyDone", { repository: "/work/sample", path: "/p" })).toMatchObject({ error: expect.any(String) });
		expect(called).toEqual([]);
	});

	test("a Done and a Discard that wait learn that their phone was removed, and a preview is given no such question (issue 458)", async () => {
		for (const method of ["applyDone", "discardFiles"] as const) {
			const asked = Promise.withResolvers<() => string | null>();
			const answered = Promise.withResolvers<void>();
			const previews: number[] = [];
			const waits = async (_: unknown, whyGone: () => string | null) => {
				asked.resolve(whyGone);
				await answered.promise;
				return { outcome: "refused" as const, message: "none" };
			};
			const table = { ...handlers, applyDone: waits, discardFiles: waits, previewDone: async (...given: unknown[]) => (previews.push(given.length), { outcome: "failed", failure: { command: null, diagnostic: "none", output: null } }) } as unknown as PhoneHandlers;
			const started = start({ handlers: table });
			started.pairing.setPermission("removal", true);
			const held = scan(started);
			const client = await connect(started.socketUrl, held);
			await client.ask(...removals[0]!);
			expect(previews).toEqual([1]);
			void client.ask(method, removals.find(([name]) => name === method)![1]).catch(() => undefined);
			const whyGone = await asked.promise;
			expect(whyGone()).toBeNull();
			started.bridge.revoke(held.deviceId);
			expect(whyGone()).toBe("This phone is not connected. Connect again.");
			answered.resolve();
		}
	});

	test("repositories permission turned off between admission and write refuses the waiting write (issue 1077)", async () => {
		for (const [method, request] of [["addRepositoryFolder", { folder: "/home/a/b" }], ["removeRepository", "/home/a/b"]] as const) {
			const entered = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const wrote: string[] = [];
			let before: string | null = "not run";
			const waits = async (_: unknown, whyGone: () => string | null) => {
				before = whyGone();
				entered.resolve();
				await release.promise;
				const refused = whyGone();
				if (refused !== null) return { outcome: "failed" as const, message: refused };
				wrote.push(method);
				return { outcome: "failed" as const, message: "unexpected write" };
			};
			const started = start({ handlers: { ...handlers, addRepositoryFolder: waits, removeRepository: waits } });
			started.pairing.setPermission("repositories", true);
			const client = await connect(started.socketUrl, scan(started));
			const asking = client.ask(method, request);
			await entered.promise;
			expect(before).toBeNull();
			started.pairing.setPermission("repositories", false);
			release.resolve();
			expect([method, await asking]).toEqual([method, expect.objectContaining({ result: { outcome: "failed", message: PERMISSION_REFUSED.repositories } })]);
			expect(wrote).toEqual([]);
		}
	});

	test("removal permission turned off between admission and write refuses the waiting write (issue 1077)", async () => {
		for (const method of ["applyDone", "discardFiles"] as const) {
			const entered = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const wrote: string[] = [];
			let before: string | null = "not run";
			const waits = async (_: unknown, whyGone: () => string | null) => {
				before = whyGone();
				entered.resolve();
				await release.promise;
				const refused = whyGone();
				if (refused !== null) return { outcome: "refused" as const, message: refused };
				wrote.push(method);
				return { outcome: "written" as const };
			};
			const table = { ...handlers, applyDone: waits, discardFiles: waits } as unknown as PhoneHandlers;
			const started = start({ handlers: table });
			started.pairing.setPermission("removal", true);
			const client = await connect(started.socketUrl, scan(started));
			const asking = client.ask(method, removals.find(([name]) => name === method)![1]);
			await entered.promise;
			expect(before).toBeNull();
			started.pairing.setPermission("removal", false);
			release.resolve();
			expect([method, await asking]).toEqual([method, expect.objectContaining({ result: { outcome: "refused", message: PERMISSION_REFUSED.removal } })]);
			expect(wrote).toEqual([]);
		}
	});

	test("a phone that disconnects while waiting is told it is not connected, before any permission reason (issue 1077)", async () => {
		const cases = [
			["addRepositoryFolder", { folder: "/home/a/b" }, "repositories"],
			["removeRepository", "/home/a/b", "repositories"],
			["applyDone", removals.find(([name]) => name === "applyDone")![1], "removal"],
			["discardFiles", removals.find(([name]) => name === "discardFiles")![1], "removal"],
		] as const;
		for (const [method, request, permission] of cases) {
			const entered = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const observed = Promise.withResolvers<string | null>();
			const wrote: string[] = [];
			const waits = async (_: unknown, whyGone: () => string | null) => {
				entered.resolve();
				await release.promise;
				const refused = whyGone();
				observed.resolve(refused);
				if (refused === null) wrote.push(method);
				return { outcome: "failed" as const, message: refused ?? "ok" };
			};
			const table = { ...handlers, addRepositoryFolder: waits, removeRepository: waits, applyDone: waits, discardFiles: waits } as unknown as PhoneHandlers;
			const started = start({ handlers: table });
			started.pairing.setPermission(permission, true);
			const held = scan(started);
			const client = await connect(started.socketUrl, held);
			void client.ask(method, request).catch(() => undefined);
			await entered.promise;
			client.socket.close();
			await client.ended;
			await until(() => started.bridge.connectedIds().size === 0);
			started.pairing.setPermission(permission, false);
			release.resolve();
			expect([method, await observed.promise]).toEqual([method, "This phone is not connected. Connect again."]);
			expect(started.pairing.device(held.deviceId)).not.toBeNull();
			expect(wrote).toEqual([]);
		}
	});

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

	test("a comment and an assignment need the issues permission, a move needs none, and one that waits learns that it was turned off (issue 1166)", async () => {
		const update = (change: object, attempt?: string) => ({ repository: "/r", key: "ENG-1", update: { tracker: "jira", ...change }, ...attempt === undefined ? {} : { attempt } });
		const comment = update({ comment: "Hi" }, "attempt-0123456789");
		const assign = update({ assignee: "me" });
		const move = update({ status: "Done", anyDirection: true });
		const reached: unknown[] = [];
		const gone: (() => string | null)[] = [];
		const started = start({ handlers: { ...handlers, updateIssue: async (params, whyGone) => {
			reached.push(params);
			gone.push(whyGone);
			return { outcome: "failed", reason: "failed", message: "none", detail: null };
		} } });
		started.pairing.setPermission("issues", false);
		const client = await connect(started.socketUrl, scan(started));
		for (const refused of [comment, assign]) expect(await client.ask("updateIssue", refused)).toMatchObject({ error: PERMISSION_REFUSED.issues });
		expect(reached).toEqual([]);
		expect(await client.ask("updateIssue", move)).toMatchObject({ result: { message: "none" } });
		started.pairing.setPermission("issues", true);
		for (const allowed of [comment, assign]) expect(await client.ask("updateIssue", allowed)).toMatchObject({ result: { message: "none" } });
		expect(reached).toEqual([move, comment, assign]);
		expect(gone.map(ask => ask())).toEqual([null, null, null]);
		started.pairing.setPermission("issues", false);
		expect(gone.map(ask => ask())).toEqual([null, PERMISSION_REFUSED.issues, PERMISSION_REFUSED.issues]);
	});

	test("listing and waking sleeping sessions need no permission, only a phone that is still paired, which a wake that waits learns (issues 1164 and 1221)", async () => {
		const place = { repository: "/work/sample", worktree: "/work/sample-worktrees/a" };
		const wake = { ...place, index: 0, key: "0".repeat(64) };
		const reached: string[] = [];
		const gone: (() => string | null)[] = [];
		const started = start({ handlers: {
			...handlers,
			listSleepingSessions: async () => (reached.push("list"), []),
			wakeSession: async (_params, whyGone) => (reached.push("wake"), gone.push(whyGone), { outcome: "failed", message: "none" }),
		} });
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		expect(await client.ask("listSleepingSessions", place)).toMatchObject({ result: [] });
		expect(await client.ask("wakeSession", wake)).toMatchObject({ result: { message: "none" } });
		expect(await client.ask("wakeSession", { ...wake, command: "rm" })).toMatchObject({ error: expect.any(String) });
		expect(await client.ask("openTerminal", { ...place, cols: 80, rows: 24, restore: { worktree: "w", index: 0 } })).toMatchObject({ error: expect.any(String) });
		expect([reached, gone.map(ask => ask())]).toEqual([["list", "wake"], [null]]);
		started.pairing.revoke(held.deviceId);
		expect(gone[0]!()).toBe("This phone is not connected. Connect again.");
		for (const [method, params] of [["listSleepingSessions", place], ["wakeSession", wake]] as const) expect(await client.ask(method, params)).toMatchObject({ error: "This phone is not connected. Connect again." });
		expect(reached).toEqual(["list", "wake"]);
	});

	test("a send of a review's decisions learns that its phone was removed while it waited (issue 1521)", async () => {
		const gone: (() => string | null)[] = [];
		const parts = fakeEngineParts({});
		const table = phoneHandlers(phoneCore({} as never, parts, { send: async (_request, whyGone) => (gone.push(whyGone!), { outcome: "refused", message: "none" }) }));
		const started = start({ handlers: { ...handlers, sendReviewDecisions: table.sendReviewDecisions } });
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		const request = { repository: "/work/sample", worktree: "/work/sample-worktrees/a", session: null, digest: "0".repeat(16) };
		expect(await client.ask("sendReviewDecisions", request)).toMatchObject({ result: { message: "none" } });
		expect(gone.map(ask => ask())).toEqual([null]);
		started.pairing.revoke(held.deviceId);
		expect(gone[0]!()).toBe("This phone is not connected. Connect again.");
	});

	test("how an attempt went is read from the attempts, unknown without them, and never told to a phone that was removed (issue 1166)", async () => {
		const attempts = createPhoneAttempts();
		await attempts.run("attempt-0123456789", async () => ({ outcome: "unsupported" }));
		const started = start({ attempts });
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		expect(await client.ask("readIssueAttempt", "attempt-0123456789")).toMatchObject({ result: { state: "ended", result: { outcome: "unsupported" } } });
		expect(await client.ask("readIssueAttempt", "attempt-9876543210")).toMatchObject({ result: { state: "unknown" } });
		expect(await client.ask("readIssueAttempt", "short")).toMatchObject({ error: expect.stringContaining("attempt") });
		started.pairing.revoke(held.deviceId);
		expect(await client.ask("readIssueAttempt", "attempt-0123456789")).toMatchObject({ error: "This phone is not connected. Connect again." });
		const without = start();
		expect(await (await connect(without.socketUrl, scan(without))).ask("readIssueAttempt", "attempt-0123456789")).toMatchObject({ result: { state: "unknown" } });
	});

	test("an issue call of another shape never reaches a handler (issue 919)", async () => {
		const reached: string[] = [];
		const reach = (name: string) => async (): Promise<never> => {
			reached.push(name);
			throw new Error("reached");
		};
		const started = start({ handlers: { ...handlers, readMoveSupport: reach("support"), readIssueStatuses: reach("statuses"), updateIssue: reach("update") } });
		const client = await connect(started.socketUrl, scan(started));
		for (const method of ["readMoveSupport", "readIssueStatuses", "updateIssue"]) expect(await client.ask(method, { repository: "/r" })).toMatchObject({ error: expect.any(String) });
		expect(reached).toEqual([]);
	});

	test("a move of another shape is refused, and nothing is moved (issue 913)", async () => {
		const moved: string[] = [];
		const move = (name: string) => async () => (moved.push(name), { outcome: "saved" }) as never;
		const started = start({ handlers: { ...handlers, reorderRepositories: move("repositories"), reorderWorktrees: move("worktrees"), placeRepository: move("place"), moveRepositoryGroup: move("group") } });
		const client = await connect(started.socketUrl, scan(started));
		for (const method of ["reorderRepositories", "reorderWorktrees", "placeRepository", "moveRepositoryGroup"]) expect(await client.ask(method, { order: [] })).toMatchObject({ error: expect.any(String) });
		expect(moved).toEqual([]);
	});

	test("a bot's switch of another shape reaches no handler (issue 917)", async () => {
		const asked: string[] = [];
		const started = start({ handlers: { ...handlers, setBotEnabled: async () => (asked.push("switch"), { ok: true }) } });
		const client = await connect(started.socketUrl, scan(started));
		expect(await client.ask("setBotEnabled", { repository: "/work/sample", name: "bug-fixer", on: "yes" })).toMatchObject({ error: expect.any(String) });
		expect(asked).toEqual([]);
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
	const store = (problem: string | null) => ({ enabled: () => true, problem: () => problem, fingerprint: () => "AAAA", notify: () => false, notifyDone: () => false, notifyBell: () => false, permissions: () => ({ conflicts: false, edit: false, repositories: false, issues: false, removal: false }) });

	test("a running bridge says where it listens and its key", () => {
		expect(bridgeStatus(store(null), { host: "10.0.0.2", port: 7420, secureAddress: null }, "old")).toEqual({
			enabled: true, running: true, address: "10.0.0.2:7420", problem: null, fingerprint: "AAAA", secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, removal: false },
		});
	});

	test("a bridge with an https address says it, and a note about Tailscale", () => {
		const status = bridgeStatus(store(null), { host: "10.0.0.2", port: 7420, secureAddress: "desk.ts.net:7420" }, null, "note");
		expect(status).toMatchObject({ running: true, address: "10.0.0.2:7420", secureAddress: "desk.ts.net:7420", secureProblem: "note" });
	});

	test("a bridge with only the https address runs with no Wi-Fi address, and with neither it is not running yet", () => {
		expect(bridgeStatus(store(null), { host: null, port: 7420, secureAddress: "desk.ts.net:7420" }, null)).toMatchObject({ running: true, address: null, secureAddress: "desk.ts.net:7420" });
		expect(bridgeStatus(store(null), { host: null, port: 7420, secureAddress: null }, null)).toMatchObject({ running: false, address: null, secureAddress: null });
	});

	test("an off bridge says why: the file's problem first, else the start's", () => {
		expect(bridgeStatus(store("file"), null, "start")).toEqual({ enabled: true, running: false, address: null, problem: "file", fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, removal: false } });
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
		await until(() => client.frames.length >= count);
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
		const fetch = { repository: "/work/sample", fetching: false, lastFetched: 5, failure: null };
		started.bridge.send("fetchChanged", fetch);
		const events = [{ event: "terminalChanged", data: change }, { event: "repositoryChanged", data: { path: "/work/sample" } }, { event: "fetchChanged", data: fetch }];
		expect(one.frames.join("")).not.toContain("/work/sample");
		expect(await heard(one, 3)).toEqual(events);
		expect(await heard(two, 3)).toEqual(events);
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
		await until(() => started.changes.length !== afterPairing);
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
		expect(await client.ask("listSidebarTags")).toEqual({ id: 1, result: { worktrees: {}, repositories: {}, groups: {}, arenas: {} } });
		expect(await client.ask("listTags")).toEqual({ id: 2, result: [{ id: "work", name: "Work", color: 1 }, { id: "review", name: "Review", color: 2 }] });
	});
});

describe("terminals on a phone (issue 450)", () => {
	/**
	 * Stand-in terminal sessions: a scrollback the test appends to, handed to the bridge's `output` as the sessions'
	 * tap does. A snapshot flushes first, as `TerminalSessions.read` does, so it may call `output` again from inside.
	 */
	function terminalSource(bridge: () => PhoneBridge) {
		const kept = new Map<string, { data: string; seq: number; pending: string; cols: number; rows: number }>();
		/** Every session asked to draw its whole screen again, in order. */
		const redraws: string[] = [];
		/** What a program prints as it is asked to, or null for none. */
		const program: { draws: string | null } = { draws: null };
		const append = (id: string, data: string) => {
			const session = kept.get(id)!;
			session.seq += 1;
			session.data += data;
			bridge().output({ id, seq: session.seq, data });
		};
		return {
			open(id: string, data = "", cols = 80, rows = 24) {
				kept.set(id, { data: "", seq: 0, pending: "", cols, rows });
				if (data !== "") append(id, data);
			},
			append,
			redraws,
			program,
			/** Text gathered and not yet flushed: the next snapshot flushes it, as `read` does. */
			gather(id: string, data: string) {
				kept.get(id)!.pending += data;
			},
			setSize(id: string, cols: number, rows: number) {
				Object.assign(kept.get(id)!, { cols, rows });
			},
			close(id: string) {
				kept.delete(id);
			},
			whole: (id: string) => kept.get(id)?.data ?? null,
			source: {
				snapshot(id: string) {
					const session = kept.get(id);
					if (!session) return null;
					if (session.pending !== "") {
						const data = session.pending;
						session.pending = "";
						append(id, data);
					}
					return { data: session.data, seq: session.seq };
				},
				size(id: string) {
					const session = kept.get(id);
					return session ? { cols: session.cols, rows: session.rows } : null;
				},
				redraw(id: string) {
					redraws.push(id);
					if (program.draws !== null) append(id, program.draws);
				},
				unsupported: null,
			},
		};
	}

	function withTerminals(options: Partial<Parameters<typeof startPhoneBridge>[0]> = {}) {
		let bridge: PhoneBridge | null = null;
		const terminals = terminalSource(() => bridge!);
		const started = start({ terminals: terminals.source, ...options });
		bridge = started.bridge;
		return { started, terminals };
	}

	/** The events a phone got, in order, read until `count` of them came or the socket closed. */
	async function events(client: Client, count: number): Promise<{ event: string; data: { id: string; seq?: number; data?: string; reset?: boolean; cols?: number; rows?: number } }[]> {
		const got: { event: string; data: never }[] = [];
		while (got.length < count) {
			const payload = await client.read() as { event?: string; data: never } | null;
			if (payload === null) break;
			if (typeof payload.event === "string") got.push(payload as { event: string; data: never });
		}
		return got;
	}

	test("a phone hears whether a session it follows hides what is typed, and only of that one, while it is paired (issue 1165)", async () => {
		const terminals = terminalSource(() => started.bridge);
		const asked: string[] = [];
		const slow = Promise.withResolvers<boolean>();
		const started = start({
			terminals: {
				...terminals.source,
				async hidesInput(id) {
					asked.push(id);
					return true;
				},
			},
		});
		terminals.open("s1", "Password: ");
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		expect(await client.ask("readHiddenInput", "s1")).toMatchObject({ error: "This phone is not following that terminal." });
		await client.ask("subscribeTerminal", "s1");
		for (const bad of ["", 7, null, { id: "s1" }]) expect(await client.ask("readHiddenInput", bad)).toMatchObject({ error: "readHiddenInput was asked with what it does not take." });
		expect(asked).toEqual([]);
		expect(await client.ask("readHiddenInput", "s1")).toMatchObject({ result: true });
		started.pairing.revoke(held.deviceId);
		expect(await client.ask("readHiddenInput", "s1")).toMatchObject({ error: "This phone is not connected. Connect again." });
		expect(asked).toEqual(["s1"]);
		// Each starts a process on the desktop, so only so many run at once.
		const manyTerminals = terminalSource(() => many.bridge);
		const many = start({ terminals: { ...manyTerminals.source, hidesInput: () => slow.promise } });
		manyTerminals.open("s1", "x");
		const busy = await connect(many.socketUrl, scan(many));
		await busy.ask("subscribeTerminal", "s1");
		const running = Array.from({ length: MAX_READS_IN_FLIGHT }, () => busy.ask("readHiddenInput", "s1"));
		expect(await busy.ask("readHiddenInput", "s1")).toMatchObject({ error: READS_BUSY });
		slow.resolve(true);
		for (const answer of await Promise.all(running)) expect(answer).toMatchObject({ result: true });
		expect(await busy.ask("readHiddenInput", "s1")).toMatchObject({ result: true });
		// A desktop that cannot tell says no.
		const plain = withTerminals();
		plain.terminals.open("s1", "x");
		const other = await connect(plain.started.socketUrl, scan(plain.started));
		await other.ask("subscribeTerminal", "s1");
		expect(await other.ask("readHiddenInput", "s1")).toMatchObject({ result: false });
	});

	test("subscribing says that emoji are counted as agents do, while the desktop's setting is on (issue 1124)", async () => {
		const terminals = terminalSource(() => started.bridge);
		let graphemes = false;
		const started = start({ terminals: { ...terminals.source, graphemes: () => graphemes } });
		terminals.open("s1", "hello");
		const client = await connect(started.socketUrl, scan(started));
		const answer = { outcome: "subscribed", data: "hello", seq: 1, cols: 80, rows: 24 };
		expect(await client.ask("subscribeTerminal", "s1")).toMatchObject({ result: answer });
		expect(await client.ask("subscribeTerminal", "s1")).not.toHaveProperty("result.graphemes");
		graphemes = true;
		expect(await client.ask("subscribeTerminal", "s1")).toMatchObject({ result: { ...answer, graphemes: true } });
	});

	test("subscribing answers the scrollback with its seq and the pseudo terminal's size, then every later part in order", async () => {
		const { started, terminals } = withTerminals();
		terminals.open("s1", "hello ", 120, 40);
		terminals.gather("s1", "gathered ");
		const client = await connect(started.socketUrl, scan(started));
		// The snapshot flushes what was gathered first, so it is in the answer and is not sent again as a part.
		expect(await client.ask("subscribeTerminal", "s1")).toEqual({ id: 1, result: { outcome: "subscribed", data: "hello gathered ", seq: 2, cols: 120, rows: 40 } });
		terminals.append("s1", "world");
		terminals.append("s1", "!");
		const got = await events(client, 2);
		expect(got).toEqual([
			{ event: "terminalOutput", data: { id: "s1", seq: 3, data: "world" } },
			{ event: "terminalOutput", data: { id: "s1", seq: 4, data: "!" } },
		]);
	});

	test("readPush answers the desktop's key, whether it notifies, and whether this phone is subscribed", async () => {
		const started = start();
		started.pairing.setEnabled(true);
		started.pairing.setNotify(false);
		started.pairing.setNotifyDone(false);
		const client = await connect(started.socketUrl, scan(started));
		const key = started.pairing.vapidKeys().publicKey;
		expect(await client.ask("readPush")).toEqual({ id: 1, result: { key, enabled: false, subscribed: false, held: null } });
		started.pairing.setNotify(true);
		expect(await client.ask("readPush")).toEqual({ id: 2, result: { key, enabled: true, subscribed: false, held: null } });
		started.pairing.setEnabled(false);
		expect(await client.ask("readPush")).toEqual({ id: 3, result: { key, enabled: false, subscribed: false, held: null } });
	});

	test("readPush says which sessions still need the person, from the desktop's own view (issue 827)", async () => {
		let held = ["s1", "s2"];
		const started = start({ held: () => held });
		const client = await connect(started.socketUrl, scan(started));
		expect(await client.ask("readPush")).toMatchObject({ result: { held: ["s1", "s2"] } });
		held = [];
		expect(await client.ask("readPush")).toMatchObject({ result: { held: [] } });
	});

	test("seeTerminal tells the desktop this phone shows the session, answers null, and takes only a session id (issue 827)", async () => {
		const seen: string[] = [];
		const started = start({ onSeen: session => seen.push(session) });
		const client = await connect(started.socketUrl, scan(started));
		expect(await client.ask("seeTerminal", "s1")).toEqual({ id: 1, result: null });
		expect(seen).toEqual(["s1"]);
		expect(await client.ask("seeTerminal", "")).toMatchObject({ error: "seeTerminal was asked with what it does not take." });
		expect(await client.ask("seeTerminal", 7)).toMatchObject({ error: "seeTerminal was asked with what it does not take." });
		expect(seen).toEqual(["s1"]);
		// With no listener, it still answers.
		const quiet = start();
		const other = await connect(quiet.socketUrl, scan(quiet));
		expect(await other.ask("seeTerminal", "s1")).toEqual({ id: 1, result: null });
	});

	test("a subscription that says its worker takes clears keeps it, and sending it again without is a change", async () => {
		const started = start();
		const client = await connect(started.socketUrl, scan(started));
		const pair = createECDH("prime256v1");
		pair.generateKeys();
		const subscription = { endpoint: "https://fcm.googleapis.com/abc", p256dh: b64url(new Uint8Array(pair.getPublicKey())), auth: b64url(new Uint8Array(16).fill(3)) };
		await client.ask("setPush", { ...subscription, clears: true });
		expect(started.pairing.pushTargets()[0]!.subscription.clears).toBe(true);
		const told = started.changes.length;
		await client.ask("setPush", { ...subscription, clears: true });
		expect(started.changes.length).toBe(told);
		await client.ask("setPush", subscription);
		expect(started.changes.length).toBeGreaterThan(told);
		expect("clears" in started.pairing.pushTargets()[0]!.subscription).toBe(false);
	});

	test("readPush says enabled for any one trigger alone, so a phone can subscribe, and never without Let phones connect (issue 825)", async () => {
		const started = start();
		started.pairing.setEnabled(true);
		started.pairing.setNotify(false);
		started.pairing.setNotifyDone(false);
		const client = await connect(started.socketUrl, scan(started));
		const enabled = async () => ((await client.ask("readPush")) as { result: { enabled: boolean } }).result.enabled;
		expect(await enabled()).toBe(false);
		started.pairing.setNotifyDone(true);
		expect(await enabled()).toBe(true);
		started.pairing.setNotifyDone(false);
		started.pairing.setNotifyBell(true);
		expect(await enabled()).toBe(true);
		started.pairing.setEnabled(false);
		expect(await enabled()).toBe(false);
	});

	test("the status carries each trigger's switch", () => {
		const status = (notify: boolean, notifyDone: boolean, notifyBell: boolean) => bridgeStatus({ enabled: () => true, problem: () => null, fingerprint: () => "A", notify: () => notify, notifyDone: () => notifyDone, notifyBell: () => notifyBell, permissions: () => ({ conflicts: false, edit: false, repositories: false, issues: false, removal: false }) }, null, null);
		expect(status(true, false, true)).toMatchObject({ notify: true, notifyDone: false, notifyBell: true });
		expect(status(false, true, false)).toMatchObject({ notify: false, notifyDone: true, notifyBell: false });
	});

	test("setPush keeps this phone's subscription, tells the window, and null stops it", async () => {
		const started = start();
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		const pair = createECDH("prime256v1");
		pair.generateKeys();
		const subscription = { endpoint: "https://push.example/abc", p256dh: b64url(new Uint8Array(pair.getPublicKey())), auth: b64url(new Uint8Array(16).fill(3)) };
		const before = started.changes.length;
		expect(await client.ask("setPush", subscription)).toEqual({ id: 1, result: null });
		expect(started.changes.length).toBeGreaterThan(before);
		expect(started.pairing.pushTargets()).toEqual([{ id: held.deviceId, subscription }]);
		expect(await client.ask("readPush")).toMatchObject({ result: { subscribed: true } });
		expect(await client.ask("setPush", null)).toEqual({ id: 3, result: null });
		expect(started.pairing.pushTargets()).toEqual([]);
	});

	test("the same subscription again saves nothing and does not tell the window", async () => {
		const started = start();
		const client = await connect(started.socketUrl, scan(started));
		const pair = createECDH("prime256v1");
		pair.generateKeys();
		const subscription = { endpoint: "https://push.example/abc", p256dh: b64url(new Uint8Array(pair.getPublicKey())), auth: b64url(new Uint8Array(16).fill(3)) };
		expect(await client.ask("setPush", subscription)).toMatchObject({ result: null });
		const told = started.changes.length;
		expect(await client.ask("setPush", { ...subscription })).toMatchObject({ result: null });
		expect(started.changes.length).toBe(told);
		expect(await client.ask("setPush", { ...subscription, endpoint: "https://push.example/rotated" })).toMatchObject({ result: null });
		expect(started.changes.length).toBeGreaterThan(told);
		expect(started.pairing.pushTargets()[0]!.subscription.endpoint).toBe("https://push.example/rotated");
	});

	test("a bad subscription is answered with the reason and keeps nothing", async () => {
		const started = start();
		const client = await connect(started.socketUrl, scan(started));
		expect(await client.ask("setPush", { endpoint: "http://push.example/abc", p256dh: "x", auth: "y" })).toMatchObject({ error: expect.stringContaining("https") });
		expect(await client.ask("setPush", { endpoint: "https://push.example/abc", p256dh: "x", auth: "y" })).toMatchObject({ error: expect.stringContaining("p256dh") });
		expect(started.pairing.pushTargets()).toEqual([]);
	});

	test("the service worker is never cached", async () => {
		const started = start();
		const answer = await fetch(`${started.origin}/sw.js`);
		expect(answer.status).toBe(200);
		expect(answer.headers.get("cache-control")).toBe("no-store");
		expect(answer.headers.get("content-type")).toContain("text/javascript");
		expect((await fetch(`${started.origin}/assets/index.js`)).headers.get("cache-control")).toBeNull();
	});

	test("a session that is not there, or terminals that cannot run here, answer so", async () => {
		const { started } = withTerminals();
		const client = await connect(started.socketUrl, scan(started));
		expect(await client.ask("subscribeTerminal", "nope")).toEqual({ id: 1, result: { outcome: "gone" } });
		expect(await client.ask("subscribeTerminal", "")).toMatchObject({ error: "subscribeTerminal was asked with what it does not take." });
		const unsupported = start({ terminals: { snapshot: () => null, size: () => null, redraw: () => {}, unsupported: "No pseudo terminal here." } });
		const other = await connect(unsupported.socketUrl, scan(unsupported));
		expect(await other.ask("subscribeTerminal", "s1")).toEqual({ id: 1, result: { outcome: "unsupported", message: "No pseudo terminal here." } });
	});

	test("a phone that starts to follow has the program draw its whole screen again, which it gets after the kept text (issue 1123)", async () => {
		const { started, terminals } = withTerminals();
		terminals.open("s1", "12:00");
		// It draws at once here: a part printed before the phone counted as following would be lost.
		terminals.program.draws = "whole screen";
		const client = await connect(started.socketUrl, scan(started));
		client.socket.send(client.channel!.seal({ id: 1, method: "subscribeTerminal", params: "s1" }));
		const got: unknown[] = [];
		while (got.length < 2) got.push(await client.read());
		expect(got).toContainEqual({ id: 1, result: { outcome: "subscribed", data: "12:00", seq: 1, cols: 80, rows: 24 } });
		expect(got).toContainEqual({ event: "terminalOutput", data: { id: "s1", seq: 2, data: "whole screen" } });
		expect(terminals.redraws).toEqual(["s1"]);
	});

	test("a session that is gone is not asked to draw again, and one a phone caught up with is, after its fresh snapshot (issue 1123)", async () => {
		let waiting = 0;
		const { started, terminals } = withTerminals({ outputLimit: 100, bufferedAmount: () => waiting });
		const client = await connect(started.socketUrl, scan(started));
		await client.ask("subscribeTerminal", "nope");
		expect(terminals.redraws).toEqual([]);
		terminals.open("s1", "start ");
		await client.ask("subscribeTerminal", "s1");
		terminals.program.draws = "whole screen";
		waiting = 1000;
		terminals.append("s1", "dropped");
		expect(terminals.redraws).toEqual(["s1"]);
		waiting = 0;
		expect(await events(client, 2)).toEqual([
			{ event: "terminalOutput", data: { id: "s1", seq: 2, data: "start dropped", reset: true } },
			{ event: "terminalOutput", data: { id: "s1", seq: 3, data: "whole screen" } },
		]);
		expect(terminals.redraws).toEqual(["s1", "s1"]);
	});

	test("only a phone that follows a terminal gets its output, and a phone follows at most four", async () => {
		const { started, terminals } = withTerminals();
		for (const id of ["a", "b", "c", "d", "e"]) terminals.open(id, `${id}0`);
		const client = await connect(started.socketUrl, scan(started));
		for (const id of ["a", "b", "c", "d"]) expect(await client.ask("subscribeTerminal", id)).toMatchObject({ result: { outcome: "subscribed" } });
		expect(await client.ask("subscribeTerminal", "e")).toMatchObject({ error: "A phone follows at most 4 terminals at once." });
		// Following one again replaces it and does not count twice.
		expect(await client.ask("subscribeTerminal", "a")).toMatchObject({ result: { outcome: "subscribed", seq: 1 } });
		expect(await client.ask("unsubscribeTerminal", "b")).toMatchObject({ result: null });
		terminals.append("b", "not followed");
		terminals.append("e", "never followed");
		terminals.append("a", "followed");
		expect(await events(client, 1)).toEqual([{ event: "terminalOutput", data: { id: "a", seq: 2, data: "followed" } }]);
	});

	test("with the window never acknowledging, the phone still gets every part past 1 MiB", async () => {
		const { started, terminals } = withTerminals();
		terminals.open("s1");
		const client = await connect(started.socketUrl, scan(started));
		await client.ask("subscribeTerminal", "s1");
		const part = "x".repeat(60 * 1024);
		for (let index = 0; index < 20; index += 1) terminals.append("s1", part);
		const got = await events(client, 20);
		expect(got.map(each => each.data.seq)).toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
		expect(got.reduce((total, each) => total + (each.data.data?.length ?? 0), 0)).toBeGreaterThan(1024 * 1024);
		expect(got.some(each => each.data.reset)).toBe(false);
	});

	test("a phone that falls too far behind gets no parts, then one clean snapshot once its socket is empty again", async () => {
		let waiting = 0;
		const { started, terminals } = withTerminals({ outputLimit: 100, bufferedAmount: () => waiting });
		terminals.open("s1", "start ");
		const client = await connect(started.socketUrl, scan(started));
		await client.ask("subscribeTerminal", "s1");
		waiting = 1000;
		terminals.append("s1", "dropped ");
		// Below the limit again, but not empty: still behind, and never a plain part, so the snapshot later holds it all.
		waiting = 50;
		terminals.append("s1", "still dropped ");
		waiting = 0;
		// The next part finds the socket empty: the phone gets the fresh snapshot, which holds this part and flushes what
		// was gathered meanwhile, without sending either again.
		terminals.gather("s1", "gathered");
		terminals.append("s1", "caught up ");
		terminals.append("s1", " and on");
		const got = await events(client, 2);
		expect(got).toEqual([
			{ event: "terminalOutput", data: { id: "s1", seq: 5, data: "start dropped still dropped caught up gathered", reset: true } },
			{ event: "terminalOutput", data: { id: "s1", seq: 6, data: " and on" } },
		]);
		expect(terminals.whole("s1")).toBe("start dropped still dropped caught up gathered and on");
	});

	test("a size change goes to the phones that follow the terminal, once per change, and a phone never sets the size", async () => {
		const { started, terminals } = withTerminals();
		terminals.open("s1", "x", 80, 24);
		const client = await connect(started.socketUrl, scan(started));
		await client.ask("subscribeTerminal", "s1");
		started.bridge.resized("s1");
		terminals.setSize("s1", 100, 30);
		started.bridge.resized("s1");
		started.bridge.resized("s1");
		terminals.append("s1", "after");
		expect(await events(client, 2)).toEqual([
			{ event: "terminalSize", data: { id: "s1", cols: 100, rows: 30 } },
			{ event: "terminalOutput", data: { id: "s1", seq: 2, data: "after" } },
		]);
		expect(await client.ask("resizeTerminal", { id: "s1", cols: 10, rows: 5 })).toMatchObject({ error: "resizeTerminal is not allowed from a paired device." });
		expect(terminals.source.size("s1")).toEqual({ cols: 100, rows: 30 });
	});

	test("a session closed on the desktop is no longer followed", async () => {
		const { started, terminals } = withTerminals();
		terminals.open("s1", "x");
		const client = await connect(started.socketUrl, scan(started));
		await client.ask("subscribeTerminal", "s1");
		started.bridge.send("terminalChanged", { id: "s1", session: null });
		terminals.append("s1", "late");
		expect(await events(client, 1)).toEqual([{ event: "terminalChanged", data: { id: "s1", session: null } as never }]);
		// The part that came after the close is not followed: nothing more was sent before the next answer.
		expect(await eventsSoFar(client)).toEqual([]);
	});

	test("a page from before cannot resize a terminal: what it asked for is refused, and it stays connected (issue 1220)", async () => {
		const { started, terminals } = withTerminals();
		terminals.open("s1", "x");
		const client = await connect(started.socketUrl, scan(started));
		await client.ask("subscribeTerminal", "s1");
		expect(await client.ask("widenTerminal", { id: "s1", cols: 40, fit: "take" })).toMatchObject({ error: expect.any(String) });
		expect(await client.ask("resizeTerminal", { id: "s1", cols: 40, rows: 24 })).toMatchObject({ error: expect.any(String) });
		expect(terminals.source.size("s1")).toEqual({ cols: 80, rows: 24 });
		expect(await client.ask("subscribeTerminal", "s1")).toMatchObject({ result: { cols: 80, rows: 24 } });
	});

	test("subscriptions are dropped when the socket closes: the phone connecting again follows nothing until it asks", async () => {
		const { started, terminals } = withTerminals();
		terminals.open("s1", "x");
		const held = scan(started);
		const first = await connect(started.socketUrl, held);
		await first.ask("subscribeTerminal", "s1");
		first.socket.close();
		await first.ended;
		expect(() => terminals.append("s1", "while away")).not.toThrow();
		const second = await connect(started.socketUrl, held);
		terminals.append("s1", "unasked");
		expect(await second.ask("subscribeTerminal", "s1")).toEqual({ id: 1, result: { outcome: "subscribed", data: "xwhile awayunasked", seq: 3, cols: 80, rows: 24 } });
		// Nothing was sent before the answer, and the part that came while it was away was not sent at all.
		expect(eventsIn(second)).toEqual([]);
	});

	test("a phone behind on a session gone quiet gets its snapshot once its socket empties, with no new part to look with", async () => {
		let waiting = 0;
		const { started, terminals } = withTerminals({ outputLimit: 100, bufferedAmount: () => waiting });
		terminals.open("s1", "start ");
		const client = await connect(started.socketUrl, scan(started));
		await client.ask("subscribeTerminal", "s1");
		waiting = 1000;
		terminals.append("s1", "last words");
		// The socket empties and the session prints nothing more.
		waiting = 0;
		expect(await events(client, 1)).toEqual([{ event: "terminalOutput", data: { id: "s1", seq: 2, data: "start last words", reset: true } }]);
	});

	test("two behind terminals of one phone each get one snapshot, though the first's flush hands the bridge a part", async () => {
		let waiting = 0;
		const { started, terminals } = withTerminals({ outputLimit: 100, bufferedAmount: () => waiting });
		terminals.open("a", "a0 ");
		terminals.open("b", "b0 ");
		const client = await connect(started.socketUrl, scan(started));
		await client.ask("subscribeTerminal", "a");
		await client.ask("subscribeTerminal", "b");
		waiting = 1000;
		terminals.append("a", "a1 ");
		terminals.append("b", "b1 ");
		terminals.gather("a", "a2");
		terminals.gather("b", "b2");
		waiting = 0;
		const got = await events(client, 2);
		expect(got.map(each => each.data).sort((one, two) => one.id.localeCompare(two.id))).toEqual([
			{ id: "a", seq: 3, data: "a0 a1 a2", reset: true },
			{ id: "b", seq: 3, data: "b0 b1 b2", reset: true },
		]);
		expect(await eventsSoFar(client)).toEqual([]);
	});

	test("a behind terminal whose session closes before the phone catches up is dropped, not sent", async () => {
		let waiting = 0;
		const { started, terminals } = withTerminals({ outputLimit: 100, bufferedAmount: () => waiting });
		terminals.open("s1", "x");
		terminals.open("s2", "y");
		const client = await connect(started.socketUrl, scan(started));
		await client.ask("subscribeTerminal", "s1");
		await client.ask("subscribeTerminal", "s2");
		waiting = 1000;
		terminals.append("s1", "dropped");
		terminals.close("s1");
		waiting = 0;
		terminals.append("s2", "z");
		expect(await events(client, 1)).toEqual([{ event: "terminalOutput", data: { id: "s2", seq: 2, data: "z" } }]);
		expect(await eventsSoFar(client)).toEqual([]);
	});

	test("one phone falling behind holds back no other phone on the same session", async () => {
		const waiting = new Map<string, number>();
		const { started, terminals } = withTerminals({ outputLimit: 100, bufferedAmount: id => waiting.get(id) ?? 0 });
		terminals.open("s1", "x");
		const slowHeld = scan(started);
		const slow = await connect(started.socketUrl, slowHeld);
		const quick = await connect(started.socketUrl, scan(started));
		await slow.ask("subscribeTerminal", "s1");
		await quick.ask("subscribeTerminal", "s1");
		waiting.set(slowHeld.deviceId, 1000);
		terminals.append("s1", "one");
		terminals.append("s1", "two");
		expect((await events(quick, 2)).map(each => each.data.data)).toEqual(["one", "two"]);
		expect(await eventsSoFar(slow)).toEqual([]);
		waiting.set(slowHeld.deviceId, 0);
		expect(await events(slow, 1)).toEqual([{ event: "terminalOutput", data: { id: "s1", seq: 3, data: "xonetwo", reset: true } }]);
	});

	test("a revoked phone follows nothing more, and output after it goes nowhere", async () => {
		const { started, terminals } = withTerminals();
		terminals.open("s1", "x");
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		await client.ask("subscribeTerminal", "s1");
		expect(started.bridge.revoke(held.deviceId)).toBe(true);
		await client.ended;
		expect(() => terminals.append("s1", "after")).not.toThrow();
		expect(started.bridge.connectedIds().size).toBe(0);
	});

	describe("whether a phone shows a session (issue 826)", () => {
		/** Pairs a phone that follows `s1`, and reads the question the desktop asks it. */
		async function following(options: Partial<Parameters<typeof startPhoneBridge>[0]> = {}) {
			const { started, terminals } = withTerminals(options);
			terminals.open("s1", "x");
			terminals.open("s2", "y");
			const held = scan(started);
			const client = await connect(started.socketUrl, held);
			await client.ask("subscribeTerminal", "s1");
			const ask = async () => (await events(client, 1))[0]!.data as unknown as { ask: number; id: string };
			return { started, terminals, held, client, ask };
		}

		test("a phone that follows the session and answers true shows it", async () => {
			const { started, held, client, ask } = await following();
			const shown = started.bridge.shows(held.deviceId, "s1");
			const asked = await ask();
			expect(asked.id).toBe("s1");
			expect(await client.ask("answerShown", { ask: asked.ask, shown: true })).toMatchObject({ result: null });
			expect(await shown).toBe(true);
		});

		test("a phone that answers false does not", async () => {
			const { started, held, client, ask } = await following();
			const shown = started.bridge.shows(held.deviceId, "s1");
			await client.ask("answerShown", { ask: (await ask()).ask, shown: false });
			expect(await shown).toBe(false);
		});

		test("a phone that does not follow it, follows another session, or is not connected is not asked", async () => {
			const { started, held, client } = await following();
			expect(await started.bridge.shows(held.deviceId, "s2")).toBe(false);
			expect(await started.bridge.shows("nobody", "s1")).toBe(false);
			await client.ask("unsubscribeTerminal", "s1");
			expect(await started.bridge.shows(held.deviceId, "s1")).toBe(false);
			expect(await eventsSoFar(client)).toEqual([]);
		});

		test("no answer is false after the timeout, and a late answer is ignored", async () => {
			const manual = new ManualClock();
			const { started, held, client, ask } = await following({ shownTimeoutMs: 50, clock: manual });
			const shown = watch(started.bridge.shows(held.deviceId, "s1"));
			expect(manual.waits()).toEqual([50, DOOR_LIFE_MS]);
			const asked = await ask();
			manual.advance(49);
			await flush();
			expect(shown.seen.state).toBe("pending");
			manual.advance(1);
			expect(await shown.promise).toBe(false);
			expect(await client.ask("answerShown", { ask: asked.ask, shown: true })).toMatchObject({ result: null });
		});

		test("a closed socket, a revoke, and a stop settle it at once as false, with the timeout long", async () => {
			for (const end of [
				(it: Awaited<ReturnType<typeof following>>) => it.client.socket.close(),
				(it: Awaited<ReturnType<typeof following>>) => it.started.bridge.revoke(it.held.deviceId),
				(it: Awaited<ReturnType<typeof following>>) => it.started.bridge.stop(),
			]) {
				// The clock never moves, so the timeout cannot be what settles it.
				const manual = new ManualClock();
				const it = await following({ shownTimeoutMs: 60_000, clock: manual });
				const shown = it.started.bridge.shows(it.held.deviceId, "s1");
				await it.ask();
				expect(manual.waits()).toEqual([60_000, DOOR_LIFE_MS]);
				end(it);
				expect(await shown).toBe(false);
				// Only the door's own timer may be left, and a stop clears that too.
				expect(manual.waits().filter(wait => wait !== DOOR_LIFE_MS)).toEqual([]);
			}
		});

		test("another phone's answer does not count", async () => {
			const manual = new ManualClock();
			const { started, held, ask } = await following({ shownTimeoutMs: 300, clock: manual });
			const other = await connect(started.socketUrl, scan(started));
			const shown = watch(started.bridge.shows(held.deviceId, "s1"));
			const asked = await ask();
			expect(await other.ask("answerShown", { ask: asked.ask, shown: true })).toMatchObject({ result: null });
			await flush();
			// The other phone's answer settled nothing: only the limit does.
			expect(shown.seen.state).toBe("pending");
			manual.advance(300);
			expect(await shown.promise).toBe(false);
		});

		test("any phone that follows the session is asked, and one that shows it is enough (issue 1342)", async () => {
			const { started, client, ask } = await following();
			const other = await connect(started.socketUrl, scan(started));
			await other.ask("subscribeTerminal", "s1");
			const shown = started.bridge.shownByAny("s1")!;
			await ask();
			const second = (await events(other, 1))[0]!.data as unknown as { ask: number };
			client.socket.close();
			await other.ask("answerShown", { ask: second.ask, shown: true });
			expect(await shown).toBe(true);
		});

		test("no phone that follows the session is nothing to wait for, and one that does not answer is no (issue 1342)", async () => {
			const manual = new ManualClock();
			const { started, ask } = await following({ shownTimeoutMs: 50, clock: manual });
			expect(started.bridge.shownByAny("s2")).toBeNull();
			const shown = started.bridge.shownByAny("s1")!;
			await ask();
			manual.advance(50);
			expect(await shown).toBe(false);
		});

		test("an answer with anything else is refused and the socket is kept", async () => {
			const { client } = await following();
			for (const params of [undefined, null, "yes", {}, { ask: 1 }, { shown: true }, { ask: -1, shown: true }, { ask: 1.5, shown: true }, { ask: "1", shown: true }, { ask: 1, shown: "true" }]) {
				expect(await client.ask("answerShown", params)).toHaveProperty("error");
			}
			expect(client.closed()).toBeNull();
			expect(await client.ask("readPush")).toHaveProperty("result");
		});
	});

	describe("typing", () => {
		function typing() {
			const typed: unknown[] = [];
			const table: PhoneHandlers = { ...handlers, writeTerminal: async params => void typed.push(params) };
			return { typed, table };
		}

		test("a paired phone's typing reaches the session in order", async () => {
			const { typed, table } = typing();
			const started = start({ handlers: table });
			const client = await connect(started.socketUrl, scan(started));
			client.socket.send(client.channel!.seal({ id: 101, method: "writeTerminal", params: { id: "s1", data: "y" } }));
			client.socket.send(client.channel!.seal({ id: 102, method: "writeTerminal", params: { id: "s1", data: "\r" } }));
			expect(await client.ask("writeTerminal", { id: "s1", data: "\x03" })).toEqual({ id: 1, result: null });
			expect(typed).toEqual([{ id: "s1", data: "y" }, { id: "s1", data: "\r" }, { id: "s1", data: "\x03" }]);
		});

		test("an answer reaches the session as one key of a question, anything else is refused without calling the handler, and so is a phone that was removed (issue 1163)", async () => {
			const answered: unknown[] = [];
			const started = start({ handlers: { ...handlers, answerTerminal: async params => (answered.push(params), { outcome: "sent" }) } });
			const held = scan(started);
			const client = await connect(started.socketUrl, held);
			const answer = { id: "s1", seq: 7, question: "q", key: "2" };
			expect(await client.ask("answerTerminal", answer)).toMatchObject({ result: { outcome: "sent" } });
			const { key: _key, ...keyless } = answer;
			for (const wrong of [
				{ ...answer, key: "0" }, { ...answer, key: "12" }, { ...answer, key: "\x03" }, { ...answer, key: "\x1b" }, { ...answer, key: "y" }, { ...answer, step: false }, { ...answer, after: -1 }, { ...answer, after: "1" }, { ...answer, key: 2 }, { ...answer, seq: -1 }, { ...answer, seq: 1.5 }, { ...answer, seq: "7" },
				{ ...answer, id: "" }, { ...answer, question: "" }, { ...answer, question: "q".repeat(201) }, { ...answer, data: "rm" }, keyless, null, "s1",
			]) expect(await client.ask("answerTerminal", wrong)).toMatchObject({ error: expect.any(String) });
			// The keys a tap on a choice needs besides the digits, and the two a key among several says (issue 1209).
			const taps = [{ ...answer, key: "\r" }, { ...answer, key: "\x1b[B", step: true }, { ...answer, key: "z", step: true, after: 3 }, { ...answer, key: "\t", after: 4 }];
			for (const tap of taps) expect(await client.ask("answerTerminal", tap)).toMatchObject({ result: { outcome: "sent" } });
			started.pairing.revoke(held.deviceId);
			expect(await client.ask("answerTerminal", answer)).toMatchObject({ error: "This phone is not connected. Connect again." });
			expect(answered).toEqual([answer, ...taps]);
		});

		test("typing that is empty, too long, or not text is refused without calling the handler", async () => {
			const { typed, table } = typing();
			const started = start({ handlers: table });
			const client = await connect(started.socketUrl, scan(started));
			expect(await client.ask("writeTerminal", { id: "s1", data: "x".repeat(MAX_TYPED_LENGTH + 1) })).toMatchObject({ error: `A phone types at most ${MAX_TYPED_LENGTH} characters at once.` });
			for (const wrong of [{ id: "s1", data: "" }, { id: "", data: "a" }, { id: "s1", data: 1 }, "s1", null]) {
				expect(await client.ask("writeTerminal", wrong)).toMatchObject({ error: "writeTerminal was asked with what it does not take." });
			}
			expect(typed).toEqual([]);
			expect(client.closed()).toBeNull();
		});

		test("typing is never held up by reads in flight", async () => {
			const { typed } = typing();
			let release = () => {};
			const slow = new Promise<void>(resolve => release = resolve);
			const table: PhoneHandlers = {
				...handlers,
				listRepositories: async () => (await slow, []),
				writeTerminal: async params => void typed.push(params),
			};
			const started = start({ handlers: table });
			const client = await connect(started.socketUrl, scan(started));
			// Reads that never finish fill the cap; shared ones count too.
			for (let index = 0; index < MAX_READS_IN_FLIGHT; index += 1) client.socket.send(client.channel!.seal({ id: 100 + index, method: "listRepositories", params: undefined }));
			// Frames are taken in the order sent, so the reads above were all asked before this write.
			expect(await client.ask("writeTerminal", { id: "s1", data: "a" })).toMatchObject({ result: null });
			expect(typed).toEqual([{ id: "s1", data: "a" }]);
			release();
		});

		test("typing in clear on a socket that never paired closes it, and nothing is typed", async () => {
			const { typed, table } = typing();
			const started = start({ handlers: table });
			const socket = new WebSocket(started.socketUrl);
			const ended = new Promise<number>(resolve => socket.addEventListener("close", event => resolve(event.code)));
			await new Promise(resolve => socket.addEventListener("open", resolve, { once: true }));
			socket.send(JSON.stringify({ id: 1, method: "writeTerminal", params: { id: "s1", data: "rm -rf ~\r" } }));
			expect(await ended).toBe(PHONE_CLOSE.stale);
			expect(typed).toEqual([]);
		});

		test("typing in clear on a paired socket closes it, and nothing is typed", async () => {
			const { typed, table } = typing();
			const started = start({ handlers: table });
			const client = await connect(started.socketUrl, scan(started));
			client.socket.send(JSON.stringify({ id: 1, method: "writeTerminal", params: { id: "s1", data: "y\r" } }));
			expect((await client.ended).code).toBe(PHONE_CLOSE.badMessage);
			expect(typed).toEqual([]);
		});
	});
});

describe("the offer's public part", () => {
	test("is served as JSON, never kept, with the key and the name and nothing that pairs", async () => {
		const started = start();
		const made = scan(started);
		const answer = await fetch(`${started.origin}/offer`);
		expect(answer.status).toBe(200);
		expect(answer.headers.get("content-type")).toContain("application/json");
		expect(answer.headers.get("cache-control")).toBe("no-store");
		const text = await answer.text();
		expect(text).not.toContain(made.token);
		expect(text).not.toContain(made.deviceId);
		expect(readPublicOffer(JSON.parse(text))).toEqual({ publicKey: made.desktopKey, desktopName: "desk" });
	});

	test("is a 404 until a code is made and once it is ended, and stays while a scanned code is used up", async () => {
		const started = start();
		const offer = async () => (await fetch(`${started.origin}/offer`)).status;
		expect(await offer()).toBe(404);
		const held = scan(started);
		(await connect(started.socketUrl, held)).socket.close();
		expect(await offer()).toBe(200);
		started.bridge.endOffer();
		expect(await offer()).toBe(404);
	});

	test("a manifest is served with its own type", async () => {
		const started = start();
		const answer = await fetch(`${started.origin}/manifest.webmanifest`);
		expect(answer.headers.get("content-type")).toBe("application/manifest+json");
	});
});

describe("a phone that asks to be allowed (issue 1224)", () => {
	/** A bridge that keeps what the window is told, with a code made, so phones may ask. */
	function connecting(options: Parameters<typeof start>[0] = {}) {
		const told: PhoneAsks[] = [];
		const started = start({ onAsks: asks => told.push(asks), ...options });
		started.bridge.newOffer();
		const listed = () => told.at(-1)?.asks ?? [];
		return { ...started, told, listed, spent: () => told.at(-1)?.spent ?? false };
	}

	/** What a phone with no code holds: the desktop's key from OFFER_PATH, and an id, token, and keys it made. */
	const newPhone = (started: Started, more: Partial<Pairing> = {}): Pairing => {
		const { deviceId, token } = ownIdAndToken();
		return { desktopKey: started.pairing.publicKey(), phoneKeys: nacl.box.keyPair(), deviceId, token, link: "", ...more };
	};

	/** A phone's asking socket, as far as the welcome. `reveal` sends its part of the check and reads the desktop's. */
	async function hello(started: Started, held: Pairing, extra: { name?: string; build?: string } = {}) {
		const socket = openSocket(started.socketUrl);
		const frames: string[] = [];
		let wake = () => {};
		let closed = false;
		const ended = new Promise<number>(resolve => socket.addEventListener("close", event => {
			closed = true;
			wake();
			resolve(event.code);
		}));
		socket.addEventListener("message", event => {
			frames.push(String(event.data));
			wake();
		});
		await new Promise<void>((opened, failed) => {
			socket.addEventListener("open", () => opened(), { once: true });
			socket.addEventListener("error", () => failed(new Error("no socket")), { once: true });
		});
		const made = makeHello({ ...held, name: extra.name ?? "iPhone", build: extra.build ?? "page-1", ask: true });
		socket.send(made.frame);
		const next = async (): Promise<string | null> => {
			while (frames.length === 0 && !closed) await new Promise<void>(resume => (wake = resume));
			return frames.shift() ?? null;
		};
		const first = await next();
		const welcome = first === null ? null : openWelcome(first, held.desktopKey, held.phoneKeys.secretKey, made.session);
		const channel = welcome?.t === "welcome" ? createChannel(made.session, welcome.session, "phone") : null;
		const read = async (): Promise<unknown> => {
			const frame = await next();
			return frame === null || channel === null ? null : channel.open(frame);
		};
		const send = (payload: unknown) => socket.send(channel!.seal(payload));
		let revealed: Uint8Array | null = null;
		/** The check this phone would show, or null when the desktop did not show its part. */
		async function reveal(phoneNonce = makeCheckNonce()): Promise<string | null> {
			send({ t: "nonce", nonce: b64(phoneNonce) });
			const answer = await read() as { t?: string; nonce?: string } | null;
			if (answer?.t !== "reveal" || welcome?.t !== "welcome") return null;
			const desktopNonce = fromB64(answer.nonce!)!;
			revealed = desktopNonce;
			expect(commitmentHolds(welcome.commit!, held.phoneKeys.publicKey, desktopNonce)).toBe(true);
			return checkCode({ desktopKey: held.desktopKey, phoneKey: held.phoneKeys.publicKey, phoneNonce, desktopNonce });
		}
		return { socket, welcome, frame: made.frame, read, send, reveal, desktopNonce: () => revealed, ended };
	}

	/** A phone that asked and shows its check. */
	async function asked(started: Started, held = newPhone(started), extra: Parameters<typeof hello>[2] = {}) {
		const phone = await hello(started, held, extra);
		return { ...phone, held, check: await phone.reveal() };
	}

	test("both sides show the same six digits, nothing is saved before Allow, and Allow pairs a phone that then connects without asking", async () => {
		const started = connecting();
		const phone = await asked(started);
		expect(phone.check).toMatch(/^\d{6}$/);
		expect(started.listed()).toEqual([{ id: expect.any(String), name: "iPhone", check: phone.check! }]);
		expect(started.pairing.list()).toEqual([]);
		expect(started.bridge.connectedIds().size).toBe(0);

		started.bridge.answerAsk(started.listed()[0]!.id, true);
		expect(await phone.read()).toEqual({ t: "ready" });
		expect(started.pairing.list().map(each => each.name)).toEqual(["iPhone"]);
		expect(started.listed()).toEqual([]);
		phone.socket.close();
		expect((await connect(started.socketUrl, phone.held)).readyAnswer).toEqual({ t: "ready" });
		// A connection lost right after Allow: it asks again, is known, and is welcomed with no check and no row.
		const again = await hello(started, phone.held);
		expect(again.welcome).toMatchObject({ t: "welcome" });
		expect((again.welcome as { commit?: unknown }).commit).toBeUndefined();
		again.send({ t: "ready" });
		expect(await again.read()).toEqual({ t: "ready" });
		expect(started.listed()).toEqual([]);
	});

	test("a device in the middle, with a key of its own towards each side, shows the two screens different digits and pairs nothing", async () => {
		const started = connecting();
		// The phone was handed the relay's key for the computer's, so what it sends, only the relay can read.
		const relay = nacl.box.keyPair();
		const victim = nacl.box.keyPair();
		const phoneNonce = makeCheckNonce();
		// The relay must commit towards the phone before the desktop has told it anything.
		const relayNonce = makeCheckNonce();
		const toPhone = commitment(victim.publicKey, relayNonce);
		// Towards the desktop it is a phone with its own key, and passes the phone's part of the check through.
		const toDesktop = await hello(started, newPhone(started));
		const desktopCheck = await toDesktop.reveal(phoneNonce);
		expect(desktopCheck).not.toBeNull();
		expect(started.listed().map(each => each.check)).toEqual([desktopCheck!]);
		// The desktop's part cannot be handed on: it is not the one the phone was committed to.
		expect(commitmentHolds(toPhone, victim.publicKey, toDesktop.desktopNonce()!)).toBe(false);
		const phoneCheck = checkCode({ desktopKey: relay.publicKey, phoneKey: victim.publicKey, phoneNonce, desktopNonce: relayNonce });
		expect(phoneCheck).not.toBe(desktopCheck);
		expect(started.pairing.list()).toEqual([]);
		// The person sees other digits than the phone's, and says no.
		started.bridge.answerAsk(started.listed()[0]!.id, false);
		expect(await toDesktop.read()).toEqual({ t: "refused" });
		expect(started.pairing.list()).toEqual([]);
	});

	test("Don't allow pairs nothing, and the request cannot be answered again", async () => {
		const started = connecting();
		const phone = await asked(started);
		const id = started.listed()[0]!.id;
		started.bridge.answerAsk(id, false);
		expect(await phone.read()).toEqual({ t: "refused" });
		expect(await phone.ended).toBe(PHONE_CLOSE.refused);
		expect(() => started.bridge.answerAsk(id, true)).toThrow("That request is gone");
		expect(started.pairing.list()).toEqual([]);
	});

	test("an asking phone can ask nothing of the app, before or after it is listed", async () => {
		const typed: unknown[] = [];
		const started = connecting({ handlers: { ...handlers, writeTerminal: (params: unknown) => void typed.push(params) } as unknown as PhoneHandlers });
		const early = await hello(started, newPhone(started));
		early.send({ id: 1, method: "writeTerminal", params: { id: "s1", data: "y" } });
		expect(await early.ended).toBe(PHONE_CLOSE.badMessage);
		const late = await asked(started);
		late.send({ id: 1, method: "writeTerminal", params: { id: "s1", data: "y" } });
		expect(await late.ended).toBe(PHONE_CLOSE.badMessage);
		expect(typed).toEqual([]);
		expect(started.listed()).toEqual([]);
	});

	test("two devices asking get a row each, with their own digits, and Allow pairs only its own", async () => {
		const started = connecting();
		const mine = await asked(started);
		const theirs = await asked(started, newPhone(started), { name: "123 456" });
		expect(started.listed().map(each => [each.name, each.check])).toEqual([["iPhone", mine.check!], ["Phone", theirs.check!]]);
		started.bridge.answerAsk(started.listed()[0]!.id, true);
		expect(await mine.read()).toEqual({ t: "ready" });
		expect(started.pairing.list().map(each => each.id)).toEqual([mine.held.deviceId]);
		expect((await connect(started.socketUrl, theirs.held)).welcome).toEqual({ t: "refused", revoked: false });
	});

	test("no phone can ask with no code on screen, and closing the dialog ends the ones that did", async () => {
		const closed = start();
		expect((await hello(closed, newPhone(closed))).welcome).toEqual({ t: "refused", revoked: false });

		const started = connecting();
		const phone = await asked(started);
		const id = started.listed()[0]!.id;
		started.bridge.endOffer();
		expect(await phone.read()).toEqual({ t: "refused" });
		expect(() => started.bridge.answerAsk(id, true)).toThrow("That request is gone");
		expect((await hello(started, newPhone(started))).welcome).toEqual({ t: "refused", revoked: false });
		expect(started.pairing.list()).toEqual([]);
	});

	test("a replayed hello lists nothing, and leaves the waiting request to be allowed", async () => {
		const started = connecting();
		const phone = await asked(started);
		const id = started.listed()[0]!.id;
		const socket = openSocket(started.socketUrl);
		const ended = new Promise<number>(resolve => socket.addEventListener("close", event => resolve(event.code)));
		await new Promise<void>(opened => socket.addEventListener("open", () => opened(), { once: true }));
		socket.send(phone.frame);
		// Whoever replays has not the session's key: the best it can send does not open.
		socket.send("replayed");
		expect(await ended).toBe(PHONE_CLOSE.badMessage);
		expect(started.listed().map(each => each.id)).toEqual([id]);
		started.bridge.answerAsk(id, true);
		expect(await phone.read()).toEqual({ t: "ready" });
	});

	test("another key cannot take the id of a waiting request, or of a paired phone", async () => {
		const started = connecting();
		const phone = await asked(started);
		const thief = { ...phone.held, phoneKeys: nacl.box.keyPair() };
		expect((await asked(started, thief)).check).toBeNull();
		expect(started.listed()).toHaveLength(1);
		started.bridge.answerAsk(started.listed()[0]!.id, true);
		expect(await phone.read()).toEqual({ t: "ready" });
		const before = started.pairing.device(phone.held.deviceId);
		expect((await hello(started, { ...thief, token: ownIdAndToken().token })).welcome).toEqual({ t: "refused", revoked: false });
		expect(started.pairing.device(phone.held.deviceId)).toEqual(before!);
	});

	test("a removed phone is refused, asking or not", async () => {
		const started = connecting();
		const phone = await asked(started);
		started.bridge.answerAsk(started.listed()[0]!.id, true);
		await phone.read();
		started.bridge.revoke(phone.held.deviceId);
		expect((await hello(started, phone.held)).welcome).toEqual({ t: "refused", revoked: true });
		expect((await connect(started.socketUrl, phone.held)).welcome).toEqual({ t: "refused", revoked: true });
		expect(started.listed()).toEqual([]);
	});

	test("a part of the check that is not one ends the socket, and lists nothing", async () => {
		const started = connecting();
		for (const payload of [{ t: "nonce" }, { t: "nonce", nonce: b64(new Uint8Array(3)) }, { t: "ready" }]) {
			const phone = await hello(started, newPhone(started));
			phone.send(payload);
			expect(await phone.ended).toBe(PHONE_CLOSE.badMessage);
		}
		expect(started.listed()).toEqual([]);
		expect(started.pairing.list()).toEqual([]);
	});

	test("a phone that went away is not there to be allowed", async () => {
		const started = connecting();
		const phone = await asked(started);
		const id = started.listed()[0]!.id;
		phone.socket.close();
		await until(() => started.listed().length === 0);
		expect(() => started.bridge.answerAsk(id, true)).toThrow("That request is gone");
		expect(started.pairing.list()).toEqual([]);
	});

	test("one opening lets only so many ask, however each ends, and a renewed code gives none back", async () => {
		const started = connecting();
		for (let tries = 0; tries < ASK_BUDGET; tries += 1) {
			const phone = await hello(started, newPhone(started));
			expect(phone.welcome).toMatchObject({ t: "welcome" });
			phone.socket.close();
			await phone.ended;
		}
		expect((await hello(started, newPhone(started))).welcome).toEqual({ t: "refused", revoked: false });
		expect(started.spent()).toBe(true);
		started.bridge.newOffer();
		expect((await hello(started, newPhone(started))).welcome).toEqual({ t: "refused", revoked: false });
		// The QR code still pairs.
		expect((await connect(started.socketUrl, scan(started))).readyAnswer).toEqual({ t: "ready" });
		started.bridge.endOffer();
		started.bridge.newOffer();
		expect((await asked(started)).check).toMatch(/^\d{6}$/);
		expect(started.spent()).toBe(false);
	});

	test("waiting requests are few, and keep no paired or scanning phone out", async () => {
		const started = connecting();
		const paired = scan(started);
		(await connect(started.socketUrl, paired)).socket.close();
		for (let held = 0; held < MAX_ASKS; held += 1) expect((await asked(started)).check).not.toBeNull();
		expect((await asked(started)).check).toBeNull();
		expect(started.listed()).toHaveLength(MAX_ASKS);
		expect((await connect(started.socketUrl, paired)).readyAnswer).toEqual({ t: "ready" });
		expect((await connect(started.socketUrl, scan(started))).readyAnswer).toEqual({ t: "ready" });
		// A new code and a phone that scanned it leave the requests waiting.
		expect(started.listed()).toHaveLength(MAX_ASKS);
	});

	test("a page of another build is told so and costs no try", async () => {
		const started = connecting();
		for (let tries = 0; tries <= ASK_BUDGET; tries += 1) expect((await hello(started, newPhone(started), { build: "old" })).welcome).toMatchObject({ t: "welcome", stale: true });
		expect((await asked(started)).check).not.toBeNull();
	});

	test("a pairing that cannot be saved refuses the phone and says why", async () => {
		const real = createPhonePairing({ file: join(storeFolder, "phone.json"), now: () => clock, desktopName: "desk" });
		const started = connecting({ pairing: { ...real, acceptAsk: () => { throw new Error("disk full"); } } });
		const phone = await asked(started);
		expect(() => started.bridge.answerAsk(started.listed()[0]!.id, true)).toThrow("The pairing could not be saved: disk full");
		expect(await phone.read()).toEqual({ t: "refused" });
		expect(real.list()).toEqual([]);
	});

	test("stopping the bridge ends the requests", async () => {
		const started = connecting();
		const phone = await asked(started);
		started.bridge.stop();
		await phone.ended;
		expect(started.listed()).toEqual([]);
		expect(started.pairing.list()).toEqual([]);
	});

	test("a paired phone cannot connect other phones", async () => {
		const started = connecting();
		const client = await connect(started.socketUrl, scan(started));
		for (const method of ["answerPhoneAsk", "endPhoneOffer", "checkPhoneAway", "newPhoneOffer"]) expect(await client.ask(method, [{ id: "x", allow: true }])).toMatchObject({ error: expect.stringContaining("not allowed") });
	});

	test("logs no token and no check", async () => {
		const started = connecting();
		const phone = await asked(started);
		started.bridge.answerAsk(started.listed()[0]!.id, true);
		await phone.read();
		const text = started.logged.join("\n");
		for (const secret of [phone.held.token, phone.check!, b64(phone.held.phoneKeys.publicKey)]) expect(text).not.toContain(secret);
	});
});

describe("the https listener", () => {
	const openssl = spawnSync("openssl", ["version"]).status === 0;
	let tls: { cert: string; key: string } | null = null;
	beforeAll(() => {
		if (!openssl) return;
		const folder = mkdtempSync(join(tmpdir(), "timber-app-phone-tls-"));
		const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "1", "-subj", "/CN=localhost",
			"-keyout", join(folder, "key.pem"), "-out", join(folder, "cert.pem")]);
		if (made.status === 0) tls = { cert: readFileSync(join(folder, "cert.pem"), "utf8"), key: readFileSync(join(folder, "key.pem"), "utf8") };
		rmSync(folder, { recursive: true, force: true });
	});
	const secureTest = openssl ? test : test.skip;
	const insecure = { tls: { rejectUnauthorized: false } } as RequestInit;

	secureTest("serves the page and pairs a phone over wss, and offers an https link beside the Wi-Fi one", async () => {
		const started = start();
		expect(started.bridge.secureAddress).toBeNull();
		expect(started.bridge.newOffer().link.startsWith("http://127.0.0.1:")).toBe(true);
		const result = started.bridge.secure({ host: "127.0.0.1", name: "desk.tail1234.ts.net", port: 0, ...tls! });
		expect(result).toEqual({ ok: true });
		const securePort = Number(started.bridge.secureAddress!.split(":")[1]);
		expect(started.bridge.secureAddress).toBe(`desk.tail1234.ts.net:${securePort}`);
		const page = await fetch(`https://127.0.0.1:${securePort}/`, insecure);
		expect(await page.text()).toContain("<title>Timber</title>");
		const offer = started.bridge.newOffer();
		expect(offer.link.startsWith(`https://desk.tail1234.ts.net:${securePort}/#`)).toBe(true);
		expect(offer.wifiLink?.startsWith(`http://127.0.0.1:${started.bridge.port}/#`)).toBe(true);
		expect(readOffer(offer.link)).toMatchObject({ ok: true, origin: `https://desk.tail1234.ts.net:${securePort}` });
		expect((await fetch(`https://127.0.0.1:${securePort}/offer`, insecure)).status).toBe(200);
		const read = readOffer(offer.wifiLink!);
		if (!read.ok) throw new Error(read.reason);
		const held = { desktopKey: read.offer.publicKey, phoneKeys: nacl.box.keyPair(), deviceId: read.offer.deviceId, token: read.offer.token, link: offer.link };
		const client = await connect(`wss://127.0.0.1:${securePort}/ws`, held);
		expect(client.readyAnswer).toEqual({ t: "ready" });
		expect(started.bridge.connectedIds().has(held.deviceId)).toBe(true);
	});

	secureTest("secure(null) stops only the https listener, and a bad start is reported, not thrown", async () => {
		const started = start();
		expect(started.bridge.secure({ host: "127.0.0.1", name: "desk.ts.net", port: 0, ...tls! })).toEqual({ ok: true });
		const securePort = Number(started.bridge.secureAddress!.split(":")[1]);
		expect(started.bridge.secure(null)).toEqual({ ok: true });
		expect(started.bridge.secureAddress).toBeNull();
		expect(fetch(`https://127.0.0.1:${securePort}/`, insecure)).rejects.toBeDefined();
		expect((await fetch(`${started.origin}/`)).status).toBe(200);
		const taken = started.bridge.secure({ host: "127.0.0.1", name: "desk.ts.net", port: started.bridge.port, ...tls! });
		expect(taken).toMatchObject({ ok: false });
		const refused = started.bridge.secure({ host: "127.0.0.1", name: "desk.ts.net", port: 0, cert: "not a certificate", key: "not a key" });
		expect(refused).toMatchObject({ ok: false, problem: expect.stringContaining("could not start") });
		expect(started.bridge.secureAddress).toBeNull();
		expect((await fetch(`${started.origin}/`)).status).toBe(200);
	});

	secureTest("a bridge with no Wi-Fi address listens over https only, and stop closes both", async () => {
		const started = start({ host: null });
		expect(() => started.bridge.newOffer()).toThrow("no address");
		expect(bridgeStatus({ enabled: () => true, problem: () => null, fingerprint: () => "A", notify: () => false, notifyDone: () => false, notifyBell: () => false, permissions: () => ({ conflicts: false, edit: false, repositories: false, issues: false, removal: false }) }, started.bridge, null).running).toBe(false);
		expect(started.bridge.secure({ host: "127.0.0.1", name: "desk.ts.net", port: 0, ...tls! })).toEqual({ ok: true });
		const securePort = Number(started.bridge.secureAddress!.split(":")[1]);
		const offer = started.bridge.newOffer();
		expect(offer.wifiLink).toBeNull();
		expect(offer.link.startsWith(`https://desk.ts.net:${securePort}/#`)).toBe(true);
		expect(bridgeStatus({ enabled: () => true, problem: () => null, fingerprint: () => "A", notify: () => false, notifyDone: () => false, notifyBell: () => false, permissions: () => ({ conflicts: false, edit: false, repositories: false, issues: false, removal: false }) }, started.bridge, null)).toMatchObject({ running: true, address: null, secureAddress: `desk.ts.net:${securePort}` });
		started.bridge.stop();
		expect(fetch(`https://127.0.0.1:${securePort}/`, insecure)).rejects.toBeDefined();
	});
});

describe("files attached on a phone (issue 866)", () => {
	const sent: { session: string; paths: string[]; text: string }[] = [];
	let uploads: PhoneUploadStore;
	const folder = () => join(storeFolder, "phone-uploads");
	const waiting = () => (existsSync(join(folder(), "pending")) ? readdirSync(join(folder(), "pending")) : []);

	beforeEach(() => {
		sent.length = 0;
		uploads = createPhoneUploads({ folder: folder(), deliver: (session, paths, text) => (sent.push({ session, paths, text }), { outcome: "pasted" }) });
	});

	const part = (id: string, offset: number, content: Uint8Array) => ({ id, offset, data: b64(content) });
	const content = (length: number) => Uint8Array.from({ length }, (_, index) => (index * 13 + 5) % 256);

	async function begin(client: Awaited<ReturnType<typeof connect>>, name: string, size: number): Promise<string> {
		const answer = await client.ask("startUpload", { name, size }) as { result?: { id: string } };
		return answer.result!.id;
	}

	test("a file in parts, a full one among them, reaches the session as a path of a file that is byte for byte the same", async () => {
		const started = start({ uploads });
		const client = await connect(started.socketUrl, scan(started));
		const whole = content(UPLOAD_PART_BYTES * 2 + 100);
		const id = await begin(client, "photo.jpg", whole.length);
		for (let offset = 0; offset < whole.length; offset += UPLOAD_PART_BYTES) {
			expect(await client.ask("uploadPart", part(id, offset, whole.slice(offset, offset + UPLOAD_PART_BYTES)))).toMatchObject({ result: null });
		}
		expect(client.closed()).toBeNull();
		expect(await client.ask("sendUploads", { session: "s1", text: "what is this", ids: [id] })).toMatchObject({ result: { outcome: "pasted" } });
		expect(sent.length).toBe(1);
		expect(sent[0]).toMatchObject({ session: "s1", text: "what is this" });
		expect(Buffer.from(readFileSync(sent[0]!.paths[0]!)).equals(Buffer.from(whole))).toBe(true);
		// A repeat is refused, and the phone is never told a path.
		expect(await client.ask("sendUploads", { session: "s1", text: "", ids: [id] })).toMatchObject({ result: { outcome: "refused" } });
		expect(JSON.stringify(client.frames)).not.toContain(folder());
	});

	test("typing is answered between the parts of a running upload", async () => {
		const typed: unknown[] = [];
		const started = start({ uploads, handlers: { ...handlers, writeTerminal: async params => void typed.push(params) } });
		const client = await connect(started.socketUrl, scan(started));
		const whole = content(300);
		const id = await begin(client, "a.bin", 300);
		await client.ask("uploadPart", part(id, 0, whole.slice(0, 100)));
		expect(await client.ask("writeTerminal", { id: "s1", data: "x" })).toMatchObject({ result: null });
		await client.ask("uploadPart", part(id, 100, whole.slice(100, 200)));
		expect(await client.ask("writeTerminal", { id: "s1", data: "y" })).toMatchObject({ result: null });
		expect(await client.ask("uploadPart", part(id, 200, whole.slice(200)))).toMatchObject({ result: null });
		expect(typed).toEqual([{ id: "s1", data: "x" }, { id: "s1", data: "y" }]);
	});

	test("a wrong offset, too much, unsafe names, and empty or oversize files are answered with errors, and the phone stays", async () => {
		const started = start({ uploads });
		const client = await connect(started.socketUrl, scan(started));
		const id = await begin(client, "a.bin", 10);
		expect(await client.ask("uploadPart", part(id, 5, content(1)))).toMatchObject({ error: expect.stringContaining("starts at 5") });
		expect(await client.ask("uploadPart", part(id, 0, content(11)))).toMatchObject({ error: expect.stringContaining("past the end") });
		expect(await client.ask("uploadPart", part(id, 0, content(UPLOAD_PART_BYTES + 1)))).toMatchObject({ error: expect.any(String) });
		for (const name of ["../x", "a/b", "a\\b", "a\u0000b", ".", "..", ""]) expect(await client.ask("startUpload", { name, size: 1 })).toMatchObject({ error: expect.any(String) });
		expect(await client.ask("startUpload", { name: "a.jpg", size: 0 })).toMatchObject({ error: "This file is empty." });
		expect(await client.ask("startUpload", { name: "a.jpg", size: 25 * 1024 * 1024 + 1 })).toMatchObject({ error: "This file is larger than 25 MB." });
		expect(await client.ask("sendUploads", { session: "s1", text: "", ids: [id] })).toMatchObject({ result: { outcome: "refused" } });
		expect(sent).toEqual([]);
		expect(client.closed()).toBeNull();
	});

	test("another phone's id is refused for a part, a drop, and a send", async () => {
		const started = start({ uploads });
		const one = await connect(started.socketUrl, scan(started));
		const two = await connect(started.socketUrl, scan(started));
		const whole = content(10);
		const id = await begin(one, "a.bin", 10);
		await one.ask("uploadPart", part(id, 0, whole));
		expect(await two.ask("uploadPart", part(id, 0, whole))).toMatchObject({ error: expect.any(String) });
		expect(await two.ask("dropUpload", id)).toMatchObject({ result: null });
		expect(await two.ask("sendUploads", { session: "s1", text: "", ids: [id] })).toMatchObject({ result: { outcome: "refused" } });
		expect(waiting().length).toBe(1);
		expect(await one.ask("sendUploads", { session: "s1", text: "", ids: [id] })).toMatchObject({ result: { outcome: "pasted" } });
	});

	test("dropping cancels a running upload", async () => {
		const started = start({ uploads });
		const client = await connect(started.socketUrl, scan(started));
		const id = await begin(client, "a.bin", 10);
		await client.ask("uploadPart", part(id, 0, content(4)));
		expect(await client.ask("dropUpload", id)).toMatchObject({ result: null });
		expect(waiting()).toEqual([]);
		expect(await client.ask("uploadPart", part(id, 4, content(4)))).toMatchObject({ error: expect.any(String) });
	});

	test("closing a socket drops its incomplete files; finished ones wait for the phone to connect again", async () => {
		const started = start({ uploads });
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		const finished = await begin(client, "done.jpg", 4);
		await client.ask("uploadPart", part(finished, 0, content(4)));
		await begin(client, "half.jpg", 10);
		expect(waiting().length).toBe(2);
		client.socket.close();
		await client.ended;
		expect(await until(() => waiting().length === 1)).toBe(true);
		const again = await connect(started.socketUrl, held);
		expect(await again.ask("sendUploads", { session: "s1", text: "", ids: [finished] })).toMatchObject({ result: { outcome: "pasted" } });
	});

	test("a socket that replaces another leaves its own incomplete files alone when the old one closes", async () => {
		const started = start({ uploads });
		const held = scan(started);
		const old = await connect(started.socketUrl, held);
		const oldHalf = await begin(old, "old.bin", 10);
		const fresh = await connect(started.socketUrl, held);
		expect((await old.ended).code).toBe(PHONE_CLOSE.replaced);
		const freshHalf = await begin(fresh, "fresh.bin", 10);
		expect(await until(() => waiting().length === 1)).toBe(true);
		expect(await fresh.ask("uploadPart", part(oldHalf, 0, content(10)))).toMatchObject({ error: expect.any(String) });
		expect(await fresh.ask("uploadPart", part(freshHalf, 0, content(10)))).toMatchObject({ result: null });
		expect(await fresh.ask("sendUploads", { session: "s1", text: "", ids: [freshHalf] })).toMatchObject({ result: { outcome: "pasted" } });
	});

	test("removing a phone drops everything of it not sent, and stopping the bridge drops what is incomplete", async () => {
		const started = start({ uploads });
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		const finished = await begin(client, "done.jpg", 4);
		await client.ask("uploadPart", part(finished, 0, content(4)));
		await begin(client, "half.jpg", 10);
		started.bridge.revoke(held.deviceId);
		expect(waiting()).toEqual([]);
		expect(uploads.send(held.deviceId, { session: "s1", text: "", ids: [finished] }).outcome).toBe("refused");

		const second = start({ uploads });
		const other = await connect(second.socketUrl, scan(second));
		const done = await begin(other, "done.jpg", 4);
		await other.ask("uploadPart", part(done, 0, content(4)));
		await begin(other, "half.jpg", 10);
		second.bridge.stop();
		expect(waiting().length).toBe(1);
	});

	test("a message from a phone that was removed is refused, and nothing is saved", async () => {
		const started = start({ uploads });
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		const id = await begin(client, "a.bin", 10);
		// Removed behind the bridge's back, as a request queued behind a removal is.
		started.pairing.revoke(held.deviceId);
		expect(await client.ask("startUpload", { name: "b.bin", size: 10 })).toMatchObject({ error: expect.stringContaining("not connected") });
		expect(await client.ask("uploadPart", part(id, 0, content(10)))).toMatchObject({ error: expect.stringContaining("not connected") });
		expect(await client.ask("sendUploads", { session: "s1", text: "", ids: [id] })).toMatchObject({ error: expect.stringContaining("not connected") });
		expect(sent).toEqual([]);
	});

	test("without a store, every upload call answers a plain error", async () => {
		const started = start();
		const client = await connect(started.socketUrl, scan(started));
		for (const [method, params] of [["startUpload", { name: "a", size: 1 }], ["uploadPart", part("x", 0, content(1))], ["dropUpload", "x"], ["sendUploads", { session: "s", text: "", ids: ["x"] }]] as const) {
			expect(await client.ask(method, params)).toMatchObject({ error: "Attaching files is not available on this desktop." });
		}
		expect(client.closed()).toBeNull();
	});
});

describe("problem reports from a phone (issue 1188)", () => {
	const report = { id: "r".repeat(22), note: "The screen did not turn", text: "Screen: workspace" };

	test("a paired phone's report is saved under the phone's name, and a removed phone's is not", async () => {
		const reports = createPhoneReports({ folder: join(storeFolder, "phone-reports"), version: "9.8.7" });
		const started = start({ reports });
		const held = scan(started);
		const client = await connect(started.socketUrl, held, { name: "Aphone" });
		expect(await client.ask("sendProblemReport", report)).toMatchObject({ result: null });
		expect(reports.list().map(({ phone, note }) => ({ phone, note }))).toEqual([{ phone: started.pairing.device(held.deviceId)!.name, note: report.note }]);
		// The phone is never told a path.
		expect(JSON.stringify(client.frames)).not.toContain("phone-reports");
		started.pairing.revoke(held.deviceId);
		expect(await client.ask("sendProblemReport", { ...report, id: "s".repeat(22) })).toMatchObject({ error: expect.stringContaining("not connected") });
		expect(reports.list()).toHaveLength(1);
	});

	test("without a store, a report answers a plain error", async () => {
		const started = start();
		const client = await connect(started.socketUrl, scan(started));
		expect(await client.ask("sendProblemReport", report)).toMatchObject({ error: "Problem reports are not available on this desktop." });
		expect(client.closed()).toBeNull();
	});
});

describe("what changes on the desktop reaches the phone (issue 867)", () => {
	const place = { repository: "/work/sample", worktree: "/work/sample-worktrees/a" };

	/** A stand-in for the desktop's file watches that keeps what each owner asked for, and answers when the test says. */
	function edits() {
		const calls: { owner: string; place: typeof place | null }[] = [];
		const gates: (() => void)[] = [];
		let hold = false;
		return {
			calls, gates,
			holdAnswers: () => void (hold = true),
			want: async (owner: string, wanted: typeof place | null) => {
				calls.push({ owner, place: wanted });
				if (hold) await new Promise<void>(resolve => gates.push(resolve));
			},
		};
	}

	async function pairedWith(options: Parameters<typeof start>[0] = {}) {
		const started = start(options);
		const client = await connect(started.socketUrl, scan(started));
		return { started, client };
	}

	async function heard(client: Awaited<ReturnType<typeof connect>>, count: number) {
		await until(() => client.frames.length >= count);
		const got: unknown[] = [];
		while (client.frames.length > 0) got.push(await client.read());
		return got;
	}

	test("chops are told to a paired phone, and a run without what was shown is refused (issue 916)", async () => {
		const ran: unknown[] = [];
		const started = start({ handlers: { ...handlers, runChop: async request => (ran.push(request), { outcome: "no-chop", message: "none" }) } });
		const client = await connect(started.socketUrl, scan(started));
		started.bridge.send("chopsChanged", { repository: "/work/sample" });
		started.bridge.send("chopOptionsChanged", {});
		expect(await heard(client, 2)).toEqual([{ event: "chopsChanged", data: { repository: "/work/sample" } }, { event: "chopOptionsChanged", data: {} }]);
		const run = { repository: "/work/sample", worktree: "/work/sample", chop: "Test", cols: 80, rows: 24, shown: { kind: "command", text: "bun test", agent: null } };
		expect(await client.ask("runChop", run)).toMatchObject({ result: { outcome: "no-chop" } });
		expect(await client.ask("runChop", { ...run, shown: undefined })).toMatchObject({ error: expect.stringContaining("shown") });
		expect(ran).toEqual([run]);
	});

	test("the workflows take a repository's path, and no start of one comes without what was shown (issue 918)", async () => {
		const opened: unknown[] = [];
		const started = start({ handlers: { ...handlers, listWorkflows: async () => ({ ok: true, workflows: [] }), openTerminal: async request => (opened.push(request), { outcome: "failed", message: "none" }) } });
		const client = await connect(started.socketUrl, scan(started));
		const run = { repository: "/work/sample", worktree: "/work/sample", cols: 80, rows: 24, workflowAgent: { workflow: "review", shown: "claude" } };
		expect(await client.ask("listWorkflows", "/work/sample")).toMatchObject({ result: { ok: true } });
		expect(await client.ask("listWorkflows", { repository: "/work/sample" })).toMatchObject({ error: expect.stringContaining("path") });
		expect(await client.ask("openTerminal", run)).toMatchObject({ result: { outcome: "failed" } });
		expect(await client.ask("openTerminal", { ...run, workflowAgent: { workflow: "review" } })).toMatchObject({ error: expect.stringContaining("shown") });
		expect(opened).toEqual([run]);
	});

	test("watchWorktree gives each socket its own owner, answers once the watch runs, and keeps only the place", async () => {
		const stand = edits();
		const started = start({ edits: stand });
		const one = await connect(started.socketUrl, scan(started));
		const two = await connect(started.socketUrl, scan(started));
		stand.holdAnswers();
		const pending = one.ask("watchWorktree", { ...place, extra: 1 });
		await until(() => stand.gates.length === 1);
		expect(stand.calls).toHaveLength(1);
		stand.gates.shift()!();
		expect(await pending).toEqual({ id: 1, result: null });
		const second = two.ask("watchWorktree", place);
		await until(() => stand.gates.length === 1);
		stand.gates.shift()!();
		await second;
		expect(stand.calls.map(call => call.place)).toEqual([place, place]);
		expect(new Set(stand.calls.map(call => call.owner)).size).toBe(2);
	});

	test("watchWorktree answers null on a desktop that watches nothing for phones", async () => {
		const started = start();
		const client = await connect(started.socketUrl, scan(started));
		expect(await client.ask("watchWorktree", place)).toEqual({ id: 1, result: null });
		expect(await client.ask("watchWorktree", null)).toEqual({ id: 2, result: null });
	});

	test("a request that is not a place or null is refused, and no watch is asked for", async () => {
		const stand = edits();
		const started = start({ edits: stand });
		const client = await connect(started.socketUrl, scan(started));
		expect(await client.ask("watchWorktree", { repository: "/r" })).toMatchObject({ error: expect.any(String) });
		expect(await client.ask("watchWorktree", "x")).toMatchObject({ error: expect.any(String) });
		expect(stand.calls).toEqual([]);
	});

	test("worktreeEdited goes only to the phones that watch that worktree", async () => {
		const stand = edits();
		const started = start({ edits: stand });
		const watching = await connect(started.socketUrl, scan(started));
		const other = await connect(started.socketUrl, scan(started));
		const idle = await connect(started.socketUrl, scan(started));
		await watching.ask("watchWorktree", place);
		await other.ask("watchWorktree", { repository: place.repository, worktree: "/work/sample-worktrees/b" });
		started.bridge.edited(place);
		expect(await heard(watching, 1)).toEqual([{ event: "worktreeEdited", data: place }]);
		// Each is answered after anything sent to it before, so an event meant for it would be here.
		expect(await eventsSoFar(other)).toEqual([]);
		expect(await eventsSoFar(idle)).toEqual([]);
	});

	test("watching null stops hearing, and the desktop is asked to stop", async () => {
		const stand = edits();
		const started = start({ edits: stand });
		const client = await connect(started.socketUrl, scan(started));
		await client.ask("watchWorktree", place);
		await client.ask("watchWorktree", null);
		expect(stand.calls.map(call => call.place)).toEqual([place, null]);
		started.bridge.edited(place);
		expect(await eventsSoFar(client)).toEqual([]);
	});

	test("a socket that closes is unwatched, whether it left, was replaced, or was removed", async () => {
		const stand = edits();
		const started = start({ edits: stand });
		const held = scan(started);
		const first = await connect(started.socketUrl, held);
		await first.ask("watchWorktree", place);
		const owner = stand.calls[0]!.owner;
		// The same phone again, as from another tab: the first socket is let go.
		const second = await connect(started.socketUrl, held);
		await first.ended;
		await until(() => stand.calls.at(-1)?.place === null);
		expect(stand.calls.at(-1)).toEqual({ owner, place: null });
		await second.ask("watchWorktree", place);
		const secondOwner = stand.calls.at(-1)!.owner;
		expect(secondOwner).not.toBe(owner);
		started.bridge.revoke(started.pairing.list()[0]!.id);
		await second.ended;
		await until(() => stand.calls.at(-1)?.owner === secondOwner && stand.calls.at(-1)?.place === null);
		expect(stand.calls.at(-1)).toEqual({ owner: secondOwner, place: null });
	});

	test("stopping the bridge unwatches every phone", async () => {
		const stand = edits();
		const started = start({ edits: stand });
		const client = await connect(started.socketUrl, scan(started));
		await client.ask("watchWorktree", place);
		started.bridge.stop();
		await until(() => stand.calls.at(-1)?.place === null);
		expect(stand.calls.at(-1)).toMatchObject({ place: null });
	});

	test("without a way to watch, watchWorktree still answers", async () => {
		const client = (await pairedWith()).client;
		expect(await client.ask("watchWorktree", place)).toEqual({ id: 1, result: null });
	});

	test("a read asked after an event never shares one that began before it, and an older read finishing leaves a newer one in place", async () => {
		let calls = 0;
		const gates: (() => void)[] = [];
		const { client, started } = await (async () => {
			const started = start({
				handlers: {
					...handlers,
					listRepositories: async () => {
						calls += 1;
						await new Promise<void>(resolve => gates.push(resolve));
						return [];
					},
				},
			});
			return { started, client: await connect(started.socketUrl, scan(started)) };
		})();
		const older = client.ask("listRepositories");
		await until(() => calls === 1);
		started.bridge.send("repositoryChanged", { path: "/work/sample" });
		const newer = client.ask("listRepositories");
		await until(() => calls === 2);
		expect(calls).toBe(2);
		// The older finishes first. A read asked now shares the newer one, which is still running.
		gates[0]!();
		await older;
		const third = client.ask("listRepositories");
		// Frames are taken in the order sent, so once this is answered the third read was asked.
		await client.ask("listTerminals");
		expect(calls).toBe(2);
		gates[1]!();
		await Promise.all([newer, third]);
	});

	test("an edit report also forgets the reads in flight", async () => {
		let calls = 0;
		const gates: (() => void)[] = [];
		const started = start({
			handlers: { ...handlers, readPullSetting: async () => {
				calls += 1;
				await new Promise<void>(resolve => gates.push(resolve));
				return { ask: true, skip: [] };
			} },
		});
		const client = await connect(started.socketUrl, scan(started));
		const one = client.ask("readPullSetting");
		await until(() => calls === 1);
		started.bridge.edited(place);
		const two = client.ask("readPullSetting");
		await until(() => calls === 2);
		expect(calls).toBe(2);
		for (const gate of gates) gate();
		await Promise.all([one, two]);
	});

	test("every paired socket gets a beat on the interval, and one still pairing gets none", async () => {
		const manual = new ManualClock();
		const started = start({ beatMs: 30, clock: manual });
		const one = await connect(started.socketUrl, scan(started));
		const pairing = await connect(started.socketUrl, scan(started), { ready: false });
		expect(manual.intervals()).toEqual([30]);
		const beats = (client: typeof one) => client.messages.filter(message => (message as { t?: string }).t === "beat");
		manual.advance(29);
		await one.ask("listTerminals");
		expect(beats(one)).toEqual([]);
		for (let count = 1; count <= 3; count += 1) {
			manual.advance(count === 1 ? 1 : 30);
			expect(await one.read()).toEqual({ t: "beat" });
			expect(beats(one)).toHaveLength(count);
		}
		// Frames of a socket come in the order sent, and a beat is sent to every paired socket in the same turn.
		expect(pairing.frames).toEqual([]);
		started.bridge.stop();
		expect(manual.intervals()).toEqual([]);
		await one.ended;
		manual.advance(300);
		expect(one.frames).toEqual([]);
	});

	/** Waits for `check`, with no limit of its own. */
	async function eventually(check: () => boolean): Promise<void> {
		await until(check);
	}

	/** A phone that never answers a ping: a raw TCP socket that does the hello and ready by hand, and then says nothing. */
	async function connectDead(port: number, held: Pairing) {
		const net = await import("node:net");
		const { randomBytes } = await import("node:crypto");
		const tcp = net.connect(port, "127.0.0.1");
		let received = Buffer.alloc(0);
		let ended = false;
		tcp.on("data", chunk => (received = Buffer.concat([received, Buffer.from(chunk)])));
		tcp.on("close", () => (ended = true));
		await new Promise<void>(resolve => tcp.once("connect", () => resolve()));
		tcp.write(`GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${randomBytes(16).toString("base64")}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
		const until = async (check: () => boolean) => {
			while (!check() && !ended) await Bun.sleep(5);
		};
		await until(() => received.includes("\r\n\r\n"));
		received = received.subarray(received.indexOf("\r\n\r\n") + 4);
		const sendText = (text: string) => {
			const body = Buffer.from(text);
			const mask = randomBytes(4);
			const head = body.length < 126 ? Buffer.from([0x81, 0x80 | body.length]) : Buffer.from([0x81, 0x80 | 126, body.length >> 8, body.length & 255]);
			tcp.write(Buffer.concat([head, mask, Buffer.from(body.map((byte, index) => byte ^ mask[index % 4]!))]));
		};
		/** The next whole server frame's text (a ping or close frame gives ""), or null. */
		const nextText = async (): Promise<string | null> => {
			await until(() => received.length >= 2 && received.length >= 2 + (received[1]! < 126 ? received[1]! : 2 + (received.length >= 4 ? received.readUInt16BE(2) : 1e9)));
			if (received.length < 2) return null;
			const length = received[1]! < 126 ? received[1]! : received.readUInt16BE(2);
			const start = received[1]! < 126 ? 2 : 4;
			const text = received.subarray(start, start + length).toString();
			received = received.subarray(start + length);
			return text;
		};
		const made = makeHello({ ...held, name: "Dead phone", build: "page-1" });
		sendText(made.frame);
		const welcome = openWelcome((await nextText())!, held.desktopKey, held.phoneKeys.secretKey, made.session);
		if (welcome?.t !== "welcome") throw new Error("no welcome");
		const channel = createChannel(made.session, welcome.session, "phone");
		sendText(channel.seal({ t: "ready" }));
		return { channel, sendText, ended: () => ended, destroy: () => tcp.destroy() };
	}

	test("a phone not heard for deadMs is dropped, exactly at the limit, its watch ends, and the phone count drops", async () => {
		const manual = new ManualClock();
		const stand = edits();
		const started = start({ edits: stand, beatMs: 50, deadMs: 200, clock: manual });
		const dead = await connectDead(started.bridge.port, scan(started));
		await eventually(() => started.bridge.connectedIds().size === 1);
		dead.sendText(dead.channel.seal({ id: 1, method: "watchWorktree", params: place }));
		await eventually(() => stand.calls.length === 1);
		expect(stand.calls.map(call => call.place)).toEqual([place]);
		// The last frame came at time 0: the check at 150 is under the limit, the one at 200 is at it.
		manual.advance(199);
		await flush();
		expect(started.bridge.connectedIds().size).toBe(1);
		expect(dead.ended()).toBe(false);
		manual.advance(1);
		await eventually(() => started.bridge.connectedIds().size === 0);
		expect(started.bridge.connectedIds().size).toBe(0);
		await eventually(() => stand.calls.length === 2);
		expect(stand.calls.at(-1)?.place).toBeNull();
		dead.destroy();
	});

	test("a live phone that is only quiet answers the ping by itself and stays connected, long past deadMs", async () => {
		const manual = new ManualClock();
		const started = start({ beatMs: 30, deadMs: 200, clock: manual });
		const quiet = await connect(started.socketUrl, scan(started));
		// Ten checks, 300 in all: more than deadMs, so only what the phone says can keep it.
		for (let round = 0; round < 10; round += 1) {
			const before = manual.reads;
			manual.advance(30);
			// The check reads the time once; the phone's pong, taken in by the bridge, reads it again. Only then does time go on.
			await until(() => manual.reads >= before + 2);
		}
		expect(quiet.closed()).toBeNull();
		expect(started.bridge.connectedIds().size).toBe(1);
	});
});

describe("files saved from a phone (issue 823)", () => {
	const text = "mine ✓\n".repeat(6000);
	const bytes = new TextEncoder().encode(text);
	const place = { repository: "/r", worktree: "/w", path: "a.ts" };
	let written: string[];
	let checks: (() => void)[];

	beforeEach(() => {
		written = [];
		checks = [];
	});

	/**
	 * A bridge with the saves over a pretend disk, allowed as the desktop's are: by the `edit` permission of Settings,
	 * Phone, turned on here. A held disk waits for `checks` before it asks what it asks.
	 */
	function startSaving(held = false) {
		const pairing = createPhonePairing({ file: join(storeFolder, "phone.json"), now: () => clock, desktopName: "desk" });
		pairing.setPermission("edit", true);
		const fileSaves = createPhoneFileSaves({
			allowed: () => pairing.permissions().edit,
			onSaved: () => {},
			files: {
				writeIf: async ({ path, text: whole }, refusal) => {
					if (held) await new Promise<void>(go => checks.push(go));
					const refused = refusal({ kind: "text", text: "theirs\n", lines: 1 }, { real: `/w/${path}`, root: "/w" });
					if (refused !== null) return refused;
					written.push(whole);
					return { outcome: "saved", path, content: { kind: "text", text: whole, lines: 1 } };
				},
			},
		});
		return start({ pairing, fileSaves });
	}

	async function send(client: Awaited<ReturnType<typeof connect>>, base = "theirs\n"): Promise<string> {
		const { result } = await client.ask("startFileSave", { ...place, size: bytes.length, base: textDigest(base) }) as { result: { id: string } };
		for (let offset = 0; offset < bytes.length; offset += UPLOAD_PART_BYTES) {
			expect(await client.ask("fileSavePart", { id: result.id, offset, data: b64(bytes.slice(offset, offset + UPLOAD_PART_BYTES)) })).toMatchObject({ result: null });
		}
		return result.id;
	}

	test("a file larger than a message is written whole, and one that changed is refused", async () => {
		const started = startSaving();
		const client = await connect(started.socketUrl, scan(started));
		expect(await client.ask("readPermissions")).toMatchObject({ result: { edit: true } });
		expect(await client.ask("finishFileSave", await send(client))).toMatchObject({ result: { outcome: "saved", path: "a.ts" } });
		expect(written).toEqual([text]);
		expect(await client.ask("finishFileSave", await send(client, "older\n"))).toMatchObject({ result: { outcome: "changed" } });
		expect(written).toHaveLength(1);
	});

	test("while Let phones edit files is off, a save already started is refused; another phone cannot use a save's id", async () => {
		const started = startSaving();
		const one = await connect(started.socketUrl, scan(started));
		const two = await connect(started.socketUrl, scan(started));
		expect(await two.ask("finishFileSave", await send(one))).toMatchObject({ error: expect.stringContaining("dropped") });
		const begun = await send(one);
		started.pairing.setPermission("edit", false);
		expect(await one.ask("fileSavePart", { id: begun, offset: 0, data: b64(bytes.slice(0, 1)) })).toMatchObject({ error: PERMISSION_REFUSED.edit });
		expect(await one.ask("finishFileSave", begun)).toMatchObject({ error: PERMISSION_REFUSED.edit });
		expect(written).toEqual([]);
	});

	test("a phone removed, or replaced by its own newer connection, while its save waits writes nothing", async () => {
		const started = startSaving(true);
		const held = scan(started);
		const first = await connect(started.socketUrl, held);
		const firstId = await send(first);
		first.socket.send(first.channel!.seal({ id: 900, method: "finishFileSave", params: firstId }));
		while (checks.length < 1) await Bun.sleep(5);
		const second = await connect(started.socketUrl, held);
		await first.ended;
		const secondId = await send(second);
		second.socket.send(second.channel!.seal({ id: 901, method: "finishFileSave", params: secondId }));
		while (checks.length < 2) await Bun.sleep(5);
		started.bridge.revoke(held.deviceId);
		await second.ended;
		for (const go of checks) go();
		await Bun.sleep(20);
		expect(written).toEqual([]);
	});
});

describe("clips recorded on a phone (issue 829)", () => {
	const words = { outcome: "words", text: "run the tests" } as const;

	/** A bridge over the real clip store and a pretend speech service, which holds each clip until `answer`. */
	function startDictating() {
		const heard: string[] = [];
		const cancelled: string[] = [];
		const answers: (() => void)[] = [];
		const clips = createPhoneClips({
			status: async () => ({ kind: "ready" }),
			transcribe: ({ audio }) => new Promise(answer => {
				heard.push(audio);
				answers.push(() => answer(words));
			}),
			cancel: id => void cancelled.push(id),
		});
		return { ...start({ clips }), heard, cancelled, answers };
	}

	async function send(client: Awaited<ReturnType<typeof connect>>, bytes: Uint8Array): Promise<string> {
		const { result } = await client.ask("startClip", { size: bytes.length }) as { result: { id: string } };
		for (let offset = 0; offset < bytes.length; offset += UPLOAD_PART_BYTES) {
			expect(await client.ask("clipPart", { id: result.id, offset, data: b64(bytes.slice(offset, offset + UPLOAD_PART_BYTES)) })).toMatchObject({ result: null });
		}
		return result.id;
	}

	test("a clip larger than a message comes whole, other requests are answered while it is read, and its words come back", async () => {
		const started = startDictating();
		const client = await connect(started.socketUrl, scan(started));
		const bytes = Uint8Array.from({ length: UPLOAD_PART_BYTES * 2 + 10 }, (_, index) => index % 251);
		const id = await send(client, bytes);
		const answer = client.ask("finishClip", id);
		expect(await client.ask("readPermissions")).toMatchObject({ result: {} });
		expect(started.heard).toEqual([Buffer.from(bytes).toString("base64")]);
		started.answers[0]!();
		expect(await answer).toMatchObject({ result: words });
		expect(await client.ask("dropClip", id)).toMatchObject({ result: null });
		expect(started.cancelled).toEqual([]);
	});

	test("a phone that drops its clip, or is removed, ends the work on it", async () => {
		const started = startDictating();
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		const first = await send(client, new Uint8Array(4));
		client.socket.send(client.channel!.seal({ id: 900, method: "finishClip", params: first }));
		await client.ask("dropClip", first);
		expect(started.cancelled).toEqual([first]);
		const second = await send(client, new Uint8Array(4));
		client.socket.send(client.channel!.seal({ id: 901, method: "finishClip", params: second }));
		// Answered after the request above was taken.
		await client.ask("readPermissions");
		started.bridge.revoke(held.deviceId);
		await client.ended;
		while (started.cancelled.length < 2) await Bun.sleep(5);
		expect(started.cancelled).toEqual([first, second]);
	});

	test("a bridge with no clip store says that dictation is not available", async () => {
		const started = start();
		const client = await connect(started.socketUrl, scan(started));
		expect(await client.ask("startClip", { size: 4 })).toMatchObject({ error: "Dictation is not available on this desktop." });
	});
});

describe("the home-screen app's handover (issue 860)", () => {
	/** A paired phone, and what its home-screen app holds once opened with the code the phone asked for. */
	async function handedOver() {
		const started = start();
		const held = scan(started);
		const browser = await connect(started.socketUrl, held, { name: "iPhone" });
		const { result } = await browser.ask("newAppCode") as { result: { deviceId: string; token: string; expiresIn: number } };
		const app: Pairing = { ...held, phoneKeys: nacl.box.keyPair(), deviceId: result.deviceId, token: result.token };
		return { started, held, browser, app, code: result };
	}

	test("the code pairs the app as its own phone while the browser stays, and revoking either leaves the other", async () => {
		const { started, held, browser, app } = await handedOver();
		const opened = await connect(started.socketUrl, app, { name: "iPhone app" });
		expect(opened.readyAnswer).toEqual({ t: "ready" });
		expect(started.pairing.list().map(phone => phone.name)).toEqual(["iPhone", "iPhone app"]);
		expect(await browser.ask("listTerminals")).toMatchObject({ result: [] });
		started.bridge.revoke(held.deviceId);
		expect(await opened.ask("listTerminals")).toMatchObject({ result: [] });
		opened.socket.close();
		expect((await connect(started.socketUrl, app)).readyAnswer).toEqual({ t: "ready" });
	});

	test("the code is refused once used, once old, and once its phone is revoked, and is never logged", async () => {
		const used = await handedOver();
		await connect(used.started.socketUrl, used.app);
		expect((await connect(used.started.socketUrl, { ...used.app, phoneKeys: nacl.box.keyPair() })).welcome).toEqual({ t: "refused", revoked: false });

		const old = await handedOver();
		clock += old.code.expiresIn;
		expect((await connect(old.started.socketUrl, old.app)).welcome).toEqual({ t: "refused", revoked: false });

		const revoked = await handedOver();
		revoked.started.bridge.revoke(revoked.held.deviceId);
		expect((await connect(revoked.started.socketUrl, revoked.app)).welcome).toEqual({ t: "refused", revoked: false });
		for (const { started, code } of [used, old, revoked]) expect(started.logged.join("\n")).not.toContain(code.token);
	});

	test("the phone revoked between the app's hello and its ready leaves the app unpaired", async () => {
		const { started, held, app } = await handedOver();
		const opened = await connect(started.socketUrl, app, { ready: false });
		started.bridge.revoke(held.deviceId);
		opened.socket.send(opened.channel!.seal({ t: "ready" }));
		expect(await opened.read()).toEqual({ t: "refused" });
		expect(started.pairing.list()).toEqual([]);
	});

	test("the code never shows on the public offer", async () => {
		const { started, code } = await handedOver();
		started.bridge.newOffer();
		const text = await (await fetch(`${started.origin}/offer`)).text();
		for (const secret of [code.deviceId, code.token]) expect(text).not.toContain(secret);
	});

	test("an app the code made is refused a code of its own, while the tab paired by the desktop's code still gets one", async () => {
		const { started, held, browser, app } = await handedOver();
		const opened = await connect(started.socketUrl, app, { name: "iPhone app" });
		expect(await opened.ask("newAppCode")).toMatchObject({ error: expect.stringContaining("newAppCode is not allowed from a home-screen app") });
		expect(started.pairing.list().map(phone => [phone.name, phone.addedFrom])).toEqual([["iPhone", undefined], ["iPhone app", "iPhone"]]);
		expect(await browser.ask("newAppCode")).toMatchObject({ result: { deviceId: expect.any(String), token: expect.any(String) } });
		expect(started.pairing.device(app.deviceId)?.from).toEqual({ id: held.deviceId, name: "iPhone" });
	});

	test("a phone removed behind the bridge's back is refused a code, and none is made", async () => {
		const { started, held, browser } = await handedOver();
		started.pairing.revoke(held.deviceId);
		expect(await browser.ask("newAppCode")).toMatchObject({ error: "This phone is not connected. Connect again." });
	});
});

describe("the log of refusals (issue 860)", () => {
	test("says once why a known phone was refused, by its name and the start of its id, with no token or key", async () => {
		const started = start();
		const held = scan(started);
		(await connect(started.socketUrl, held, { name: "iPhone" })).socket.close();
		const id = held.deviceId.slice(0, 6);
		const wiped = { ...held, phoneKeys: nacl.box.keyPair() };
		await connect(started.socketUrl, wiped, { name: "Someone else" });
		await connect(started.socketUrl, wiped);
		await connect(started.socketUrl, { ...held, token: "wrong-token" });
		started.bridge.revoke(held.deviceId);
		await connect(started.socketUrl, held);
		expect(started.logged.slice(1)).toEqual([
			`Refused the paired phone "iPhone" (id ${id}): its key is not the one it paired with, as after the phone lost what it had saved.`,
			`Refused the paired phone "iPhone" (id ${id}): its token is not the one it paired with.`,
			`Refused a removed phone (id ${id}): it was removed in Settings, Phone.`,
		]);
		const text = started.logged.join("\n");
		for (const secret of [held.token, "wrong-token", b64(held.phoneKeys.publicKey), b64(wiped.phoneKeys.publicKey), b64(held.desktopKey)]) expect(text).not.toContain(secret);
	});

	test("a phone this desktop never knew is not logged", async () => {
		const started = start();
		await connect(started.socketUrl, { ...scan(started), deviceId: "nobody" });
		expect(started.logged).toHaveLength(1);
	});
});

describe("Clean up merged from a phone, queued on the desktop (issue 1346)", () => {
	const repository = "/work/sample";
	const request = { repository, worktrees: [{ path: "/work/sample-worktrees/a", preview: "p1" }, { path: "/work/sample-worktrees/b", preview: "p2" }] };
	const result = (value: unknown) => (value as { result: unknown }).result;
	const active = (value: unknown) => (result(value) as { active: unknown[] }).active;

	/** A bridge over the app's queue, whose removals wait until the test lets each go. */
	function queued() {
		const finish: (() => void)[] = [];
		const applied: string[] = [];
		let pairing: PhonePairing;
		let bridge: PhoneBridge;
		const removals = createRemovals({
			apply: ({ path }) => new Promise(done => {
				applied.push(path);
				finish.push(() => done({ outcome: "removed", review: null }));
			}),
			mayDeleteReview: () => false,
			paired: id => pairing.device(id) !== null,
			whyStopped: () => pairing.permissions().removal ? null : PERMISSION_REFUSED.removal,
			describe: async () => null,
			settled: () => undefined,
			tellWindow: () => undefined,
			tellPhones: () => bridge.removalsChanged(),
		});
		const serve = (kept?: PhonePairing) => {
			const started = start({ removals, ...(kept && { pairing: kept }) });
			({ bridge, pairing } = started);
			return started;
		};
		return { removals, applied, serve, end: async () => (await until(() => finish.length > 0), finish.shift()!(), flush()) };
	}

	test("each phone is told and reads what waits, and only the phone that asked gets the end", async () => {
		const queue = queued();
		const started = queue.serve();
		started.pairing.setPermission("removal", true);
		const one = await connect(started.socketUrl, scan(started));
		const two = await connect(started.socketUrl, scan(started));
		expect(result(await one.ask("startRemovals", request))).toEqual({ outcome: "started" });
		expect(active(await two.ask("readRemovals"))).toHaveLength(2);
		expect(eventsIn(two).some(event => (event as { event: string }).event === "removalsChanged")).toBe(true);
		await queue.end();
		await queue.end();
		await until(async () => active(await one.ask("readRemovals")).length === 0);
		const ended = (value: unknown) => (result(value) as { ended: { id: string; removed: number }[] }).ended;
		expect(ended(await two.ask("readRemovals"))).toEqual([]);
		const [end] = ended(await one.ask("readRemovals"));
		expect(end).toMatchObject({ removed: 2, failures: [] });
		await one.ask("dismissRemovals", end!.id);
		expect(ended(await one.ask("readRemovals"))).toEqual([]);
	});

	test("with the permission off nothing is queued", async () => {
		const queue = queued();
		const started = queue.serve();
		started.pairing.setPermission("removal", false);
		const client = await connect(started.socketUrl, scan(started));
		expect(await client.ask("startRemovals", request)).toMatchObject({ error: PERMISSION_REFUSED.removal });
		expect(queue.applied).toEqual([]);
	});

	test("a run goes on while the bridge is stopped, and the phone reads its end from the next bridge", async () => {
		const queue = queued();
		const first = queue.serve();
		first.pairing.setPermission("removal", true);
		const held = scan(first);
		const client = await connect(first.socketUrl, held);
		await client.ask("startRemovals", request);
		first.bridge.stop();
		await queue.end();
		await queue.end();
		expect(queue.applied).toEqual(request.worktrees.map(worktree => worktree.path));
		const second = queue.serve(first.pairing);
		const again = await connect(second.socketUrl, held);
		expect(result(await again.ask("readRemovals"))).toMatchObject({ active: [], ended: [{ removed: 2 }] });
	});

	test("removing the phone ends what has not started", async () => {
		const queue = queued();
		const started = queue.serve();
		started.pairing.setPermission("removal", true);
		const held = scan(started);
		const client = await connect(started.socketUrl, held);
		await client.ask("startRemovals", request);
		started.bridge.revoke(held.deviceId);
		await queue.end();
		expect(queue.applied).toEqual([request.worktrees[0]!.path]);
		expect(queue.removals.read(held.deviceId)).toEqual({ active: [], ended: [] });
	});
});
