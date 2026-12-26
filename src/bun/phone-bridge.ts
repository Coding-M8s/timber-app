import type { ServerWebSocket, WebSocketHandler } from "bun";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import type { NetworkInterfaceInfo } from "node:os";
import { join, relative, sep } from "node:path";
import nacl from "tweetnacl";
import type { Engine } from "../shared/engine";
import { messageOf } from "../shared/error-message";
import {
	MAX_SUBSCRIPTIONS, PHONE_METHODS, type AsksAgain, type PhoneBroadcast, type PhoneEngineMethod, type PhoneEvents, type PhoneMethod, type PhoneMethodEntry, type PhoneParams, type PhoneSocketMethod, type PhoneSocketResult,
	type TerminalSubscription, isPhoneMethod, methodAsksAgain,
} from "../shared/phone/methods";
import type { TerminalOutput, TerminalSnapshot } from "../shared/terminal";
import { type AppCode, OFFER_PATH, offerLink, publicOffer, formatCode } from "../shared/phone/offer";
import {
	HELLO_TIMEOUT_MS, MAX_MESSAGE_BYTES, MAX_READS_IN_FLIGHT, PHONE_CLOSE, PHONE_PORT, PHONE_SOCKET_PATH, READS_BUSY, type PhoneAnswer, type PhoneRequest, parseRequest,
} from "../shared/phone/protocol";
import {
	type Channel, type HelloFrame, createChannel, makeRefusal, makeWelcome, openHello, readHelloFrame,
} from "../shared/phone/secure-channel";
import { PERMISSION_REFUSED, type PhoneBridgeStatus, type PhoneOffer, type PhonePermission } from "../shared/phone/settings";
import { type Clock, realClock } from "../shared/clock";
import { FILE_ICONS_PATH } from "../shared/file-icons-path";
import type { PhoneSaveResult } from "../shared/phone/file-saves";
import { type PushState, type PushSubscriptionData } from "../shared/phone/push";
import type { WatchedWorktree } from "../shared/phone/watch-params";
import { type PhoneDevice, type PhonePairing, phonesNotified, sameSubscription } from "./phone-pairing";
import type { PhoneFileSaves } from "./phone-file-saves";
import type { PhoneAttempts } from "./phone-attempts";
import type { PhoneClipStore } from "./phone-clips";
import type { PhoneUploadStore } from "./phone-uploads";
import type { PhoneReportStore } from "./phone-reports";
import type { ProblemReport } from "../shared/phone/reports";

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
 *
 * A phone may follow a few terminals (issue 450). Subscribing answers the
 * scrollback with its `seq`, and every later part appended to it goes to
 * that phone, from the terminal sessions' own tap (`output`), whether or not
 * the window keeps up, since the window's back-pressure is its own. Each
 * phone has its own: while more than `outputLimit` waits to go out on its
 * socket, its parts are dropped, and once the socket is empty again it gets
 * one fresh snapshot marked `reset`. After either snapshot a full-screen
 * program is asked to draw its whole screen again (issue 1123), by one row
 * fewer for a moment. A phone never acknowledges what it drew and never sets a
 * terminal's rows. Turned sideways, it may lend a
 * followed terminal extra columns (`widenTerminal`, issue 862): the terminal is
 * as wide as the widest phone asks, or the window's pane, whichever is more,
 * and the columns go back when the phone gives them up, stops following,
 * disconnects, is removed, or goes quiet (`PHONE_IDLE_SECONDS`). With the
 * switch for it on, a phone has the session at its own width instead (issue
 * 1161): the narrowest of such phones decides, wider or narrower than the
 * window, so two of them never pull it to and fro. Once the person uses the
 * session on the desktop (`takeBack`) every phone's fit is over, and only a
 * person's act on a phone takes the width again, never a new measure.
 *
 * A phone may attach files (issue 866): its calls are answered here, at once,
 * from the store (./phone-uploads.ts), and only while this socket is the one
 * the phone is connected on and the phone is still paired, so a call queued
 * behind a removal does nothing. A socket's closing drops the files it began
 * that are not whole; finished ones wait for the phone to come back.
 */

/**
 * How long a phone's socket may say nothing before Bun closes it, in seconds. Bun pings a quiet client shortly before
 * this runs out (`sendPings`, on by default) and a live phone answers on its own, so only a phone that vanished (no
 * network, a sleeping browser) is let go, and its lent columns with it.
 */
export const PHONE_IDLE_SECONDS = 60;

/**
 * The main process's handler for each phone method, called with the request's params, already checked
 * (src/shared/phone/methods.ts). One with `asksAgain` in `PHONE_METHODS` is given `whyGone` too: why the phone
 * may not go on, because it was removed, its connection was replaced or closed, or the bridge stopped, or else because
 * the entry's permission is now off (`PERMISSION_REFUSED`), or null while it may. With `asksAgain: "paired"`, a
 * connection that was replaced or closed is no reason.
 */
export type PhoneHandlers = {
	[Method in PhoneEngineMethod]: (params: PhoneParams<Method>, ...more: Method extends AsksAgain ? [whyGone: () => string | null] : []) => Promise<Awaited<ReturnType<Engine[Method]>>>;
};

/** What the bridge reads of the terminal sessions to answer a subscribe and a size change (see ./terminals.ts). */
export interface PhoneTerminalSource {
	/** The scrollback and the seq of its last part, flushed first. Null for a session that is gone. */
	snapshot(id: string): TerminalSnapshot | null;
	/** The pseudo terminal's size now. Null for a session that is gone. */
	size(id: string): { cols: number; rows: number } | null;
	/** Set the columns phones lend a session (the most any asks), or with null give them back. With `fits` it has exactly these. Nothing for a session that is gone. */
	lend(id: string, cols: number | null, fits?: boolean): void;
	/** Have the session's program draw its whole screen again when it is a full-screen one: the kept text a phone got may start in the middle of the output. */
	redraw(id: string): void;
	/** Why terminals cannot run here, or null where they can. */
	unsupported: string | null;
	/** Whether the desktop's terminals count emoji as today's agents do now (`Preferences.terminalGraphemes`). Left out, they do not. */
	graphemes?(): boolean;
}

/**
 * How much may wait to go out on one phone's socket before its terminal output is dropped for a fresh snapshot:
 * a few snapshots' worth, since one scrollback seals to about 1 MiB, so a snapshot alone never trips it.
 */
export const PHONE_OUTPUT_LIMIT = 4 * 1024 * 1024;

/** How long a phone is given to say whether it shows a session before it is pushed anyway (issue 826). */
export const SHOWN_TIMEOUT_MS = 2_000;

/** How often a phone that fell behind is looked at again for an empty socket, beside Bun's drain. */
const CATCH_UP_MS = 250;

/**
 * How often every paired socket is sent the control frame `{ t: "beat" }` (issue 867). A dropped Wi-Fi sends no close,
 * so the page counts a silence of `SILENCE_MS` (src/phone/socket-engine.ts, two beats and a half) as a lost connection.
 */
export const BEAT_MS = 20_000;

/**
 * A paired socket not heard from for this long is closed. The beat is sent into every socket, which resets Bun's own
 * idle timer, so a dead phone would never be dropped without it. Anything the phone sends, a message or the answer to
 * the ping that goes with each beat, counts as hearing it: a quiet phone that is alive answers the ping by itself.
 */
export const DEAD_MS = 120_000;

/**
 * The desktop's watches on the worktrees phones show (src/bun/worktree-edits.ts). Each socket is an owner of its own;
 * `want` answers once the watch runs or could not start, and a null place stops what that owner watched.
 */
export interface PhoneEdits {
	want(owner: string, place: WatchedWorktree | null): Promise<void>;
}

export interface PhoneBridgeOptions {
	/** The one address to bind. Never every address. Null when this computer has no Wi-Fi address: only `secure` then listens. */
	host: string | null;
	/** PHONE_PORT in the app, 0 for a free port in a test. */
	port?: number;
	/** The built phone page: index.html, its assets, and phone-build.json. */
	pageFolder: string;
	handlers: PhoneHandlers;
	/** Where "Phone bridge on at host:port." and each refusal of a known phone go. No link, token, or key is ever written. */
	log: (text: string) => void;
	/** The build the page must be of. By default, what the page folder's phone-build.json says. */
	build?: string;
	helloTimeoutMs?: number;
	/** The desktop's keys, devices, and offer. */
	pairing: PhonePairing;
	/** A phone connected, disconnected, paired, or was removed. */
	onChange?: () => void;
	/** A phone shows this session (issue 827), so its notification is taken back. */
	onSeen?: (session: string) => void;
	/** The sessions that need the person now and were not seen, for `readPush` (issue 827), or null while that is not known yet. Null when left out. */
	held?: () => string[] | null;
	/** The terminal sessions, for following them. Without it, every subscribe answers that the session is gone. */
	terminals?: PhoneTerminalSource;
	/** The files phones attach (issue 866). Without it, every upload call answers that attaching is not available. */
	uploads?: PhoneUploadStore;
	/** Where phones' problem reports are saved (issue 1188). Without it, sending one answers that reports are not available. */
	reports?: PhoneReportStore;
	/** Saves of files edited on a phone (issue 823). Without it, every save is refused. */
	fileSaves?: PhoneFileSaves;
	/** The clips phones record for the desktop to turn into words (issue 829). Without it, every clip call answers that dictation is not available. */
	clips?: PhoneClipStore;
	/** The issues and comments phones asked for (issue 1166), to say how one went. Without it, every one is unknown. */
	attempts?: Pick<PhoneAttempts, "read">;
	/** Tests change the limit, and act out a phone's socket with this much waiting, by device id. */
	outputLimit?: number;
	bufferedAmount?: (deviceId: string) => number;
	/** Tests shorten how long a phone has to say whether it shows a session. */
	shownTimeoutMs?: number;
	/** The watches of edits, for `watchWorktree`. Without it, watching a worktree answers and does nothing. */
	edits?: PhoneEdits;
	/** Tests change how often a beat is sent. BEAT_MS by default. */
	beatMs?: number;
	/** Tests change how long a silent phone is kept. DEAD_MS by default. */
	deadMs?: number;
	/** The time the bridge reads and the timers it sets: the hello, shown, catch-up, and beat timers. The real one unless a test moves it by hand. */
	clock?: Clock;
}

/** What `secure` needs to listen over https: the address of the private network, the name its certificate is for, and PEM text. */
export interface SecureOptions {
	/** The IPv4 to bind, the Tailscale address. */
	host: string;
	/** The DNS name in the https link. */
	name: string;
	cert: string;
	key: string;
	/** The port. The bridge's own port by default. */
	port?: number;
}

export interface PhoneBridge {
	/** The Wi-Fi address, or null when only the https listener may run. */
	host: string | null;
	/** The port of the Wi-Fi listener, or the one the https listener will try when there is none. */
	port: number;
	/** `name:port` of the https listener while it runs. */
	readonly secureAddress: string | null;
	/**
	 * Start, restart, or (with null) stop only the https listener, with the same pages, sockets, and state as the
	 * http one. A start that fails says why and leaves the http listener alone.
	 */
	secure(options: SecureOptions | null): { ok: true } | { ok: false; problem: string };
	/** The pairing link and when it stops working. Makes a new offer and voids the one before. Throws when nothing listens. */
	newOffer(): PhoneOffer;
	/** Ids of the phones connected now. */
	connectedIds(): Set<string>;
	/** Pass an event on to every paired phone. A socket still pairing never gets one. A session that is gone is no longer followed. */
	send<Name extends PhoneBroadcast>(event: Name, data: PhoneEvents[Name]): void;
	/** Files of a worktree were edited: told to every paired phone that watches it (`watchWorktree`), and no other. */
	edited(place: WatchedWorktree): void;
	/** A part appended to a session's scrollback: to every phone that follows the session, as its back-pressure allows. */
	output(part: TerminalOutput): void;
	/** A session's pseudo terminal may have a new size: told to every phone that follows it, when it changed. */
	resized(id: string): void;
	/** The person uses a session on the desktop: every phone that had it at its own width gives it back, and is told (issue 1161). */
	takeBack(id: string): void;
	/**
	 * Whether this phone shows the session now: it follows that terminal and its page, asked just now, says it is
	 * visible. False at once for a phone that is not connected or does not follow it, and false when it does not
	 * answer in time, its socket closes, or the bridge stops, so a push is never lost to a phone that cannot answer.
	 */
	shows(deviceId: string, session: string): Promise<boolean>;
	/** Remove a phone: tell it, close its socket, and forget its token. False when it is not a device. */
	revoke(id: string): boolean;
	/** Stop listening and let every phone go. */
	stop(): void;
}

/** How long the same refusal of the same phone is not logged again: its id crosses in clear, so anyone near could repeat it. */
const REFUSAL_QUIET_MS = 5 * 60_000;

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
	pairing: Pick<PhonePairing, "enabled" | "problem" | "fingerprint" | "notify" | "notifyDone" | "notifyBell" | "permissions">,
	bridge: Pick<PhoneBridge, "host" | "port" | "secureAddress"> | null,
	startProblem: string | null,
	secureProblem: string | null = null,
): PhoneBridgeStatus {
	const running = bridge !== null && (bridge.host !== null || bridge.secureAddress !== null);
	if (!running) {
		return { enabled: pairing.enabled(), running: false, address: null, problem: pairing.problem() ?? startProblem, fingerprint: null, secureAddress: null, secureProblem: null, notify: pairing.notify(), notifyDone: pairing.notifyDone(), notifyBell: pairing.notifyBell(), permissions: pairing.permissions() };
	}
	return {
		enabled: pairing.enabled(),
		running: true,
		address: bridge.host === null ? null : `${bridge.host}:${bridge.port}`,
		problem: null,
		fingerprint: pairing.fingerprint(),
		secureAddress: bridge.secureAddress,
		secureProblem,
		notify: pairing.notify(),
		notifyDone: pairing.notifyDone(),
		notifyBell: pairing.notifyBell(),
		permissions: pairing.permissions(),
	};
}

/**
 * Starts a bridge on the host `phoneHost` chose: the bridge, or the problem. A bridge that throws is also told
 * through `warn`; a host with no address only says why in the status.
 */
export function startedBridge(
	host: { ok: true; host: string | null } | { ok: false; reason: string },
	start: (host: string | null) => PhoneBridge,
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

/**
 * Throws when the table holds a method that is not one of the allowlist's calls for the main process, or leaves
 * one out. Writing calls are allowed since every paired connection is encrypted (issue 450); the bridge still
 * answers a write only on an encrypted one.
 */
export function checkHandlers(handlers: PhoneHandlers, methods: Record<string, { kind: string }> = PHONE_METHODS): void {
	for (const name of Object.keys(handlers)) {
		if (!Object.hasOwn(methods, name) || methods[name]!.kind !== "engine") throw new Error(`${name} is not on the phone allowlist as a call of the main process.`);
	}
	for (const name of Object.keys(methods)) {
		if (methods[name]!.kind === "engine" && !Object.hasOwn(handlers, name)) throw new Error(`${name} is on the phone allowlist but has no handler.`);
	}
}

const CONTENT_TYPES: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json",
	".webmanifest": "application/manifest+json",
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


/** Why a phone with a known id was refused when its keys are others: it lost what it had saved, or a second phone opened its link. */
const OTHER_KEY = "its key is not the one it paired with, as after the phone lost what it had saved";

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

/** A terminal one phone follows: the last part sent, whether it fell behind, and the size it was last told. */
interface Subscription {
	seq: number;
	behind: boolean;
	/** Set while its fresh snapshot is read, which flushes the session and so calls `output` again. */
	catching: boolean;
	cols: number;
	rows: number;
	/** The columns this phone lends the terminal while it is sideways, or null. */
	lent: number | null;
	/** `lent` is this phone's own width, for the terminal to have exactly (issue 1161). */
	fits: boolean;
	/** The desktop has its width back: this phone's fit counts again only once a person there takes it. `untold` while the phone, which was away then, does not know. */
	taken: boolean | "untold";
}

/** What the phones give a terminal together: columns, and whether it has exactly those. */
export interface Lending {
	cols: number;
	fits: boolean;
}

/** The narrowest of the phones that have the terminal at their own width, so its lines fit on each; without one, the most any lends. Null when none does. */
export function lendingOf(phones: readonly Pick<Subscription, "lent" | "fits">[]): Lending | null {
	const given = phones.flatMap(({ lent, fits }) => lent === null ? [] : [{ cols: lent, fits }]);
	const own = given.filter(each => each.fits);
	if (own.length > 0) return { cols: Math.min(...own.map(each => each.cols)), fits: true };
	return given.length === 0 ? null : { cols: Math.max(...given.map(each => each.cols)), fits: false };
}

/** A question to one phone, whether it shows a session, waiting for its answer. */
interface ShownAsk {
	socket: Socket;
	settle: (shown: boolean) => void;
}

interface SocketState {
	stage: "waiting" | "welcomed" | "paired";
	subscriptions: Map<string, Subscription>;
	timer: unknown;
	/** While a followed terminal is behind: looks again every CATCH_UP_MS for an empty socket, beside Bun's drain. */
	catchTimer: unknown;
	deviceId: string;
	name: string;
	token: string;
	frame: HelloFrame | null;
	channel: Channel | null;
	/** Names this socket to the desktop's watches of edits. */
	owner: string;
	/** The worktree this socket asked to hear edits of, or null. */
	watching: WatchedWorktree | null;
	/** When anything (a message or a pong) last came from this socket, in milliseconds. */
	lastHeard: number;
}

type Socket = ServerWebSocket<SocketState>;

/** What a request from a phone that was removed, or whose connection was replaced, is told (issue 813). */
const NOT_CONNECTED_AGAIN = "This phone is not connected. Connect again.";

/** Why a home-screen app made by a handover code (issue 860) gets no code of its own: only a phone paired by the desktop's code adds apps. */
const APP_ADDS_NO_APP = "newAppCode is not allowed from a home-screen app added from another phone. Add the app from Safari on the phone that paired with the desktop's code.";

/**
 * How long a phone may keep a file of the page. The page and the service worker are looked for again by the browser,
 * so a new build reaches phones that have the old one. An icon's name carries no hash, and the Files rows ask for the
 * same few again and again, so a day is long enough. Anything else carries no header.
 */
export function cacheControlOf(pathname: string, extension: string): string | null {
	if (extension === ".html" || pathname === "/sw.js") return "no-store";
	return pathname.startsWith(`/${FILE_ICONS_PATH}/`) ? "max-age=86400" : null;
}

/** The bridge's own calls that wait for nothing, so each answers before anything the socket is sent later. */
type AtOnce = Exclude<PhoneSocketMethod, "watchWorktree" | "finishFileSave" | "finishClip" | "readIssueAttempt">;

/**
 * The bridge's answer to each of its own calls (issue 1081): given the socket and the params its entry's reader took,
 * it gives the result the phone's interfaces declare (`PhoneSocketResult`), or throws the reason. One that waits for
 * nothing answers at once; the others answer once their promise settles.
 */
type SocketAnswers = {
	[Method in AtOnce]: (socket: Socket, params: PhoneParams<Method>) => PhoneSocketResult<Method>;
} & {
	[Method in Exclude<PhoneSocketMethod, AtOnce>]: (socket: Socket, params: PhoneParams<Method>) => Promise<PhoneSocketResult<Method>>;
};

/** Why a request's params were refused: the reader's own reason, or a plain one. */
const refusal = (params: { ok: false; reason?: string }, method: string): string => params.reason ?? `${method} was asked with what it does not take.`;

export function startPhoneBridge(options: PhoneBridgeOptions): PhoneBridge {
	const { host, port = PHONE_PORT, pageFolder, handlers, log, helloTimeoutMs = HELLO_TIMEOUT_MS, pairing, onChange, terminals, outputLimit = PHONE_OUTPUT_LIMIT, shownTimeoutMs = SHOWN_TIMEOUT_MS, onSeen, held, edits, beatMs = BEAT_MS, deadMs = DEAD_MS, clock = realClock } = options;
	checkHandlers(handlers);
	const files = pageFiles(pageFolder);
	const build = options.build ?? pageBuild(pageFolder);

	const connected = new Map<string, Socket>();
	const waiting = new Set<Socket>();
	let stopped = false;
	/** What each terminal was last lent, so `lend` is called only when the most any phone asks changes. */
	const lending = new Map<string, Lending>();
	/** The phones that had each terminal at their own width, by device id, and whether the person used it on the desktop since. It outlives a socket, so a phone that connects again does not take the width by itself. */
	const fitted = new Map<string, Map<string, boolean>>();
	/** Reads in flight, by method and params, so the same read asked again while it runs shares it. A write is never in here. */
	const inFlight = new Map<string, Promise<unknown>>();
	/**
	 * Reads and writes asked for and not answered yet, shared reads included, over every socket: a handler runs on after its
	 * socket closes, so a phone that pairs again does not start afresh.
	 */
	let reads = 0;
	/** Questions whether a phone shows a session, by their counter, until answered, timed out, or their socket is gone. */
	const asks = new Map<number, ShownAsk>();
	let lastAsk = 0;
	let socketCount = 0;

	/** When each refusal was last logged, by device id and reason. Only known phones are in it, so it stays small. */
	const refusals = new Map<string, number>();
	/** Says in the log that a phone this desktop knows was refused, by the name it paired with and the start of its id. */
	function logRefusal(id: string, name: string | null, reason: string): void {
		const key = `${id}\0${reason}`;
		const last = refusals.get(key);
		if (last !== undefined && clock.now() - last < REFUSAL_QUIET_MS) return;
		refusals.set(key, clock.now());
		log(`Refused ${name === null ? "a removed phone" : `the paired phone "${name}"`} (id ${id.slice(0, 6)}): ${reason}.`);
	}

	const changed = () => {
		if (!stopped) onChange?.();
	};
	/**
	 * Seals and sends one frame. Answers whether it went. A frame Bun drops would leave a gap in the counter, which
	 * the phone takes as tampering, so the socket is let go instead and the phone connects again.
	 */
	const sendSealed = (socket: Socket, payload: unknown): boolean => {
		if (!socket.data.channel) return false;
		if (socket.send(socket.data.channel.seal(payload)) !== 0) return true;
		socket.close(PHONE_CLOSE.badMessage, "This phone fell too far behind.");
		return false;
	};
	const waitingOut = (socket: Socket): number => options.bufferedAmount?.(socket.data.deviceId) ?? socket.getBufferedAmount();

	/** What the connected phones give a terminal together, or null for nothing. */
	function wantedColumns(id: string): Lending | null {
		return lendingOf([...connected.values()].flatMap(socket => socket.data.subscriptions.get(id) ?? []));
	}

	/** Tell the terminals' source what is lent now, for each of `ids`, when that differs from what it was last told. */
	function settleLending(ids: Iterable<string>): void {
		for (const id of ids) {
			const wanted = wantedColumns(id);
			const told = lending.get(id);
			if (told?.cols === wanted?.cols && told?.fits === wanted?.fits) continue;
			if (wanted === null) lending.delete(id);
			else lending.set(id, wanted);
			terminals?.lend(id, wanted?.cols ?? null, wanted?.fits ?? false);
		}
	}

	/**
	 * The one way a phone stops following terminals (all of its own, or those of `ids`): it also takes back the
	 * columns they lent. A socket that left `connected` already counts for nothing, so a phone that connected again
	 * leaves nothing behind and never wipes what its new socket lends.
	 */
	function endSubscriptions(socket: Socket, ids?: Iterable<string>): void {
		const ended = [...(ids ?? socket.data.subscriptions.keys())];
		for (const id of ended) socket.data.subscriptions.delete(id);
		settleLending(ended);
	}

	/** Every behind terminal of a phone whose socket is empty again gets one fresh snapshot, marked reset. */
	function catchUp(socket: Socket): void {
		if (waitingOut(socket) > 0) return;
		stopCatching(socket);
		for (const [id, subscription] of socket.data.subscriptions) {
			if (!subscription.behind) continue;
			subscription.catching = true;
			let snapshot: TerminalSnapshot | null;
			try {
				snapshot = terminals?.snapshot(id) ?? null;
			} finally {
				subscription.catching = false;
			}
			if (snapshot === null) {
				endSubscriptions(socket, [id]);
				continue;
			}
			subscription.behind = false;
			subscription.seq = snapshot.seq;
			const part: TerminalOutput = { id, seq: snapshot.seq, data: snapshot.data, reset: true };
			if (!sendSealed(socket, { event: "terminalOutput", data: part })) return;
			terminals?.redraw(id);
		}
	}

	/**
	 * A terminal fell behind. Bun's drain may fire while bytes are still buffered, and a session gone quiet sends no
	 * part to look again with, so a timer looks too until the phone caught up or its socket closed.
	 */
	function startCatching(socket: Socket): void {
		socket.data.catchTimer ??= clock.every(() => catchUp(socket), CATCH_UP_MS);
	}

	function stopCatching(socket: Socket): void {
		if (socket.data.catchTimer !== null) clock.stop(socket.data.catchTimer);
		socket.data.catchTimer = null;
	}

	/** One part to one phone: never a plain part while it is behind, so the reset it gets later holds everything. */
	function outputTo(socket: Socket, part: TerminalOutput): void {
		const subscription = socket.data.subscriptions.get(part.id);
		// While catching up, the snapshot being read already holds this part.
		if (!subscription || subscription.catching) return;
		if (subscription.behind) return catchUp(socket);
		if (part.seq <= subscription.seq) return;
		if (waitingOut(socket) > outputLimit) {
			subscription.behind = true;
			return startCatching(socket);
		}
		subscription.seq = part.seq;
		sendSealed(socket, { event: "terminalOutput", data: part });
	}

	/** Follow a terminal: its snapshot and size, read and recorded at once, so no part slips between them. */
	function subscribe(socket: Socket, id: string): TerminalSubscription {
		if (terminals?.unsupported) return { outcome: "unsupported", message: terminals.unsupported };
		const subscriptions = socket.data.subscriptions;
		endSubscriptions(socket, [id]);
		if (subscriptions.size >= MAX_SUBSCRIPTIONS) throw new Error(`A phone follows at most ${MAX_SUBSCRIPTIONS} terminals at once.`);
		const snapshot = terminals?.snapshot(id) ?? null;
		const size = terminals?.size(id) ?? null;
		if (snapshot === null || size === null) {
			fitted.delete(id);
			return { outcome: "gone" };
		}
		subscriptions.set(id, { seq: snapshot.seq, behind: false, catching: false, cols: size.cols, rows: size.rows, lent: null, fits: false, taken: fitted.get(id)?.get(socket.data.deviceId) === true && "untold" });
		// After the phone is recorded as following, so all that the program then draws reaches it.
		terminals?.redraw(id);
		return { outcome: "subscribed", data: snapshot.data, seq: snapshot.seq, cols: size.cols, rows: size.rows, ...terminals?.graphemes?.() ? { graphemes: true } : {} };
	}

	/** Settles every question this socket was asked as not shown, so nobody waits for a socket that is gone. */
	function settleAsks(socket: Socket): void {
		for (const ask of [...asks.values()]) if (ask.socket === socket) ask.settle(false);
	}

	/** Asks a phone whether it shows a session. An answer counts only from the socket that was asked. */
	function shows(deviceId: string, session: string): Promise<boolean> {
		const socket = connected.get(deviceId);
		if (!socket || !socket.data.subscriptions.has(session)) return Promise.resolve(false);
		const ask = ++lastAsk;
		return new Promise<boolean>(resolve => {
			const timer = clock.set(() => settle(false), shownTimeoutMs);
			const settle = (shown: boolean) => {
				clock.clear(timer);
				asks.delete(ask);
				resolve(shown);
			};
			asks.set(ask, { socket, settle });
			if (!sendSealed(socket, { event: "shownAsked", data: { ask, id: session } })) settle(false);
		});
	}

	/** A phone's answer. It counts only from the socket that was asked; an unknown or late counter is ignored. */
	function answerShown(socket: Socket, { ask, shown }: { ask: number; shown: boolean }): void {
		const asked = asks.get(ask);
		if (asked?.socket === socket) asked.settle(shown);
	}

	/** What a phone needs to turn notifications on: the desktop's key, whether it notifies, and this phone's own subscription. */
	function readPush(socket: Socket): PushState {
		const subscribed = pairing.pushTargets().some(target => target.id === socket.data.deviceId);
		return { key: pairing.vapidKeys().publicKey, enabled: phonesNotified(pairing), subscribed, held: held?.() ?? null };
	}

	/** Keep this phone's subscription, or drop it with null. The one already kept saves nothing and tells nobody. Answers whether the window should be told. */
	function setPush(socket: Socket, subscription: PushSubscriptionData | null): boolean {
		const kept = pairing.pushTargets().find(target => target.id === socket.data.deviceId)?.subscription ?? null;
		// Every connect sends the subscription again: when it is the one kept, nothing is saved and the window is not told.
		if (sameSubscription(kept, subscription)) return false;
		pairing.setPush(socket.data.deviceId, subscription);
		return true;
	}

	/** Tell a phone that the desktop has a session's width back, also where the two widths are the same and no size follows. */
	function tellTaken(socket: Socket, id: string, subscription: Subscription): void {
		subscription.taken = true;
		sendSealed(socket, { event: "terminalSize", data: { id, cols: subscription.cols, rows: subscription.rows, taken: true } });
	}

	/** Set the columns this phone lends a terminal it follows, or its own width there, or with null take them back. */
	function widen(socket: Socket, { id, cols, fit }: PhoneParams<"widenTerminal">): void {
		const subscription = socket.data.subscriptions.get(id);
		if (!subscription) throw new Error("This phone is not following that terminal.");
		// A new measure that was on its way as the person used the desktop.
		if (fit === "keep" && subscription.taken !== false) {
			if (subscription.taken === "untold") tellTaken(socket, id, subscription);
			return;
		}
		subscription.taken = false;
		subscription.lent = cols;
		subscription.fits = fit !== undefined && cols !== null;
		if (subscription.fits) fitted.set(id, (fitted.get(id) ?? new Map<string, boolean>()).set(socket.data.deviceId, false));
		settleLending([id]);
	}

	/** Whether this socket is still the phone's live one and the phone is still paired: false for a request queued behind a removal (issue 813). */
	const stillConnected = (socket: Socket): boolean => connected.get(socket.data.deviceId) === socket && pairing.device(socket.data.deviceId) !== null;

	/** The store for a phone's file calls, when this socket is the phone's live one and the phone is still paired. Throws the plain reason otherwise. */
	function uploadsFor(socket: Socket): PhoneUploadStore {
		if (options.uploads === undefined) throw new Error("Attaching files is not available on this desktop.");
		if (!stillConnected(socket)) throw new Error("This phone is not connected. Connect again to attach files.");
		return options.uploads;
	}

	/** Save a phone's problem report, when this socket is the phone's live one and the phone is still paired. Throws the plain reason otherwise. */
	function saveReport(socket: Socket, report: ProblemReport): void {
		if (options.reports === undefined) throw new Error("Problem reports are not available on this desktop.");
		if (!stillConnected(socket)) throw new Error("This phone is not connected. Connect again to send the report.");
		const { deviceId } = socket.data;
		options.reports.save({ deviceId, name: pairing.device(deviceId)?.name ?? "Phone", ...(options.uploads && { uploads: options.uploads }) }, report);
	}

	/** The store for a phone's saves, when this socket is the phone's live one and the phone is still paired. Throws the plain reason otherwise. */
	function savesFor(socket: Socket): PhoneFileSaves {
		if (options.fileSaves === undefined) throw new Error("Saving files is not available on this desktop.");
		if (!stillConnected(socket)) throw new Error("This phone is not connected. Connect again to save.");
		return options.fileSaves;
	}

	/** The store for a phone's clips, when this socket is the phone's live one and the phone is still paired. Throws the plain reason otherwise. */
	function clipsFor(socket: Socket): PhoneClipStore {
		if (options.clips === undefined) throw new Error("Dictation is not available on this desktop.");
		if (!stillConnected(socket)) throw new Error("This phone is not connected. Connect again to dictate.");
		return options.clips;
	}

	/** Write a save whose text came whole. Asked again just before the write, so a phone removed meanwhile writes nothing. */
	const finishSave = (socket: Socket, id: string): Promise<PhoneSaveResult> => savesFor(socket).finish(socket, id, () => !stopped && stillConnected(socket));

	/** The one-time code for the app made from this phone's page, for its live socket only. Throws the plain reason when the phone was removed. */
	function newAppCode(socket: Socket): AppCode {
		if (!stillConnected(socket)) throw new Error(NOT_CONNECTED_AGAIN);
		if (pairing.device(socket.data.deviceId)?.from != null) throw new Error(APP_ADDS_NO_APP);
		const code = pairing.newHandover(socket.data.deviceId);
		if (code === null) throw new Error("This phone is no longer paired.");
		return code;
	}

	/**
	 * The bridge's own calls, by method. Those of `AtOnce` await nothing, so a subscribe's answer goes out before any later
	 * part. One whose result is void has a block body, since a void type takes any value and the phone is answered null.
	 */
	const socketAnswers: SocketAnswers = {
		subscribeTerminal: subscribe,
		unsubscribeTerminal: (socket, id) => {
			endSubscriptions(socket, [id]);
		},
		widenTerminal: widen,
		seeTerminal: (_socket, id) => {
			onSeen?.(id);
		},
		answerShown,
		readPermissions: () => pairing.permissions(),
		readPush,
		setPush: (socket, subscription) => {
			if (setPush(socket, subscription)) onChange?.();
		},
		newAppCode,
		sendProblemReport: (socket, report) => {
			saveReport(socket, report);
		},
		startFileSave: (socket, start) => savesFor(socket).start(socket, start),
		fileSavePart: (socket, part) => {
			savesFor(socket).part(socket, part);
		},
		finishFileSave: finishSave,
		startClip: (socket, start) => clipsFor(socket).start(socket, start),
		clipPart: (socket, part) => {
			clipsFor(socket).part(socket, part);
		},
		finishClip: async (socket, id) => clipsFor(socket).finish(socket, id),
		dropClip: (socket, id) => {
			clipsFor(socket).drop(socket, id);
		},
		// A phone's files are answered from the store, only while this socket is the phone's live one.
		startUpload: (socket, start) => uploadsFor(socket).start(socket.data.deviceId, socket, start),
		uploadPart: (socket, part) => {
			uploadsFor(socket).part(socket.data.deviceId, socket, part);
		},
		dropUpload: (socket, id) => {
			uploadsFor(socket).drop(socket.data.deviceId, id);
		},
		sendUploads: (socket, send) => uploadsFor(socket).send(socket.data.deviceId, send),
		// Another phone cannot name an attempt: its id is random and only the page that made it has it.
		readIssueAttempt: async (socket, attempt) => {
			if (!stillConnected(socket)) throw new Error(NOT_CONNECTED_AGAIN);
			return options.attempts?.read(attempt) ?? { state: "unknown" };
		},
		// Async, so it answers after the watch is asked for even on a bridge without `edits`, as before.
		watchWorktree: async (socket, place) => {
			socket.data.watching = place;
			await edits?.want(socket.data.owner, place);
		},
	};

	/**
	 * Answers one of the bridge's own calls: the four that wait once their promise settles, every other at once. Chosen
	 * by method, not by what the entry gives, since a void entry made async would still compile.
	 */
	function answerSocket(socket: Socket, method: PhoneSocketMethod, params: unknown, reply: (message: PhoneAnswer) => void, request: number): Promise<void> | void {
		// The params were taken by this method's own reader in `admitted`, which TypeScript cannot pair with the method.
		const answerOf = socketAnswers[method] as (socket: Socket, params: unknown) => unknown;
		if (method === "watchWorktree" || method === "finishFileSave" || method === "finishClip" || method === "readIssueAttempt") return settle(reply, request, () => answerOf(socket, params));
		try {
			reply({ id: request, result: answerOf(socket, params) ?? null });
		} catch (error) {
			reply({ id: request, error: messageOf(error) });
		}
	}

	function call(method: PhoneEngineMethod, params: unknown): Promise<unknown> {
		const handler = handlers[method] as (params: unknown) => Promise<unknown>;
		if (PHONE_METHODS[method].writes) return handler(params);
		const key = `${method}\0${JSON.stringify(params) ?? ""}`;
		const running = inFlight.get(key);
		if (running) return running;
		// An older read finishing never takes out a newer one: events forget the entries, and the same call can be asked again.
		const started: Promise<unknown> = handler(params).finally(() => {
			if (inFlight.get(key) === started) inFlight.delete(key);
		});
		inFlight.set(key, started);
		return started;
	}

	/** The reads running now are not shared from here on: anything asked after an event must read what the event is about. */
	const forgetReads = () => inFlight.clear();

	/** Ask the desktop to stop watching what this socket watched. */
	function unwatch(socket: Socket): void {
		if (socket.data.watching === null) return;
		socket.data.watching = null;
		edits?.want(socket.data.owner, null).catch(error => console.warn(`Timber could not stop watching a worktree for a phone: ${messageOf(error)}`));
	}

	/** Records when a phone was last seen. A failed save is told and does not stop the connection. */
	function touch(id: string): void {
		try {
			pairing.touch(id);
		} catch (error) {
			console.warn(`Timber could not save when a phone was last seen: ${messageOf(error)}`);
		}
	}

	/** A hello from a phone this desktop knows: null when it is that phone, else why not, which is logged. */
	function knownRefusal(known: PhoneDevice, phoneKey: Uint8Array, token: string): { revoked: false } | null {
		// Another key under a known id, as a second phone on a used code has, is a stranger and is told like one.
		const reason = !nacl.verify(known.phoneKey, phoneKey) ? OTHER_KEY : pairing.tokenMatches(known.id, token) ? null : "its token is not the one it paired with";
		if (reason === null) return null;
		logRefusal(known.id, known.name, reason);
		return { revoked: false };
	}

	/** Why a hello whose box opened is refused, or null when it is a paired phone's, or could pair with a code. */
	function whyRefused({ deviceId, phoneKey }: HelloFrame, token: string): { revoked: boolean } | null {
		const known = pairing.device(deviceId);
		if (known !== null) return knownRefusal(known, phoneKey, token);
		const removed = pairing.revokedDevice(deviceId);
		if (removed !== null && nacl.verify(removed.phoneKey, phoneKey)) {
			logRefusal(removed.id, null, "it was removed in Settings, Phone");
			return { revoked: true };
		}
		if (removed === null && pairing.canPair(deviceId, token)) return null;
		// A wrong try at the offer counts toward voiding its short code.
		const pending = pairing.offerFor(deviceId);
		if (removed === null && pending !== null) pairing.offerMiss(pending);
		return { revoked: false };
	}

	/** The first frame: who it says it is. */
	function hello(socket: Socket, text: string): void {
		const frame = readHelloFrame(text);
		// A page of an older build says hello another way. It reloads on this code.
		if (frame === null) return socket.close(PHONE_CLOSE.stale, "This page is of another build.");
		const secret = pairing.secretKey();
		const inner = openHello(frame, secret);
		if (inner === null) return socket.close(PHONE_CLOSE.refused, "Timber could not read this hello.");
		const refuse = (revoked: boolean) => {
			socket.send(makeRefusal({ phoneKey: frame.phoneKey, desktopSecret: secret, echo: inner.session, revoked }));
			socket.close(PHONE_CLOSE.refused, "Timber refused this phone.");
		};
		// The box opened, so the sender holds the desktop's key. That key is public (OFFER_PATH serves it); the secret is the token or the code. It is told this is of no use. Never a removal, unless it is the removed phone itself.
		const refused = whyRefused(frame, inner.token);
		if (refused !== null) return refuse(refused.revoked);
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
		else if (!nacl.verify(device.phoneKey, frame.phoneKey)) {
			logRefusal(device.id, device.name, OTHER_KEY);
			device = null;
		}
		if (device === null) {
			sendSealed(socket, { t: "refused" });
			return socket.close(PHONE_CLOSE.refused, "This code was used or is too old.");
		}
		waiting.delete(socket);
		if (socket.data.timer) clock.clear(socket.data.timer);
		socket.data.stage = "paired";
		const before = connected.get(id);
		connected.set(id, socket);
		if (before && before !== socket) {
			// The old socket left `connected` above: what it lent goes back now, not when its close is told.
			endSubscriptions(before);
			before.close(PHONE_CLOSE.replaced, "This phone connected again.");
		}
		touch(id);
		sendSealed(socket, { t: "ready" });
		changed();
	}

	/** Why a method's `permission` refuses the request now, or null when it is allowed or needs none. */
	const permissionRefusal = (entry: PhoneMethodEntry): string | null => refusedNow(entry.permission ?? null);
	const refusedNow = (permission: PhonePermission | null): string | null =>
		permission !== null && !pairing.permissions()[permission] ? PERMISSION_REFUSED[permission] : null;
	/** Why what a request carries is refused now (`permissionOf`), or null. Its params were taken by the entry's reader. */
	const paramsRefusal = (entry: PhoneMethodEntry, params: unknown): string | null => refusedNow(entry.permissionOf?.(params) ?? null);

	/** Why a waiting write may not go on right before it changes anything: the phone is gone first, then its entry's permission. One that asks for "paired" goes on after its phone only disconnected. */
	const whyGone = (socket: Socket, method: AsksAgain, params: unknown): string | null => {
		const entry = PHONE_METHODS[method];
		const here = entry.asksAgain === "paired" ? pairing.device(socket.data.deviceId) !== null : stillConnected(socket);
		return stopped || !here ? NOT_CONNECTED_AGAIN : permissionRefusal(entry) ?? paramsRefusal(entry, params);
	};

	/** A request the bridge may answer, with its params taken, or why it may not. */
	function admitted(request: PhoneRequest): { method: Exclude<PhoneMethod, "hello">; params: unknown } | { error: string } {
		const method = request.method;
		if (!isPhoneMethod(method) || method === "hello") return { error: method === "hello" ? "This phone is paired already." : `${method} is not allowed from a phone.` };
		const entry = PHONE_METHODS[method];
		// Asked at each request, so turning it off stops a phone that is connected (issue 817).
		const refused = permissionRefusal(entry);
		if (refused !== null) return { error: refused };
		const params = entry.params(request.params);
		if (!params.ok) return { error: refusal(params, method) };
		const notAllowed = paramsRefusal(entry, params.value);
		if (notAllowed !== null) return { error: notAllowed };
		// No write needs a check of its own here: a request is read only from a frame the paired socket's channel
		// opened, so one in clear closes the socket before it is ever a request (see `message` below).
		return { method, params: params.value };
	}

	/** Runs a request's work and answers what it gives, or its error. A write's nothing is answered as null, which JSON keeps. */
	async function settle(reply: (message: PhoneAnswer) => void, id: number, work: () => unknown): Promise<void> {
		try {
			reply({ id, result: (await work()) ?? null });
		} catch (error) {
			reply({ id, error: messageOf(error) });
		}
	}

	async function answer(socket: Socket, request: PhoneRequest): Promise<void> {
		const reply = (message: PhoneAnswer) => void sendSealed(socket, message);
		const taken = admitted(request);
		if ("error" in taken) return reply({ id: request.id, error: taken.error });
		const { method, params } = taken;
		const entry = PHONE_METHODS[method];
		// The bridge's own calls: most at once, so a subscribe's answer goes out before any later part.
		if (entry.kind === "socket") return answerSocket(socket, method as PhoneSocketMethod, params, reply, request.id);
		// A request queued behind a removal reaches no handler, read or write (issue 813).
		if (!stillConnected(socket)) return reply({ id: request.id, error: NOT_CONNECTED_AGAIN });
		if (methodAsksAgain(method)) return settle(reply, request.id, () => (handlers[method] as (params: unknown, whyGone: () => string | null) => Promise<unknown>)(params, () => whyGone(socket, method, params)));
		// A write (typed input, a commit, a pull) is never held up by reads, and never counted with them.
		if (entry.writes) return settle(reply, request.id, () => call(method as PhoneEngineMethod, params));
		if (reads >= MAX_READS_IN_FLIGHT) return reply({ id: request.id, error: READS_BUSY });
		reads += 1;
		await settle(reply, request.id, () => call(method as PhoneEngineMethod, params));
		reads -= 1;
	}

	const handleFetch = (request: Request, server: Bun.Server<SocketState>): Response | undefined => {
		const url = new URL(request.url);
		if (url.pathname === PHONE_SOCKET_PATH) {
			const data: SocketState = { stage: "waiting", subscriptions: new Map(), catchTimer: null, timer: null, deviceId: "", name: "", token: "", frame: null, channel: null, owner: `phone-socket-${++socketCount}`, watching: null, lastHeard: clock.now() };
			if (server.upgrade(request, { data })) return undefined;
			return new Response("Expected a WebSocket.", { status: 400 });
		}
		if (url.pathname === OFFER_PATH && request.method === "GET") {
			const current = pairing.currentOffer();
			if (current === null) return new Response("No code is on offer.", { status: 404, headers: { "cache-control": "no-store" } });
			return Response.json(publicOffer(current), { headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
		}
		const file = request.method === "GET" ? files.get(url.pathname) : undefined;
		if (file === undefined) return new Response("Not found.", { status: 404 });
		const extension = file.slice(file.lastIndexOf("."));
		const headers: Record<string, string> = { "content-type": CONTENT_TYPES[extension] ?? "application/octet-stream", "x-content-type-options": "nosniff" };
		const caching = cacheControlOf(url.pathname, extension);
		if (caching !== null) headers["cache-control"] = caching;
		return new Response(Bun.file(file), { headers });
	};

	const sockets: WebSocketHandler<SocketState> = {
		maxPayloadLength: MAX_MESSAGE_BYTES,
		idleTimeout: PHONE_IDLE_SECONDS,
		sendPings: true,
		open(socket) {
			if (waiting.size >= MAX_WAITING) {
				socket.close(PHONE_CLOSE.busy, "Too many phones are pairing.");
				return;
			}
			waiting.add(socket);
			socket.data.timer = clock.set(() => socket.close(PHONE_CLOSE.lateHello, "No hello in time."), helloTimeoutMs);
		},
		pong(socket) {
			socket.data.lastHeard = clock.now();
		},
		message(socket, message) {
			socket.data.lastHeard = clock.now();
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
		drain(socket) {
			if (socket.data.stage === "paired") catchUp(socket);
		},
		close(socket) {
			unwatch(socket);
			endSubscriptions(socket);
			stopCatching(socket);
			settleAsks(socket);
			waiting.delete(socket);
			if (socket.data.timer) clock.clear(socket.data.timer);
			// Replaced or not, the files this socket began that are not whole can never be finished.
			options.uploads?.closed(socket);
			options.fileSaves?.closed(socket);
			options.clips?.closed(socket);
			if (connected.get(socket.data.deviceId) === socket) {
				connected.delete(socket.data.deviceId);
				touch(socket.data.deviceId);
				changed();
			}
		},
	};

	/** The listener on the Wi-Fi address and the one on the private network share these pages, sockets, and state. */
	const listen = (hostname: string, listenPort: number, tls?: { cert: string; key: string }) =>
		Bun.serve<SocketState>({ hostname, port: listenPort, ...(tls ? { tls } : {}), fetch: handleFetch, websocket: sockets });

	// A dropped Wi-Fi sends no close: the phone tells a silent desktop from a quiet one by these (see `BEAT_MS`).
	const beat = clock.every(() => {
		const now = clock.now();
		for (const socket of [...connected.values()]) {
			if (now - socket.data.lastHeard >= deadMs) {
				socket.close(1001, "This phone was not heard.");
				continue;
			}
			sendSealed(socket, { t: "beat" });
			socket.ping();
		}
	}, beatMs);

	let server: ReturnType<typeof listen> | null = null;
	if (host !== null) {
		try {
			server = listen(host, port);
		} catch (error) {
			if ((error as { code?: string }).code === "EADDRINUSE") throw new Error(`Port ${port} is in use by another program.`);
			throw error;
		}
	}
	let secureServer: ReturnType<typeof listen> | null = null;
	let secureName = "";

	const boundPort = server?.port ?? port;
	if (host !== null) log(`Phone bridge on at ${host}:${boundPort}.`);

	function stopSecure(): void {
		secureServer?.stop(true);
		secureServer = null;
	}

	return {
		host,
		port: boundPort,
		get secureAddress() {
			return secureServer === null ? null : `${secureName}:${secureServer.port}`;
		},
		secure(secureOptions) {
			stopSecure();
			if (secureOptions === null || stopped) return { ok: true };
			try {
				secureServer = listen(secureOptions.host, secureOptions.port ?? boundPort, { cert: secureOptions.cert, key: secureOptions.key });
			} catch (error) {
				const problem = (error as { code?: string }).code === "EADDRINUSE"
					? `Port ${secureOptions.port ?? boundPort} is in use at ${secureOptions.host}.`
					: `The https address could not start: ${messageOf(error)}`;
				return { ok: false, problem };
			}
			secureName = secureOptions.name;
			log(`Phone bridge on over https at ${secureOptions.host}:${secureServer.port}.`);
			return { ok: true };
		},
		newOffer() {
			if (host === null && secureServer === null) throw new Error("The phone bridge has no address to offer yet.");
			const made = pairing.newOffer();
			const wifiLink = host === null ? null : offerLink("http", host, boundPort, made);
			const link = secureServer === null ? wifiLink! : offerLink("https", secureName, secureServer.port ?? boundPort, made);
			return { link, wifiLink, code: formatCode(made.code), expiresAt: made.expiresAt };
		},
		connectedIds: () => new Set(connected.keys()),
		send(event, data) {
			forgetReads();
			if (event === "terminalChanged" && (data as PhoneEvents["terminalChanged"]).session === null) {
				const { id } = data as PhoneEvents["terminalChanged"];
				fitted.delete(id);
				for (const socket of connected.values()) endSubscriptions(socket, [id]);
			}
			for (const socket of connected.values()) sendSealed(socket, { event, data });
		},
		edited(place) {
			forgetReads();
			for (const socket of connected.values()) {
				const wanted = socket.data.watching;
				if (wanted?.repository === place.repository && wanted.worktree === place.worktree) sendSealed(socket, { event: "worktreeEdited", data: { repository: place.repository, worktree: place.worktree } });
			}
		},
		output(part) {
			for (const socket of connected.values()) outputTo(socket, part);
		},
		resized(id) {
			for (const socket of connected.values()) {
				const subscription = socket.data.subscriptions.get(id);
				const size = subscription ? terminals?.size(id) ?? null : null;
				if (!subscription || size === null || (size.cols === subscription.cols && size.rows === subscription.rows)) continue;
				subscription.cols = size.cols;
				subscription.rows = size.rows;
				sendSealed(socket, { event: "terminalSize", data: { id, cols: size.cols, rows: size.rows } });
			}
		},
		takeBack(id) {
			// Also the phones that are away now.
			const phones = fitted.get(id);
			for (const device of phones?.keys() ?? []) phones!.set(device, true);
			for (const socket of connected.values()) {
				const subscription = socket.data.subscriptions.get(id);
				if (subscription?.fits !== true) continue;
				Object.assign(subscription, { lent: null, fits: false });
				tellTaken(socket, id, subscription);
			}
			settleLending([id]);
		},
		shows,
		revoke(id) {
			const socket = connected.get(id);
			if (!pairing.revoke(id)) return false;
			for (const phones of fitted.values()) phones.delete(id);
			options.uploads?.forget(id);
			if (socket) {
				endSubscriptions(socket);
				stopCatching(socket);
				settleAsks(socket);
				sendSealed(socket, { t: "revoked" });
				socket.close(PHONE_CLOSE.revoked, "This phone was removed.");
			}
			changed();
			return true;
		},
		stop() {
			stopped = true;
			options.uploads?.stopped();
			clock.stop(beat);
			for (const socket of connected.values()) {
				unwatch(socket);
				options.clips?.closed(socket);
			}
			for (const socket of waiting) if (socket.data.timer) clock.clear(socket.data.timer);
			waiting.clear();
			for (const [id, socket] of connected) {
				touch(id);
				stopCatching(socket);
			}
			// Every phone's columns go back before the sockets are forgotten.
			const sockets = [...connected.values()];
			for (const ask of [...asks.values()]) ask.settle(false);
			connected.clear();
			for (const socket of sockets) endSubscriptions(socket);
			server?.stop(true);
			stopSecure();
		},
	};
}
