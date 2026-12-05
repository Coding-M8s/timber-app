import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createDecipheriv, createECDH, createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import nacl from "tweetnacl";
import { createPhonePairing, phoneFilePath } from "../src/bun/phone-pairing";
import { createPhonePush, phoneAlertSettings } from "../src/bun/phone-push";
import { b64url, fromB64url } from "../src/shared/phone/secure-channel";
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

function setup(status = 201, { enabled = true, notify = true, withPhone = true } = {}) {
	const own = mkdtempSync(join(folder, "case-"));
	const pairing = createPhonePairing({ file: phoneFilePath(join(own, "settings.json")), desktopName: "desk" });
	pairing.setEnabled(enabled);
	pairing.setNotify(notify);
	const offer = pairing.newOffer();
	const device = pairing.acceptOffer(offer.deviceId, nacl.box.keyPair().publicKey, "iPhone", offer.token)!;
	const phone = makePhone();
	if (withPhone) pairing.setPush(device.id, phone.subscription);
	const calls: { url: string; init: RequestInit }[] = [];
	const warned: string[] = [];
	let changed = 0;
	const status_ = { value: status };
	const push = createPhonePush({
		pairing,
		fetch: (async (url: string, init: RequestInit) => {
			calls.push({ url, init });
			return new Response(null, { status: status_.value });
		}) as unknown as typeof fetch,
		now: () => 1_700_000_000_000,
		warn: text => warned.push(text),
		onChange: () => void (changed += 1),
		desktopName: "desk",
	});
	return { pairing, device, phone, push, calls, warned, changed: () => changed, answer: (next: number) => void (status_.value = next) };
}

describe("phoneAlertSettings", () => {
	test("notifies for Needs you only, and only while both switches are on, with no sound", () => {
		const settings = (enabled: boolean, notify: boolean) => phoneAlertSettings({ enabled: () => enabled, notify: () => notify });
		expect(settings(true, true)).toEqual({ notify: true, notifyStates: ["needs-you"], sounds: { "needs-you": null, "done": null, "error": null, "crashed": null } });
		expect(settings(true, false).notify).toBe(false);
		expect(settings(false, true).notify).toBe(false);
		expect(settings(false, false).notify).toBe(false);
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

describe("the alert runner wired to the push, as the main process does", () => {
	const FEATURE = "/work/timber-worktrees/feat-login";
	const session = (status: NonNullable<TerminalSession["status"]> | null): TerminalSession => ({
		id: "s1", kind: "agent", name: "Codex", repository: "/work/timber", worktree: "w", path: FEATURE, shell: "/usr/local/bin/codex", command: "codex",
		state: { kind: "running" }, status, children: [],
	});
	const marked = (state: "working" | "blocked") => ({ state, kind: state === "blocked" ? "permission" : null, progress: null, app: null, title: null, message: state === "blocked" ? "approve Write: src/a.ts" : null }) as const;

	/** One runner as index.ts makes it: the window's attention does not matter, only the phones' two switches. */
	function wired(options: { notify: boolean }) {
		const made = setup(201, options);
		const pushes: Promise<void>[] = [];
		const runner = createAlertRunner({
			attention: () => ({ visible: true, focused: false, selected: { repository: "/work/timber", worktree: FEATURE, id: "feature" }, session: null }),
			settings: () => phoneAlertSettings(made.pairing),
			act: action => {
				if (action.kind === "show") pushes.push(made.push.notify(action.notice));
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

	test("with Notify phones off, nothing is pushed", async () => {
		const { runner, calls, settled } = wired({ notify: false });
		runner.changed({ id: "s1", session: session(marked("working")) });
		runner.changed({ id: "s1", session: session(marked("blocked")) });
		await settled();
		expect(calls).toEqual([]);
		runner.stop();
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
