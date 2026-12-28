import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createDecipheriv, createECDH, createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import nacl from "tweetnacl";
import { pushTopic } from "../src/bun/web-push";
import { createPhonePairing, phoneFilePath } from "../src/bun/phone-pairing";
import { createBellLimiter, createPhonePush, phoneAlertSettings, withoutDoneMessage } from "../src/bun/phone-push";
import { b64url, fromB64url } from "../src/shared/phone/secure-channel";
import { readPushSubscription } from "../src/shared/phone/push";
import { createAlertRunner } from "../src/shared/status-notices";
import type { TerminalSession } from "../src/shared/terminal";
import type { PhonePushPayload } from "../src/shared/phone/push";

let folder: string;
beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "timber-app-phone-push-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const ENDPOINT = "https://push.example/secret-capability-abc123";
const NOTICE = { session: "s1", title: "Claude needs you", body: "In feature-login: approve Write: src/a.ts" };

const hmac = (key: Uint8Array, ...parts: Uint8Array[]) => {
	const made = createHmac("sha256", key);
	for (const part of parts) made.update(part);
	return new Uint8Array(made.digest());
};

/** A phone's side: its keys and the open of one push body. */
function makePhone() {
	const pair = createECDH("prime256v1");
	pair.generateKeys();
	const auth = new Uint8Array(16).fill(9);
	const uaPublic = new Uint8Array(pair.getPublicKey());
	const open = (body: Uint8Array): PhonePushPayload => {
		const salt = body.slice(0, 16);
		const asPublic = body.slice(21, 21 + body[20]!);
		const sealed = body.slice(21 + body[20]!);
		const shared = new Uint8Array(pair.computeSecret(asPublic));
		const info = new Uint8Array([...new TextEncoder().encode("WebPush: info\0"), ...uaPublic, ...asPublic, 1]);
		const prk = hmac(salt, hmac(hmac(auth, shared), info).slice(0, 32));
		const decipher = createDecipheriv("aes-128-gcm", hmac(prk, new TextEncoder().encode("Content-Encoding: aes128gcm\0\x01")).slice(0, 16), hmac(prk, new TextEncoder().encode("Content-Encoding: nonce\0\x01")).slice(0, 12));
		decipher.setAuthTag(Buffer.from(sealed.slice(-16)));
		const padded = Buffer.concat([decipher.update(sealed.slice(0, -16)), decipher.final()]);
		return JSON.parse(padded.subarray(0, -1).toString("utf8"));
	};
	return { subscription: { endpoint: ENDPOINT, p256dh: b64url(uaPublic), auth: b64url(auth) }, open };
}

function setup(status = 201, { enabled = true, notify = true, notifyDone = false, notifyBell = false, withPhone = true, clears = false, gate = null, shows, waiting }: { enabled?: boolean; notify?: boolean; notifyDone?: boolean; notifyBell?: boolean; withPhone?: boolean; clears?: boolean; gate?: Promise<void> | null; shows?: (id: string, session: string) => Promise<boolean>; waiting?: () => number | null } = {}) {
	const own = mkdtempSync(join(folder, "case-"));
	const file = phoneFilePath(join(own, "settings.json"));
	const pairing = createPhonePairing({ file, desktopName: "desk" });
	pairing.setEnabled(enabled);
	pairing.setNotify(notify);
	pairing.setNotifyDone(notifyDone);
	pairing.setNotifyBell(notifyBell);
	const offer = pairing.newOffer();
	const device = pairing.acceptOffer(offer.deviceId, nacl.box.keyPair().publicKey, "iPhone", offer.token)!;
	const phone = makePhone();
	if (withPhone) pairing.setPush(device.id, clears ? { ...phone.subscription, clears: true } : phone.subscription);
	const calls: { url: string; init: RequestInit }[] = [];
	const warned: string[] = [];
	let changed = 0;
	const status_ = { value: status };
	const push = createPhonePush({
		pairing,
		fetch: (async (url: string, init: RequestInit) => {
			calls.push({ url, init });
			if (gate !== null) await gate;
			return new Response(null, { status: status_.value });
		}) as unknown as typeof fetch,
		now: () => 1_700_000_000_000,
		warn: text => warned.push(text),
		onChange: () => void (changed += 1),
		desktopName: "desk",
		...(shows ? { shows } : {}),
		...(waiting ? { waiting } : {}),
	});
	return { file, pairing, device, phone, push, calls, warned, changed: () => changed, answer: (next: number) => void (status_.value = next) };
}

describe("phoneAlertSettings", () => {
	const settings = (enabled: boolean, notify: boolean, notifyDone = false) => phoneAlertSettings({ enabled: () => enabled, notify: () => notify, notifyDone: () => notifyDone });
	const SILENT = { "needs-you": null, "done": null, "error": null, "crashed": null };

	test("notifies for Needs you, by its own switch, only while Let phones connect is on, with no sound", () => {
		expect(settings(true, true)).toEqual({ notify: true, notifyStates: ["needs-you"], sounds: SILENT });
		expect(settings(true, false)).toEqual({ notify: false, notifyStates: [], sounds: SILENT });
		expect(settings(false, true).notify).toBe(false);
		expect(settings(false, false).notify).toBe(false);
	});

	test("Done is its own switch: alone, with Needs you, or off, and needs Let phones connect (issue 825)", () => {
		expect(settings(true, false, true)).toEqual({ notify: true, notifyStates: ["done"], sounds: SILENT });
		expect(settings(true, true, true)).toEqual({ notify: true, notifyStates: ["needs-you", "done"], sounds: SILENT });
		expect(settings(false, true, true).notify).toBe(false);
		expect(settings(false, false, true).notify).toBe(false);
		expect(settings(true, false, false).notify).toBe(false);
	});
});

describe("pushing phones", () => {
	test("a notice goes to a phone, and its body decrypts to the notice", async () => {
		const { push, calls, phone } = setup();
		await push.notify(NOTICE);
		expect(calls).toHaveLength(1);
		expect(calls[0]!.url).toBe(ENDPOINT);
		expect(phone.open(calls[0]!.init.body as Uint8Array)).toEqual({ v: 1, title: NOTICE.title, body: NOTICE.body, session: "s1" });
	});

	test("a notice whose tap opens another session says which (issue 1514)", async () => {
		const { push, calls, phone } = setup();
		await push.notify(NOTICE, undefined, "orch-1");
		expect(phone.open(calls[0]!.init.body as Uint8Array)).toEqual({ v: 1, title: NOTICE.title, body: NOTICE.body, session: "s1", open: "orch-1" });
	});

	test("nothing is fetched while Notify phones is off, while Let phones connect is off, or with no subscription", async () => {
		for (const options of [{ notify: false }, { enabled: false }, { withPhone: false }]) {
			const { push, calls } = setup(201, options);
			await push.notify(NOTICE);
			expect(calls).toEqual([]);
		}
	});

	test("a revoked phone is never pushed", async () => {
		const { push, calls, pairing, device } = setup();
		pairing.revoke(device.id);
		await push.notify(NOTICE);
		expect(calls).toEqual([]);
	});

	test("a 410 or 404 clears the subscription and tells the window", async () => {
		for (const status of [410, 404]) {
			const { push, pairing, changed } = setup(status);
			await push.notify(NOTICE);
			expect(pairing.pushTargets()).toEqual([]);
			expect(changed()).toBe(1);
		}
	});

	test("a 403 keeps the subscription, warns once, and never says the endpoint", async () => {
		const { push, warned, pairing, changed } = setup(403);
		await push.notify(NOTICE);
		expect(warned).toEqual(["A phone's push service refused this desktop's token (403)."]);
		expect(pairing.pushTargets()).toHaveLength(1);
		expect(changed()).toBe(0);
	});

	test("a failure warns once per send, keeps the subscription, and never says the endpoint", async () => {
		const { push, warned, pairing, changed } = setup(500);
		await push.notify(NOTICE);
		expect(warned).toHaveLength(1);
		expect(warned[0]).not.toContain("push.example");
		expect(warned[0]).not.toContain("secret-capability");
		expect(pairing.pushTargets()).toHaveLength(1);
		expect(changed()).toBe(0);
	});
});

describe("a phone that shows the session", () => {
	/** A second paired phone, with an endpoint of its own: one endpoint belongs to one phone. */
	function addPhone(pairing: ReturnType<typeof setup>["pairing"]) {
		const offer = pairing.newOffer();
		const device = pairing.acceptOffer(offer.deviceId, nacl.box.keyPair().publicKey, "Pixel", offer.token)!;
		const subscription = { ...makePhone().subscription, endpoint: "https://push.example/second-capability" };
		pairing.setPush(device.id, subscription);
		return device;
	}

	test("is not pushed, and is asked with its device id and the session", async () => {
		const asked: [string, string][] = [];
		const { push, calls, device } = setup(201, { shows: async (id, session) => (asked.push([id, session]), true) });
		await push.notify(NOTICE);
		expect(calls).toEqual([]);
		expect(asked).toEqual([[device.id, "s1"]]);
	});

	test("is pushed when it does not show it, or when the question fails", async () => {
		for (const shows of [async () => false, () => Promise.reject(new Error("socket")), () => { throw new Error("sync"); }]) {
			const { push, calls } = setup(201, { shows });
			await push.notify(NOTICE);
			expect(calls).toHaveLength(1);
		}
	});

	test("does not hold up another phone, which is pushed while the first is still asked", async () => {
		let answerFirst: (shown: boolean) => void = () => undefined;
		let first = "";
		const ctx = setup(201, {
			shows: id => id === first ? new Promise<boolean>(resolve => void (answerFirst = resolve)) : Promise.resolve(false),
		});
		first = ctx.device.id;
		const second = addPhone(ctx.pairing);
		const running = ctx.push.notify(NOTICE);
		await Bun.sleep(20);
		expect(ctx.calls.map(call => call.url)).toEqual(["https://push.example/second-capability"]);
		expect(second.id).not.toBe(first);
		answerFirst(true);
		await running;
		expect(ctx.calls).toHaveLength(1);
	});

	test("is pushed when its answer is false after a wait", async () => {
		let answer: (shown: boolean) => void = () => undefined;
		const { push, calls } = setup(201, { shows: () => new Promise<boolean>(resolve => void (answer = resolve)) });
		const running = push.notify(NOTICE);
		await Bun.sleep(10);
		expect(calls).toEqual([]);
		answer(false);
		await running;
		expect(calls).toHaveLength(1);
	});

	test("is not pushed when it was removed, or Notify phones was turned off, while asked", async () => {
		for (const change of [
			(ctx: ReturnType<typeof setup>) => ctx.pairing.revoke(ctx.device.id),
			(ctx: ReturnType<typeof setup>) => ctx.pairing.setPush(ctx.device.id, null),
			(ctx: ReturnType<typeof setup>) => ctx.pairing.setNotify(false),
			(ctx: ReturnType<typeof setup>) => ctx.pairing.setEnabled(false),
		]) {
			let answer: (shown: boolean) => void = () => undefined;
			const ctx = setup(201, { shows: () => new Promise<boolean>(resolve => void (answer = resolve)) });
			const running = ctx.push.notify(NOTICE);
			await Bun.sleep(5);
			change(ctx);
			answer(false);
			await running;
			expect(ctx.calls).toEqual([]);
		}
	});

	test("is not pushed a bell it shows, nor one whose switch was turned off while asked", async () => {
		const showing = setup(201, { notifyBell: true, shows: async () => true });
		await showing.push.notify(NOTICE, "bell");
		expect(showing.calls).toEqual([]);
		let answer: (shown: boolean) => void = () => undefined;
		const ctx = setup(201, { notifyBell: true, shows: () => new Promise<boolean>(resolve => void (answer = resolve)) });
		const running = ctx.push.notify(NOTICE, "bell");
		await Bun.sleep(5);
		ctx.pairing.setNotifyBell(false);
		answer(false);
		await running;
		expect(ctx.calls).toEqual([]);
	});

	test("the test notification does not ask", async () => {
		let asked = 0;
		const { push, calls, device } = setup(201, { shows: async () => (asked += 1, true) });
		await push.test(device.id);
		expect(asked).toBe(0);
		expect(calls).toHaveLength(1);
	});
});

test("a phone that turned notifications on after the alert went out gets no clear for it (issue 827)", async () => {
	const { push, calls, phone, pairing, device } = setup(201, { withPhone: false });
	await push.notify(NOTICE);
	pairing.setPush(device.id, { ...phone.subscription, clears: true });
	await push.clear("s1");
	expect(calls).toEqual([]);
	await push.notify(NOTICE);
	await push.clear("s1");
	expect(calls).toHaveLength(2);
});

describe("the alert runner wired to the push, as the main process does", () => {
	const FEATURE = "/work/timber-worktrees/feat-login";
	const session = (status: NonNullable<TerminalSession["status"]> | null): TerminalSession => ({
		id: "s1", kind: "agent", name: "Codex", repository: "/work/timber", worktree: "w", path: FEATURE, shell: "/usr/local/bin/codex", command: "codex",
		state: { kind: "running" }, status, children: [],
	});
	const marked = (state: "working" | "blocked") => ({ state, kind: state === "blocked" ? "permission" : null, progress: null, app: null, title: null, message: state === "blocked" ? "approve Write: src/a.ts" : null }) as const;

	/** One runner as index.ts makes it: the window's attention does not matter, only the phones' two switches. */
	function wired(options: { notify: boolean; clears?: boolean }) {
		const made = setup(201, options);
		const pushes: Promise<void>[] = [];
		const runner = createAlertRunner({
			attention: () => ({ visible: true, focused: false, selected: { repository: "/work/timber", worktree: FEATURE, id: "feature" }, session: null }),
			settings: () => phoneAlertSettings(made.pairing),
			act: action => {
				if (action.kind === "show") pushes.push(made.push.notify(action.notice));
				if (action.kind === "withdraw") pushes.push(made.push.clear(action.session));
			},
		});
		return { ...made, runner, settled: () => Promise.all(pushes) };
	}

	test("a marked session that moves into Needs you is pushed once, with the agent's words", async () => {
		const { runner, calls, phone, settled } = wired({ notify: true });
		runner.changed({ id: "s1", session: session(marked("working")) });
		await settled();
		expect(calls).toEqual([]);
		runner.changed({ id: "s1", session: session(marked("blocked")) });
		await settled();
		expect(calls).toHaveLength(1);
		expect(phone.open(calls[0]!.init.body as Uint8Array)).toEqual({ v: 1, title: "Codex needs you", body: "In feat-login: approve Write: src/a.ts", session: "s1" });
		runner.stop();
	});

	test("seen, or no longer needing the person, takes the push back once, and a session left alone is not touched (issue 827)", async () => {
		const { runner, calls, phone, settled } = wired({ notify: true, clears: true });
		runner.changed({ id: "s1", session: session(marked("working")) });
		runner.changed({ id: "s1", session: session(marked("blocked")) });
		runner.changed({ id: "s2", session: { ...session(marked("working")), id: "s2" } });
		runner.changed({ id: "s2", session: { ...session(marked("blocked")), id: "s2" } });
		await settled();
		expect(calls).toHaveLength(2);
		runner.seen("s1");
		runner.seen("s1");
		await settled();
		expect(calls).toHaveLength(3);
		expect(phone.open(calls[2]!.init.body as Uint8Array)).toMatchObject({ clear: true, session: "s1" });
		// Its status holds, so seen stays quiet: no new push and no second clear.
		runner.changed({ id: "s1", session: session(marked("blocked")) });
		await settled();
		expect(calls).toHaveLength(3);
		// The other leaves Needs you: its push is taken back.
		runner.changed({ id: "s2", session: { ...session(marked("working")), id: "s2" } });
		await settled();
		expect(calls).toHaveLength(4);
		expect(phone.open(calls[3]!.init.body as Uint8Array)).toMatchObject({ clear: true, session: "s2" });
		runner.stop();
	});

	test("with Notify phones off, nothing is pushed", async () => {
		const { runner, calls, settled } = wired({ notify: false });
		runner.changed({ id: "s1", session: session(marked("working")) });
		runner.changed({ id: "s1", session: session(marked("blocked")) });
		await settled();
		expect(calls).toEqual([]);
		runner.stop();
	});
});

describe("the Done and bell triggers (issue 825)", () => {
	const FEATURE = "/work/timber-worktrees/feat-login";
	const ATTENTION = { visible: true, focused: false, selected: { repository: "/work/timber", worktree: FEATURE, id: "feature" }, session: null };
	const session = (status: NonNullable<TerminalSession["status"]> | null, more: Partial<TerminalSession> = {}): TerminalSession => ({
		id: "s1", kind: "agent", name: "Codex", repository: "/work/timber", worktree: "w", path: FEATURE, shell: "/usr/local/bin/codex", command: "codex",
		state: { kind: "running" }, status, children: [], ...more,
	});
	const status = (state: "working" | "blocked" | "done", message: string | null) => ({ state, kind: state === "blocked" ? "permission" : null, progress: null, app: null, title: null, message }) as const;
	const header = (call: { init: RequestInit }, name: string) => (call.init.headers as Record<string, string>)[name];

	/** The phones' runner as index.ts makes it, with a clock the test moves. */
	function wired(options: Parameters<typeof setup>[1]) {
		const made = setup(201, options);
		const clock = { now: 1_000_000 };
		const pushes: Promise<void>[] = [];
		const runner = createAlertRunner({
			attention: () => ATTENTION,
			settings: () => phoneAlertSettings(made.pairing),
			act: action => {
				if (action.kind === "show") pushes.push(made.push.notify(action.notice));
			},
			now: () => clock.now,
			setTimer: () => 0,
			clearTimer: () => {},
		});
		const heard = (next: TerminalSession) => runner.changed(withoutDoneMessage({ id: "s1", session: next }));
		return { ...made, runner, clock, heard, settled: () => Promise.all(pushes) };
	}

	test("a Done push goes out once with only Done switched on, says the worktree and session, and holds no message", async () => {
		const { heard, calls, phone, settled, runner } = wired({ notify: false, notifyDone: true });
		heard(session(status("working", null)));
		heard(session(status("done", "printed secret-token=abc123")));
		await settled();
		expect(calls).toHaveLength(1);
		expect(phone.open(calls[0]!.init.body as Uint8Array)).toEqual({ v: 1, title: "Codex is done", body: "In feat-login: Done", session: "s1" });
		expect(header(calls[0]!, "Topic")).toBe(pushTopic("s1"));
		runner.stop();
	});

	test("a Needs you push is unchanged, with the agent's own words, and does not need Done on", async () => {
		const { heard, calls, phone, settled, runner } = wired({ notify: true, notifyDone: false });
		heard(session(status("working", null)));
		heard(session(status("blocked", "approve Write: src/a.ts")));
		heard(session(status("done", "all finished")));
		await settled();
		expect(calls).toHaveLength(1);
		expect(phone.open(calls[0]!.init.body as Uint8Array)).toEqual({ v: 1, title: "Codex needs you", body: "In feat-login: approve Write: src/a.ts", session: "s1" });
		runner.stop();
	});

	test("both on: Needs you keeps its message and Done drops it", async () => {
		const { heard, calls, phone, settled, runner, clock } = wired({ notify: true, notifyDone: true });
		heard(session(status("working", null)));
		heard(session(status("blocked", "approve Write: src/a.ts")));
		clock.now += 1000;
		heard(session(status("done", "tail of the build log")));
		await settled();
		expect(calls.map(call => phone.open(call.init.body as Uint8Array).body)).toEqual(["In feat-login: approve Write: src/a.ts", "In feat-login: Done"]);
		runner.stop();
	});

	test("a second Done inside 10 seconds is not pushed, and one after the interval is", async () => {
		const { heard, calls, settled, runner, clock } = wired({ notify: false, notifyDone: true });
		heard(session(status("working", null)));
		heard(session(status("done", null)));
		clock.now += 3000;
		heard(session(status("working", null)));
		heard(session(status("done", null)));
		await settled();
		expect(calls).toHaveLength(1);
		runner.stop();
		const later = wired({ notify: false, notifyDone: true });
		later.heard(session(status("working", null)));
		later.heard(session(status("done", null)));
		later.clock.now += 11_000;
		later.heard(session(status("working", null)));
		later.heard(session(status("done", null)));
		await later.settled();
		expect(later.calls).toHaveLength(2);
		later.runner.stop();
	});

	test("nothing is pushed for Done or a bell when only their switches are off (Needs you off too)", async () => {
		const { heard, calls, settled, runner } = wired({ notify: false });
		heard(session(status("working", null)));
		heard(session(status("done", null)));
		await settled();
		const { push, calls: bellCalls } = setup(201, { notify: false });
		await push.notify({ session: "s1", title: "Terminal rang its bell", body: "In feat-login: Terminal bell" }, "bell");
		expect(calls).toEqual([]);
		expect(bellCalls).toEqual([]);
		runner.stop();
	});

	test("Done never reaches a phone with Let phones connect off", async () => {
		const { heard, calls, settled, runner } = wired({ enabled: false, notifyDone: true });
		heard(session(status("working", null)));
		heard(session(status("done", null)));
		await settled();
		expect(calls).toEqual([]);
		runner.stop();
	});

	test("withoutDoneMessage drops only a Done status's message and never changes the change", () => {
		const done = { id: "s1", session: session(status("done", "secret")) };
		const before = structuredClone(done);
		const stripped = withoutDoneMessage(done);
		expect(stripped.session!.status!.message).toBeNull();
		expect(stripped.session!.status).toEqual({ ...done.session.status!, message: null });
		expect(done).toEqual(before);
		const blocked = { id: "s1", session: session(status("blocked", "approve")) };
		expect(withoutDoneMessage(blocked)).toBe(blocked);
		const working = { id: "s1", session: session(status("working", "x")) };
		expect(withoutDoneMessage(working)).toBe(working);
		const none = { id: "s1", session: session(null) };
		expect(withoutDoneMessage(none)).toBe(none);
		const gone = { id: "s1", session: null };
		expect(withoutDoneMessage(gone)).toBe(gone);
		// A root Done with a task that needs the person is a Needs you, whose message stays.
		const waiting = { id: "s1", session: session(status("done", "root"), { children: [{ id: "t", state: "blocked", kind: "permission", progress: null, app: null, title: null, message: "approve" }] }) };
		expect(withoutDoneMessage(waiting)).toBe(waiting);
	});

	test("a bell is not pushed with its own switch off, whatever the other two say", async () => {
		const { push, calls } = setup(201, { notify: true, notifyDone: true, notifyBell: false });
		await push.notify({ session: "s1", title: "Terminal rang its bell", body: "In feat-login: Terminal bell" }, "bell");
		expect(calls).toEqual([]);
	});

	test("a bell is pushed as one: its own topic, the kind in the payload, and the plain session to open", async () => {
		const { push, calls, phone } = setup(201, { notify: false, notifyBell: true });
		await push.notify({ session: "s1", title: "Terminal rang its bell", body: "In feat-login: Terminal bell" }, "bell");
		await push.notify({ session: "s1", title: "Codex needs you", body: "In feat-login: approve" });
		expect(phone.open(calls[0]!.init.body as Uint8Array)).toEqual({ v: 1, title: "Terminal rang its bell", body: "In feat-login: Terminal bell", session: "s1", kind: "bell" });
		expect(header(calls[0]!, "Topic")).toBe(pushTopic("s1:bell"));
		expect(header(calls[0]!, "Topic")).not.toBe(pushTopic("s1"));
		// The second push needs Let phones connect and any trigger, and carries no kind.
		expect(phone.open(calls[1]!.init.body as Uint8Array)).toEqual({ v: 1, title: "Codex needs you", body: "In feat-login: approve", session: "s1" });
		expect(header(calls[1]!, "Topic")).toBe(pushTopic("s1"));
	});
});

describe("the bell limiter (issue 825)", () => {
	const shell = { id: "t1", name: "Terminal", path: "/work/timber-worktrees/feat-login" };
	const other = { id: "t2", name: "Terminal 2", path: "/work/timber-worktrees/other" };

	test("a bell says the session's name and the worktree's folder, and nothing else", () => {
		expect(createBellLimiter().rang(shell, true, 0)).toEqual({ session: "t1", title: "Terminal rang its bell", body: "In feat-login: Terminal bell" });
	});

	test("a second bell inside 10 seconds is dropped, not delayed, and one after it is sent", () => {
		const limiter = createBellLimiter();
		expect(limiter.rang(shell, true, 1000)).not.toBeNull();
		expect(limiter.rang(shell, true, 1000 + 9999)).toBeNull();
		// The dropped bell did not move the interval.
		expect(limiter.rang(shell, true, 1000 + 10_000)).not.toBeNull();
		expect(limiter.rang(shell, true, 1000 + 10_001)).toBeNull();
	});

	test("another session is independent", () => {
		const limiter = createBellLimiter();
		expect(limiter.rang(shell, true, 0)).not.toBeNull();
		expect(limiter.rang(other, true, 1)).toMatchObject({ session: "t2", title: "Terminal 2 rang its bell" });
	});

	test("while off it rings nothing and records nothing", () => {
		const limiter = createBellLimiter();
		expect(limiter.rang(shell, false, 0)).toBeNull();
		expect(limiter.rang(shell, true, 1)).not.toBeNull();
	});

	test("a session that is gone is forgotten, so a new one with its id rings at once", () => {
		const limiter = createBellLimiter();
		limiter.rang(shell, true, 0);
		limiter.changed({ id: "t1", session: null });
		expect(limiter.rang(shell, true, 1)).not.toBeNull();
		limiter.changed({ id: "t1", session: { ...({} as TerminalSession) } });
		expect(limiter.rang(shell, true, 2)).toBeNull();
	});
});

describe("taking a notification back (issue 827)", () => {
	const OTHER = { session: "s2", title: "Codex needs you", body: "In other: approve" };

	test("a clear goes only to a phone that was sent that alert and declared it takes clears, to the alert's topic, and once", async () => {
		const { push, calls, phone } = setup(201, { clears: true });
		await push.notify(NOTICE);
		await push.clear("s1");
		expect(calls).toHaveLength(2);
		expect(calls[1]!.url).toBe(ENDPOINT);
		expect(calls[1]!.init.headers).toMatchObject({ Topic: (calls[0]!.init.headers as Record<string, string>).Topic });
		const clear = phone.open(calls[1]!.init.body as Uint8Array);
		expect(clear).toMatchObject({ v: 1, clear: true, session: "s1" });
		expect(typeof clear.title).toBe("string");
		expect(typeof clear.body).toBe("string");
		await push.clear("s1");
		expect(calls).toHaveLength(2);
	});

	test("a phone that did not declare it, such as an iPhone, is never sent a clear", async () => {
		const { push, calls } = setup(201);
		await push.notify(NOTICE);
		await push.clear("s1");
		expect(calls).toHaveLength(1);
	});

	test("another session's alert is left alone, and a session never alerted sends nothing", async () => {
		const { push, calls, phone } = setup(201, { clears: true });
		await push.notify(NOTICE);
		await push.notify(OTHER);
		await push.clear("s3");
		expect(calls).toHaveLength(2);
		await push.clear("s2");
		expect(calls).toHaveLength(3);
		expect(phone.open(calls[2]!.init.body as Uint8Array)).toMatchObject({ clear: true, session: "s2" });
		await push.clear("s1");
		expect(calls).toHaveLength(4);
		expect(phone.open(calls[3]!.init.body as Uint8Array)).toMatchObject({ clear: true, session: "s1" });
	});

	test("a phone whose alert failed, and one whose subscription was dropped or made again without clears, gets none", async () => {
		const failing = setup(500, { clears: true });
		await failing.push.notify(NOTICE);
		await failing.push.clear("s1");
		expect(failing.calls).toHaveLength(1);
		const changed = setup(201, { clears: true });
		await changed.push.notify(NOTICE);
		changed.pairing.setPush(changed.device.id, changed.phone.subscription);
		await changed.push.clear("s1");
		expect(changed.calls).toHaveLength(1);
		const dropped = setup(201, { clears: true });
		await dropped.push.notify(NOTICE);
		dropped.pairing.setPush(dropped.device.id, null);
		await dropped.push.clear("s1");
		expect(dropped.calls).toHaveLength(1);
	});

	test("nothing is sent with either switch off, to a revoked phone, or after stop", async () => {
		for (const turnOff of [(made: ReturnType<typeof setup>) => made.pairing.setNotify(false), (made: ReturnType<typeof setup>) => made.pairing.setEnabled(false), (made: ReturnType<typeof setup>) => made.pairing.revoke(made.device.id), (made: ReturnType<typeof setup>) => made.push.stop()]) {
			const made = setup(201, { clears: true });
			await made.push.notify(NOTICE);
			turnOff(made);
			await made.push.clear("s1");
			expect(made.calls).toHaveLength(1);
		}
	});

	test("a clear never overtakes the alert still being sent", async () => {
		let release = () => {};
		const gate = new Promise<void>(resolve => void (release = resolve));
		const { push, calls, phone } = setup(201, { clears: true, gate });
		const alert = push.notify(NOTICE);
		const clear = push.clear("s1");
		await new Promise(resolve => setTimeout(resolve, 20));
		expect(calls).toHaveLength(1);
		release();
		await Promise.all([alert, clear]);
		expect(calls).toHaveLength(2);
		expect(phone.open(calls[0]!.init.body as Uint8Array)).toMatchObject({ title: NOTICE.title });
		expect(phone.open(calls[1]!.init.body as Uint8Array)).toMatchObject({ clear: true });
	});

	test("a failed clear warns without the endpoint and never throws, and a 410 drops the phone", async () => {
		const made = setup(201, { clears: true });
		await made.push.notify(NOTICE);
		made.answer(500);
		await made.push.clear("s1");
		expect(made.warned).toHaveLength(1);
		expect(made.warned[0]).not.toContain("push.example");
		const gone = setup(201, { clears: true });
		await gone.push.notify(NOTICE);
		gone.answer(410);
		await gone.push.clear("s1");
		expect(gone.pairing.pushTargets()).toEqual([]);
		expect(gone.changed()).toBe(1);
	});

	test("one clear takes back a session's alert and its bell, and a bell alone goes to the bell's own topic (issue 825)", async () => {
		const topic = (call: { init: RequestInit }) => (call.init.headers as Record<string, string>).Topic;
		const both = setup(201, { clears: true, notifyBell: true });
		await both.push.notify(NOTICE, "bell");
		await both.push.notify(NOTICE);
		await both.push.notify(NOTICE, "bell");
		await both.push.clear("s1");
		expect(both.calls).toHaveLength(4);
		expect(topic(both.calls[3]!)).toBe(pushTopic("s1"));
		const alone = setup(201, { clears: true, notify: false, notifyBell: true });
		await alone.push.notify(NOTICE, "bell");
		await alone.push.clear("s1");
		expect(alone.calls).toHaveLength(2);
		expect(topic(alone.calls[1]!)).toBe(pushTopic("s1:bell"));
	});

	test("a phone that showed the session was not alerted, so it gets no clear (issue 826)", async () => {
		const { push, calls } = setup(201, { clears: true, shows: async () => true });
		await push.notify(NOTICE);
		await push.clear("s1");
		expect(calls).toEqual([]);
	});

	test("a bell is held until its session is seen or gone", () => {
		const limiter = createBellLimiter();
		const shell = { id: "t1", name: "Terminal", path: "/work/a" };
		limiter.rang(shell, false, 0);
		expect(limiter.held()).toEqual([]);
		limiter.rang(shell, true, 0);
		limiter.rang({ ...shell, id: "t2" }, true, 0);
		expect(limiter.held()).toEqual(["t1", "t2"]);
		expect(limiter.seen("t1")).toBe(true);
		expect(limiter.seen("t1")).toBe(false);
		limiter.changed({ id: "t2", session: null });
		expect(limiter.held()).toEqual([]);
	});

	test("the declaration is kept only when exactly true, stored, and compared", () => {
		const { subscription } = makePhone();
		expect(readPushSubscription({ ...subscription, clears: true }).clears).toBe(true);
		for (const value of [false, "true", 1, null]) expect("clears" in readPushSubscription({ ...subscription, clears: value })).toBe(false);
		expect("clears" in readPushSubscription(subscription)).toBe(false);
		const made = setup(201, { clears: true });
		expect(made.pairing.pushTargets()[0]!.subscription.clears).toBe(true);
		const again = createPhonePairing({ file: made.file, desktopName: "desk" });
		expect(again.pushTargets()[0]!.subscription.clears).toBe(true);
		const plain = setup(201);
		expect("clears" in createPhonePairing({ file: plain.file, desktopName: "desk" }).pushTargets()[0]!.subscription).toBe(false);
	});
});

describe("the test notification", () => {
	test("goes to one phone with Notify phones off, and says it works", async () => {
		const { push, calls, phone, device } = setup(201, { notify: false });
		await push.test(device.id);
		expect(phone.open(calls[0]!.init.body as Uint8Array)).toEqual({ v: 1, title: "Timber", body: "Notifications from desk work.", session: null });
	});

	test("says why it cannot: Let phones connect off, no subscription, a failed send, a dropped one", async () => {
		await expect(setup(201, { enabled: false }).push.test("x")).rejects.toThrow("Let phones connect is off.");
		const without = setup(201, { withPhone: false });
		await expect(without.push.test(without.device.id)).rejects.toThrow("This phone has not turned on notifications.");
		const failing = setup(500);
		await expect(failing.push.test(failing.device.id)).rejects.toThrow("The push service answered 500.");
		const gone = setup(410);
		await expect(gone.push.test(gone.device.id)).rejects.toThrow("turned off");
		expect(gone.pairing.pushTargets()).toEqual([]);
		expect(gone.changed()).toBe(1);
		const refused = setup(403);
		await expect(refused.push.test(refused.device.id)).rejects.toThrow("The push service refused this desktop's token (403). Check this computer's clock, then turn notifications off and on again in the phone's Timber page.");
		expect(refused.pairing.pushTargets()).toHaveLength(1);
		expect(refused.changed()).toBe(0);
		const message = await failing.push.test(failing.device.id).catch(error => String(error));
		expect(message).not.toContain("push.example");
	});
});

test("fromB64url is what the subscription holds", () => {
	expect(fromB64url(makePhone().subscription.p256dh)!.length).toBe(65);
});

describe("the number for the phone's icon (issue 828)", () => {
	test("every push carries how many sessions need the person and when it was counted, read at send time", async () => {
		let count: number | null = 2;
		const { push, calls, phone } = setup(201, { clears: true, waiting: () => count });
		await push.notify(NOTICE);
		expect(phone.open(calls[0]!.init.body as Uint8Array)).toEqual({ v: 1, title: NOTICE.title, body: NOTICE.body, session: "s1", badge: 2, at: 1_700_000_000_000 });
		count = 0;
		await push.clear("s1");
		expect(phone.open(calls[1]!.init.body as Uint8Array)).toMatchObject({ clear: true, session: "s1", badge: 0, at: 1_700_000_000_000 });
		count = 5;
		await push.notify({ ...NOTICE, session: "s2" });
		expect(phone.open(calls[2]!.init.body as Uint8Array)).toMatchObject({ session: "s2", badge: 5 });
	});

	test("a bell and a test push carry it too", async () => {
		const { push, calls, phone, device } = setup(201, { notifyBell: true, waiting: () => 3 });
		await push.notify(NOTICE, "bell");
		await push.test(device.id);
		expect(phone.open(calls[0]!.init.body as Uint8Array)).toMatchObject({ kind: "bell", badge: 3, at: 1_700_000_000_000 });
		expect(phone.open(calls[1]!.init.body as Uint8Array)).toMatchObject({ session: null, badge: 3, at: 1_700_000_000_000 });
	});

	test("with no count known, or none asked for, both fields are left out", async () => {
		for (const waiting of [() => null, undefined]) {
			const { push, calls, phone, device } = setup(201, waiting === undefined ? {} : { waiting });
			await push.notify(NOTICE);
			await push.test(device.id);
			expect(phone.open(calls[0]!.init.body as Uint8Array)).toEqual({ v: 1, title: NOTICE.title, body: NOTICE.body, session: "s1" });
			expect(phone.open(calls[1]!.init.body as Uint8Array)).not.toHaveProperty("badge");
		}
	});
});
