/**
 * What the session host reads from its sessions' output, and what it does with
 * it while no app is attached (see docs/decision-kept-sessions.md, "While the
 * app is away"). The host reads status always, so it can answer a probe and
 * hand the app the state of each session; it acts (a notice, a sound) only
 * while no app is attached. No part of this loads Electrobun.
 */
import { PROBE_ANSWER, type StatusEvent, type StatusRecords, type StatusScanner, createStatusRecords, createStatusScanner } from "../shared/program-status";
import { recordsForWindow } from "../shared/session-status";
import { statusFromLine } from "../shared/status-hooks";
import { type StatusFileLine, applyTaskLine, isTaskLine } from "../shared/task-lines";
import { type AlertRunner, type AlertSettings, createAlertRunner } from "../shared/status-notices";
import { type PasteModeScanner, type TerminalSession, createPasteModeScanner } from "../shared/terminal";
import type { HostStatus } from "../shared/host-protocol";
import { carryAlert } from "./alert-actions";
import type { DesktopNotices } from "./desktop-notices";
import type { SoundPlayer } from "./sounds";

/** The least time between two answers to the status probe of one session, as in `terminals.ts`. */
export const PROBE_INTERVAL_MILLISECONDS = 100;

export interface SessionTrackerOptions {
	/** Type text into the session: the answer to a probe. */
	write(text: string): void;
	/** Whether the program runs. A probe is answered only then. */
	running(): boolean;
	/**
	 * A report, prompt, or reset changed a status record. Called at each one,
	 * so a state passed through within one part of the output is seen too. Not
	 * for a task line, which touches only child records, nor at the program's
	 * end, which the host sees itself.
	 */
	changed?(): void;
	now?: () => number;
}

/**
 * What the host reads out of one session's output: the status records, whether
 * the program reports natively, bracketed paste, and the probes to answer. The
 * rules are those of `takeEvent` and `hookLine` in `terminals.ts`, and a test
 * feeds one stream to both and compares them.
 */
export interface SessionTracker {
	/** Read the next part of the output. True when a status record changed. */
	take(text: string): boolean;
	/**
	 * Take a status hook's line as a report of the root record, unless the program reports natively or the line is another agent's,
	 * and a task line as a report of its task, whatever the program. True when a record changed.
	 */
	hook(line: StatusFileLine, program: string | null): boolean;
	/** The program ended: working and blocked end with it. True when a record changed. */
	exited(): boolean;
	/** What runs in front of the shell changed, as the app read it: what the program before said it was doing ends, as at a new prompt (`markTyped` in `terminals.ts`). */
	frontChanged(): void;
	/** A new program takes the session over, as a shell takes over from an agent that ended. */
	reset(): void;
	status(): HostStatus;
	pasteMode(): boolean;
	/** The session as the window shows it, with its records and state as the host knows them. */
	shown(session: TerminalSession, end: { exitCode: number | null; signal: string | null } | null): TerminalSession;
}

export function createSessionTracker(options: SessionTrackerOptions): SessionTracker {
	const now = options.now ?? Date.now;
	let scanner: StatusScanner = createStatusScanner();
	let records: StatusRecords = createStatusRecords();
	const paste: PasteModeScanner = createPasteModeScanner();
	let native = false;
	let probedAt = Number.NEGATIVE_INFINITY;

	/** Take an event into the records. True when one changed. */
	function apply(event: StatusEvent): boolean {
		const changed = records.apply(event);
		if (changed) options.changed?.();
		return changed;
	}

	function answerProbe(): void {
		const at = now();
		if (options.running() && at - probedAt >= PROBE_INTERVAL_MILLISECONDS) {
			probedAt = at;
			options.write(PROBE_ANSWER);
		}
	}

	return {
		take(text) {
			paste.scan(text);
			let changed = false;
			for (const event of scanner.scan(text)) {
				if (event.type === "probe") {
					answerProbe();
					continue;
				}
				// A report from the stream says the program reports natively; a new prompt or a reset ends that, as it ends the records.
				if (event.type === "report" && event.report !== null) native = true;
				else if (event.type === "prompt" || event.type === "reset") native = false;
				if (apply(event)) changed = true;
			}
			return changed;
		},
		hook(line, program) {
			// A task line is a wrapper's, never the root's, so the program's own reports and name do not stop it.
			if (isTaskLine(line)) return applyTaskLine(records, line.task);
			if (native) return false;
			// Another agent's hook can run where that agent's settings are shared, as Grok Build runs Cursor's.
			if (program !== null && program !== line.agent) return false;
			const report = statusFromLine(line);
			if (report === null) return false;
			return apply({ type: "report", report: { id: null, ...report } });
		},
		exited() {
			const changed = records.exited();
			native = false;
			paste.reset();
			return changed;
		},
		frontChanged() {
			apply({ type: "prompt" });
			native = false;
		},
		reset() {
			scanner = createStatusScanner();
			records = createStatusRecords();
			paste.reset();
			native = false;
			probedAt = Number.NEGATIVE_INFINITY;
		},
		status: () => ({ root: records.root(), children: records.children(), native }),
		pasteMode: () => paste.on(),
		shown: (session, end) => ({ ...session, ...recordsForWindow(records), state: end === null ? { kind: "running" } : { kind: "exited", ...end } }),
	};
}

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
