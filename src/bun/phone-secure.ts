import type { PhoneBridge } from "./phone-bridge";
import type { Tailscale } from "./tailscale";

/**
 * Keeps the bridge's https listener (issue 459) in step with Tailscale: asks for the status, makes the certificate,
 * starts the listener, and does it again once a day, restarting only the listener and only when what it serves
 * changed. It never throws; each run says how it ended through `onDone`.
 */

export const RENEW_EVERY_MS = 24 * 60 * 60 * 1000;
/** How soon to look again while https is not serving, or a check failed while it was: Tailscale may connect any minute. */
export const RETRY_MS = 60 * 1000;
/** Checks in a row with no usable status after which a running https listener is stopped. */
export const GONE_AFTER = 3;

/** How a run ended: whether https listens now, and the plain note about why not, if Tailscale is on but it cannot. */
export interface SecureResult {
	secured: boolean;
	problem: string | null;
}

export interface SecureKeeperOptions {
	bridge: Pick<PhoneBridge, "secure">;
	tailscale: Tailscale;
	onDone: (result: SecureResult) => void;
	setTimer?: (run: () => void, ms: number) => unknown;
	clearTimer?: (timer: unknown) => void;
}

export interface SecureKeeper {
	/** The run now, which the daily timer repeats. Answers when it is done. */
	check(): Promise<void>;
	/** Stop the timer. A run in flight ends without touching the bridge. */
	stop(): void;
}

export function startSecureKeeper(options: SecureKeeperOptions): SecureKeeper {
	const { bridge, tailscale, onDone, setTimer = setTimeout, clearTimer = clearTimeout as (timer: unknown) => void } = options;
	let stopped = false;
	let running: Promise<void> | null = null;
	/** What the listener serves now: the address, the name, and the certificate with its key. Compared, never logged. */
	let serving: string | null = null;
	/** Checks in a row that found no usable status. */
	let gone = 0;
	/** The last check failed, so the next comes sooner. */
	let failed = false;

	async function run(): Promise<void> {
		failed = false;
		const status = await tailscale.status();
		if (stopped) return;
		if (!("name" in status)) {
			failed = true;
			gone += 1;
			if (serving === null) return onDone({ secured: false, problem: status.problem });
			// A Tailscale that is gone for a moment keeps the listener it has, but not for long.
			if (gone < GONE_AFTER) return;
			bridge.secure(null);
			serving = null;
			return onDone({ secured: false, problem: status.problem });
		}
		gone = 0;
		const made = await tailscale.certificate(status.name);
		if (stopped) return;
		if (!made.ok) {
			failed = true;
			onDone({ secured: serving !== null, problem: made.problem });
			return;
		}
		const next = JSON.stringify([status.ipv4, status.name, made.cert, made.key]);
		if (next === serving) return void onDone({ secured: true, problem: null });
		const started = bridge.secure({ host: status.ipv4, name: status.name, cert: made.cert, key: made.key });
		if (started.ok) serving = next;
		else serving = null;
		onDone(started.ok ? { secured: true, problem: null } : { secured: false, problem: started.problem });
	}

	let timer: unknown = null;
	/** The next check: a day after a good one while serving, a minute after any other. */
	function schedule(): void {
		if (stopped) return;
		if (timer !== null) clearTimer(timer);
		timer = setTimer(() => void check(), serving !== null && !failed ? RENEW_EVERY_MS : RETRY_MS);
	}

	function check(): Promise<void> {
		// A run still going is joined, so two never make a certificate at once.
		running ??= run().catch(() => {
			failed = true;
		}).finally(() => {
			running = null;
			schedule();
		});
		return running;
	}

	schedule();
	return {
		check,
		stop() {
			stopped = true;
			if (timer !== null) clearTimer(timer);
		},
	};
}

/** The host the bridge listens on and the Wi-Fi's reason if it has none: with no Wi-Fi address the bridge may still serve https, so it starts with no http listener. */
export function wifiOrNone(lan: { ok: true; host: string } | { ok: false; reason: string }): { host: { ok: true; host: string | null }; lanReason: string | null } {
	return lan.ok ? { host: lan, lanReason: null } : { host: { ok: true, host: null }, lanReason: lan.reason };
}

/** What the app does when a secure check ends (issue 459). */
export interface AfterSecureCheck {
	/** Neither address works, so the bridge is stopped. */
	stop: boolean;
	/** The bridge's problem when it is stopped, else null. */
	phoneProblem: string | null;
	/** The note about https when the bridge stays on, else null. */
	secureProblem: string | null;
}

/** Decides what a finished secure check means: with no https and no Wi-Fi host the bridge is off, for the Wi-Fi's reason too. */
export function afterSecureCheck({ secured, problem, wifiHost, lanReason }: { secured: boolean; problem: string | null; wifiHost: string | null; lanReason: string | null }): AfterSecureCheck {
	if (secured || wifiHost !== null) return { stop: false, phoneProblem: null, secureProblem: problem };
	return { stop: true, phoneProblem: lanReason === null ? problem : [lanReason, problem].filter(Boolean).join(" "), secureProblem: null };
}
