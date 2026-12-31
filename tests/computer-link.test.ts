import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shakeHands } from "../src/bun/computer-link";
import { createSocketEngine } from "../src/phone/socket-engine";
import { computersFilePath, createComputerStore } from "../src/bun/computers";
import { createSecretKeeper } from "../src/bun/secret-store";
import { createComputers } from "../src/shared/computers";
import { readOffer } from "../src/shared/phone/offer";
import { type SavedDesktop, engineKeys, newSavedDesktop } from "../src/shared/phone/saved-desktop";
import { type FakeKeyring, fakeKeyring } from "./support/keyring";
import { type OtherComputer, startOtherComputer } from "./support/other-computer";

/** My computers (issue 1648) against the real phone bridge, with their keys in a keyring in memory. */

let folder: string;
let ring: FakeKeyring;
let others: OtherComputer[];
beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "timber-app-computers-"));
	ring = fakeKeyring();
	others = [];
});
afterEach(() => {
	for (const each of others) each.turnOff();
	rmSync(folder, { recursive: true, force: true });
});

function start(name: string): OtherComputer {
	const made = startOtherComputer(folder, name);
	others.push(made);
	return made;
}

/** The app's computers over the folder, as one start of the app makes them. */
async function app() {
	const store = createComputerStore(computersFilePath(join(folder, "settings.json")), createSecretKeeper(ring));
	await store.secrets.load();
	const computers = createComputers({ read: store.read, write: store.write, handshake: shakeHands, ownKey: () => null, ownName: "this-one", newId: () => crypto.randomUUID() });
	return { store, computers };
}

const file = () => readFileSync(computersFilePath(join(folder, "settings.json")), "utf8");
const pairingOf = (link: string) => {
	const read = readOffer(link);
	if (!read.ok) throw new Error(read.reason);
	return { origin: read.origin, pairing: { ...newSavedDesktop(read.origin, read.offer), name: "this-one" } };
};

/** A connection that stays, as the page of this computer will hold one (issue 1649). */
function createLive(origin: string, pairing: SavedDesktop, build: string) {
	return { engine: createSocketEngine({ origin, ...engineKeys(pairing), deviceId: pairing.deviceId, token: pairing.deviceToken, name: pairing.name!, build }) };
}

describe("the hello the app says", () => {
	test("pairs with a computer of another build, which lists this one by name", async () => {
		const tower = start("tower");
		const { origin, pairing } = pairingOf(tower.link());
		expect(await shakeHands(origin, pairing, "ready", 5_000)).toBe("ok");
		// Connected or not: the bridge may not have heard the close yet.
		expect(tower.devices()).toEqual([expect.objectContaining({ name: "this-one", kind: "computer" })]);
	});

	test("only looking changes nothing there, and leaves a live connection of the same pairing alone", async () => {
		const tower = start("tower");
		const { origin, pairing } = pairingOf(tower.link());
		// Not paired yet: looking with the link's own token neither pairs nor spends it.
		expect(await shakeHands(origin, pairing, "welcome", 5_000)).toBe("ok");
		expect(tower.devices()).toEqual([]);
		expect(await shakeHands(origin, pairing, "ready", 5_000)).toBe("ok");
		const live = createLive(origin, pairing, tower.build);
		expect((await live.engine.connect()).state).toBe("connected");
		expect(await shakeHands(origin, pairing, "welcome", 5_000)).toBe("ok");
		expect(tower.devices()).toEqual([{ name: "this-one", kind: "computer", connected: true }]);
		expect(live.engine.connection().state).toBe("connected");
		live.engine.close();
	});

	test("is refused once revoked, and unanswered when the computer is off or another is at the address", async () => {
		const tower = start("tower");
		const { origin, pairing } = pairingOf(tower.link());
		await shakeHands(origin, pairing, "ready", 5_000);
		expect(await shakeHands(start("other").origin, pairing, "welcome", 5_000)).toBe("unreachable");
		tower.revoke();
		expect(await shakeHands(origin, pairing, "welcome", 5_000)).toBe("refused");
		tower.turnOff();
		expect(await shakeHands(origin, pairing, "welcome", 5_000)).toBe("unreachable");
	});

	test("gives up after its time on an address that takes the connection and says nothing", async () => {
		const silent = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request, server) => void server.upgrade(request, { data: undefined }), websocket: { message() {} } });
		const { pairing } = pairingOf(start("tower").link());
		expect(await shakeHands(`http://127.0.0.1:${silent.port}`, pairing, "welcome", 100)).toBe("unreachable");
		silent.stop(true);
	});
});

describe("the computers kept", () => {
	test("two stay after a restart, with no key in the file", async () => {
		const first = await app();
		await first.computers.add({ link: start("laptop").link(), name: "" });
		await first.computers.add({ link: start("tower").link(), name: "" });
		await first.store.secrets.settled();
		const pairings = first.store.read().computers.map(each => each.pairing);
		for (const { deviceToken, phoneSecretKey } of pairings) {
			expect(file()).not.toContain(deviceToken);
			expect(file()).not.toContain(phoneSecretKey);
		}
		expect(ring.entries.size).toBe(4);

		const again = await app();
		const { computers, problem } = await again.computers.list();
		expect(problem).toBeNull();
		expect(computers.map(each => each.name)).toEqual(["laptop", "tower"]);
		for (const { id } of computers) expect((await again.computers.check({ id })).state).toBe("reachable");
	});

	test("removing one deletes its keys from the keyring and the file, and leaves the other's", async () => {
		const { store, computers } = await app();
		await computers.add({ link: start("laptop").link(), name: "" });
		const [{ id }] = (await computers.add({ link: start("tower").link(), name: "" })).computers as [{ id: string }, unknown];
		await store.secrets.settled();
		const removed = store.read().computers[0]!;
		await computers.remove({ id });
		await store.secrets.settled();
		expect(ring.entries.size).toBe(2);
		expect([...ring.entries.keys()].some(name => name.includes(id))).toBe(false);
		expect(file()).not.toContain(id);
		expect([...ring.entries.values()]).not.toContain(removed.pairing.deviceToken);
	});

	test("while the keyring does not give the keys, says so and changes nothing", async () => {
		const first = await app();
		await first.computers.add({ link: start("laptop").link(), name: "" });
		await first.store.secrets.settled();
		const before = file();
		ring.entries.clear();
		const locked = await app();
		expect((await locked.computers.list()).problem).toContain("computers.json keeps its keys in the system keyring");
		await expect(locked.computers.add({ link: start("tower").link(), name: "" })).rejects.toThrow("system keyring");
		expect(file()).toBe(before);
	});

	test("a file it cannot read is left as it is", async () => {
		const path = computersFilePath(join(folder, "settings.json"));
		await Bun.write(path, "{ not json");
		const { computers } = await app();
		expect((await computers.list()).problem).toContain("computers.json is not one this version of Timber can read");
		await expect(computers.add({ link: start("tower").link(), name: "" })).rejects.toThrow("is not one this version");
		expect(readFileSync(path, "utf8")).toBe("{ not json");
		expect(existsSync(path)).toBe(true);
	});

	test("no link, token, or key reaches a log or an error", async () => {
		const spies = (["log", "info", "warn", "error", "debug"] as const).map(level => spyOn(console, level));
		const { store, computers } = await app();
		const tower = start("tower");
		const link = tower.link();
		const said: string[] = [];
		const attempt = async (run: () => Promise<unknown>) => run().catch((error: unknown) => void said.push(String(error)));
		await computers.add({ link, name: "" });
		await store.secrets.settled();
		const [kept] = store.read().computers;
		const used = tower.link();
		tower.link();
		await attempt(() => computers.add({ link: used, name: "" }));
		tower.turnOff();
		await attempt(() => computers.add({ link, name: "" }));
		await computers.check({ id: kept!.id });
		await computers.remove({ id: kept!.id });
		const secrets = [link.split("#")[1]!, used.split("#")[1]!, kept!.pairing.deviceToken, kept!.pairing.phoneSecretKey];
		const heard = [...said, ...spies.flatMap(spy => spy.mock.calls.map(call => call.map(String).join(" ")))];
		for (const secret of secrets) expect(heard.filter(line => line.includes(secret))).toEqual([]);
		for (const spy of spies) spy.mockRestore();
	});
});
