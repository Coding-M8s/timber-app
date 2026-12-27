/**
 * The last minute of what happened to the page, for a problem report (issue
 * 1188, see docs/phone.md): sizes, turns, the keyboard, focus and touches.
 * Held in memory only, so a page that loads again starts with none. It never
 * holds typed text, keys, or anything read from the page's content
 * (src/phone/report-watch.ts says what goes in). The hidden field's changes, by their lengths, are kept apart
 * (./field-log.ts). Pure.
 */

/** What the page said of its size and the way it is held, at one moment. */
export interface PageSample {
	inner: [number, number];
	client: [number, number];
	screen: [number, number];
	ratio: number;
	/** Null where the browser has no visual viewport. */
	visual: { width: number; height: number; offsetLeft: number; offsetTop: number; pageTop: number; scale: number } | null;
	scrollY: number;
	angle: number | null;
	orientation: string | null;
	landscape: boolean;
	/** The query by which the page takes its sideways looks. */
	sideways: boolean;
	/** The safe areas: top, right, bottom, left. */
	safe: [number, number, number, number];
	/** 100dvh, 100lvh and 100svh in pixels. */
	heights: [number, number, number];
	/** Where the screen's element is: left, top, width, height. */
	box: [number, number, number, number] | null;
	keyboard: boolean;
}

export interface LogEntry {
	at: number;
	/** When the last of its repeats came. */
	until: number;
	count: number;
	what: string;
	/** A few words or numbers of its own. */
	detail?: string;
	sample?: PageSample;
	/** Part of a turn: kept while the log drops others for room. */
	turn?: boolean;
	/** The sizes before the turn this entry begins. */
	before?: PageSample;
}

export const LOG_MS = 60_000;
export const MAX_ENTRIES = 300;
/** A repeat this soon after counts in the entry it repeats. */
const REPEAT_MS = 500;
/** How far back a repeat looks, so that two floods that take turns stay two entries. */
const REPEAT_REACH = 4;
/** What comes in floods: a repeat counts whatever its numbers. Any other counts only with the same words, so that two taps or two screens stay two. */
const FLOODS = new Set(["touch move", "visual viewport scroll", "page scroll"]);
/** A turn changes the page's size a little before it says it turned, so the sizes before it are older than this. */
export const SETTLE_MS = 500;
/** One turn says it several ways within this. */
const SAME_TURN_MS = 1000;

export interface NewEntry {
	what: string;
	detail?: string;
	sample?: PageSample;
	turn?: boolean;
}

export interface ReportLog {
	add(entry: NewEntry): void;
	/** A turn: an entry that is kept, with the sizes from before it. */
	turn(what: string, detail?: string): void;
	/** The entries of the last minute, oldest first. */
	entries(): LogEntry[];
}

const sameSample = (a: PageSample | undefined, b: PageSample | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);

export function createReportLog(now: () => number): ReportLog {
	let held: LogEntry[] = [];
	/** The newest sample that left the minute: what the page's sizes were as it began. */
	let baseline: { at: number; sample: PageSample } | null = null;
	let turnedAt = -Infinity;

	/** Keep the sizes an entry that goes had, for a turn later. */
	function remember({ until, sample }: LogEntry): void {
		if (sample !== undefined && (baseline === null || until >= baseline.at)) baseline = { at: until, sample };
	}

	function prune(at: number): void {
		const old = held.filter(entry => entry.until < at - LOG_MS);
		for (const entry of old) remember(entry);
		if (old.length > 0) held = held.filter(entry => entry.until >= at - LOG_MS);
	}

	/** Drop one entry: the oldest with no sizes, which are the touches and events, else the oldest with them; a turn's last of all. */
	function makeRoom(): void {
		if (held.length <= MAX_ENTRIES) return;
		let at = held.findIndex(entry => entry.turn !== true && entry.sample === undefined);
		if (at < 0) at = held.findIndex(entry => entry.turn !== true);
		for (const gone of held.splice(Math.max(0, at), 1)) remember(gone);
	}

	function repeated(entry: NewEntry, at: number): LogEntry | undefined {
		return held.slice(-REPEAT_REACH).find(each => each.what === entry.what && each.turn === entry.turn && at - each.until <= REPEAT_MS && sameSample(each.sample, entry.sample) && (FLOODS.has(entry.what) || each.detail === entry.detail));
	}

	function add(entry: NewEntry): void {
		const at = now();
		prune(at);
		const same = repeated(entry, at);
		if (same !== undefined) {
			same.until = at;
			same.count += 1;
			if (entry.detail !== undefined) same.detail = entry.detail;
			return;
		}
		held.push({ ...entry, at, until: at, count: 1 });
		makeRoom();
	}

	/** The newest sample from before `at`, else the oldest there is. */
	function sampleBefore(at: number): PageSample | undefined {
		const sampled = held.filter(entry => entry.sample !== undefined);
		const kept = sampled.findLast(entry => entry.until <= at);
		// Sizes that went for room may be newer than the oldest still held.
		const gone = baseline !== null && baseline.at <= at ? baseline : null;
		if (kept !== undefined && (gone === null || kept.until >= gone.at)) return kept.sample;
		return gone?.sample ?? baseline?.sample ?? sampled[0]?.sample;
	}

	return {
		add,
		turn(what, detail) {
			const at = now();
			prune(at);
			const before = at - turnedAt > SAME_TURN_MS ? sampleBefore(at - SETTLE_MS) : undefined;
			turnedAt = at;
			held.push({ what, ...(detail === undefined ? {} : { detail }), ...(before === undefined ? {} : { before }), turn: true, at, until: at, count: 1 });
			makeRoom();
		},
		entries() {
			prune(now());
			return held.map(entry => ({ ...entry }));
		},
	};
}
