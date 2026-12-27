import { describe, expect, test } from "bun:test";
import { GONE_AFTER, RENEW_EVERY_MS, RETRY_MS, type SecureResult, afterSecureCheck, startSecureKeeper, wifiOrNone } from "../src/bun/phone-secure";
import type { SecureOptions } from "../src/bun/phone-bridge";
import type { Certificate, Tailscale, TailscaleStatus } from "../src/bun/tailscale";

function setup(first: { status: TailscaleStatus; certificate: Certificate }, secure: (options: SecureOptions) => { ok: true } | { ok: false; problem: string } = () => ({ ok: true })) {
	const state = { ...first };
	const started: SecureOptions[] = [];
	const results: SecureResult[] = [];
	let certificates = 0;
	const timers: { run: () => void; ms: number; cleared: boolean }[] = [];
	const tailscale: Tailscale = {
		status: async () => state.status,
		certificate: async () => {
			certificates += 1;
			return state.certificate;
		},
		away: async () => ({ installed: true, signedIn: true, certificates: true, phoneOnline: false }),
	};
	let stops = 0;
	const keeper = startSecureKeeper({
		bridge: { secure: options => options === null ? (stops += 1, { ok: true }) : (started.push(options), secure(options)) },
		tailscale,
		onDone: result => results.push(result),
		setTimer: (run, ms) => {
			const timer = { run, ms, cleared: false };
			timers.push(timer);
			return timer;
		},
		clearTimer: timer => void ((timer as { cleared: boolean }).cleared = true),
	});
	return { stops: () => stops, state, started, results, timers, keeper, certificates: () => certificates };
}

const ON: TailscaleStatus = { name: "desk.ts.net", ipv4: "100.64.0.7" };
const PEM: Certificate = { ok: true, cert: "C1", key: "K1" };

describe("keeping the https listener", () => {
	test("starts the listener with the name, address, certificate, and key", async () => {
		const run = setup({ status: ON, certificate: PEM });
		await run.keeper.check();
		expect(run.started).toEqual([{ host: "100.64.0.7", name: "desk.ts.net", cert: "C1", key: "K1" }]);
		expect(run.results).toEqual([{ secured: true, problem: null }]);
	});

	test("with Tailscale off there is no listener and no problem; with HTTPS off the note is passed on", async () => {
		const off = setup({ status: { problem: null }, certificate: PEM });
		await off.keeper.check();
		expect(off.started).toEqual([]);
		expect(off.certificates()).toBe(0);
		expect(off.results).toEqual([{ secured: false, problem: null }]);
		const note = setup({ status: { problem: "HTTPS is off" }, certificate: PEM });
		await note.keeper.check();
		expect(note.results).toEqual([{ secured: false, problem: "HTTPS is off" }]);
	});

	test("a failed certificate or listener start is a problem, not a throw", async () => {
		const noCert = setup({ status: ON, certificate: { ok: false, problem: "denied" } });
		await noCert.keeper.check();
		expect(noCert.results).toEqual([{ secured: false, problem: "denied" }]);
		const noStart = setup({ status: ON, certificate: PEM }, () => ({ ok: false, problem: "port in use" }));
		await noStart.keeper.check();
		expect(noStart.results).toEqual([{ secured: false, problem: "port in use" }]);
	});

	test("the daily run restarts the listener only when what it serves changed", async () => {
		const run = setup({ status: ON, certificate: PEM });
		await run.keeper.check();
		await run.keeper.check();
		expect(run.started).toHaveLength(1);
		run.state.certificate = { ok: true, cert: "C2", key: "K2" };
		await run.keeper.check();
		expect(run.started).toHaveLength(2);
	});

	test("looks again in a minute while not serving, and in a day while serving", async () => {
		const run = setup({ status: { problem: null }, certificate: PEM });
		expect(run.timers.at(-1)!.ms).toBe(RETRY_MS);
		await run.keeper.check();
		expect(run.timers.at(-1)!.ms).toBe(RETRY_MS);
		expect(run.timers.slice(0, -1).every(timer => timer.cleared)).toBe(true);
		run.state.status = ON;
		await run.keeper.check();
		expect(run.started).toHaveLength(1);
		expect(run.timers.at(-1)!.ms).toBe(RENEW_EVERY_MS);
	});

	test("a check that fails while serving is retried in a minute", async () => {
		const run = setup({ status: ON, certificate: PEM });
		await run.keeper.check();
		run.state.certificate = { ok: false, problem: "later" };
		await run.keeper.check();
		expect(run.timers.at(-1)!.ms).toBe(RETRY_MS);
	});

	test("after three checks with no Tailscale the listener is stopped and https is reported gone", async () => {
		const run = setup({ status: ON, certificate: PEM });
		await run.keeper.check();
		run.state.status = { problem: "gone" };
		for (let checks = 1; checks < GONE_AFTER; checks += 1) {
			await run.keeper.check();
			expect(run.stops()).toBe(0);
		}
		await run.keeper.check();
		expect(run.stops()).toBe(1);
		expect(run.results.at(-1)).toEqual({ secured: false, problem: "gone" });
		// It comes back when Tailscale does, with a new listener.
		run.state.status = ON;
		await run.keeper.check();
		expect(run.started).toHaveLength(2);
	});

	test("a good status between misses starts the count again", async () => {
		const run = setup({ status: ON, certificate: PEM });
		await run.keeper.check();
		for (let round = 0; round < 3; round += 1) {
			run.state.status = { problem: null };
			await run.keeper.check();
			await run.keeper.check();
			run.state.status = ON;
			await run.keeper.check();
		}
		expect(run.stops()).toBe(0);
	});

	test("a failed renewal or a Tailscale that goes for a moment keeps the listener it has", async () => {
		const run = setup({ status: ON, certificate: PEM });
		await run.keeper.check();
		run.state.certificate = { ok: false, problem: "later" };
		await run.keeper.check();
		expect(run.results.at(-1)).toEqual({ secured: true, problem: "later" });
		run.state.status = { problem: null };
		const before = run.results.length;
		await run.keeper.check();
		expect(run.results).toHaveLength(before);
		expect(run.started).toHaveLength(1);
	});

	test("two checks at once make one run", async () => {
		const run = setup({ status: ON, certificate: PEM });
		await Promise.all([run.keeper.check(), run.keeper.check()]);
		expect(run.certificates()).toBe(1);
	});

	test("stop clears the timer and a run in flight does not touch the bridge", async () => {
		const run = setup({ status: ON, certificate: PEM });
		const pending = run.keeper.check();
		run.keeper.stop();
		await pending;
		expect(run.timers.every(timer => timer.cleared)).toBe(true);
		expect(run.started).toEqual([]);
		expect(run.results).toEqual([]);
	});
});

describe("afterSecureCheck", () => {
	test("keeps the bridge and notes the https problem when https is up or a Wi-Fi host remains", () => {
		expect(afterSecureCheck({ secured: true, problem: null, wifiHost: null, lanReason: "no wifi" })).toEqual({ stop: false, phoneProblem: null, secureProblem: null });
		expect(afterSecureCheck({ secured: false, problem: "Tailscale is off.", wifiHost: "192.168.1.5", lanReason: null })).toEqual({ stop: false, phoneProblem: null, secureProblem: "Tailscale is off." });
	});

	test("stops the bridge with only the https problem when the Wi-Fi was fine", () => {
		expect(afterSecureCheck({ secured: false, problem: "Tailscale is off.", wifiHost: null, lanReason: null })).toEqual({ stop: true, phoneProblem: "Tailscale is off.", secureProblem: null });
		expect(afterSecureCheck({ secured: false, problem: null, wifiHost: null, lanReason: null })).toEqual({ stop: true, phoneProblem: null, secureProblem: null });
	});

	test("stops the bridge with the Wi-Fi's reason first, then the https problem when there is one", () => {
		expect(afterSecureCheck({ secured: false, problem: "Tailscale is off.", wifiHost: null, lanReason: "No LAN address." })).toEqual({ stop: true, phoneProblem: "No LAN address. Tailscale is off.", secureProblem: null });
		expect(afterSecureCheck({ secured: false, problem: null, wifiHost: null, lanReason: "No LAN address." })).toEqual({ stop: true, phoneProblem: "No LAN address.", secureProblem: null });
	});
});

describe("wifiOrNone", () => {
	test("keeps a usable Wi-Fi host", () => {
		expect(wifiOrNone({ ok: true, host: "192.168.1.5" })).toEqual({ host: { ok: true, host: "192.168.1.5" }, lanReason: null });
	});

	test("falls back to no http host and keeps the reason", () => {
		expect(wifiOrNone({ ok: false, reason: "No LAN address." })).toEqual({ host: { ok: true, host: null }, lanReason: "No LAN address." });
	});
});
