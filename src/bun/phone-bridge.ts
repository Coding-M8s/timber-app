import type { ServerWebSocket } from "bun";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import type { NetworkInterfaceInfo } from "node:os";
import { join, relative, sep } from "node:path";
import { renderUnicodeCompact } from "uqr";
import type { Engine } from "../shared/engine";
import { messageOf } from "../shared/error-message";
import { PHONE_METHODS, type PhoneEngineMethod, isPhoneMethod } from "../shared/phone/methods";
import { pairingLink } from "../shared/phone/pairing-link";
import {
	HELLO_TIMEOUT_MS, MAX_MESSAGE_BYTES, PHONE_CLOSE, PHONE_PORT, PHONE_SOCKET_PATH, type PhoneAnswer, type PhoneRequest, parseRequest, readHelloParams,
} from "../shared/phone/protocol";

/**
 * The phone bridge (see docs/phone.md): an http server for the built phone
 * page and a WebSocket beside it, on one LAN address, through which a phone
 * calls a few of the main process's own handlers. It takes those handlers as
 * a table and imports nothing of Electrobun, so it runs in a test on its own.
 *
 * A socket must say `hello` with the token first, within a few seconds. One
 * phone is let in at a time: a new hello with the token lets the old one go.
 * Every method off the allowlist (src/shared/phone/methods.ts) is refused.
 */

/** The main process's handler for each phone method, called with the request's params. */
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
	/** Where the link and QR code are printed, once. The only place the token is written. */
	log: (text: string) => void;
	/** The build the page must be of. By default, what the page folder's phone-build.json says. */
	build?: string;
	helloTimeoutMs?: number;
	/** The token, for a test that starts the bridge again as the same desktop. A new random one by default. */
	token?: string;
}

export interface PhoneBridge {
	/** The pairing link, with the token. */
	url: string;
	/** Whether a phone has said hello and is still there. */
	connected(): boolean;
	/** Stop listening and let every phone go. */
	stop(): void;
}

/** Sockets that may wait for hello at once. */
const MAX_WAITING = 4;

/**
 * Interfaces of containers, virtual machines, VPNs and the system's own links, which a phone on the Wi-Fi cannot
 * reach, by the start of their name in lower case.
 */
const VIRTUAL_INTERFACES = [
	"docker", "br-", "veth", "vethernet", "virbr", "vmnet", "vboxnet", "podman", "cni", "lxc", "lxd",
	"tailscale", "utun", "tun", "tap", "wg", "zt", "bridge", "awdl", "llw", "anpi", "ham",
];

export function bridgeWanted(environment: Record<string, string | undefined>): boolean {
	return environment.TIMBER_PHONE_BRIDGE === "1";
}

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

/** Throws when the table holds a method off the allowlist, or one that writes. */
export function checkHandlers(handlers: PhoneHandlers, methods: Record<string, { writes: boolean }> = PHONE_METHODS): void {
	for (const name of Object.keys(handlers)) {
		if (name === "hello" || !Object.hasOwn(methods, name)) throw new Error(`${name} is not on the phone allowlist.`);
		if (methods[name]!.writes) throw new Error(`${name} writes, and a phone may only read until secure pairing.`);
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

/** The same digest length for any two tokens, so the comparison takes the same time whatever was sent. */
const digest = (text: string) => createHash("sha256").update(text).digest();

interface SocketState {
	paired: boolean;
	timer: ReturnType<typeof setTimeout> | null;
}

export function startPhoneBridge(options: PhoneBridgeOptions): PhoneBridge {
	const { host, port = PHONE_PORT, pageFolder, handlers, log, helloTimeoutMs = HELLO_TIMEOUT_MS } = options;
	checkHandlers(handlers);
	const files = pageFiles(pageFolder);
	const build = options.build ?? pageBuild(pageFolder);
	const token = options.token ?? randomBytes(32).toString("base64url");
	const tokenDigest = digest(token);

	let phone: ServerWebSocket<SocketState> | null = null;
	const waiting = new Set<ServerWebSocket<SocketState>>();
	/** Reads in flight, by method and params, so the same read asked again while it runs shares it. */
	const inFlight = new Map<string, Promise<unknown>>();

	const send = (socket: ServerWebSocket<SocketState>, answer: PhoneAnswer) => socket.send(JSON.stringify(answer));
	const refuse = (socket: ServerWebSocket<SocketState>, id: number, error: string, code: number) => {
		send(socket, { id, error });
		socket.close(code, error);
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

	function hello(socket: ServerWebSocket<SocketState>, request: PhoneRequest): void {
		if (request.method !== "hello") return refuse(socket, request.id, "Say hello with the pairing code first.", PHONE_CLOSE.refused);
		const params = readHelloParams(request.params) ?? { token: "", build: "" };
		if (!timingSafeEqual(digest(params.token), tokenDigest)) return refuse(socket, request.id, "Timber refused this pairing code.", PHONE_CLOSE.refused);
		if (params.build !== build) {
			send(socket, { id: request.id, result: { build, stale: true } });
			socket.close(PHONE_CLOSE.stale, "This page is of another build.");
			return;
		}
		waiting.delete(socket);
		if (socket.data.timer) clearTimeout(socket.data.timer);
		socket.data.paired = true;
		if (phone && phone !== socket) phone.close(PHONE_CLOSE.replaced, "Another phone paired.");
		phone = socket;
		send(socket, { id: request.id, result: { build, stale: false } });
	}

	async function answer(socket: ServerWebSocket<SocketState>, request: PhoneRequest): Promise<void> {
		const method = request.method;
		if (!isPhoneMethod(method) || method === "hello") {
			send(socket, { id: request.id, error: method === "hello" ? "This phone is paired already." : `${method} is not allowed from a phone.` });
			return;
		}
		try {
			send(socket, { id: request.id, result: await call(method, request.params) });
		} catch (error) {
			send(socket, { id: request.id, error: messageOf(error) });
		}
	}

	const server = Bun.serve<SocketState>({
		hostname: host,
		port,
		fetch(request, server) {
			const url = new URL(request.url);
			if (url.pathname === PHONE_SOCKET_PATH) {
				if (server.upgrade(request, { data: { paired: false, timer: null } })) return undefined;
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
				const request = typeof message === "string" ? parseRequest(message) : null;
				if (request === null) {
					socket.close(PHONE_CLOSE.badMessage, "That is not a request.");
					return;
				}
				if (!socket.data.paired) hello(socket, request);
				else void answer(socket, request);
			},
			close(socket) {
				waiting.delete(socket);
				if (socket.data.timer) clearTimeout(socket.data.timer);
				if (phone === socket) phone = null;
			},
		},
	});

	const url = pairingLink(host, server.port ?? port, token);
	log([
		"Phone bridge on. Scan this with your phone's camera, on the same Wi-Fi, or open the link:",
		url,
		renderUnicodeCompact(url, { border: 1 }),
		"Anyone on this Wi-Fi who sees this link can read your workspace. See docs/phone.md.",
	].join("\n"));

	return {
		url,
		connected: () => phone !== null,
		stop() {
			for (const socket of waiting) if (socket.data.timer) clearTimeout(socket.data.timer);
			waiting.clear();
			phone = null;
			server.stop(true);
		},
	};
}
