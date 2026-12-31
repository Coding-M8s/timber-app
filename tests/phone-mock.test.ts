import { describe, expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import { readOffer } from "../src/shared/phone/offer";
import type { PhoneAsks } from "../src/shared/phone/settings";

describe("the mock engine's phone bridge", () => {
	test("is off at first, runs at an address when switched on, and makes offers only then", async () => {
		const engine = createMockEngine();
		expect(await engine.phoneBridgeStatus()).toEqual({ enabled: false, running: false, address: null, problem: null, fingerprint: null, secureAddress: null, secureProblem: null, notify: true, notifyDone: true, notifyBell: false, permissions: { conflicts: true, edit: true, repositories: true, issues: true, removal: true } });
		expect(engine.newPhoneOffer()).rejects.toThrow("The phone bridge is not running. Turn on Let phones connect first.");
		const on = await engine.setPhoneBridge({ enabled: true });
		expect(on).toMatchObject({ enabled: true, running: true, address: "192.168.1.24:7420" });
		expect(on.fingerprint).toMatch(/^\S{4} · \S{4} · \S{4}$/);
		const offer = await engine.newPhoneOffer();
		expect(readOffer(offer.link).ok).toBe(true);
		expect(offer.link.startsWith("http://")).toBe(true);
		expect(offer.wifiLink).toBe(offer.link);
		expect(offer.expiresAt).toBeGreaterThan(Date.now());
		expect((await engine.newPhoneOffer()).link).not.toBe(offer.link);
		expect(await engine.setPhoneBridge({ enabled: false })).toMatchObject({ enabled: false, running: false, address: null });
	});

	test("phones ask only while a code is made, and Allow pairs one (issue 1224)", async () => {
		const engine = createMockEngine();
		let told: PhoneAsks = { asks: [], spent: false };
		engine.onPhoneAsksChanged(next => (told = next));
		await engine.setPhoneBridge({ enabled: true });
		engine.askMockPhone("iPhone", "004815");
		expect(told.asks).toEqual([]);
		await engine.newPhoneOffer();
		engine.askMockPhone("iPhone", "004815");
		engine.askMockPhone("Phone", "999000");
		const [allowed, denied] = told.asks;
		await engine.answerPhoneAsk({ id: allowed!.id, allow: true });
		await engine.answerPhoneAsk({ id: denied!.id, allow: false });
		expect((await engine.listPhones()).map(phone => phone.name)).toEqual(["iPhone"]);
		expect(engine.answerPhoneAsk({ id: allowed!.id, allow: true })).rejects.toThrow("That request is gone");

		engine.askMockPhone("iPad", "111111");
		engine.spendMockPhoneAsks();
		expect(told.spent).toBe(true);
		await engine.endPhoneOffer();
		expect(told).toEqual({ asks: [], spent: false });
		expect(await engine.checkPhoneAway()).toEqual({ installed: false, signedIn: false, certificates: false, phoneOnline: false });
		engine.setMockPhoneAway({ installed: true, signedIn: true, certificates: false, phoneOnline: true });
		expect(await engine.checkPhoneAway()).toMatchObject({ installed: true, certificates: false });
	});

	test("a computer's link says it is one, lets nothing ask, and lists what pairs with it as a computer (issue 1647)", async () => {
		const engine = createMockEngine();
		let told: PhoneAsks = { asks: [], spent: false };
		engine.onPhoneAsksChanged(next => (told = next));
		await engine.setPhoneBridge({ enabled: true });
		const read = readOffer((await engine.newPhoneOffer({ device: "computer" })).link);
		expect(read.ok && read.offer.device).toBe("computer");
		engine.askMockPhone("Phone", "004815");
		expect(told.asks).toEqual([]);
		engine.pairMockPhone("Work laptop", "computer");
		engine.pairMockPhone("iPhone");
		expect((await engine.listPhones()).map(each => [each.name, each.kind])).toEqual([["Work laptop", "computer"], ["iPhone", "phone"]]);
	});

	test("a problem switching on is told in the status", async () => {
		const engine = createMockEngine();
		engine.failPhoneBridge("Port 7420 is in use by another program.");
		expect(await engine.setPhoneBridge({ enabled: true })).toMatchObject({ enabled: true, running: false, problem: "Port 7420 is in use by another program." });
	});

	test("phones pair, connect, disconnect, and are removed, and listeners hear each change", async () => {
		const engine = createMockEngine();
		const heard: number[] = [];
		const stop = engine.onPhonesChanged(phones => heard.push(phones.length));
		const id = engine.pairMockPhone("iPhone");
		expect(await engine.listPhones()).toMatchObject([{ id, name: "iPhone", connected: true }]);
		engine.setMockPhoneConnected(id, false);
		expect((await engine.listPhones())[0]!.connected).toBe(false);
		expect(await engine.revokePhone({ id })).toEqual([]);
		expect(heard).toEqual([1, 1, 0]);
		stop();
		engine.pairMockPhone("Pixel");
		expect(heard).toHaveLength(3);
	});

	test("switching the bridge off lists every phone as disconnected and tells listeners", async () => {
		const engine = createMockEngine();
		await engine.setPhoneBridge({ enabled: true });
		const id = engine.pairMockPhone("iPhone");
		const heard: boolean[][] = [];
		engine.onPhonesChanged(phones => heard.push(phones.map(phone => phone.connected)));
		await engine.setPhoneBridge({ enabled: false });
		expect(heard).toEqual([[false]]);
		expect(await engine.listPhones()).toMatchObject([{ id, connected: false }]);
	});

	test("an https address changes the offer's link, keeps the Wi-Fi one, and tells status listeners", async () => {
		const engine = createMockEngine();
		const heard: (string | null)[] = [];
		const stop = engine.onPhoneStatusChanged(status => heard.push(status.secureAddress));
		await engine.setPhoneBridge({ enabled: true });
		engine.setMockPhoneSecure("desk.tail1234.ts.net:7420");
		expect(await engine.phoneBridgeStatus()).toMatchObject({ secureAddress: "desk.tail1234.ts.net:7420", secureProblem: null, notify: true, notifyDone: true, notifyBell: false, permissions: { conflicts: true } });
		const offer = await engine.newPhoneOffer();
		expect(offer.link.startsWith("https://desk.tail1234.ts.net:7420/#")).toBe(true);
		expect(offer.wifiLink?.startsWith("http://192.168.1.24:7420/#")).toBe(true);
		expect(readOffer(offer.link)).toMatchObject({ ok: true, origin: "https://desk.tail1234.ts.net:7420" });
		engine.setMockPhoneSecure(null, "Tailscale is on, but HTTPS certificates are off for this tailnet.");
		expect(await engine.phoneBridgeStatus()).toMatchObject({ secureAddress: null, secureProblem: expect.stringContaining("HTTPS certificates are off") });
		stop();
		engine.setMockPhoneSecure("x:1");
		expect(heard).toEqual(["desk.tail1234.ts.net:7420", null]);
	});

	test("notifications: a switch the status shows, a test only for a phone with push, and push shown in the list", async () => {
		const engine = createMockEngine();
		expect((await engine.phoneBridgeStatus()).notify).toBe(true);
		expect((await engine.setPhoneNotify({ trigger: "needs-you", enabled: false })).notify).toBe(false);
		expect((await engine.setPhoneNotify({ trigger: "needs-you", enabled: true })).notify).toBe(true);
		expect((await engine.phoneBridgeStatus()).notify).toBe(true);
		const id = engine.pairMockPhone("iPhone");
		expect(await engine.listPhones()).toMatchObject([{ id, push: false }]);
		expect(engine.testPhoneNotify({ id })).rejects.toThrow("This phone has not turned on notifications.");
		const heard: boolean[] = [];
		engine.onPhonesChanged(phones => heard.push(phones[0]!.push));
		engine.setMockPhonePush(id, true);
		expect(heard).toEqual([true]);
		expect(await engine.listPhones()).toMatchObject([{ id, push: true }]);
		await engine.testPhoneNotify({ id });
		expect(engine.testPhoneNotify({ id: "nobody" })).rejects.toThrow("This phone has not turned on notifications.");
		expect((await engine.setPhoneNotify({ trigger: "needs-you", enabled: false })).notify).toBe(false);
	});

	test("each trigger is its own switch, the bell alone off at first (issues 825 and 1223)", async () => {
		const engine = createMockEngine();
		expect(await engine.phoneBridgeStatus()).toMatchObject({ notify: true, notifyDone: true, notifyBell: false });
		await engine.setPhoneNotify({ trigger: "needs-you", enabled: false });
		await engine.setPhoneNotify({ trigger: "done", enabled: false });
		expect(await engine.setPhoneNotify({ trigger: "done", enabled: true })).toMatchObject({ notify: false, notifyDone: true, notifyBell: false });
		expect(await engine.setPhoneNotify({ trigger: "bell", enabled: true })).toMatchObject({ notify: false, notifyDone: true, notifyBell: true });
		expect(await engine.setPhoneNotify({ trigger: "done", enabled: false })).toMatchObject({ notify: false, notifyDone: false, notifyBell: true });
	});
});
