import { afterEach, describe, expect, test } from "bun:test";
import type { ServerWebSocket } from "bun";
import nacl from "tweetnacl";
import { ASK_WAIT_MS, createSocketEngine } from "../src/phone/socket-engine";
import { checkCode, commitment, makeCheckNonce } from "../src/shared/phone/check";
import { PHONE_CLOSE } from "../src/shared/phone/protocol";
import { type Channel, b64, createChannel, fromB64, makeWelcome, openHello, readHelloFrame } from "../src/shared/phone/secure-channel";
import { ManualClock } from "./support/manual-clock";

/*
 * What the page accepts while it asks to be allowed (issue 1224), against a desktop in this file that can misbehave.
 * Whoever answers the page holds the key the page was told, so the page must not count itself paired on that alone:
 * it takes `ready` only once the check is on its screen.
 */

const desktop = nacl.box.keyPair();
const phone = nacl.box.keyPair();

interface Script {
	/** Welcome with a commitment to the desktop's part of the check. */
	commits: boolean;
	/** What it says after the phone's part of the check. */
	after?: "reveal" | "ready" | "other reveal";
}

const stops: (() => void)[] = [];
afterEach(() => {
	for (const stop of stops.splice(0)) stop();
});

function fake({ commits, after = "reveal" }: Script) {
	const nonce = makeCheckNonce();
	const seen: { asks: boolean[]; frames: string[]; check: string | null } = { asks: [], frames: [], check: null };
	let socket: ServerWebSocket<{ channel: Channel | null }> | null = null;
	const say = (payload: unknown) => socket!.send(socket!.data.channel!.seal(payload));
	const bun = Bun.serve<{ channel: Channel | null }>({
		hostname: "127.0.0.1",
		port: 0,
		fetch: (request, server) => server.upgrade(request, { data: { channel: null } }) ? undefined : new Response("no", { status: 400 }),
		websocket: {
			message(opened, raw) {
				socket = opened;
				if (opened.data.channel === null) {
					const frame = readHelloFrame(String(raw))!;
					const inner = openHello(frame, desktop.secretKey)!;
					seen.asks.push(inner.ask);
					const welcome = makeWelcome({ phoneKey: frame.phoneKey, desktopSecret: desktop.secretKey, echo: inner.session, build: "b1", stale: false, ...(commits && { commit: commitment(frame.phoneKey, nonce) }) });
					opened.send(welcome.frame);
					opened.data.channel = createChannel(welcome.session, inner.session, "desktop");
					return;
				}
				const payload = opened.data.channel.open(String(raw)) as { t: string; nonce?: string };
				seen.frames.push(payload.t);
				if (payload.t === "ready") return void say({ t: "ready" });
				if (payload.t !== "nonce") return;
				seen.check = checkCode({ desktopKey: desktop.publicKey, phoneKey: phone.publicKey, phoneNonce: fromB64(payload.nonce!)!, desktopNonce: nonce });
				if (after === "ready") return void say({ t: "ready" });
				say({ t: "reveal", nonce: b64(after === "other reveal" ? makeCheckNonce() : nonce) });
			},
		},
	});
	stops.push(() => bun.stop(true));
	return { seen, say, origin: `http://127.0.0.1:${bun.port}`, drop: () => socket!.close(PHONE_CLOSE.busy) };
}

function asking(origin: string, shownBefore = false) {
	const clock = new ManualClock();
	const checks: string[] = [];
	const engine = createSocketEngine({ origin, desktopKey: desktop.publicKey, phoneKeys: phone, deviceId: "dev1", token: "tok1", name: "iPhone", build: "b1", timeoutMs: 500, clock, ask: { shownBefore, onCheck: check => checks.push(check) } });
	stops.push(() => engine.close());
	return { engine, clock, checks };
}

const until = async (check: () => boolean) => {
	while (!check()) await Bun.sleep(1);
};

describe("a page that asks to be allowed", () => {
	test("shows the desktop's digits, waits for the person, and connects only when told ready", async () => {
		const server = fake({ commits: true });
		const { engine, clock, checks } = asking(server.origin);
		const connecting = engine.connect();
		await until(() => checks.length === 1);
		expect(checks).toEqual([server.seen.check!]);
		expect(server.seen.asks).toEqual([true]);
		expect(server.seen.frames).toEqual(["nonce"]);
		expect(engine.connection().state).toBe("connecting");
		expect(clock.waits()).toEqual([ASK_WAIT_MS]);
		server.say({ t: "ready" });
		expect((await connecting).state).toBe("connected");
	});

	test("takes a no", async () => {
		const server = fake({ commits: true });
		const { engine, checks } = asking(server.origin);
		const connecting = engine.connect();
		await until(() => checks.length === 1);
		server.say({ t: "refused" });
		expect(await connecting).toEqual({ state: "refused", revoked: false });
	});

	test("takes no ready before the check is on screen", async () => {
		const server = fake({ commits: true, after: "ready" });
		const { engine, checks } = asking(server.origin);
		expect(await engine.connect()).toEqual({ state: "refused", revoked: false });
		expect(checks).toEqual([]);
	});

	test("shows no digits for a part other than the one the desktop committed to", async () => {
		const server = fake({ commits: true, after: "other reveal" });
		const { engine, checks } = asking(server.origin);
		expect((await engine.connect()).state).not.toBe("connected");
		expect(checks).toEqual([]);
	});

	test("takes no welcome without a check, unless it showed one for this pairing before", async () => {
		const fresh = fake({ commits: false });
		expect(await asking(fresh.origin).engine.connect()).toEqual({ state: "refused", revoked: false });
		expect(fresh.seen.frames).toEqual([]);

		const again = fake({ commits: false });
		expect((await asking(again.origin, true).engine.connect()).state).toBe("connected");
		expect(again.seen.frames).toEqual(["ready"]);
	});

	test("asks once: a later connect of the same engine says hello as a paired phone does", async () => {
		const server = fake({ commits: false });
		const { engine } = asking(server.origin, true);
		await engine.connect();
		server.drop();
		await until(() => engine.connection().state !== "connected");
		await engine.connect();
		expect(server.seen.asks).toEqual([true, false]);
	});
});
