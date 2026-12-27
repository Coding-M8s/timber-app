import { sentBytes, MAX_REPORT_TEXT_BYTES } from "../shared/phone/reports";
import type { DictationLine } from "./dictation-log";
import type { FieldEntry } from "./field-log";
import type { LogEntry, PageSample } from "./report-log";
import type { ReportSnapshot } from "./report-watch";

/**
 * A problem report's text (issue 1188, see docs/phone.md): the page, the
 * phone, the switches, the page's sizes now, and its last minute. Plain text,
 * shown on the phone as it is sent. It holds no address, path or id. Pure.
 */

export interface ReportFacts {
	/** The page's build, which starts with Timber's version. */
	build: string;
	/** `location.protocol`, and no more of the address. */
	protocol: string;
	userAgent: string;
	/** Opened from the home screen. */
	ownApp: boolean;
	apple: boolean;
	/** The phone's switches and looks, by name. */
	switches: readonly (readonly [string, string])[];
	/** When dictation started and ended, and its error codes, from however long ago. */
	dictation: readonly DictationLine[];
}

/** From this iOS 18 release on, Safari says it for iOS 26 and later too. */
const FROZEN = { major: 18, minor: 6 };

/** The iOS version as the user agent says it, with what of it can be trusted, or null on a phone that says none. */
export function iosVersion(agent: string, apple: boolean): string | null {
	if (!apple) return null;
	const safari = /Version\/(\d+(?:\.\d+)*)/.exec(agent)?.[1];
	const os = /(?:iPhone OS|CPU OS) (\d+)_(\d+)/.exec(agent);
	const said = os === null ? null : `${os[1]}.${os[2]}`;
	if (safari !== undefined) return `Safari's version is ${safari}, which follows iOS (the user agent says ${said === null ? "no iOS version" : `iOS ${said}`})`;
	if (os === null) return "cannot be told: the user agent says no iOS version";
	const frozen = Number(os[1]) === FROZEN.major && Number(os[2]) >= FROZEN.minor;
	return frozen ? `cannot be told: the user agent says ${said}, which iOS 26 and later also say` : `${said}`;
}

const pair = ([width, height]: [number, number]): string => `${width}x${height}`;

export function describeSample(sample: PageSample): string {
	const { visual, safe, heights, box } = sample;
	return [
		`inner ${pair(sample.inner)}`,
		`client ${pair(sample.client)}`,
		visual === null ? "no visual viewport" : `visual ${visual.width}x${visual.height} offset ${visual.offsetLeft},${visual.offsetTop} page top ${visual.pageTop} zoom ${visual.scale}`,
		`screen ${pair(sample.screen)} x${sample.ratio}`,
		`scroll ${sample.scrollY}`,
		`angle ${sample.angle ?? "?"} ${sample.orientation ?? ""}`.trim(),
		sample.landscape ? "landscape" : "portrait",
		`sideways looks ${sample.sideways ? "on" : "off"}`,
		`safe ${safe.join("/")}`,
		`dvh/lvh/svh ${heights.join("/")}`,
		box === null ? "no screen element" : `screen element at ${box[0]},${box[1]} ${box[2]}x${box[3]}`,
		`keyboard ${sample.keyboard ? "open" : "closed"}`,
	].join(", ");
}

/** How long before the report an entry was. */
const ago = (at: number, now: number): string => `-${(Math.max(0, now - at) / 1000).toFixed(1)}s`;

function entryLines(entry: LogEntry, now: PageSample, at: number): string {
	const repeats = entry.count > 1 ? ` (${entry.count} times, last ${ago(entry.until, at)})` : "";
	const detail = entry.detail === undefined ? "" : `: ${entry.detail}`;
	const sample = entry.sample === undefined ? "" : `: ${describeSample(entry.sample)}`;
	const line = `${ago(entry.at, at)} ${entry.what}${detail}${sample}${repeats}`;
	if (entry.before === undefined) return line;
	return `${line}\n  before this turn: ${describeSample(entry.before)}\n  now: ${describeSample(now)}`;
}

function fieldLine(entry: FieldEntry, at: number): string {
	const length = entry.from === null ? `${entry.length} long` : `${entry.from} to ${entry.length} long`;
	const [start, end] = entry.selected ?? [0, 0];
	const selected = entry.selected === null ? "" : start === end ? `, caret at ${start}` : `, selected ${start}-${end}`;
	const repeats = entry.count > 1 ? ` (${entry.count} times, last ${ago(entry.until, at)})` : "";
	return `${ago(entry.at, at)} ${entry.what}: ${length}${selected}${entry.composing ? ", composing" : ""}${repeats}`;
}

/** The hidden field's last changes, or nothing on a page it was never typed into. */
function fieldSection(entries: readonly FieldEntry[], at: number): string[] {
	if (entries.length === 0) return [];
	return ["The hidden field's last changes, oldest first (lengths only; 64 is the field with nothing typed):", ...entries.map(entry => fieldLine(entry, at)), ""];
}

/** Touches and scrolls go first when a report is too long: the sizes tell more. */
const isTouch = (entry: LogEntry): boolean => entry.what.startsWith("touch") || entry.what.endsWith("scroll");

/** The lines of the last minute that fit in `room` bytes, and how many were left out. */
function fitted(entries: readonly LogEntry[], now: PageSample, at: number, room: number): { lines: string[]; left: number } {
	const lines = entries.map(entry => entryLines(entry, now, at));
	const sizes = lines.map(line => sentBytes(line));
	let total = sizes.reduce((sum, size) => sum + size, 0);
	const dropped = new Set<number>();
	const passes = [isTouch, (entry: LogEntry) => entry.turn !== true, () => true];
	for (const may of passes) {
		for (let index = 0; index < entries.length && total > room; index++) {
			if (dropped.has(index) || !may(entries[index]!)) continue;
			dropped.add(index);
			total -= sizes[index]!;
		}
	}
	return { lines: lines.filter((_, index) => !dropped.has(index)), left: dropped.size };
}

/** Room for the line that says how many entries were left out. */
const LEFT_OUT_ROOM = 80;

/** The dictation's own lines, where there were any. */
const dictationLines = (lines: readonly DictationLine[], at: number): string[] =>
	lines.length === 0 ? [] : ["Dictation, oldest first, in seconds before the report:", ...lines.map(line => `  ${ago(line.at, at)} ${line.what}`), ""];

export function reportText(facts: ReportFacts, snapshot: ReportSnapshot): string {
	const ios = iosVersion(facts.userAgent, facts.apple);
	const head = [
		`Taken: ${new Date(snapshot.at).toISOString()}`,
		`Page build: ${facts.build}`,
		`Screen: ${snapshot.screen}`,
		`Reached by: ${facts.protocol.replace(/:$/, "")}`,
		`Opened as: ${facts.ownApp ? "home-screen app" : "browser tab"}`,
		...(ios === null ? [] : [`iOS: ${ios}`]),
		`User agent: ${facts.userAgent}`,
		"",
		"Switches:",
		...facts.switches.map(([name, value]) => `  ${name}: ${value}`),
		"",
		`Now: ${describeSample(snapshot.now)}`,
		"",
		...fieldSection(snapshot.field, snapshot.at),
		...dictationLines(facts.dictation, snapshot.at),
		"The last minute, oldest first, in seconds before the report:",
	].join("\n");
	const { lines, left } = fitted(snapshot.entries, snapshot.now, snapshot.at, MAX_REPORT_TEXT_BYTES - sentBytes(head) - LEFT_OUT_ROOM);
	return [head, ...(left === 0 ? [] : [`(${left} entries left out for room)`]), ...lines].join("\n");
}
