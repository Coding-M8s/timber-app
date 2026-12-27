/**
 * How a session's status is read, the same in the app (`terminals.ts`), the
 * session host (`session-host-core.ts`), and the mock engine: the status
 * records of its output and of its hooks' and tasks' lines, whether the
 * program reports natively, and when a probe is answered. Reading only: what a
 * change leads to is the caller's. Everything here is browser safe.
 */
import type { HostStatus } from "./host-protocol";
import { type ChildStatus, type ProgramStatus, type StatusEvent, type StatusRecords, type StatusScanner, createStatusRecords, createStatusScanner } from "./program-status";
import { statusFromLine } from "./status-hooks";
import { type StatusFileLine, applyTaskLine, isTaskLine } from "./task-lines";

/** The least time between two answers to the status probe of one session. A flood of probes, such as from a file shown with `cat`, gets one answer at a time. */
export const PROBE_INTERVAL_MILLISECONDS = 100;

export interface StatusTrackerOptions {
	/** Whether a probe is answered now: the program runs, and the answer is this caller's to give. */
	answers(): boolean;
	/** Type the answer to a probe into the session, into the program it runs now. */
	answer(): void;
	/** The program asked, whether or not it is answered. */
	probed?(): void;
	/** The terminal's bell rang, in output as it printed. */
	bell?(): void;
	/**
	 * A report, prompt, or reset read from the output changed a record. Called
	 * at each one, so a state passed through within one part of the output is
	 * seen too. Not for a hook's or a task's line, a new program in front, nor
	 * the program's end: those callers act themselves.
	 */
	changed?(): void;
	/** A report, prompt, or reset was read from the output, whether or not it changed a record. After `changed`. */
	read?(): void;
	now?: () => number;
}

export interface StatusTracker {
	/** Read the next part of the output, as it printed. True when a status record changed. */
	take(text: string): boolean;
	/**
	 * Read again what a kept session held, for an app that fell behind. The
	 * host read all of it, so its word is taken: the report that an agent
	 * works, sent once at the start of a turn, can be older than the output
	 * kept, and a hook's or a task's line is never in it (issue 897). The text
	 * is scanned all the same, for a sequence cut at its end and for a probe.
	 * A host before version 4 says no status, so it is read again from what is
	 * kept. No bell rings.
	 */
	reread(text: string, status: HostStatus | undefined): void;
	/**
	 * Take a status hook's line as a report of the root record, unless the program reports natively or the line is another agent's,
	 * and a task line as a report of its task, whatever the program. True when a record changed.
	 */
	hook(line: StatusFileLine, program: string | null): boolean;
	/** The program ended: working and blocked end with it. True when a record changed. */
	exited(): boolean;
	/**
	 * What runs in front of the shell changed: what the program before said it
	 * was doing ends (working, needs you, idle), as at a new prompt, so neither
	 * the chip nor the working agents keep a turn it never finished, and an
	 * agent typed next starts with none (issue 693). Done and error stay, as
	 * they do at a prompt.
	 */
	frontChanged(): void;
	/** A new program takes the session over, as a shell takes over from an agent that ended. */
	reset(): void;
	/** The root record, or null when there is none. */
	root(): ProgramStatus | null;
	/** Every child record, ordered by path. */
	children(): ChildStatus[];
	status(): HostStatus;
}

/** `seed` is what a session already reported, such as one the session host kept. */
export function createStatusTracker(options: StatusTrackerOptions, seed?: HostStatus): StatusTracker {
	let scanner: StatusScanner;
	let records: StatusRecords;
	/**
	 * The program reported through its own stream since it started, or since
	 * the last new prompt or full reset. A status hook's line is dropped
	 * meanwhile: the agent reports natively. A task line is still taken, and
	 * never sets this.
	 */
	let native = false;
	let probedAt = Number.NEGATIVE_INFINITY;

	function start(from?: HostStatus): void {
		scanner = createStatusScanner();
		records = createStatusRecords(from);
		native = from?.native ?? false;
	}

	function probe(): void {
		options.probed?.();
		if (!options.answers()) return;
		const at = options.now?.() ?? Date.now();
		if (at - probedAt < PROBE_INTERVAL_MILLISECONDS) return;
		probedAt = at;
		options.answer();
	}

	/** Take a report, prompt, or reset into the records. True when one changed. */
	function takeStatus(event: StatusEvent): boolean {
		// A report from the stream says the program reports natively; a new prompt or a reset ends that, as it ends the records.
		if (event.type === "report" && event.report !== null) native = true;
		else if (event.type === "prompt" || event.type === "reset") native = false;
		const changed = records.apply(event);
		if (changed) options.changed?.();
		options.read?.();
		return changed;
	}

	/** Take one sequence read out of the output. True when a record changed. A probe and a bell are no status: they touch no record. */
	function takeEvent(event: StatusEvent): boolean {
		if (event.type === "probe") probe();
		else if (event.type === "bell") options.bell?.();
		else return takeStatus(event);
		return false;
	}

	start(seed);
	return {
		take(text) {
			let changed = false;
			for (const event of scanner.scan(text)) if (takeEvent(event)) changed = true;
			return changed;
		},
		reread(text, status) {
			start(status);
			for (const event of scanner.scan(text)) {
				if (event.type === "probe" || (status === undefined && event.type !== "bell")) takeEvent(event);
			}
		},
		hook(line, program) {
			// A task line is a wrapper's, never the root's, so the program's own reports and name do not stop it.
			if (isTaskLine(line)) return applyTaskLine(records, line.task);
			if (native) return false;
			// Another agent's hook can run where that agent's settings are shared, as Grok Build runs Cursor's.
			if (program !== null && program !== line.agent) return false;
			const report = statusFromLine(line);
			return report !== null && records.apply({ type: "report", report: { id: null, ...report } });
		},
		exited() {
			native = false;
			return records.exited();
		},
		frontChanged() {
			records.apply({ type: "prompt" });
			native = false;
		},
		reset() {
			start();
			probedAt = Number.NEGATIVE_INFINITY;
		},
		root: () => records.root(),
		children: () => records.children(),
		status: () => ({ root: records.root(), children: records.children(), native }),
	};
}
