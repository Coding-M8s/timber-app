import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import nacl from "tweetnacl";
import { messageOf } from "../shared/error-message";
import { b64, b64url } from "../shared/phone/secure-channel";
import type { CurrentDesktop } from "./current-desktop";
import { type PhotoBrowser, screenshotJpeg } from "./photo";
import type { PhonePlatform } from "./platform";
import { reportText } from "./report-format";
import { MAX_KEPT_CHARS, ONLY_IN_MEMORY, type ReportQueue, type WaitingReport, createReportQueue } from "./report-queue";
import type { ReportRecorder } from "./report-watch";
import { parseSavedDesktop } from "../shared/phone/saved-desktop";
import { writeSwitch } from "./terminal-switches";
import { useKept } from "./use-kept";

/**
 * "Report a problem" (issue 1188, see docs/phone.md): the report being
 * written, the ones waiting to be sent, and the switch for the button on every
 * screen. The report being written is held here, above the screens, so that it
 * stays while they change under it.
 */

/** A report being written. */
export interface ReportDraft {
	note: string;
	/** What the page saw when the report was opened. */
	text: string;
	/** The screenshot, a JPEG in base64. */
	shot: string | null;
	/** The screenshot is being made ready. */
	busy: boolean;
	problem: string | null;
	/** What Send came to, once it did: the report is out of the person's hands. */
	sent: string | null;
}

export const SENT = "Sent. Settings, Phone on the desktop lists it, with Copy path for an agent.";
export const KEPT_FOR_LATER = "Kept on this phone. It is sent when the desktop is connected.";
/** The largest screenshot picked: as base64 it is a third longer, and must fit what the phone keeps beside the report's text. */
export const MAX_PICKED_BYTES = Math.floor((MAX_KEPT_CHARS - 100_000) * 3 / 4);

export const SCREENSHOT_TOO_LARGE = "That screenshot is too large. Pick another one.";

export interface ReportHost {
	platform: PhonePlatform;
	recorder: ReportRecorder | undefined;
	desktop: CurrentDesktop;
	build: string;
	demo: boolean;
	connected: boolean;
	/** The phone's switches and looks as they are now, by name. */
	switches: () => readonly (readonly [string, string])[];
}

/** The desktop a report can go to now: the connected one the held engine was made for, or null. */
export function destination(desktop: Pick<CurrentDesktop, "snapshot" | "desktopKey" | "engine">) {
	const { held, connection } = desktop.snapshot();
	// The key the engine was made for, never the saved one, which another desktop's pairing has not replaced yet.
	const key = desktop.desktopKey();
	const engine = desktop.engine();
	return held === "socket" && connection.state === "connected" && key !== null && engine !== null ? { desktop: key, engine } : null;
}

/** A picked picture as the report holds it: a small JPEG in base64. Throws the words to show. */
export async function pickedShot(file: Blob, browser?: PhotoBrowser): Promise<string> {
	const jpeg = await screenshotJpeg(file, browser);
	if (jpeg.size > MAX_PICKED_BYTES) throw new Error(SCREENSHOT_TOO_LARGE);
	return b64(new Uint8Array(await jpeg.arrayBuffer()));
}

/** The desktop a draft can be sent to, the saved one, or null while it cannot be: none written, a screenshot still coming, or the demo. */
export function sendableTo(draft: ReportDraft | null, demo: boolean, saved: string | null): string | null {
	const ready = draft !== null && draft.sent === null && !draft.busy;
	return ready && !demo ? parseSavedDesktop(saved)?.desktopKey ?? null : null;
}

/** What Send came to for the report it added. */
export function sendOutcome(queue: Pick<ReportQueue, "waiting">, id: string, note: string | null): string {
	const left = queue.waiting().find(report => report.id === id);
	const words = left === undefined ? SENT : left.problem === undefined ? KEPT_FOR_LATER : `Not sent: ${left.problem} It is kept on this phone and tried again.`;
	// That it is kept only in memory matters while it waits, and not once it is sent.
	return note === null || (left === undefined && note === ONLY_IN_MEMORY) ? words : `${words} ${note}`;
}

/** Keep the draft for `desktop` and try to send it at once, telling `show` what came of it. */
export async function sendDraft(queue: Pick<ReportQueue, "add" | "flush" | "waiting">, draft: ReportDraft, desktop: string, show: (next: Pick<ReportDraft, "sent" | "problem">) => void): Promise<void> {
	const report: WaitingReport = { id: b64url(nacl.randomBytes(16)), desktop, at: Date.now(), note: draft.note, text: draft.text, ...(draft.shot === null ? {} : { shot: draft.shot }) };
	const added = queue.add(report);
	if (!added.kept) return show({ sent: null, problem: added.note });
	show({ sent: KEPT_FOR_LATER, problem: null });
	await queue.flush();
	show({ sent: sendOutcome(queue, report.id, added.note), problem: null });
}

/** The report being written, and what changes it. */
function useDraft(host: ReportHost) {
	const [draft, setDraft] = useState<ReportDraft | null>(null);
	/** Goes up as a draft is begun or closed, so a screenshot made late is not put on another one. */
	const version = useRef(0);
	const change = (next: Partial<ReportDraft>) => setDraft(before => before === null || before.sent !== null ? before : { ...before, ...next });
	const close = () => {
		version.current += 1;
		setDraft(null);
	};
	const open = () => {
		if (draft !== null || host.recorder === undefined) return;
		const facts = {
			build: host.build, protocol: location.protocol, userAgent: navigator.userAgent,
			ownApp: host.platform.homeScreen.ownApp(), apple: host.platform.homeScreen.apple(), switches: host.switches(),
			dictation: host.platform.dictation.log.lines(),
		};
		const text = reportText(facts, host.recorder.snapshot());
		// After the snapshot, which tells of the keyboard: it would lie over the report.
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		version.current += 1;
		setDraft({ note: "", text, shot: null, busy: false, problem: null, sent: null });
	};
	const pick = async (file: File) => {
		const mine = version.current;
		change({ busy: true, problem: null });
		try {
			const shot = await pickedShot(file);
			if (mine === version.current) change({ shot, busy: false });
		} catch (error) {
			if (mine === version.current) change({ busy: false, problem: messageOf(error) });
		}
	};
	/** What changes the draft there is now, and no later one. */
	const showing = () => {
		const mine = version.current;
		return (next: Partial<ReportDraft>) => {
			if (mine === version.current) setDraft(before => before === null ? before : { ...before, ...next });
		};
	};
	return { draft, change, close, open, pick, showing };
}

export function useReports(host: ReportHost) {
	const [queue] = useState(() => createReportQueue({ store: host.platform.reports, connected: () => destination(host.desktop) }));
	const waiting: readonly WaitingReport[] = useSyncExternalStore(queue.subscribe, queue.waiting, queue.waiting);
	const { draft, change, close, open, pick, showing } = useDraft(host);
	// Off until turned on, unlike the phone's other switches (issue 1223): the flag floats over the screen and covers
	// what is under it.
	const [button, setButton] = useState(() => host.platform.reportButton.get() === "on");
	const sending = useRef(false);
	const gone = () => {
		queue.forget();
		close();
	};
	useKept(host.desktop, { forget: gone, replaced: gone, leaveDemo: close });
	useEffect(() => {
		if (host.connected && !host.demo) void queue.flush();
	}, [queue, host.connected, host.demo]);

	async function send() {
		const desktop = sendableTo(draft, host.demo, host.platform.secret.get());
		if (desktop === null || sending.current) return;
		sending.current = true;
		await sendDraft(queue, draft!, desktop, showing());
		sending.current = false;
	}

	return {
		draft,
		open,
		close,
		note: (note: string) => change({ note, problem: null }),
		pick: (file: File) => void pick(file),
		unpick: () => change({ shot: null }),
		send: () => void send(),
		waiting,
		discard: (id: string) => queue.discard(id),
		button: {
			on: button,
			change() {
				setButton(!button);
				host.platform.reportButton.set(writeSwitch(!button));
			},
		},
	};
}

export type Reports = ReturnType<typeof useReports>;
