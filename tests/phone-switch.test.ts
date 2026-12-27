import { afterEach, describe, expect, test } from "bun:test";
import type { PhoneBridge } from "../src/bun/phone-bridge";
import { type PhoneSwitch, type PhoneSwitchOptions, createPhoneSwitch } from "../src/bun/phone-switch";
import type { Certificate, TailscaleStatus } from "../src/bun/tailscale";
import { PHONE_PERMISSIONS, type PhonePermissions } from "../src/shared/phone/settings";

/*
 * The phone bridge's on and off switch (issue 1291) over stand-ins: the saved choice, a bridge that listens nowhere,
 * and a Tailscale that answers when the test says so.
 */

const WIFI = "192.168.1.5";
const NO_WIFI = "This computer has no LAN address.";
const TAILNET: TailscaleStatus = { name: "desk.tail.ts.net", ipv4: "100.64.0.1" };
const CERTIFICATE: Certificate = { ok: true, cert: "cert", key: "key" };
const PERMISSIONS = Object.fromEntries(PHONE_PERMISSIONS.map(permission => [permission, false])) as PhonePermissions;

const switches: PhoneSwitch[] = [];
afterEach(() => {
	for (const made of switches.splice(0)) made.stop();
});

/** Lets a check that was just answered run to its end. */
const settle = () => Bun.sleep(0);

/** A switch over stand-ins, and everything they were asked and told, in order, in `log`. */
function stand(overrides: Partial<PhoneSwitchOptions> = {}) {
	const log: string[] = [];
	const warned: string[] = [];
	/** What phone.json holds, and what goes wrong when the test says so: with its keys, saving it, or starting. */
	const saved = { enabled: false, keys: null as string | null, unwritable: null as string | null, unstartable: null as string | null };
	/** What each check asked, waiting for the test's answer. */
	const statuses: ((status: TailscaleStatus) => void)[] = [];
	const certificates: ((certificate: Certificate) => void)[] = [];
	const bridges: { bridge: PhoneBridge; stopped: boolean; secured: number }[] = [];
	/** The status as the window was told it after each check. */
	const checked: ReturnType<PhoneSwitch["status"]>[] = [];

	const made: PhoneSwitch = createPhoneSwitch({
		pairing: {
			enabled: () => saved.enabled,
			setEnabled: enabled => {
				if (saved.unwritable !== null) throw new Error(saved.unwritable);
				saved.enabled = enabled;
			},
			problem: () => saved.keys,
			fingerprint: () => "AB CD",
			notify: () => false,
			notifyDone: () => false,
			notifyBell: () => false,
			permissions: () => PERMISSIONS,
		},
		host: () => ({ ok: true, host: WIFI }),
		start: host => {
			if (saved.unstartable !== null) throw new Error(saved.unstartable);
			let secureAddress: string | null = null;
			const record = { bridge: null as unknown as PhoneBridge, stopped: false, secured: 0 };
			record.bridge = {
				host,
				port: 7420,
				get secureAddress() {
					return secureAddress;
				},
				secure: options => {
					record.secured += 1;
					secureAddress = options === null ? null : `${options.name}:7420`;
					return { ok: true };
				},
				stop: () => {
					record.stopped = true;
					log.push("bridge stopped");
				},
			} as PhoneBridge;
			bridges.push(record);
			log.push(`bridge started on ${host}`);
			return record.bridge;
		},
		tailscale: {
			status: () => new Promise(answer => statuses.push(answer)),
			certificate: () => new Promise(answer => certificates.push(answer)),
			away: async () => ({ installed: false, signedIn: false, certificates: false, phoneOnline: false }),
		},
		warn: text => warned.push(text),
		onSwitch: () => log.push("switch"),
		onOff: () => log.push("off"),
		onStop: () => log.push("stop"),
		onCheck: () => checked.push(made.status()),
		...overrides,
	});
	switches.push(made);
	return { switch: made, log, warned, saved, statuses, certificates, bridges, checked };
}

const noWifi = { host: () => ({ ok: false as const, reason: NO_WIFI }) };

describe("on", () => {
	test("saves the choice, starts one bridge on the Wi-Fi address, and then adds the https address", async () => {
		const desk = stand();
		expect(desk.switch.set(true)).toMatchObject({ enabled: true, running: true, address: `${WIFI}:7420`, problem: null, secureAddress: null });
		expect(desk.log).toEqual(["switch", `bridge started on ${WIFI}`]);
		desk.statuses[0]!(TAILNET);
		await settle();
		desk.certificates[0]!(CERTIFICATE);
		await settle();
		expect(desk.checked).toHaveLength(1);
		expect(desk.checked[0]).toMatchObject({ running: true, secureAddress: "desk.tail.ts.net:7420", secureProblem: null });
		desk.switch.set(true);
		desk.switch.startIfOn();
		expect(desk.bridges).toHaveLength(1);
		expect(desk.switch.bridge()).toBe(desk.bridges[0]!.bridge);
	});

	test("with Wi-Fi but no https the bridge stays on, with a note", async () => {
		const desk = stand();
		desk.switch.set(true);
		desk.statuses[0]!({ problem: "Tailscale is off." });
		await settle();
		expect(desk.checked).toEqual([expect.objectContaining({ running: true, problem: null, secureProblem: "Tailscale is off." })]);
	});

	test("with neither Wi-Fi nor https the bridge goes off, for both reasons, and the saved choice stays", async () => {
		const desk = stand(noWifi);
		desk.switch.set(true);
		desk.statuses[0]!({ problem: "Tailscale is off." });
		await settle();
		expect(desk.log).toEqual(["switch", "bridge started on null", "bridge stopped", "stop"]);
		expect(desk.checked).toEqual([expect.objectContaining({ enabled: true, running: false, problem: `${NO_WIFI} Tailscale is off.` })]);
		expect(desk.switch.bridge()).toBeNull();
	});
});

describe("off", () => {
	test("tells the app before the bridge stops, then stops it and saves the choice", () => {
		const desk = stand();
		desk.switch.set(true);
		desk.log.length = 0;
		expect(desk.switch.set(false)).toMatchObject({ enabled: false, running: false, address: null, problem: null });
		expect(desk.log).toEqual(["switch", "bridge stopped", "stop", "off"]);
		expect(desk.saved.enabled).toBe(false);
		expect(desk.switch.bridge()).toBeNull();
	});

	test("stopping, as at quit, keeps the saved choice and is not the person turning it off", () => {
		const desk = stand();
		desk.switch.set(true);
		desk.log.length = 0;
		desk.switch.stop();
		expect(desk.log).toEqual(["bridge stopped", "stop"]);
		expect(desk.saved.enabled).toBe(true);
	});
});

describe("a failed start", () => {
	test("says why, asks Tailscale nothing, and works on the next try", () => {
		const desk = stand();
		desk.saved.unstartable = "Port 7420 is taken.";
		expect(desk.switch.set(true)).toMatchObject({ enabled: true, running: false, problem: "Port 7420 is taken." });
		expect(desk.warned).toEqual(["The phone bridge is off: Port 7420 is taken."]);
		expect(desk.statuses).toHaveLength(0);
		desk.switch.stop();
		expect(desk.switch.status().problem).toBe("Port 7420 is taken.");
		desk.saved.unstartable = null;
		expect(desk.switch.set(true)).toMatchObject({ running: true, problem: null });
	});

	test("turning it off forgets why", () => {
		const desk = stand();
		desk.saved.unstartable = "The phone page is not built.";
		desk.switch.set(true);
		expect(desk.switch.set(false).problem).toBeNull();
		expect(desk.switch.status().problem).toBeNull();
	});

	test("a choice that cannot be saved starts nothing", () => {
		const desk = stand();
		desk.saved.unwritable = "The disk is full.";
		expect(() => desk.switch.set(true)).toThrow("The disk is full.");
		expect(desk.log).toEqual([]);
	});
});

describe("late keys", () => {
	test("nothing changes until they are here, then the bridge that was on starts", () => {
		const desk = stand();
		desk.saved.enabled = true;
		desk.saved.keys = "The keyring is locked.";
		desk.switch.startIfOn();
		expect(desk.warned).toEqual(["The phone bridge is off: The keyring is locked."]);
		expect(desk.switch.set(false)).toMatchObject({ enabled: true, running: false, problem: "The keyring is locked." });
		expect(desk.log).toEqual([]);
		desk.saved.keys = null;
		desk.switch.startIfOn();
		expect(desk.log).toEqual([`bridge started on ${WIFI}`]);
		expect(desk.switch.status()).toMatchObject({ running: true, problem: null });
	});

	test("a bridge that was off stays off", () => {
		const desk = stand();
		desk.switch.startIfOn();
		expect(desk.bridges).toHaveLength(0);
		expect(desk.warned).toEqual([]);
	});
});

describe("a check from a replaced bridge", () => {
	test("that found no https does not stop the new one", async () => {
		const desk = stand(noWifi);
		desk.switch.set(true);
		desk.switch.set(false);
		desk.switch.set(true);
		desk.statuses[0]!({ problem: "Tailscale is off." });
		await settle();
		expect(desk.checked).toEqual([]);
		expect(desk.bridges[1]!.stopped).toBe(false);
		expect(desk.switch.bridge()).toBe(desk.bridges[1]!.bridge);
		expect(desk.switch.status().problem).toBeNull();
	});

	test("that was making a certificate starts no https listener", async () => {
		const desk = stand();
		desk.switch.set(true);
		desk.statuses[0]!(TAILNET);
		await settle();
		desk.switch.set(false);
		desk.switch.set(true);
		desk.certificates[0]!(CERTIFICATE);
		await settle();
		expect(desk.bridges.map(made => made.secured)).toEqual([0, 0]);
		expect(desk.checked).toEqual([]);
	});
});
