import { describe, expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import { readOffer } from "../src/shared/phone/offer";

describe("the mock engine's phone bridge", () => {
	test("is off at first, runs at an address when switched on, and makes offers only then", async () => {
		const engine = createMockEngine();
		expect(await engine.phoneBridgeStatus()).toEqual({ enabled: false, running: false, address: null, problem: null, fingerprint: null });
		expect(engine.newPhoneOffer()).rejects.toThrow("The phone bridge is not running. Turn on Let phones connect first.");
		const on = await engine.setPhoneBridge({ enabled: true });
		expect(on).toMatchObject({ enabled: true, running: true, address: "192.168.1.24:7420" });
		expect(on.fingerprint).toMatch(/^\S{4} · \S{4} · \S{4}$/);
		const offer = await engine.newPhoneOffer();
		expect(readOffer(offer.link).ok).toBe(true);
		expect(offer.expiresAt).toBeGreaterThan(Date.now());
		expect((await engine.newPhoneOffer()).link).not.toBe(offer.link);
		expect(await engine.setPhoneBridge({ enabled: false })).toMatchObject({ enabled: false, running: false, address: null });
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
});
