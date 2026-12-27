import type { PhoneBridgeStatus } from "../shared/phone/settings";
import { type PhoneBridge, bridgeStatus, startedBridge } from "./phone-bridge";
import type { PhonePairing } from "./phone-pairing";
import { type AfterSecureCheck, type SecureKeeper, afterSecureCheck, startSecureKeeper, wifiOrNone } from "./phone-secure";
import type { Tailscale } from "./tailscale";

/**
 * The phone bridge's on and off switch (issue 1291): starts the bridge, stops it, says how it is, and keeps its https
 * listener in step with Tailscale (see ./phone-secure.ts). The main process builds the bridge's options in `start`,
 * so a new option never touches this file, and passes what the app does around each change as the four `on` hooks.
 */
export interface PhoneSwitchOptions {
	/** The saved choice, and what the status says about phone.json. */
	pairing: Pick<PhonePairing, "enabled" | "setEnabled" | "problem" | "fingerprint" | "notify" | "notifyDone" | "notifyBell" | "permissions">;
	/** The Wi-Fi address to listen on, or why there is none. Asked at each start. */
	host: () => { ok: true; host: string } | { ok: false; reason: string };
	/** Starts a bridge on the address, or on none, when only https may listen. */
	start: (host: string | null) => PhoneBridge;
	tailscale: Tailscale;
	warn: (text: string) => void;
	/** The choice is saved and the bridge not yet started or stopped, so a bridge going off can still be told things. */
	onSwitch: () => void;
	/** The person turned the bridge off, and it is off. Not at quit, uninstall, or a failed secure check. */
	onOff: () => void;
	/** After every stop, whatever its cause. */
	onStop: () => void;
	/** A finished secure check was applied to the status. */
	onCheck: () => void;
}

export interface PhoneSwitch {
	/** The bridge while it runs. */
	bridge(): PhoneBridge | null;
	status(): PhoneBridgeStatus;
	/** Save the choice and follow it. Changes nothing while phone.json cannot be used. */
	set(enabled: boolean): PhoneBridgeStatus;
	/** Start the bridge when it is on, or say why it cannot start: at launch, and once late keys arrive. */
	startIfOn(): void;
	/** Stop the bridge and leave the saved choice, and why the last start failed. */
	stop(): void;
	/** Look for the https address again now, without waiting for it: a certificate can take minutes. */
	checkSecure(): void;
}

export function createPhoneSwitch(options: PhoneSwitchOptions): PhoneSwitch {
	const { pairing, host, start, tailscale, warn, onSwitch, onOff, onStop, onCheck } = options;
	let bridge: PhoneBridge | null = null;
	/** Why the bridge is off although phones may connect, for the status. */
	let problem: string | null = null;
	/** Why there is no https address although Tailscale is on, for the status. */
	let secureProblem: string | null = null;
	/** Keeps the https listener in step with Tailscale while the bridge runs. */
	let keeper: SecureKeeper | null = null;

	const status = (): PhoneBridgeStatus => bridgeStatus(pairing, bridge, problem, secureProblem);

	function stop(): void {
		keeper?.stop();
		keeper = null;
		secureProblem = null;
		bridge?.stop();
		bridge = null;
		onStop();
	}

	/** Applies what a finished secure check decided: with neither address working the bridge is off, for the Wi-Fi's reason. */
	function applySecureCheck({ stop: off, phoneProblem: stopped, secureProblem: note }: AfterSecureCheck): void {
		if (off) {
			stop();
			problem = stopped;
		} else secureProblem = note;
		onCheck();
	}

	function turnOn(): void {
		problem = null;
		if (bridge !== null || pairing.problem() !== null) return;
		const { host: lanHost, lanReason } = wifiOrNone(host());
		// With no Wi-Fi address the bridge may still listen over https through Tailscale, so it starts with no http listener.
		const started = startedBridge(lanHost, start, warn);
		if ("problem" in started) {
			problem = started.problem;
			return;
		}
		const mine = started.bridge;
		bridge = mine;
		// Tailscale is asked in the background, so the Wi-Fi address is up at once.
		keeper = startSecureKeeper({
			bridge: mine,
			tailscale,
			// A stopped keeper says nothing more; a check from a replaced bridge is dropped here too.
			onDone: ({ secured, problem: note }) => {
				if (bridge !== mine) return;
				applySecureCheck(afterSecureCheck({ secured, problem: note, wifiHost: mine.host, lanReason }));
			},
		});
		void keeper.check();
	}

	return {
		bridge: () => bridge,
		status,
		set(enabled) {
			if (pairing.problem() !== null) return status();
			pairing.setEnabled(enabled);
			onSwitch();
			if (enabled) turnOn();
			else {
				stop();
				problem = null;
				onOff();
			}
			return status();
		},
		startIfOn() {
			if (pairing.problem() !== null) warn(`The phone bridge is off: ${pairing.problem()}`);
			else if (pairing.enabled()) turnOn();
		},
		stop,
		checkSecure() {
			void keeper?.check();
		},
	};
}
