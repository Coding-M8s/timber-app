// Passed results, in one folder for the machine, outside every worktree (issue 1510). One file for each key,
// written whole and renamed into place, so that several worktrees can write at once.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { testsCache } from "../../tests/support/pinned-chrome";

/** How long after it passed a result is kept and taken: the clock, fonts, and system libraries are in no key. */
export const KEPT_FOR = 14 * 24 * 60 * 60 * 1000;

export interface Passed {
	key: string;
	test: string;
	/** When the test ran, as an ISO date. */
	at: string;
	/** The worktree it ran in. */
	worktree: string;
	/** How long it took, in milliseconds. */
	duration: number;
}

export const storeFolder = (env: Record<string, string | undefined> = process.env, home: string = homedir()): string =>
	env.TIMBER_TEST_RESULTS || join(testsCache(env, home), "results");

const entry = (folder: string, key: string): string => join(folder, `${key}.json`);

/** The result kept under a key, or null: there is none, it cannot be read, it is of another test, or it is too old. */
export function readResult(folder: string, key: string, test: string, now: number): Passed | null {
	try {
		const found = JSON.parse(readFileSync(entry(folder, key), "utf8")) as Passed;
		const age = now - Date.parse(found.at);
		// One dated ahead, as after the clock was set back, is taken for no time.
		return found.key === key && found.test === test && age >= 0 && age < KEPT_FOR ? found : null;
	} catch {
		return null;
	}
}

export function writeResult(folder: string, passed: Passed): void {
	mkdirSync(folder, { recursive: true });
	const temporary = `${entry(folder, passed.key)}.${process.pid}.tmp`;
	writeFileSync(temporary, JSON.stringify(passed));
	try {
		renameSync(temporary, entry(folder, passed.key));
	} catch (error) {
		rmSync(temporary, { force: true });
		// Windows refuses a rename onto a file another run is renaming onto or reading. What is there is a result
		// of the same key, so this one is not missed.
		const refused = ["EPERM", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "");
		if (!refused || !statSync(entry(folder, passed.key), { throwIfNoEntry: false })?.isFile()) throw error;
	}
}

export function removeResult(folder: string, key: string): void {
	rmSync(entry(folder, key), { force: true });
}

/** Remove results and leftovers older than a result is kept. Another run may remove them meanwhile. */
export function prune(folder: string, now: number): void {
	let names: string[];
	try {
		names = readdirSync(folder);
	} catch {
		return;
	}
	for (const name of names.filter(each => /\.(json|tmp)$/.test(each))) {
		const path = join(folder, name);
		const written = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
		if (written !== undefined && now - written >= KEPT_FOR) rmSync(path, { force: true });
	}
}
