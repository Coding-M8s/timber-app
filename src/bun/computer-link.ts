import type { Handshake } from "../shared/computers";
import { PHONE_SOCKET_PATH } from "../shared/phone/protocol";
import { type SavedDesktop, engineKeys } from "../shared/phone/saved-desktop";
import { type Channel, createChannel, makeHello, openWelcome } from "../shared/phone/secure-channel";

/**
 * The hello of the phone page (see docs/phone.md), said by the app itself to
 * one of my computers (issue 1648). Not the page's socket engine
 * (src/phone/socket-engine.ts): that one always says `ready`, which makes the
 * other computer drop a live connection with the same keys, and it takes the
 * other computer's command style for the whole process. Nothing here logs, so
 * no key or link reaches a log. It imports nothing of Electrobun.
 */

/** The answer to one socket, or the build the computer wants a hello of before it pairs. */
type Attempt = Handshake | { build: string };

function attempt(origin: string, pairing: SavedDesktop, stop: "welcome" | "ready", build: string, timeoutMs: number): Promise<Attempt> {
	return new Promise(resolve => {
		const { desktopKey, phoneKeys } = engineKeys(pairing);
		const hello = makeHello({ desktopKey, phoneKeys, deviceId: pairing.deviceId, token: pairing.deviceToken, name: pairing.name ?? "", build });
		let socket: WebSocket;
		try {
			socket = new WebSocket(`${origin.replace(/^http/, "ws")}${PHONE_SOCKET_PATH}`);
		} catch {
			return resolve("unreachable");
		}
		let channel: Channel | null = null;
		const done = (answer: Attempt) => {
			clearTimeout(timer);
			resolve(answer);
			socket.close();
		};
		const timer = setTimeout(() => done("unreachable"), timeoutMs);
		/** The first answer: only what the pinned desktop key opens counts. */
		const welcomed = (text: string) => {
			const read = openWelcome(text, desktopKey, phoneKeys.secretKey, hello.session);
			if (read === null) return done("unreachable");
			if (read.t === "refused") return done("refused");
			if (stop === "welcome") return done("ok");
			// A page of another build reloads to get the computer's own. The app has no page, so it says hello as that build.
			if (read.stale) return done({ build: read.build });
			channel = createChannel(hello.session, read.session, "phone");
			socket.send(channel.seal({ t: "ready" }));
		};
		const framed = (open: Channel, text: string) => {
			const payload = open.open(text);
			if (payload === null) return done("unreachable");
			const { t } = payload as { t?: unknown };
			if (t === "ready") done("ok");
			else if (t === "refused" || t === "revoked") done("refused");
		};
		socket.addEventListener("open", () => socket.send(hello.frame));
		socket.addEventListener("message", event => {
			if (channel === null) welcomed(String(event.data));
			else framed(channel, String(event.data));
		});
		socket.addEventListener("error", () => done("unreachable"));
		socket.addEventListener("close", () => done("unreachable"));
	});
}

export async function shakeHands(origin: string, pairing: SavedDesktop, stop: "welcome" | "ready", timeoutMs: number): Promise<Handshake> {
	const deadline = Date.now() + timeoutMs;
	const first = await attempt(origin, pairing, stop, "", timeoutMs);
	if (typeof first === "string") return first;
	const second = await attempt(origin, pairing, stop, first.build, Math.max(0, deadline - Date.now()));
	return typeof second === "string" ? second : "unreachable";
}
