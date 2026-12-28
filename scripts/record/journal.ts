// What the recorded processes say about themselves, one line each, appended to the run's journal: the test
// process, the programs it starts with Bun, and the pages it drives all add to the same file (docs/test-records.md).
import { appendFileSync, readFileSync } from "node:fs";

/** The journal of the test file being recorded. Unset in a normal run. */
export const JOURNAL_VARIABLE = "TIMBER_RECORD_JOURNAL";
/** The folder of the record run: the instrumented sources and the page builds. */
export const RECORD_VARIABLE = "TIMBER_RECORD_RUN";
/** The project that is recorded. */
export const ROOT_VARIABLE = "TIMBER_RECORD_ROOT";

/** The global the instrumented code calls: `(file, number)`, number 0 once the file's load-time code has run. */
export const HIT = "__timberRan";

// Taken at load: a test may put other functions or another environment in their place.
const append = appendFileSync;
const journal = process.env[JOURNAL_VARIABLE];

export type Entry =
	/** A function of a source file ran; number 0 is the file's load-time code. */
	| ["ran", file: string, number: number]
	/** A Bun process that tells what it lists, by its process id. */
	| ["told", pid: number]
	| ["listed", path: string]
	/** A page build that was used. */
	| ["build", name: string]
	/** A source style sheet a page loaded, and the key of a rule it used. */
	| ["sheet", file: string]
	| ["rule", key: string]
	| ["rulesPartial", reason: string]
	/** A browser this test drives, by the profile folder it was started with. */
	| ["browser", profile: string]
	| ["unknown", reason: string];

/** Add to the journal. It is written at once, so that a process that is killed has said what it did. */
export function note(...entry: Entry): void {
	if (journal) append(journal, `${JSON.stringify(entry)}\n`);
}

export function readJournal(path: string): Entry[] {
	let text: string;
	try {
		text = readFileSync(path, "utf8");
	} catch {
		return [];
	}
	return text.split("\n").flatMap(line => (line === "" ? [] : [JSON.parse(line) as Entry]));
}
