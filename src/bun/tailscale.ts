import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { PhoneAway } from "../shared/phone/settings";

/**
 * Tailscale for the phone bridge (issue 459): whether this computer is on a tailnet that offers HTTPS certificates,
 * and the certificate for its name. Arguments go to the `tailscale` program as an array, never through a shell. The
 * certificate's key is written for this user only and is never logged.
 */

/** The name and IPv4 an https address can use, or why it cannot. A null problem means Tailscale is absent or off, which is no news. */
export type TailscaleStatus = { name: string; ipv4: string } | { problem: string | null };

export const HTTPS_OFF = "Tailscale is on, but HTTPS certificates are off for this tailnet. Turn on MagicDNS and HTTPS Certificates in the Tailscale admin console.";

const text = (value: unknown): string | null => typeof value === "string" && value !== "" ? value : null;
const DNS_NAME = /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** `tailscale status --json` read: HTTPS is offered while it runs, has a DNS name that is a certificate domain, and an IPv4. Pure. */
export function readTailscaleStatus(json: unknown): TailscaleStatus {
	if (typeof json !== "object" || json === null) return { problem: null };
	const { BackendState, Self, CertDomains } = json as Record<string, unknown>;
	if (BackendState !== "Running" || typeof Self !== "object" || Self === null) return { problem: null };
	const { DNSName, TailscaleIPs } = Self as Record<string, unknown>;
	const name = text(DNSName)?.replace(/\.$/, "") ?? null;
	// The name becomes a file name and a link's host, so only the plain characters of a DNS name pass.
	if (name === null || !DNS_NAME.test(name)) return { problem: null };
	const domains = Array.isArray(CertDomains) ? CertDomains.filter((each): each is string => typeof each === "string") : [];
	if (!domains.includes(name)) return { problem: HTTPS_OFF };
	const ipv4 = Array.isArray(TailscaleIPs) ? TailscaleIPs.find((each): each is string => typeof each === "string" && IPV4.test(each)) : undefined;
	return ipv4 === undefined ? { problem: null } : { name, ipv4 };
}

/** The systems of a phone, as `tailscale status --json` names them. */
const PHONE_SYSTEMS: readonly string[] = ["iOS", "android"];

/** Whether a phone of the tailnet is online, from the peers of `tailscale status --json`. Only yes or no leaves here. Pure. */
function phoneOnline(peers: unknown): boolean {
	if (typeof peers !== "object" || peers === null) return false;
	return Object.values(peers).some(peer => {
		const { OS, Online } = (typeof peer === "object" && peer !== null ? peer : {}) as Record<string, unknown>;
		return Online === true && typeof OS === "string" && PHONE_SYSTEMS.includes(OS);
	});
}

/** What "Use it away from home" asks of an installed Tailscale's status (issue 1224). Pure. */
export function readTailscaleAway(json: unknown): Omit<PhoneAway, "installed"> {
	const { BackendState, Peer } = (typeof json === "object" && json !== null ? json : {}) as Record<string, unknown>;
	const signedIn = BackendState === "Running";
	const status = readTailscaleStatus(json);
	return { signedIn, certificates: "name" in status, phoneOnline: signedIn && phoneOnline(Peer) };
}

/** What running the program gave. `missing` is true when the program is not there at all. */
export interface RunResult {
	ok: boolean;
	missing: boolean;
	stdout: string;
	stderr: string;
}

export type Spawn = (command: string, args: string[], timeoutMs: number) => Promise<RunResult>;

/** The real spawn: no shell, a timeout, and the output kept. */
export const spawnProgram: Spawn = (command, args, timeoutMs) => new Promise(resolve => {
	execFile(command, args, { timeout: timeoutMs, maxBuffer: 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
		const code = (error as { code?: unknown } | null)?.code;
		resolve({ ok: error === null, missing: code === "ENOENT", stdout: String(stdout), stderr: String(stderr) });
	});
});

const MAC_PROGRAM = "/Applications/Tailscale.app/Contents/MacOS/Tailscale";
const STATUS_TIMEOUT_MS = 3_000;
const CERT_TIMEOUT_MS = 2 * 60 * 1000;

/** The folder beside the settings file that holds the certificate and key. */
export const phoneTlsFolder = (settingsFile: string): string => join(dirname(settingsFile), "phone-tls");

export type Certificate = { ok: true; cert: string; key: string } | { ok: false; problem: string };

export interface Tailscale {
	status(): Promise<TailscaleStatus>;
	/** How far this computer is with using Timber away from home. */
	away(): Promise<PhoneAway>;
	/** The certificate for the name, made or renewed by Tailscale into the folder. */
	certificate(name: string): Promise<Certificate>;
}

export interface TailscaleOptions {
	folder: string;
	spawn?: Spawn;
	platform?: NodeJS.Platform;
}

const firstLine = (output: string): string => output.split("\n").map(line => line.trim()).find(line => line !== "") ?? "";

export function createTailscale(options: TailscaleOptions): Tailscale {
	const { folder, spawn = spawnProgram, platform = process.platform } = options;
	const programs = platform === "darwin" ? ["tailscale", MAC_PROGRAM] : ["tailscale"];

	/** Runs with the first program that exists. */
	async function run(args: string[], timeoutMs: number): Promise<RunResult> {
		let last: RunResult = { ok: false, missing: true, stdout: "", stderr: "" };
		for (const program of programs) {
			last = await spawn(program, args, timeoutMs);
			if (!last.missing) return last;
		}
		return last;
	}

	/** `tailscale status --json` as data, null when there is none to read. A stopped Tailscale may exit nonzero and still say so as JSON. */
	async function statusJson(): Promise<{ installed: boolean; json: unknown }> {
		const result = await run(["status", "--json"], STATUS_TIMEOUT_MS);
		try {
			return { installed: !result.missing, json: JSON.parse(result.stdout) };
		} catch {
			return { installed: !result.missing, json: null };
		}
	}

	return {
		async status() {
			return readTailscaleStatus((await statusJson()).json);
		},
		async away() {
			const { installed, json } = await statusJson();
			return { installed, ...readTailscaleAway(json) };
		},
		async certificate(name) {
			const cert = join(folder, `${name}.crt`);
			const key = join(folder, `${name}.key`);
			try {
				mkdirSync(folder, { recursive: true, mode: 0o700 });
				if (platform !== "win32") chmodSync(folder, 0o700);
			} catch (error) {
				return { ok: false, problem: `The https certificate could not be saved: ${error instanceof Error ? error.message : String(error)}` };
			}
			const result = await run(["cert", "--cert-file", cert, "--key-file", key, name], CERT_TIMEOUT_MS);
			if (!result.ok) {
				const reason = result.missing ? "Tailscale could not be run." : firstLine(result.stderr) || "Tailscale did not make a certificate.";
				const hint = platform === "linux" && /permission|access denied/i.test(result.stderr)
					? " Run sudo tailscale set --operator=$USER once, then turn Let phones connect off and on."
					: "";
				return { ok: false, problem: `${reason}${hint}` };
			}
			try {
				if (platform !== "win32") {
					chmodSync(cert, 0o600);
					chmodSync(key, 0o600);
				}
				return { ok: true, cert: readFileSync(cert, "utf8"), key: readFileSync(key, "utf8") };
			} catch (error) {
				return { ok: false, problem: `The https certificate could not be read: ${error instanceof Error ? error.message : String(error)}` };
			}
		},
	};
}
