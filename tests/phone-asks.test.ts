import { describe, expect, test } from "bun:test";
import nacl from "tweetnacl";
import { ASK_BUDGET, ASK_LIFE_MS, DOOR_LIFE_MS, MAX_ASKS, askName, createPhoneAskDoor } from "../src/bun/phone-asks";
import type { PhoneAsks } from "../src/shared/phone/settings";
import { ManualClock } from "./support/manual-clock";

/* The phones asking to be allowed (issue 1224): what ends an ask, and what one opening lets through. */

function door() {
	const clock = new ManualClock();
	const ended: string[] = [];
	const told: PhoneAsks[] = [];
	const made = createPhoneAskDoor<string>({ clock, end: holder => ended.push(holder), onChange: asks => told.push(asks) });
	const ask = (holder: string, deviceId = holder, phoneKey = nacl.box.keyPair().publicKey) => made.list({ holder, deviceId, phoneKey, token: "t", name: "iPhone", check: "123456" });
	return { ...made, clock, ended, told, ask, listed: () => told.at(-1)?.asks ?? [] };
}

describe("the ask door", () => {
	test("takes nothing while closed", () => {
		const held = door();
		expect(held.isOpen()).toBe(false);
		expect(held.spend()).toBe(false);
		expect(held.ask("a")).toBe(false);
	});

	test("gives an ask an id of its own, and never tells the token or the key", () => {
		const held = door();
		held.open();
		held.ask("a", "device");
		expect(held.listed()).toEqual([{ id: expect.any(String), name: "iPhone", check: "123456" }]);
		expect(held.listed()[0]!.id).not.toBe("device");
	});

	test("ends an ask nobody answered in time, and tells its phone", () => {
		const held = door();
		held.open();
		held.ask("a");
		const id = held.listed()[0]!.id;
		held.clock.advance(ASK_LIFE_MS);
		expect(held.ended).toEqual(["a"]);
		expect(held.listed()).toEqual([]);
		expect(held.take(id)).toBeNull();
	});

	test("closes by itself when nothing renews it", () => {
		const held = door();
		held.open();
		held.clock.advance(DOOR_LIFE_MS - 1);
		held.open();
		held.clock.advance(DOOR_LIFE_MS - 1);
		expect(held.isOpen()).toBe(true);
		held.clock.advance(1);
		expect(held.isOpen()).toBe(false);
	});

	test("gives the tries back only when a closed door opens", () => {
		const held = door();
		held.open();
		for (let tries = 0; tries < ASK_BUDGET; tries += 1) expect(held.spend()).toBe(true);
		expect(held.spend()).toBe(false);
		expect(held.told.at(-1)!.spent).toBe(true);
		held.open();
		expect(held.spend()).toBe(false);
		held.close();
		expect(held.told.at(-1)!.spent).toBe(false);
		held.open();
		expect(held.spend()).toBe(true);
	});

	test("replaces the same phone's ask, and refuses another key with its id", () => {
		const held = door();
		held.open();
		const key = nacl.box.keyPair().publicKey;
		held.ask("first", "device", key);
		expect(held.ask("thief", "device")).toBe(false);
		expect(held.ended).toEqual([]);
		expect(held.ask("second", "device", key)).toBe(true);
		expect(held.ended).toEqual(["first"]);
		expect(held.listed()).toHaveLength(1);
	});

	test("lists only so many at once", () => {
		const held = door();
		held.open();
		for (let count = 0; count < MAX_ASKS; count += 1) expect(held.ask(`phone${count}`)).toBe(true);
		expect(held.ask("one more")).toBe(false);
	});

	test("forgets an ask that was taken or whose socket closed, without telling it no", () => {
		const held = door();
		held.open();
		held.ask("a");
		expect(held.take(held.listed()[0]!.id)?.holder).toBe("a");
		held.ask("b");
		held.drop("b");
		expect(held.listed()).toEqual([]);
		held.clock.advance(ASK_LIFE_MS);
		expect(held.ended).toEqual([]);
	});

	test("shows only the names the phone's page gives", () => {
		for (const name of ["iPhone", "iPad", "iPhone app", "iPad app", "Android phone", "Phone"]) expect(askName(name)).toBe(name);
		for (const name of ["", "482 915", "iPhone - allow me", "Your iPhone"]) expect(askName(name)).toBe("Phone");
	});
});
