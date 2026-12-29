// One test file's record, made from what strace saw and what the recorded processes wrote in the journal
// (docs/test-records.md). Every dependency is a whole file unless the journal shows something finer.
// Paths here are a trace's, with forward slashes, whatever machine reads them.
import { posix } from "node:path";
import type { BuildRecord, ListField, TestRecord } from "./format";
import { LISTS } from "./format";
import type { Entry } from "./journal";
import type { TraceEvent } from "./trace";

/** Where things are on the machine that records. */
export interface Places {
	root: string;
	home: string;
	/** Folders of temporary files, the run's own among them: what is in them is made by the tests. */
	temporary: string[];
	/** The project's Git data, which in a linked worktree is also outside the project. */
	gitFolders: string[];
	/** Files under src that Bun is served a copy of. */
	mirrored: ReadonlySet<string>;
	/** Whether a path is a folder: looking at one is not reading a file. */
	isFolder(path: string): boolean;
	/** The screenshot tests' own Chrome, or null. */
	pinnedChrome: string | null;
}

const CHROME = /^(google-chrome(-stable)?|chrome|chromium(-browser)?|headless_shell)$/;

/** Folders under the home folder whose content programs make for themselves. */
const MADE_BY_PROGRAMS = [".bun", ".cache"];

const under = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}/`);

/** The package a path under node_modules belongs to, or null for a folder of caches. */
function packageOf(path: string): string | null {
	const [first, second] = path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length).split("/");
	if (!first || first.startsWith(".")) return null;
	return first.startsWith("@") ? (second ? `${first}/${second}` : null) : first;
}

type Sets = Record<ListField, Set<string>>;

type PathEvent = Extract<TraceEvent, { path: string }>;

const FIELD_OF = { read: "files", check: "files", missing: "absent", list: "listed", run: "files" } as const;

/** A path under node_modules: the package it belongs to, when it was read. */
function packaged(event: PathEvent, path: string, sets: Sets): void {
	const name = packageOf(path);
	if (name && (event.kind === "read" || event.kind === "run")) sets.packages.add(name);
}

/**
 * Names that are new in every run, so no change could ever match them: the
 * temporary files of Fallow's cache, which goes with them, and what Chrome
 * looks for by the address and port of a page.
 */
const EVERY_RUN = /^(\.fallow\/|http_127\.0\.0\.1_\d+)/;

/** Whether a path of the project says nothing: the recorder's preload, loaded into recorded processes alone, a folder looked at, or a name that was never meant. */
function saysNothing(event: PathEvent, path: string, field: ListField, places: Places): boolean {
	if (path === "scripts/record/preload.ts" || EVERY_RUN.test(path)) return true;
	if (field === "files") return places.isFolder(event.path);
	// A program that takes a list of folders, split where it should not be, asks for names that start with a colon.
	return event.kind === "missing" && path.startsWith(":");
}

/** A path of the project's own, as the field of the record it belongs in. */
function ownPath(event: PathEvent, path: string, places: Places, sets: Sets): void {
	if (event.kind === "socket") return;
	// A file Bun is served a copy of may be looked at by its module resolver, which is not reading it.
	const field = event.kind === "check" && places.mirrored.has(path) ? "checked" : FIELD_OF[event.kind];
	if (!saysNothing(event, path, field, places)) sets[field].add(path || ".");
}

/** A path inside the project. */
function inProject(event: PathEvent, path: string, places: Places, sets: Sets): void {
	if (path.split("/").includes("node_modules")) packaged(event, path, sets);
	else if (path === ".git" || path.startsWith(".git/")) sets.unknown.add("read the project's Git data");
	// The downloaded Timber: named as a program with its version, not by its files.
	else if (under(path, VENDOR)) return;
	else ownPath(event, path, places, sets);
}

/** A path outside the project: only what was read under the home folder is kept. */
function outsideProject(event: PathEvent, places: Places, sets: Sets): void {
	const { path } = event;
	if (places.gitFolders.some(folder => under(path, folder))) sets.unknown.add("read the project's Git data");
	else if (places.temporary.some(folder => under(path, folder))) return;
	else if ((event.kind === "read" || event.kind === "socket") && under(path, places.home) && !MADE_BY_PROGRAMS.some(folder => under(path, `${places.home}/${folder}`))) {
		sets.outside.add(`~/${posix.relative(places.home, path)}`);
	}
}

/** Where scripts/fetch-timber.ts puts Timber, ignored by Git. */
const VENDOR = "vendor";

/** Name a program that was started, unless it is the project's own or the tests made it themselves. */
function program(path: string, places: Places, sets: Sets): void {
	if (path === places.pinnedChrome) sets.programs.add("chrome-pinned");
	// A program that starts itself again, as Chrome does, does it through /proc.
	else if (!under(path, "/proc") && !ownProgram(path, places)) {
		const name = path.slice(path.lastIndexOf("/") + 1);
		sets.programs.add(CHROME.test(name) ? "chrome" : name);
	}
}

/** A program of the project's, which its record names as a file, or one a test made. */
function ownProgram(path: string, places: Places): boolean {
	if (under(path, `${places.root}/${VENDOR}`)) return false;
	return under(path, places.root) || places.temporary.some(folder => under(path, folder));
}

/** A Chrome whose pages the recorder did not follow: its main process, started with a profile that was not told of. */
function unfollowedBrowser(event: Extract<TraceEvent, { kind: "run" }>, followed: ReadonlySet<string>): boolean {
	if (!CHROME.test(event.path.slice(event.path.lastIndexOf("/") + 1))) return false;
	if (event.args.some(arg => arg.startsWith("--type=") || arg === "--version")) return false;
	const profile = event.args.find(arg => arg.startsWith("--user-data-dir="))?.slice("--user-data-dir=".length);
	return profile === undefined || !followed.has(profile);
}

function started(event: Extract<TraceEvent, { kind: "run" }>, places: Places, followed: ReadonlySet<string>, sets: Sets): void {
	program(event.path, places, sets);
	if (unfollowedBrowser(event, followed)) sets.unknown.add("started a browser whose pages were not followed");
}

function aboutPath(event: PathEvent, places: Places, sets: Sets): void {
	if (under(event.path, places.root)) inProject(event, posix.relative(places.root, event.path), places, sets);
	else outsideProject(event, places, sets);
}

function fromTrace(events: TraceEvent[], places: Places, followed: ReadonlySet<string>, sets: Sets): void {
	for (const event of events) {
		if (event.kind === "connect") sets.unknown.add(`reached the network: ${event.address} (${event.by ?? "a test process"})`);
		else if (event.kind === "unseen") sets.unknown.add(`used ${event.call}, which the recorder cannot see into`);
		else if (event.kind !== "start") {
			if (event.kind === "run") started(event, places, followed, sets);
			aboutPath(event, places, sets);
		}
	}
}

type Note<Name extends Entry[0]> = Extract<Entry, [Name, ...unknown[]]>;

const JOURNAL_FIELDS = { listed: "listed", build: "builds", sheet: "sheets", rule: "rules", unknown: "unknown" } as const;

function fromJournal(journal: Entry[], sets: Sets, ran: Map<string, Set<number>>): string | undefined {
	let partial: string | undefined;
	for (const entry of journal) {
		if (entry[0] === "ran") {
			const [, file, number] = entry as Note<"ran">;
			const numbers = ran.get(file) ?? new Set<number>();
			ran.set(file, numbers.add(number));
		} else if (entry[0] === "rulesPartial") partial ??= entry[1];
		else if (entry[0] !== "told" && entry[0] !== "browser") sets[JOURNAL_FIELDS[entry[0]]].add(entry[1]);
	}
	return partial;
}

/** The record of one run of one test file. */
export function makeRecord(events: TraceEvent[], journal: Entry[], places: Places): TestRecord {
	const sets = Object.fromEntries(LISTS.map(field => [field, new Set<string>()])) as Sets;
	const ran = new Map<string, Set<number>>();
	const followed = new Set(journal.flatMap(entry => (entry[0] === "browser" ? [entry[1]] : [])));
	fromTrace(events, places, followed, sets);
	const partial = fromJournal(journal, sets, ran);
	// A file that was read needs no finer note that it was looked at.
	for (const path of sets.files) sets.checked.delete(path);
	const record: TestRecord = {};
	if (ran.size > 0) record.ran = Object.fromEntries([...ran].sort(([a], [b]) => (a < b ? -1 : 1)).map(([file, numbers]) => [file, [...numbers].sort((a, b) => a - b)]));
	for (const field of LISTS) if (sets[field].size > 0) record[field] = [...sets[field]].sort();
	if (partial !== undefined) record.rulesPartial = partial;
	return record;
}

/**
 * What a page build read, besides the files it instrumented and the style
 * sheets, which the pages tell of. Fails when the build used something that
 * cannot be followed, which every test of its pages would depend on.
 */
export function makeBuildRecord(events: TraceEvent[], journal: Entry[], instrumented: ReadonlySet<string>, places: Places): BuildRecord {
	const { files = [], packages = [], absent = [], listed = [], unknown } = makeRecord(events, journal, { ...places, mirrored: new Set() });
	if (unknown) throw new Error(`A page build cannot be followed: ${unknown.join("; ")}.`);
	return { files: files.filter(file => !instrumented.has(file) && !file.endsWith(".css")), packages, absent, listed };
}
