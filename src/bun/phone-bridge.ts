import type { ServerWebSocket } from "bun";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import type { NetworkInterfaceInfo } from "node:os";
import { join, relative, sep } from "node:path";
import nacl from "tweetnacl";
import type { Engine } from "../shared/engine";
import { messageOf } from "../shared/error-message";
import { PHONE_METHODS, type PhoneEngineMethod, type PhoneEventName, type PhoneEvents, isPhoneMethod } from "../shared/phone/methods";
import { offerLink } from "../shared/phone/offer";
import {
	HELLO_TIMEOUT_MS, MAX_MESSAGE_BYTES, MAX_READS_IN_FLIGHT, PHONE_CLOSE, PHONE_PORT, PHONE_SOCKET_PATH, type PhoneAnswer, type PhoneRequest, parseRequest,
} from "../shared/phone/protocol";
import {
	type Channel, type HelloFrame, createChannel, makeRefusal, makeWelcome, openHello, readHelloFrame,
} from "../shared/phone/secure-channel";
import type { PhoneBridgeStatus, PhoneOffer } from "../shared/phone/settings";
import type { PhonePairing } from "./phone-pairing";

/**
 * The phone bridge (see docs/phone.md): an http server for the built phone
 * page and a WebSocket beside it, on one LAN address, through which paired
 * phones call a few of the main process's own handlers. It takes those
 * handlers as a table and imports nothing of Electrobun, so it runs in a test
 * on its own.
 *
 * A socket must say hello within a few seconds, in the encrypted form of
 * src/shared/phone/secure-channel.ts, and then `ready` in the session it
 * opened. Only then does it count as a phone: an unused offer is spent, the
 * phone is connected, and its calls are answered. Every method off the
 * allowlist (src/shared/phone/methods.ts) is refused.
 */

/** The main process's handler for each phone method, called with the request's params, already checked (src/shared/phone/methods.ts). */
export type PhoneHandlers = {
	[Method in PhoneEngineMethod]: (params: Parameters<Engine[Method]>[0]) => Promise<Awaited<ReturnType<Engine[Method]>>>;
};

export interface PhoneBridgeOptions {
	/** The one address to bind. Never every address. */
	host: string;
	/** PHONE_PORT in the app, 0 for a free port in a test. */
	port?: number;
	/** The built phone page: index.html, its assets, and phone-build.json. */
	pageFolder: string;
	handlers: PhoneHandlers;
	/** Where the one line "Phone bridge on at host:port." goes. No link, token, or key is ever written. */
	log: (text: string) => void;
	/** The build the page must be of. By default, what the page folder's phone-build.json says. */
	build?: string;
	helloTimeoutMs?: number;
	/** The desktop's keys, devices, and offer. */
	pairing: PhonePairing;
	/** A phone connected, disconnected, paired, or was removed. */
	onChange?: () => void;
}

export interface PhoneBridge {
	host: string;
	port: number;
	/** The pairing link and when it stops working. Makes a new offer and voids the one before. */
	newOffer(): PhoneOffer;
	/** Ids of the phones connected now. */
	connectedIds(): Set<string>;
	/** Pass an event on to every paired phone. A socket still pairing never gets one. */
	send<Name extends PhoneEventName>(event: Name, data: PhoneEvents[Name]): void;
	/** Remove a phone: tell it, close its socket, and forget its token. False when it is not a device. */
	revoke(id: string): boolean;
	/** Stop listening and let every phone go. */
	stop(): void;
}

/** Sockets that may wait for ready at once. */
const MAX_WAITING = 4;

/**
 * Interfaces of containers, virtual machines, VPNs and the system's own links, which a phone on the Wi-Fi cannot
 * reach, by the start of their name in lower case.
 */
const VIRTUAL_INTERFACES = [
	"docker", "br-", "veth", "vethernet", "virbr", "vmnet", "vboxnet", "podman", "cni", "lxc", "lxd",
	"tailscale", "utun", "tun", "tap", "wg", "zt", "bridge", "awdl", "llw", "anpi", "ham",
];

/** The first non-internal IPv4 address of an interface that is not virtual, or null. */
function lanAddress(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>): string | null {
	for (const [name, cards] of Object.entries(interfaces)) {
		const lower = name.toLowerCase();
		if (VIRTUAL_INTERFACES.some(prefix => lower.startsWith(prefix))) continue;
		const card = cards?.find(each => each.family === "IPv4" && !each.internal);
		if (card) return card.address;
	}
	return null;
}

/**
 * The address to bind: TIMBER_PHONE_HOST when set, or else the first
 * non-internal IPv4 address of an interface that is not virtual. A
 * TIMBER_PHONE_HOST is taken only when it is exactly one of this computer's
 * addresses, so no spelling of every address (`0`, `0x0`, `::0`) gets
 * through.
 */
export function phoneHost(
	environment: Record<string, string | undefined>,
	interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
): { ok: true; host: string } | { ok: false; reason: string } {
	const named = environment.TIMBER_PHONE_HOST?.trim();
	if (named) {
		const addresses = Object.values(interfaces).flatMap(cards => (cards ?? []).map(card => card.address));
		if (addresses.includes(named)) return { ok: true, host: named };
		const example = lanAddress(interfaces) ?? addresses[0] ?? "192.168.1.20";
		return { ok: false, reason: `TIMBER_PHONE_HOST is ${named}, which is not an address of this computer. Name one of its addresses, such as ${example}.` };
	}
	const found = lanAddress(interfaces);
	return found === null
		? { ok: false, reason: "This computer has no LAN address. Join a Wi-Fi or set TIMBER_PHONE_HOST." }
		: { ok: true, host: found };
}

/** What the desktop says about its bridge: running at an address, or off with the reason, if any. */
export function bridgeStatus(
	pairing: Pick<PhonePairing, "enabled" | "problem" | "fingerprint">,
	bridge: Pick<PhoneBridge, "host" | "port"> | null,
	startProblem: string | null,
): PhoneBridgeStatus {
	if (bridge === null) return { enabled: pairing.enabled(), running: false, address: null, problem: pairing.problem() ?? startProblem, fingerprint: null };
	return { enabled: pairing.enabled(), running: true, address: `${bridge.host}:${bridge.port}`, problem: null, fingerprint: pairing.fingerprint() };
}

/**
 * Starts a bridge on the host `phoneHost` chose: the bridge, or the problem. A bridge that throws is also told
 * through `warn`; a host with no address only says why in the status.
 */
export function startedBridge(
	host: ReturnType<typeof phoneHost>,
	start: (host: string) => PhoneBridge,
	warn: (text: string) => void,
): { bridge: PhoneBridge } | { problem: string } {
	if (!host.ok) return { problem: host.reason };
	try {
		return { bridge: start(host.host) };
	} catch (error) {
		const problem = messageOf(error);
		warn(`The phone bridge is off: ${problem}`);
		return { problem };
	}
}

/** Throws when the table holds a method off the allowlist, or one that writes. */
export function checkHandlers(handlers: PhoneHandlers, methods: Record<string, { writes: boolean }> = PHONE_METHODS): void {
	for (const name of Object.keys(handlers)) {
		if (name === "hello" || !Object.hasOwn(methods, name)) throw new Error(`${name} is not on the phone allowlist.`);
		if (methods[name]!.writes) throw new Error(`${name} writes. A phone may only read until the issue that needs writes adds it.`);
	}
	for (const name of Object.keys(methods)) {
		if (name !== "hello" && !Object.hasOwn(handlers, name)) throw new Error(`${name} is on the phone allowlist but has no handler.`);
	}
}

const CONTENT_TYPES: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json",
	".png": "image/png",
	".svg": "image/svg+xml",
	".woff2": "font/woff2",
};

/** Every file of the page folder by the URL path it is served at. Only these are ever served. */
function pageFiles(folder: string): Map<string, string> {
	if (!existsSync(join(folder, "index.html"))) throw new Error(`The phone page is not built: ${folder} has no index.html. Run bun run build:phone.`);
	const files = new Map<string, string>();
	const walk = (directory: string) => {
		for (const entry of readdirSync(directory)) {
			const path = join(directory, entry);
			if (statSync(path).isDirectory()) walk(path);
			else files.set(`/${relative(folder, path).split(sep).join("/")}`, path);
		}
	};
	walk(folder);
	files.set("/", join(folder, "index.html"));
	return files;
}

function pageBuild(folder: string): string {
	try {
		const { build } = JSON.parse(readFileSync(join(folder, "phone-build.json"), "utf8")) as { build?: unknown };
		if (typeof build === "string") return build;
	} catch {
		// Said below.
	}
	throw new Error(`The phone page in ${folder} has no phone-build.json. Run bun run build:phone.`);
}


const MAX_NAME = 40;

/** A phone's own name for itself: no control characters, at most 40 characters, "Phone" when nothing is left. */
function cleanName(name: string): string {
	const printable = [...name].filter(character => {
		const code = character.codePointAt(0)!;
		return code > 0x1f && (code < 0x7f || code > 0x9f);
	});
	const cleaned = printable.join("").trim().slice(0, MAX_NAME).trim();
	return cleaned === "" ? "Phone" : cleaned;
}

interface SocketState {
	stage: "waiting" | "welcomed" | "paired";
	timer: ReturnType<typeof setTimeout> | null;
	deviceId: string;
	name: string;
	token: string;
	frame: HelloFrame | null;
	channel: Channel | null;
}

type Socket = ServerWebSocket<SocketState>;

/** Why a request's params were refused: the reader's own reason, or a plain one. */
const refusal = (params: { ok: false; reason?: string }, method: string): string => params.reason ?? `${method} was asked with what it does not take.`;

export function startPhoneBridge(options: PhoneBridgeOptions): PhoneBridge {
	const { host, port = PHONE_PORT, pageFolder, handlers, log, helloTimeoutMs = HELLO_TIMEOUT_MS, pairing, onChange } = options;
	checkHandlers(handlers);
	const files = pageFiles(pageFolder);
	const build = options.build ?? pageBuild(pageFolder);

	const connected = new Map<string, Socket>();
	const waiting = new Set<Socket>();
	let stopped = false;
	/** Reads in flight, by method and params, so the same read asked again while it runs shares it. */
	const inFlight = new Map<string, Promise<unknown>>();
	/**
	 * Reads asked for and not answered yet, shared ones included, over every socket: a handler runs on after its
	 * socket closes, so a phone that pairs again does not start afresh.
	 */
	let reads = 0;

	const changed = () => {
		if (!stopped) onChange?.();
	};
	const sendSealed = (socket: Socket, payload: unknown) => {
		if (socket.data.channel) socket.send(socket.data.channel.seal(payload));
	};

	function call(method: PhoneEngineMethod, params: unknown): Promise<unknown> {
		const handler = handlers[method] as (params: unknown) => Promise<unknown>;
		if (PHONE_METHODS[method].writes) return handler(params);
		const key = `${method}\0${JSON.stringify(params) ?? ""}`;
		const running = inFlight.get(key);
		if (running) return running;
		const started = handler(params).finally(() => inFlight.delete(key));
		inFlight.set(key, started);
		return started;
	}

	/** Records when a phone was last seen. A failed save is told and does not stop the connection. */
	function touch(id: string): void {
		try {
			pairing.touch(id);
		} catch (error) {
			console.warn(`Timber could not save when a phone was last seen: ${messageOf(error)}`);
		}
	}

	/** The first frame: who it says it is, looked up before any box is opened. */
	function hello(socket: Socket, text: string): void {
		const frame = readHelloFrame(text);
		// A page of an older build says hello another way. It reloads on this code.
		if (frame === null) return socket.close(PHONE_CLOSE.stale, "This page is of another build.");
		const known = pairing.device(frame.deviceId);
		const removed = pairing.revokedDevice(frame.deviceId);
		const pending = pairing.offerFor(frame.deviceId);
		const phoneKey = known?.phoneKey ?? removed?.phoneKey;
		// Another key under a known id, as a second phone on a used code has, is a stranger and is told like one.
		const stranger = phoneKey === undefined ? pending === null : !nacl.verify(phoneKey, frame.phoneKey);
		const secret = pairing.secretKey();
		const inner = openHello(frame, secret);
		if (inner === null) return socket.close(PHONE_CLOSE.refused, "Timber could not read this hello.");
		const refuse = (revoked: boolean) => {
			socket.send(makeRefusal({ phoneKey: frame.phoneKey, desktopSecret: secret, echo: inner.session, revoked }));
			socket.close(PHONE_CLOSE.refused, "Timber refused this phone.");
		};
		// The box opened, so the sender holds the key from the code: it is told the code is of no use. Never a removal.
		if (stranger) return refuse(false);
		if (known === null && removed !== undefined && removed !== null) return refuse(true);
		const tokenGood = known !== null ? pairing.tokenMatches(known.id, inner.token) : pending !== null && pairing.offerTokenMatches(pending, inner.token);
		if (!tokenGood) return refuse(false);
		const stale = inner.build !== build;
		const welcome = makeWelcome({ phoneKey: frame.phoneKey, desktopSecret: secret, echo: inner.session, build, stale });
		socket.send(welcome.frame);
		if (stale) return socket.close(PHONE_CLOSE.stale, "This page is of another build.");
		socket.data.stage = "welcomed";
		socket.data.deviceId = frame.deviceId;
		socket.data.name = cleanName(inner.name);
		socket.data.token = inner.token;
		socket.data.frame = frame;
		socket.data.channel = createChannel(welcome.session, inner.session, "desktop");
	}

	/** The phone's first session frame: only now does the socket count as a phone. */
	function ready(socket: Socket, payload: unknown): void {
		const frame = socket.data.frame!;
		if (typeof payload !== "object" || payload === null || (payload as { t?: unknown }).t !== "ready") {
			return socket.close(PHONE_CLOSE.badMessage, "Say ready first.");
		}
		const id = socket.data.deviceId;
		let device = pairing.device(id);
		if (device === null) {
			try {
				device = pairing.acceptOffer(id, frame.phoneKey, socket.data.name, socket.data.token);
			} catch (error) {
				// The device could not be saved, so the phone is not paired. The offer stays for another try.
				console.warn(`Timber could not save a phone's pairing: ${messageOf(error)}`);
				sendSealed(socket, { t: "refused" });
				return socket.close(PHONE_CLOSE.refused, "Timber could not save this pairing.");
			}
		}
		// The offer may have been spent by another phone while this one waited.
		else if (!nacl.verify(device.phoneKey, frame.phoneKey)) device = null;
		if (device === null) {
			sendSealed(socket, { t: "refused" });
			return socket.close(PHONE_CLOSE.refused, "This code was used or is too old.");
		}
		waiting.delete(socket);
		if (socket.data.timer) clearTimeout(socket.data.timer);
		socket.data.stage = "paired";
		const before = connected.get(id);
		connected.set(id, socket);
		if (before && before !== socket) before.close(PHONE_CLOSE.replaced, "This phone connected again.");
		touch(id);
		sendSealed(socket, { t: "ready" });
		changed();
	}

	async function answer(socket: Socket, request: PhoneRequest): Promise<void> {
		const method = request.method;
		const reply = (message: PhoneAnswer) => sendSealed(socket, message);
		if (!isPhoneMethod(method) || method === "hello") {
			reply({ id: request.id, error: method === "hello" ? "This phone is paired already." : `${method} is not allowed from a phone.` });
			return;
		}
		const params = PHONE_METHODS[method].params(request.params);
		if (!params.ok) {
			reply({ id: request.id, error: refusal(params, method) });
			return;
		}
		if (reads >= MAX_READS_IN_FLIGHT) {
			reply({ id: request.id, error: "Timber is busy with this phone's other reads. Try again in a moment." });
			return;
		}
		reads += 1;
		try {
			reply({ id: request.id, result: await call(method, params.value) });
		} catch (error) {
			reply({ id: request.id, error: messageOf(error) });
		} finally {
			reads -= 1;
		}
	}

	let server: ReturnType<typeof Bun.serve<SocketState>>;
	try {
		server = Bun.serve<SocketState>({
			hostname: host,
			port,
			fetch(request, server) {
				const url = new URL(request.url);
				if (url.pathname === PHONE_SOCKET_PATH) {
					const data: SocketState = { stage: "waiting", timer: null, deviceId: "", name: "", token: "", frame: null, channel: null };
					if (server.upgrade(request, { data })) return undefined;
					return new Response("Expected a WebSocket.", { status: 400 });
				}
				const file = request.method === "GET" ? files.get(url.pathname) : undefined;
				if (file === undefined) return new Response("Not found.", { status: 404 });
				const extension = file.slice(file.lastIndexOf("."));
				const headers: Record<string, string> = { "content-type": CONTENT_TYPES[extension] ?? "application/octet-stream", "x-content-type-options": "nosniff" };
				if (extension === ".html") headers["cache-control"] = "no-store";
				return new Response(Bun.file(file), { headers });
			},
			websocket: {
				maxPayloadLength: MAX_MESSAGE_BYTES,
				open(socket) {
					if (waiting.size >= MAX_WAITING) {
						socket.close(PHONE_CLOSE.busy, "Too many phones are pairing.");
						return;
					}
					waiting.add(socket);
					socket.data.timer = setTimeout(() => socket.close(PHONE_CLOSE.lateHello, "No hello in time."), helloTimeoutMs);
				},
				message(socket, message) {
					if (typeof message !== "string") return void socket.close(PHONE_CLOSE.badMessage, "That is not a message.");
					const { stage } = socket.data;
					if (stage === "waiting") return hello(socket, message);
					const payload = socket.data.channel!.open(message);
					if (payload === null) return void socket.close(PHONE_CLOSE.badMessage, "That message did not open.");
					if (stage === "welcomed") return ready(socket, payload);
					const request = parseRequest(JSON.stringify(payload));
					if (request === null) return void socket.close(PHONE_CLOSE.badMessage, "That is not a request.");
					void answer(socket, request);
				},
				close(socket) {
					waiting.delete(socket);
					if (socket.data.timer) clearTimeout(socket.data.timer);
					if (connected.get(socket.data.deviceId) === socket) {
						connected.delete(socket.data.deviceId);
						touch(socket.data.deviceId);
						changed();
					}
				},
			},
		});
	} catch (error) {
		if ((error as { code?: string }).code === "EADDRINUSE") throw new Error(`Port ${port} is in use by another program.`);
		throw error;
	}

	const boundPort = server.port ?? port;
	log(`Phone bridge on at ${host}:${boundPort}.`);

	return {
		host,
		port: boundPort,
		newOffer() {
			const made = pairing.newOffer();
			return { link: offerLink(host, boundPort, made), expiresAt: made.expiresAt };
		},
		connectedIds: () => new Set(connected.keys()),
		send(event, data) {
			for (const socket of connected.values()) sendSealed(socket, { event, data });
		},
		revoke(id) {
			const socket = connected.get(id);
			if (!pairing.revoke(id)) return false;
			if (socket) {
				sendSealed(socket, { t: "revoked" });
				socket.close(PHONE_CLOSE.revoked, "This phone was removed.");
			}
			changed();
			return true;
		},
		stop() {
			stopped = true;
			for (const socket of waiting) if (socket.data.timer) clearTimeout(socket.data.timer);
			waiting.clear();
			for (const id of connected.keys()) touch(id);
			connected.clear();
			server.stop(true);
		},
	};
}
