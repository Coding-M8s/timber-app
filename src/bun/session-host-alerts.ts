/**
 * What the session host does with a session's status while no app is attached
 * (see docs/decision-kept-sessions.md, "While the app is away"). The host
 * reads status always (../shared/status-tracker.ts), so it can answer a probe
 * and hand the app the state of each session; it acts (a notice, a sound) only
 * while no app is attached. No part of this loads Electrobun.
 */
import { type AlertRunner, type AlertSettings, createAlertRunner } from "../shared/status-notices";
import type { TerminalSession } from "../shared/terminal";
import { carryAlert } from "./alert-actions";
import type { DesktopNotices } from "./desktop-notices";
import type { SoundPlayer } from "./sounds";

/** What the host shows with while away: notices and sounds, made when an app detaches and let go of when one attaches. */
export interface AwayOutputs {
	notices: Pick<DesktopNotices, "show" | "withdraw" | "stopAll">;
	sounds: Pick<SoundPlayer, "play">;
}

export interface AwayAlertsDependencies {
	/** Make the notices and sounds from the app's last settings. Called at each detach, so the bus connection lives only while the host is on its own. */
	createOutputs(environment: { searchPath: string; cacheFolder: string }): AwayOutputs;
	now?: () => number;
	setTimer?: (run: () => void, delay: number) => unknown;
	clearTimer?: (timer: unknown) => void;
}

/** What the host does with alerts. All of it is inert while an app is attached. */
export interface AwayAlerts {
	/** The settings the app last sent. */
	settings(message: { alerts: AlertSettings; searchPath: string; cacheFolder: string }): void;
	/** A session changed. Acted on only while away. */
	changed(id: string, session: TerminalSession | null): void;
	/** An app attached: the host's notices go, and the app's own runner takes over, seeing the sessions for the first time. */
	attached(): Promise<void>;
	/** The app is gone. `sessions` are shown as they stand, and none of them is told about, since the app knew them. */
	detached(sessions: readonly TerminalSession[]): void;
	/** The host ends: withdraw what is shown and let go of the bus. */
	close(): Promise<void>;
}

const NOT_ON_SCREEN = { visible: false, focused: false, selected: null, session: null } as const;

export function createAwayAlerts(dependencies: AwayAlertsDependencies): AwayAlerts {
	let alerts: AlertSettings | null = null;
	let environment: { searchPath: string; cacheFolder: string } | null = null;
	let current: { runner: AlertRunner; outputs: AwayOutputs } | null = null;

	async function stop(): Promise<void> {
		const away = current;
		current = null;
		if (away === null) return;
		away.runner.stop();
		await away.outputs.notices.stopAll();
	}

	return {
		settings(message) {
			alerts = message.alerts;
			environment = { searchPath: message.searchPath, cacheFolder: message.cacheFolder };
			// The settings took effect for the app's own runner by the app; here they are read at each decision.
			current?.runner.review();
		},
		changed(id, session) {
			current?.runner.changed({ id, session });
		},
		attached: stop,
		detached(sessions) {
			if (current !== null || alerts === null || environment === null) return;
			const outputs = dependencies.createOutputs(environment);
			const runner = createAlertRunner({
				attention: () => NOT_ON_SCREEN,
				settings: () => alerts!,
				act: action => carryAlert(action, outputs.notices, outputs.sounds),
				...(dependencies.now ? { now: dependencies.now } : {}),
				...(dependencies.setTimer ? { setTimer: dependencies.setTimer } : {}),
				...(dependencies.clearTimer ? { clearTimer: dependencies.clearTimer } : {}),
			});
			current = { runner, outputs };
			// The first sight of a session is never told about, so this is only what the policy starts from.
			for (const session of sessions) runner.changed({ id: session.id, session });
		},
		close: stop,
	};
}
