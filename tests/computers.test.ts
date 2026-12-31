import { describe, expect, test } from "bun:test";
import { ADD_LIMIT_MS, type Handshake, type KeptComputer, NOT_A_COMPUTER_LINK, NO_ANSWER, OWN_LINK, createComputers } from "../src/shared/computers";
import { offerLink } from "../src/shared/phone/offer";
import type { SavedDesktop } from "../src/shared/phone/saved-desktop";
import { b64url } from "../src/shared/phone/secure-channel";

/** The rules of my computers (issue 1648), with a pretend handshake. The real one is tests/computer-link.test.ts's. */

const KEY = new Uint8Array(32).fill(3);

function link(deviceId: number, { host = "192.168.1.30", key = KEY, device = true, name = "tower" } = {}): string {
	return offerLink("http", host, 7420, { publicKey: key, deviceId: b64url(new Uint8Array(12).fill(deviceId)), token: b64url(new Uint8Array(32).fill(deviceId)), desktopName: name, ...(device && { device: "computer" as const }) });
}

function make(options: { ownKey?: Uint8Array; failSave?: () => boolean } = {}) {
	let saved: KeptComputer[] = [];
	let ids = 0;
	const asked: { origin: string; stop: string; pairing: SavedDesktop; timeoutMs: number }[] = [];
	/** What the next hellos are answered, in order, then "ok". */
	const answers: Handshake[] = [];
	let during: (() => Promise<unknown>) | null = null;
	const computers = createComputers({
		read: () => ({ computers: structuredClone(saved), problem: null }),
		write: next => {
			if (options.failSave?.()) throw new Error("The disk is full.");
			saved = structuredClone(next);
		},
		async handshake(origin, pairing, stop, timeoutMs) {
			asked.push({ origin, stop, pairing, timeoutMs });
			const meanwhile = during;
			during = null;
			await meanwhile?.();
			return answers.shift() ?? "ok";
		},
		ownKey: () => options.ownKey ?? null,
		ownName: "this-one",
		newId: () => `id-${++ids}`,
	});
	return { computers, asked, answers, saved: () => saved, meanwhile: (run: () => Promise<unknown>) => void (during = run) };
}

describe("adding a computer", () => {
	test("pairs under this computer's own name, apart from the name the list gives the other", async () => {
		const { computers, asked, saved } = make();
		await computers.add({ link: link(1), name: "Work" });
		expect(asked).toHaveLength(1);
		expect(asked[0]!.stop).toBe("ready");
		expect(asked[0]!.pairing.name).toBe("this-one");
		expect(asked[0]!.timeoutMs).toBeLessThanOrEqual(ADD_LIMIT_MS);
		expect(saved()[0]).toMatchObject({ id: "id-1", name: "Work", addresses: ["http://192.168.1.30:7420"] });
	});

	test("another try after a lost answer sends the same keys, which the computer may have taken", async () => {
		const { computers, asked, answers, saved } = make();
		answers.push("unreachable");
		await expect(computers.add({ link: link(1), name: "" })).rejects.toThrow(NO_ANSWER);
		expect(saved()).toEqual([]);
		await computers.add({ link: link(1), name: "" });
		expect(asked[1]!.pairing).toEqual(asked[0]!.pairing);
		expect(saved()).toHaveLength(1);
	});

	test("another try after a save that failed sends the same keys", async () => {
		let fail = true;
		const { computers, asked, saved } = make({ failSave: () => fail });
		await expect(computers.add({ link: link(1), name: "" })).rejects.toThrow("The list could not be saved: The disk is full.");
		fail = false;
		await computers.add({ link: link(1), name: "" });
		expect(asked[1]!.pairing).toEqual(asked[0]!.pairing);
		expect(saved()).toHaveLength(1);
	});

	test("a second link of a computer in the list adds its address, asked with the keys it has", async () => {
		const { computers, asked, saved } = make();
		await computers.add({ link: link(1), name: "" });
		await computers.add({ link: link(2, { host: "10.0.0.5" }), name: "" });
		expect(asked[1]).toMatchObject({ origin: "http://10.0.0.5:7420", stop: "welcome", pairing: asked[0]!.pairing });
		expect(saved()).toHaveLength(1);
		expect(saved()[0]!.addresses).toEqual(["http://192.168.1.30:7420", "http://10.0.0.5:7420"]);
	});

	test("refuses a phone's link, this computer's own, and says nothing of the link", async () => {
		const { computers, asked } = make({ ownKey: KEY });
		await expect(computers.add({ link: link(1, { device: false }), name: "" })).rejects.toThrow(NOT_A_COMPUTER_LINK);
		await expect(computers.add({ link: link(1), name: "" })).rejects.toThrow(OWN_LINK);
		expect(asked).toEqual([]);
	});

	test("keeps a rename made while the computer answered", async () => {
		const { computers, meanwhile, saved } = make();
		await computers.add({ link: link(1), name: "" });
		meanwhile(() => computers.rename({ id: "id-1", name: "Renamed" }));
		await computers.add({ link: link(2, { host: "10.0.0.5", key: new Uint8Array(32).fill(4), name: "laptop" }), name: "" });
		expect(saved().map(each => each.name)).toEqual(["Renamed", "laptop"]);
	});
});

describe("asking whether a computer can be reached", () => {
	test("the first address that answers wins", async () => {
		const { computers, answers, saved } = make();
		await computers.add({ link: link(1), name: "" });
		await computers.add({ link: link(2, { host: "10.0.0.5" }), name: "" });
		answers.push("unreachable", "ok");
		expect(await computers.check({ id: saved()[0]!.id })).toEqual({ state: "reachable", address: "http://10.0.0.5:7420" });
	});

	test("the address in use is answered while it answers, however late, and another only when it does not", async () => {
		const kept: KeptComputer[] = [];
		const slow = "http://10.0.0.5:7420";
		const quick = "http://192.168.1.20:7420";
		let slowAnswers = true;
		const computers = createComputers({
			read: () => ({ computers: kept, problem: null }),
			write: () => {},
			handshake: async origin => {
				if (origin === quick) return "ok";
				await new Promise(resolve => setTimeout(resolve, 5));
				return slowAnswers ? "ok" : "unreachable";
			},
			ownKey: () => null,
			ownName: "here",
			newId: () => "id-1",
		});
		kept.push({ id: "id-1", name: "two", addresses: [quick, slow], pairing: {} as KeptComputer["pairing"] });
		expect(await computers.check({ id: "id-1" })).toEqual({ state: "reachable", address: quick });
		expect(await computers.check({ id: "id-1", at: slow })).toEqual({ state: "reachable", address: slow });
		slowAnswers = false;
		expect(await computers.check({ id: "id-1", at: slow })).toEqual({ state: "reachable", address: quick });
	});

	test("a computer whose stored page data cannot be cleared is still removed", async () => {
		const kept = [{ id: "id-1", name: "one", addresses: ["http://10.0.0.5:7420"], pairing: {} as KeptComputer["pairing"] }];
		let saved: KeptComputer[] = kept;
		const computers = createComputers({
			read: () => ({ computers: saved, problem: null }),
			write: next => void (saved = next),
			handshake: async () => "ok",
			ownKey: () => null,
			ownName: "here",
			newId: () => "id-2",
			forget: () => {
				throw new Error("no session");
			},
		});
		const warn = console.warn;
		console.warn = () => {};
		try {
			expect(await computers.remove({ id: "id-1" })).toEqual({ computers: [], problem: null });
		} finally {
			console.warn = warn;
		}
	});

	test("with no address answering, one that refused is told apart from off", async () => {
		const { computers, answers } = make();
		await computers.add({ link: link(1), name: "" });
		answers.push("unreachable");
		expect(await computers.check({ id: "id-1" })).toEqual({ state: "unreachable" });
		answers.push("refused");
		expect(await computers.check({ id: "id-1" })).toEqual({ state: "refused" });
	});
});
