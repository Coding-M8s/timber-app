import { messageOf } from "../shared/error-message";
import type { PhoneUploads } from "../shared/phone/uploads";
import type { PhoneReporting } from "../shared/phone/reports";
import { fromB64 } from "../shared/phone/secure-channel";
import { uploadFile } from "./attachments";

/**
 * The problem reports that wait to be sent (issue 1188, see docs/phone.md).
 * A report is kept on the phone before it is sent, and goes when the desktop
 * has saved it. Each is one desktop's, told by its long-term key, so that
 * pairing the same desktop again still sends it and another desktop never gets
 * it. They are sent one at a time, on each connect and on Send.
 */

export interface WaitingReport {
	id: string;
	/** The long-term public key of the desktop it is for. */
	desktop: string;
	at: number;
	note: string;
	text: string;
	/** The screenshot, a JPEG in base64. */
	shot?: string;
	/** Why the last try failed, when the desktop said. */
	problem?: string;
}

export const MAX_WAITING = 3;
/** The most the waiting reports take of the phone's storage, in characters. Browsers allow a page about five million. */
export const MAX_KEPT_CHARS = 1_500_000;

export const QUEUE_FULL = `${MAX_WAITING} reports are already waiting to be sent. Discard one to add another.`;
export const SHOT_DROPPED = "The screenshot is too large to keep with the report, so it was left out.";
export const ONLY_IN_MEMORY = "This phone would not keep the report, so it is kept only while this page stays open.";

/** Where the phone keeps them. `set` answers whether the value was kept. */
export interface ReportStore {
	get(): string | null;
	set(value: string): boolean;
	clear(): void;
}

export interface ReportQueueOptions {
	store: ReportStore;
	/** The desktop connected now, or null. */
	connected(): { desktop: string; engine: PhoneUploads & PhoneReporting } | null;
}

/** What adding a report came to: kept, and what to tell of it. */
export interface Added {
	kept: boolean;
	note: string | null;
}

export interface ReportQueue {
	subscribe(listener: () => void): () => void;
	waiting(): readonly WaitingReport[];
	add(report: WaitingReport): Added;
	discard(id: string): void;
	/** Send what waits for the connected desktop. Asked again while it runs, it answers the same run. */
	flush(): Promise<void>;
	/** Drop every report: the desktop was forgotten or another took its place. */
	forget(): void;
}

function readStored(text: string | null): WaitingReport[] {
	try {
		const held: unknown = JSON.parse(text ?? "[]");
		if (!Array.isArray(held)) return [];
		return held.filter((each): each is WaitingReport => typeof each?.id === "string" && typeof each.desktop === "string" && typeof each.at === "number" && typeof each.note === "string" && typeof each.text === "string");
	} catch {
		return [];
	}
}

/** A screenshot goes first, in parts, as an attached file does. */
async function send(engine: PhoneUploads & PhoneReporting, { id, note, text, shot }: WaitingReport): Promise<void> {
	const bytes = shot === undefined ? null : fromB64(shot);
	const upload = bytes === null ? null : await uploadFile({ engine, file: new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }), name: "screenshot.jpg", signal: new AbortController().signal, onProgress: () => undefined });
	try {
		await engine.sendProblemReport({ id, note, text, ...(upload === null ? {} : { shot: upload }) });
	} catch (error) {
		// Or each try would leave one more on the desktop, in the place of files the phone attached and has not sent.
		if (upload !== null) await engine.dropUpload(upload).catch(() => undefined);
		throw error;
	}
}

export function createReportQueue({ store, connected }: ReportQueueOptions): ReportQueue {
	let held = readStored(store.get());
	let running: Promise<void> | null = null;
	const listeners = new Set<() => void>();

	const tell = () => {
		for (const listener of listeners) listener();
	};

	/** Keep `next` on the phone. Answers whether the phone took it. */
	function keep(next: WaitingReport[]): boolean {
		held = next;
		tell();
		if (next.length > 0) return store.set(JSON.stringify(next));
		store.clear();
		return true;
	}

	const remove = (id: string) => void keep(held.filter(report => report.id !== id));

	function add(report: WaitingReport): Added {
		if (held.length >= MAX_WAITING) return { kept: false, note: QUEUE_FULL };
		const { shot: _, ...bare } = report;
		const tooLarge = JSON.stringify([...held, report]).length > MAX_KEPT_CHARS;
		if (keep([...held, tooLarge ? bare : report])) return { kept: true, note: tooLarge && report.shot !== undefined ? SHOT_DROPPED : null };
		// The phone's storage is full or refuses. Without the screenshot it may still take the rest.
		if (report.shot !== undefined && !tooLarge && keep([...held.slice(0, -1), bare])) return { kept: true, note: SHOT_DROPPED };
		keep([...held.slice(0, -1), report]);
		return { kept: true, note: ONLY_IN_MEMORY };
	}

	async function sendAll(): Promise<void> {
		// So that `running` is set before this run can end.
		await null;
		const tried = new Set<string>();
		try {
			for (;;) {
				const to = connected();
				const next = held.find(report => report.desktop === to?.desktop && !tried.has(report.id));
				if (to === null || next === undefined) return;
				tried.add(next.id);
				try {
					await send(to.engine, next);
					remove(next.id);
				} catch (error) {
					// A lost connection says nothing of the report: it waits for the next connect.
					if (connected() === null) return;
					keep(held.map(report => report.id === next.id ? { ...report, problem: messageOf(error) } : report));
				}
			}
		} finally {
			// Here and not after the promise, so that a report added as the run ends starts a run of its own.
			running = null;
		}
	}

	return {
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		waiting: () => held,
		add,
		discard: remove,
		flush: () => running ??= sendAll(),
		forget: () => void keep([]),
	};
}
