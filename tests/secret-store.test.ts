import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { agentKeysFilePath, createAgentKeys } from "../src/bun/agent-keys";
import { createPhonePairing, phoneFilePath } from "../src/bun/phone-pairing";
import { createKeyPlaces, createKeyUnlock, createSecretKeeper, forgetSecretFiles, systemKeyring } from "../src/bun/secret-store";
import { computersFilePath, createComputerStore } from "../src/bun/computers";
import { type SlackBotTokens, type SlackWorkspace, createSlackTokens, slackTokensFilePath } from "../src/bun/slack-tokens";
import { type FakeKeyring, fakeKeyring } from "./support/keyring";

/** The app's keys in the system keyring (issue 1154), over a keyring in memory. */

let folder: string;
let ring: FakeKeyring;
beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "timber-app-secrets-"));
	ring = fakeKeyring();
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const TEAM = "T0123ABCDE";
const USER = "U0123ABCDE";
const workspace: SlackWorkspace = { team: TEAM, user: USER, configToken: "xoxe.xoxp-config-secret", refreshToken: "xoxe-refresh-secret", expiresAt: 2_000, savedAt: 1_000 };
const bot: SlackBotTokens = { app: "A0123ABCDE", team: TEAM, user: USER, owner: USER, botToken: "xoxb-bot-secret", appToken: "xapp-app-secret" };

/** The app's three stores over the folder, as one start of the app makes them. */
function stores(keyring: FakeKeyring | null = ring) {
	const settings = join(folder, "settings.json");
	const keeper = createSecretKeeper(keyring);
	const phone = createPhonePairing({ file: phoneFilePath(settings), desktopName: "desk", keeper });
	const agents = createAgentKeys(agentKeysFilePath(settings), keeper);
	const slack = createSlackTokens(slackTokensFilePath(settings), keeper);
	const computers = createComputerStore(computersFilePath(settings), keeper);
	const files = { phone: phone.secrets, agents: agents.secrets, slack: slack.secrets, computers: computers.secrets };
	const settled = async () => {
		await phone.secrets.settled();
	};
	/** Load as the app does, and wait for what that moves. */
	const load = async () => {
		await Promise.all(Object.values(files).map(file => file.load()));
		await settled();
	};
	return { phone, agents, slack, files, load, settled };
}

/** Keys of every kind saved in plain files, as before the keyring, with one paired phone. */
function seed() {
	const { phone, agents, slack } = stores(null);
	const offer = phone.newOffer();
	const device = phone.acceptOffer(offer.deviceId, new Uint8Array(32).fill(7), "Pixel", offer.token)!;
	agents.set("cursor", "key_cursor_secret");
	slack.setWorkspace(TEAM, workspace);
	slack.setBot("/work/app", "security-bot", bot);
	return { publicKey: phone.publicKey(), secretKey: phone.secretKey(), vapid: phone.vapidKeys(), device: device.id, token: offer.token };
}

const text = (name: "phone.json" | "agent-keys.json" | "slack-tokens.json") => readFileSync(join(folder, name), "utf8");
const everyFile = () => [text("phone.json"), text("agent-keys.json"), text("slack-tokens.json")];
const SECRETS = ["key_cursor_secret", "xoxe.xoxp-config-secret", "xoxe-refresh-secret", "xoxb-bot-secret", "xapp-app-secret"];

/** The secrets still written in a file. */
function written(seeded: { vapid: { privateKey: string }; secretKey: Uint8Array }): string[] {
	const all = [...SECRETS, seeded.vapid.privateKey, Buffer.from(seeded.secretKey).toString("base64")];
	return all.filter(secret => everyFile().some(file => file.includes(secret)));
}

function expectAllKeys(app: ReturnType<typeof stores>, seeded: ReturnType<typeof seed>): void {
	expect([app.phone.problem(), app.agents.problem(), app.slack.problem()]).toEqual([null, null, null]);
	expect(app.phone.publicKey()).toEqual(seeded.publicKey);
	expect(app.phone.secretKey()).toEqual(seeded.secretKey);
	expect(app.phone.vapidKeys()).toEqual(seeded.vapid);
	expect(app.phone.tokenMatches(seeded.device, seeded.token)).toBe(true);
	expect(app.agents.key("cursor")).toBe("key_cursor_secret");
	expect(app.slack.workspace(TEAM)).toEqual(workspace);
	expect(app.slack.bot("/work/app", "security-bot")).toEqual(bot);
}

describe("moving the keys into the keyring", () => {
	test("leaves no key in any file, and every store works as before, also after a restart", async () => {
		const seeded = seed();
		expect(written(seeded)).toHaveLength(7);
		const first = stores();
		await first.load();
		expect(written(seeded)).toEqual([]);
		expect(ring.entries.size).toBe(7);
		expectAllKeys(first, seeded);
		expect(await createKeyPlaces(folder, first.files)()).toEqual({ folder, phone: "keyring", agents: "keyring", slack: "keyring", computers: "none" });
		// The entries are named by the files' full paths, so another settings folder has its own.
		for (const name of ring.entries.keys()) expect(name.startsWith(`${resolve(folder)}${sep}`)).toBe(true);

		const again = stores();
		await again.load();
		expectAllKeys(again, seeded);
		expect(written(seeded)).toEqual([]);
		expect(readdirSync(folder).sort()).toEqual(["agent-keys.json", "phone.json", "slack-tokens.json"]);
	});

	test("a move that stops part way loses nothing, and is finished at a later start", async () => {
		const seeded = seed();
		ring.refuses = "refreshToken";
		const first = stores();
		await first.load();
		expectAllKeys(first, seeded);
		expect(written(seeded)).toContain("xoxe-refresh-secret");
		expect(first.files.slack.place()).toBe("file");

		// A restart reads what moved from the keyring and the rest from the files.
		const second = stores();
		await second.load();
		expectAllKeys(second, seeded);

		ring.refuses = null;
		const third = stores();
		await third.load();
		expectAllKeys(third, seeded);
		expect(written(seeded)).toEqual([]);
	});

	test("a keyring that does not give back what it took keeps nothing", async () => {
		const seeded = seed();
		ring.garbles = true;
		const app = stores();
		await app.load();
		expect(written(seeded)).toHaveLength(7);
		expect(app.files.agents.place()).toBe("file");
		expectAllKeys(app, seeded);
	});

	test("without a keyring the files stay as they were, and it is asked once", async () => {
		seed();
		const before = everyFile();
		ring.mode = "missing";
		const app = stores();
		await app.load();
		expect(everyFile()).toEqual(before);
		app.phone.setEnabled(true);
		app.phone.setEnabled(false);
		await app.settled();
		expect(ring.calls).toHaveLength(1);
		expect(await createKeyPlaces(folder, app.files)()).toEqual({ folder, phone: "file", agents: "file", slack: "file", computers: "none" });
	});

	test("a locked keyring that never had the keys is written twice, not once for every key", async () => {
		const seeded = seed();
		ring.mode = "locked";
		const app = stores();
		await app.load();
		expect(ring.calls.filter(call => call.startsWith("set "))).toHaveLength(2);
		expectAllKeys(app, seeded);
		expect(written(seeded)).toHaveLength(7);
		for (const file of everyFile()) expect(file).not.toContain("\"keyring\"");
	});

	test("one refused key keeps no other out of the keyring, in its own file or another", async () => {
		const seeded = seed();
		stores(null).agents.set("opencode", "key_opencode_secret");
		ring.refuses = "cursor";
		const app = stores();
		await app.load();
		expect(written(seeded)).toEqual(["key_cursor_secret"]);
		expect(text("agent-keys.json")).not.toContain("key_opencode_secret");
		expect(await createKeyPlaces(folder, app.files)()).toEqual({ folder, phone: "keyring", agents: "file", slack: "keyring", computers: "none" });
		// It is asked for once, not again for each of the others.
		expect(ring.calls.filter(call => call.startsWith("set ") && call.includes("cursor"))).toHaveLength(1);
		expectAllKeys(app, seeded);
	});

	test("a key is not called moved while the file could not be rewritten without it", async () => {
		const path = join(folder, "own.json");
		let fails = false;
		const file = createSecretKeeper(ring).file(path, {
			slots: data => [{ id: "key", holder: data, field: "key" }],
			accepts: () => true,
			again: "save the key again",
			write(target, next) {
				if (fails) throw new Error("The disk is full.");
				writeFileSync(target, next);
			},
		});
		const release = ring.hold("set");
		file.write(JSON.stringify({ key: "own_secret" }));
		await Bun.sleep(0);
		fails = true;
		release();
		await file.settled();
		expect([...ring.entries.values()]).toEqual(["own_secret"]);
		expect(readFileSync(path, "utf8")).toContain("own_secret");
		expect(file.place()).toBe("file");

		fails = false;
		file.write(JSON.stringify({ key: "own_secret", other: 1 }));
		await file.settled();
		expect(readFileSync(path, "utf8")).not.toContain("own_secret");
		expect(file.place()).toBe("keyring");
	});

	test("a key saved afterwards is moved, and one the keyring refuses stays in the file", async () => {
		const app = stores();
		await app.load();
		expect(app.agents.set("cursor", "key_one")).toBeNull();
		await app.settled();
		expect(text("agent-keys.json")).not.toContain("key_one");
		ring.mode = "locked";
		expect(app.agents.set("cursor", "key_two")).toBeNull();
		await app.settled();
		expect(text("agent-keys.json")).toContain("key_two");
		// The file's value is the newer one, whatever the keyring still has.
		ring.mode = "working";
		const again = stores();
		await again.load();
		expect(again.agents.key("cursor")).toBe("key_two");
		expect(text("agent-keys.json")).not.toContain("key_two");
	});
});

describe("keys in a keyring that does not give them", () => {
	test("change nothing, make no new key, and work again once it answers", async () => {
		const seeded = seed();
		await stores().load();
		const before = everyFile();

		ring.mode = "locked";
		const locked = stores();
		await locked.load();
		const reason = (name: string) => `${name} keeps its keys in the system keyring, which did not give them.`;
		expect(locked.phone.problem()).toStartWith(reason("phone.json"));
		expect(locked.phone.problem()).toContain(`delete phone.json in ${resolve(folder)}, unlock there again, and pair the phones again.`);
		// A file that cannot be used turns nothing on (issue 1223).
		expect([locked.phone.notify(), locked.phone.notifyDone(), Object.values(locked.phone.permissions()).some(Boolean)]).toEqual([false, false, false]);
		locked.phone.setEnabled(true);
		locked.phone.publicKey();
		expect(locked.agents.key("cursor")).toBeNull();
		expect(locked.agents.set("cursor", "key_new")).toStartWith(reason("agent-keys.json"));
		expect(locked.agents.set("cursor", null)).toStartWith(reason("agent-keys.json"));
		expect(locked.slack.setWorkspace(TEAM, null)).toStartWith(reason("slack-tokens.json"));
		expect(locked.slack.setBot("/work/app", "security-bot", null)).toStartWith(reason("slack-tokens.json"));
		await locked.settled();
		expect(everyFile()).toEqual(before);
		expect(ring.entries.size).toBe(7);
		expect(await createKeyPlaces(folder, locked.files)()).toEqual({ folder, phone: "unreadable", agents: "unreadable", slack: "unreadable", computers: "none" });

		ring.mode = "working";
		const unlocked = stores();
		await unlocked.load();
		expectAllKeys(unlocked, seeded);
	});

	test("are waited for, and the stores read them once the keyring answers", async () => {
		const seeded = seed();
		await stores().load();
		const release = ring.hold("get");
		const app = stores();
		const loaded = app.load();
		expect(app.agents.problem()).toBe("agent-keys.json's keys are in the system keyring, which has not answered yet.");
		expect(app.phone.problem()).not.toBeNull();
		release();
		await loaded;
		expectAllKeys(app, seeded);
	});
});

describe("unlocking the keys while the app runs", () => {
	/** The app started with a locked keyring that holds its keys. */
	async function lockedStart() {
		const seeded = seed();
		await stores().load();
		ring.mode = "locked";
		const app = stores();
		await app.load();
		let told = 0;
		const unlock = createKeyUnlock(Object.values(app.files), createKeyPlaces(folder, app.files), () => void (told += 1));
		return { seeded, app, unlock, told: () => told };
	}

	test("gives every store its keys with no restart, and tells once", async () => {
		const { seeded, app, unlock, told } = await lockedStart();
		ring.mode = "working";
		expect(await unlock()).toEqual({ folder, phone: "keyring", agents: "keyring", slack: "keyring", computers: "none" });
		expectAllKeys(app, seeded);
		expect(told()).toBe(1);
		// Saving works again.
		expect(app.agents.set("cursor", "key_new_secret")).toBeNull();
		await app.settled();
		expect(app.files.agents.place()).toBe("keyring");
		// With nothing locked, the keyring is not asked.
		const before = ring.calls.length;
		await unlock();
		expect(ring.calls).toHaveLength(before);
		expect(told()).toBe(1);
	});

	test("a keyring that stays locked is asked for two files at most, and changes nothing", async () => {
		const { unlock, told } = await lockedStart();
		const files = everyFile();
		const before = ring.calls.length;
		expect(await unlock()).toEqual({ folder, phone: "unreadable", agents: "unreadable", slack: "unreadable", computers: "none" });
		expect(ring.calls).toHaveLength(before + 2);
		expect(told()).toBe(0);
		expect(everyFile()).toEqual(files);
	});

	test("asked twice at once, the keyring is asked once", async () => {
		const { unlock, told } = await lockedStart();
		ring.mode = "working";
		const before = ring.calls.length;
		const [one, other] = await Promise.all([unlock(), unlock()]);
		expect(one).toEqual(other);
		expect(ring.calls).toHaveLength(before + 7);
		expect(told()).toBe(1);
	});

	test("a file deleted while it was blocked, as its message says, starts over with no restart", async () => {
		const { app, unlock } = await lockedStart();
		rmSync(join(folder, "agent-keys.json"));
		ring.mode = "working";
		expect((await unlock()).agents).toBe("none");
		expect(app.agents.problem()).toBeNull();
		expect(app.agents.set("cursor", "key_new_secret")).toBeNull();
		await app.settled();
		expect((await restartedKey())).toBe("key_new_secret");
	});

	async function restartedKey() {
		const again = stores();
		await again.load();
		return again.agents.key("cursor");
	}

	test("a file another copy saved while it was blocked is read as it is now", async () => {
		const { app, unlock } = await lockedStart();
		writeFileSync(join(folder, "agent-keys.json"), JSON.stringify({ v: 1, keys: { cursor: "key_other_secret" } }), { mode: 0o600 });
		ring.mode = "working";
		await unlock();
		expect(app.agents.key("cursor")).toBe("key_other_secret");
		await app.settled();
		expect(text("agent-keys.json")).not.toContain("key_other_secret");
	});
});

describe("a file a store cannot read", () => {
	const key = Buffer.alloc(32, 9).toString("base64");
	const broken = [
		["phone", "phone.json", "not json"],
		["phone", "phone.json", JSON.stringify({ v: 2, enabled: true, secretKey: key, devices: [], revoked: [] })],
		["phone", "phone.json", JSON.stringify({ v: 1, enabled: true, secretKey: key, devices: "new shape", revoked: [] })],
		["phone", "phone.json", JSON.stringify({ v: 1, enabled: true, secretKey: "x", devices: [], revoked: [] })],
		["agents", "agent-keys.json", JSON.stringify({ v: 2, keys: { cursor: "key_cursor_secret" } })],
		["slack", "slack-tokens.json", JSON.stringify({ v: 2, workspaces: { [TEAM]: workspace }, bots: {} })],
	] as const;

	test("is never rewritten, nothing of it goes to the keyring, and Settings does not call it empty", async () => {
		for (const [part, name, unread] of broken) {
			writeFileSync(join(folder, name), unread, { mode: 0o600 });
			const app = stores();
			await app.load();
			expect(readFileSync(join(folder, name), "utf8")).toBe(unread);
			expect(ring.entries.size).toBe(0);
			expect((await createKeyPlaces(folder, app.files)())[part]).toBe("invalid");
			rmSync(join(folder, name));
		}
	});

	test("is moved again once a save replaces it", async () => {
		writeFileSync(join(folder, "agent-keys.json"), broken[4][2], { mode: 0o600 });
		const app = stores();
		await app.load();
		expect(app.agents.set("cursor", "key_new_secret")).toBeNull();
		await app.settled();
		expect([...ring.entries.values()]).toEqual(["key_new_secret"]);
		expect(text("agent-keys.json")).not.toContain("key_new_secret");
	});
});

describe("two running copies of the app", () => {
	/** Both copies have read the keys, moved there by an earlier run. */
	async function twoCopies() {
		seed();
		await stores().load();
		const first = stores();
		const second = stores();
		await first.load();
		await second.load();
		return { first, second };
	}

	async function restarted() {
		const app = stores();
		await app.load();
		expect([app.agents.problem(), app.slack.problem()]).toEqual([null, null]);
		return app;
	}

	test("a copy that read an agent key before the other removed it blocks nothing when it saves", async () => {
		const { first, second } = await twoCopies();
		first.agents.set("cursor", null);
		await first.settled();
		second.agents.set("opencode", "key_opencode_secret");
		await second.settled();
		const app = await restarted();
		expect(app.agents.key("opencode")).toBe("key_opencode_secret");
		// The copy that still had the removed key writes it back, as it did before the keyring.
		expect(app.agents.key("cursor")).toBe("key_cursor_secret");
		expect(text("agent-keys.json")).not.toContain("_secret");
	});

	test("a save in one is kept when the other's move ends after it", async () => {
		const first = stores();
		// It has no keyring, so it never writes the file again after its save.
		const second = stores(null);
		const release = ring.hold("set");
		first.agents.set("cursor", "key_cursor_secret");
		await Bun.sleep(0);
		second.agents.set("opencode", "key_opencode_secret");
		const saved = text("agent-keys.json");
		release();
		await first.settled();
		expect(text("agent-keys.json")).toBe(saved);
		// The last save wins, as before the keyring, and its key is moved at the next start.
		const app = await restarted();
		expect(app.agents.key("opencode")).toBe("key_opencode_secret");
		expect(text("agent-keys.json")).not.toContain("_secret");
	});

	test("a disconnect in one and new configuration tokens in the other block nothing", async () => {
		const { first, second } = await twoCopies();
		first.slack.setBot("/work/app", "security-bot", { ...bot, botToken: null, appToken: null });
		await first.settled();
		second.slack.setWorkspace(TEAM, { ...workspace, configToken: "xoxe.xoxp-renewed-secret" });
		await second.settled();
		const app = await restarted();
		expect(app.slack.workspace(TEAM)?.configToken).toBe("xoxe.xoxp-renewed-secret");
		expect(app.slack.bot("/work/app", "security-bot")).toEqual(bot);
		expect(text("slack-tokens.json")).not.toContain("-secret");
	});
});

describe("removing a key", () => {
	const entry = (part: string) => [...ring.entries.keys()].filter(name => name.includes(part));

	test("deletes its entry: a removed agent key, a disconnected bot, a forgotten workspace", async () => {
		seed();
		const app = stores();
		await app.load();
		app.agents.set("cursor", null);
		app.slack.setBot("/work/app", "security-bot", { ...bot, botToken: null, appToken: null });
		app.slack.setWorkspace(TEAM, null);
		await app.settled();
		expect([...ring.entries.keys()].map(name => name.slice(name.indexOf("#") + 1)).sort()).toEqual(["secretKey", "vapid"]);
		expect(text("agent-keys.json")).not.toContain("\"keyring\"");
		expect(text("slack-tokens.json")).not.toContain("\"keyring\"");
	});

	test("while the keyring is locked, deletes the entry at a later start", async () => {
		seed();
		const app = stores();
		await app.load();
		ring.mode = "locked";
		app.agents.set("cursor", null);
		await app.settled();
		expect(entry("agent-keys.json")).toHaveLength(1);
		ring.mode = "working";
		const again = stores();
		await again.load();
		expect(again.agents.agents()).toEqual([]);
		expect(entry("agent-keys.json")).toEqual([]);
		expect(text("agent-keys.json")).not.toContain("\"keyring\"");
	});

	test("unpairing a phone leaves the desktop's two entries, and adds none", async () => {
		const seeded = seed();
		const app = stores();
		await app.load();
		app.phone.revoke(seeded.device);
		await app.settled();
		expect(entry("phone.json")).toHaveLength(2);
		const again = stores();
		await again.load();
		expect(again.phone.secretKey()).toEqual(seeded.secretKey);
	});
});

describe("a key that changes while it is being moved", () => {
	/** The key in the keyring, and the key a restart reads. */
	async function kept() {
		const again = stores();
		await again.load();
		return [[...ring.entries.values()], again.agents.key("cursor")] as const;
	}

	test("changed and changed back ends as it is now", async () => {
		const app = stores();
		app.agents.set("cursor", "key_one");
		await app.settled();
		const release = ring.hold("set");
		app.agents.set("cursor", "key_two");
		await Bun.sleep(0);
		app.agents.set("cursor", "key_one");
		expect(text("agent-keys.json")).toContain("key_one");
		release();
		await app.settled();
		expect(await kept()).toEqual([["key_one"], "key_one"]);
		expect(text("agent-keys.json")).not.toContain("key_one");
	});

	test("removed and saved again during the delete stays saved", async () => {
		const app = stores();
		app.agents.set("cursor", "key_one");
		await app.settled();
		const release = ring.hold("delete");
		app.agents.set("cursor", null);
		await Bun.sleep(0);
		app.agents.set("cursor", "key_one");
		release();
		await app.settled();
		expect(await kept()).toEqual([["key_one"], "key_one"]);
	});

	test("removed during its own move leaves no entry", async () => {
		const app = stores();
		const release = ring.hold("set");
		app.agents.set("cursor", "key_one");
		await Bun.sleep(0);
		app.agents.set("cursor", null);
		release();
		await app.settled();
		expect(await kept()).toEqual([[], null]);
		expect(text("agent-keys.json")).not.toContain("key_one");
	});
});

describe("forgetting the keys when uninstalling", () => {
	test("deletes every entry and every file", async () => {
		seed();
		const app = stores();
		await app.load();
		await forgetSecretFiles(Object.values(app.files));
		expect(ring.entries.size).toBe(0);
		expect(readdirSync(folder)).toEqual([]);
		// Nothing is written afterwards.
		app.agents.set("cursor", "key_after");
		await app.settled();
		expect(readdirSync(folder)).toEqual([]);
	});

	test("deletes the entries of files whose keys were never loaded", async () => {
		seed();
		await stores().load();
		await forgetSecretFiles(Object.values(stores().files));
		expect(ring.entries.size).toBe(0);
	});

	test("asks the keyring one thing at a time", async () => {
		seed();
		const app = stores();
		await app.load();
		const release = ring.hold("set");
		const before = ring.calls.length;
		const forgotten = forgetSecretFiles(Object.values(app.files));
		await Bun.sleep(0);
		expect(ring.calls).toHaveLength(before + 1);
		release();
		await forgotten;
		expect(ring.entries.size).toBe(0);
	});

	test("says when an entry may be left, and still removes every file", async () => {
		seed();
		const app = stores();
		await app.load();
		ring.mode = "locked";
		await expect(forgetSecretFiles(Object.values(app.files))).rejects.toThrow("com.codingm8s.timber-app");
		expect(readdirSync(folder)).toEqual([]);
	});

	test("does not wait for a keyring that never answers, which writes nothing later", async () => {
		seed();
		const app = stores();
		await app.load();
		const release = ring.hold("set");
		expect(await app.files.agents.forget(20)).toBe(false);
		expect(existsSync(join(folder, "agent-keys.json"))).toBe(false);
		release();
		await Bun.sleep(0);
		expect(existsSync(join(folder, "agent-keys.json"))).toBe(false);
	});
});

describe("where the keyring is used", () => {
	test("two settings folders never share an entry", async () => {
		const one = stores();
		one.agents.set("cursor", "key_one");
		await one.settled();
		const other = join(folder, "sandbox");
		mkdirSync(other);
		const keeper = createSecretKeeper(ring);
		const agents = createAgentKeys(agentKeysFilePath(join(other, "settings.json")), keeper);
		agents.set("cursor", "key_two");
		await agents.secrets.settled();
		expect([...ring.entries.values()].sort()).toEqual(["key_one", "key_two"]);
	});

	test("a save that cannot be written throws and makes no folder", async () => {
		const app = stores();
		// Off first: a new phone.json has it on, and asking for what holds writes nothing.
		app.phone.setPermission("edit", false);
		await app.settled();
		rmSync(folder, { recursive: true, force: true });
		expect(() => app.phone.setPermission("edit", true)).toThrow();
		expect(existsSync(phoneFilePath(join(folder, "settings.json")))).toBe(false);
		mkdirSync(folder);
	});

	test("the desktop test's control gets no keyring", () => {
		expect(systemKeyring({ TIMBER_APP_TEST_CONTROL: "/tmp/control.sock" })).toBeNull();
	});

	test("only the app's start reaches the person's keyring", () => {
		const root = resolve(import.meta.dir, "..");
		const sources = [...new Bun.Glob("src/**/*.{ts,tsx}").scanSync(root)].map(file => file.replaceAll("\\", "/"));
		const naming = (part: string) => sources.filter(file => readFileSync(join(root, file), "utf8").includes(part)).sort();
		expect(naming("Bun.secrets")).toEqual(["src/bun/secret-store.ts"]);
		expect(naming("systemKeyring(")).toEqual(["src/bun/index.ts", "src/bun/secret-store.ts"]);
	});
});
