import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HTTPS_OFF, type RunResult, type Spawn, createTailscale, phoneTlsFolder, readTailscaleAway, readTailscaleStatus } from "../src/bun/tailscale";

const running = (more: Record<string, unknown> = {}) => ({
	BackendState: "Running",
	Self: { DNSName: "desk.tail1234.ts.net.", TailscaleIPs: ["fd7a:115c:a1e0::1", "100.64.0.7"] },
	CertDomains: ["desk.tail1234.ts.net"],
	...more,
});

describe("reading tailscale status --json", () => {
	test("a running tailnet with certificate domains gives the name without its dot and the IPv4", () => {
		expect(readTailscaleStatus(running())).toEqual({ name: "desk.tail1234.ts.net", ipv4: "100.64.0.7" });
	});

	test("running with no certificate domains says HTTPS is off", () => {
		expect(readTailscaleStatus(running({ CertDomains: [] }))).toEqual({ problem: HTTPS_OFF });
		expect(readTailscaleStatus(running({ CertDomains: null }))).toEqual({ problem: HTTPS_OFF });
		expect(readTailscaleStatus(running({ CertDomains: ["other.ts.net"] }))).toEqual({ problem: HTTPS_OFF });
		expect(HTTPS_OFF).toBe("Tailscale is on, but HTTPS certificates are off for this tailnet. Turn on MagicDNS and HTTPS Certificates in the Tailscale admin console.");
	});

	test("not running, no name, no IPv4, or nonsense is no HTTPS and no problem", () => {
		const none = { problem: null };
		expect(readTailscaleStatus(running({ BackendState: "Stopped" }))).toEqual(none);
		expect(readTailscaleStatus(running({ BackendState: "NeedsLogin" }))).toEqual(none);
		expect(readTailscaleStatus(running({ Self: { DNSName: "", TailscaleIPs: ["100.64.0.7"] } }))).toEqual(none);
		expect(readTailscaleStatus(running({ Self: { DNSName: "desk.tail1234.ts.net.", TailscaleIPs: ["fd7a::1"] } }))).toEqual(none);
		expect(readTailscaleStatus(running({ Self: null }))).toEqual(none);
		for (const value of [null, 3, "x", [], {}]) expect(readTailscaleStatus(value)).toEqual(none);
	});

	test("a name that is not plain DNS characters is refused, since it becomes a file name", () => {
		const name = "../../evil.ts.net";
		expect(readTailscaleStatus(running({ Self: { DNSName: name, TailscaleIPs: ["100.64.0.7"] }, CertDomains: [name] }))).toEqual({ problem: null });
	});
});

describe("how far this computer is with using Timber away from home (issue 1224)", () => {
	const peer = (OS: string, Online: boolean) => ({ OS, Online, DNSName: "other.tail1234.ts.net." });

	test("is yes or no for signed in, certificates, and a phone online, and nothing else of the tailnet", () => {
		expect(readTailscaleAway(running({ Peer: { a: peer("iOS", true) } }))).toEqual({ signedIn: true, certificates: true, phoneOnline: true });
		expect(readTailscaleAway(running({ CertDomains: [], Peer: { a: peer("android", true) } }))).toEqual({ signedIn: true, certificates: false, phoneOnline: true });
		expect(readTailscaleAway(running({ Peer: { a: peer("linux", true), b: peer("iOS", false), c: null } }))).toMatchObject({ phoneOnline: false });
		expect(readTailscaleAway(running({ BackendState: "NeedsLogin", Peer: { a: peer("iOS", true) } }))).toEqual({ signedIn: false, certificates: false, phoneOnline: false });
		for (const value of [null, 3, {}, running({ Peer: null })]) expect(readTailscaleAway(value).phoneOnline).toBe(false);
	});
});

describe("the runner", () => {
	let folder: string;
	beforeEach(() => {
		folder = mkdtempSync(join(tmpdir(), "timber-app-tailscale-"));
	});
	afterEach(() => rmSync(folder, { recursive: true, force: true }));

	const done = (more: Partial<RunResult> = {}): RunResult => ({ ok: true, missing: false, stdout: "", stderr: "", ...more });
	function fake(answer: (command: string, args: string[]) => RunResult) {
		const calls: { command: string; args: string[]; timeoutMs: number }[] = [];
		const spawn: Spawn = async (command, args, timeoutMs) => {
			calls.push({ command, args, timeoutMs });
			return answer(command, args);
		};
		return { spawn, calls };
	}

	test("away says whether Tailscale is there at all, from the same status", async () => {
		const there = fake(() => done({ stdout: JSON.stringify(running()) }));
		expect(await createTailscale({ folder, spawn: there.spawn, platform: "linux" }).away()).toEqual({ installed: true, signedIn: true, certificates: true, phoneOnline: false });
		const gone = fake(() => done({ ok: false, missing: true }));
		expect(await createTailscale({ folder, spawn: gone.spawn, platform: "linux" }).away()).toEqual({ installed: false, signedIn: false, certificates: false, phoneOnline: false });
	});

	test("status runs tailscale status --json with a 3 second limit and reads it", async () => {
		const { spawn, calls } = fake(() => done({ stdout: JSON.stringify(running()) }));
		expect(await createTailscale({ folder, spawn, platform: "linux" }).status()).toEqual({ name: "desk.tail1234.ts.net", ipv4: "100.64.0.7" });
		expect(calls).toEqual([{ command: "tailscale", args: ["status", "--json"], timeoutMs: 3_000 }]);
	});

	test("a program that is missing, fails, or prints nonsense is no HTTPS and no problem", async () => {
		for (const answer of [done({ ok: false, missing: true }), done({ ok: false, stdout: "" }), done({ stdout: "not json" })]) {
			expect(await createTailscale({ folder, spawn: fake(() => answer).spawn, platform: "linux" }).status()).toEqual({ problem: null });
		}
		const stopped = done({ ok: false, stdout: JSON.stringify(running({ BackendState: "Stopped" })) });
		expect(await createTailscale({ folder, spawn: fake(() => stopped).spawn, platform: "linux" }).status()).toEqual({ problem: null });
	});

	test("on macOS the app's own program is tried when tailscale is not on the path", async () => {
		const { spawn, calls } = fake(command => command === "tailscale" ? done({ ok: false, missing: true }) : done({ stdout: JSON.stringify(running()) }));
		expect(await createTailscale({ folder, spawn, platform: "darwin" }).status()).toMatchObject({ name: "desk.tail1234.ts.net" });
		expect(calls.map(call => call.command)).toEqual(["tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"]);
		const linux = fake(() => done({ ok: false, missing: true }));
		await createTailscale({ folder, spawn: linux.spawn, platform: "linux" }).status();
		expect(linux.calls.map(call => call.command)).toEqual(["tailscale"]);
	});

	test("the certificate is asked for by name into the folder, kept for this user only, and read back", async () => {
		const tls = join(folder, "phone-tls");
		const { spawn, calls } = fake((_, args) => {
			writeFileSync(args[2]!, "CERT PEM");
			writeFileSync(args[4]!, "KEY PEM");
			return done();
		});
		const made = await createTailscale({ folder: tls, spawn, platform: "linux" }).certificate("desk.tail1234.ts.net");
		expect(made).toEqual({ ok: true, cert: "CERT PEM", key: "KEY PEM" });
		expect(calls[0]).toEqual({
			command: "tailscale",
			args: ["cert", "--cert-file", join(tls, "desk.tail1234.ts.net.crt"), "--key-file", join(tls, "desk.tail1234.ts.net.key"), "desk.tail1234.ts.net"],
			timeoutMs: 120_000,
		});
		// Windows has no POSIX modes: the folder in the user's profile is what keeps it to this user there.
		if (process.platform !== "win32") {
			expect(statSync(tls).mode & 0o777).toBe(0o700);
			expect(statSync(join(tls, "desk.tail1234.ts.net.key")).mode & 0o777).toBe(0o600);
			expect(statSync(join(tls, "desk.tail1234.ts.net.crt")).mode & 0o777).toBe(0o600);
		}
		expect(readFileSync(join(tls, "desk.tail1234.ts.net.key"), "utf8")).toBe("KEY PEM");
	});

	test("a failed certificate gives the first line of the error, and on Linux a permission hint", async () => {
		const stderr = "\nGetCertPEM: access denied: cannot fetch certificate\nmore\n";
		const denied = await createTailscale({ folder, spawn: fake(() => done({ ok: false, stderr })).spawn, platform: "linux" }).certificate("desk.ts.net");
		expect(denied).toEqual({ ok: false, problem: "GetCertPEM: access denied: cannot fetch certificate Run sudo tailscale set --operator=$USER once, then turn Let phones connect off and on." });
		const mac = await createTailscale({ folder, spawn: fake(() => done({ ok: false, stderr })).spawn, platform: "darwin" }).certificate("desk.ts.net");
		expect(mac).toEqual({ ok: false, problem: "GetCertPEM: access denied: cannot fetch certificate" });
		const other = await createTailscale({ folder, spawn: fake(() => done({ ok: false, stderr: "rate limited" })).spawn, platform: "linux" }).certificate("desk.ts.net");
		expect(other).toEqual({ ok: false, problem: "rate limited" });
		const empty = await createTailscale({ folder, spawn: fake(() => done({ ok: false })).spawn, platform: "linux" }).certificate("desk.ts.net");
		expect(empty).toEqual({ ok: false, problem: "Tailscale did not make a certificate." });
	});

	test("no key text reaches a problem", async () => {
		const wrote = fake((_, args) => {
			writeFileSync(args[4]!, "SECRET KEY");
			return done({ ok: false, stderr: "failed" });
		});
		const made = await createTailscale({ folder, spawn: wrote.spawn, platform: "linux" }).certificate("desk.ts.net");
		expect(JSON.stringify(made)).not.toContain("SECRET");
	});

	test("the folder sits beside the settings file", () => {
		expect(phoneTlsFolder(join("home", "a", ".config", "timber", "settings.json"))).toBe(join("home", "a", ".config", "timber", "phone-tls"));
	});
});
