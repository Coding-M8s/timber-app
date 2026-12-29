// What a choice of tests misses (issue 1505; docs/test-choice.md): a planted
// bug alone under the chosen tests, the bugs that got past them in groups
// under every test, and a past failed run. It runs tests only through a
// Bench, so it is pure of files and processes.
import { groupsOf, type Mutant } from "./plant";

/** Where tests run: a checkout with bugs planted in it, and a clean one. */
export interface Bench {
	/** Plant exactly these bugs; none restores the checkout. */
	plant: (bugs: Mutant[]) => Promise<void>;
	/** Run one test file there: the names of what failed. */
	run: (file: string) => Promise<string[]>;
	/** The same file without the change: in the clean checkout, run once. */
	runClean: (file: string) => Promise<string[]>;
}

/** The name of a failure of a file as a whole: it did not load, crashed, or ran out of time. */
export const WHOLE_FILE = "(the file)";

export interface Failure { file: string; names: string[] }

export interface Flaky extends Failure { why: "did not repeat" | "fails without the change" }

export interface Checked { real: string[]; flaky: Flaky[] }

/** How many test files run at once, as `bun run test` has workers. */
export const WIDTH = 4;

/** Run `work` on the items, `WIDTH` at once, starting no more once `stop` answers true. Answers the items never started. */
async function inParallel<T>(items: T[], work: (item: T) => Promise<void>, stop: () => boolean): Promise<T[]> {
	const left = [...items];
	const worker = async () => {
		while (left.length > 0 && !stop()) await work(left.shift()!);
	};
	await Promise.all(Array.from({ length: WIDTH }, worker));
	return left;
}

/** A failure is real when it repeats with the change and the same test passes without it. */
export async function check(bench: Bench, file: string): Promise<Checked> {
	const first = await bench.run(file);
	if (first.length === 0) return { real: [], flaky: [] };
	const again = new Set(await bench.run(file));
	const clean = new Set(await bench.runClean(file));
	const broken = (name: string) => clean.has(name) || clean.has(WHOLE_FILE);
	const real = first.filter(name => again.has(name) && !broken(name));
	const flaky: Flaky[] = [
		{ file, why: "did not repeat", names: first.filter(name => !again.has(name)) },
		{ file, why: "fails without the change", names: first.filter(name => again.has(name) && broken(name)) },
	];
	return { real, flaky: flaky.filter(entry => entry.names.length > 0) };
}

/** The files each choice picked, by the choice's name. */
export type Choices = Record<string, string[]>;

export interface Alone {
	/** The choices that picked a file with a real failure. */
	caughtBy: string[];
	failures: Failure[];
	flaky: Flaky[];
}

/** The choices that picked a file. */
export const choicesWith = (choices: Choices, file: string): string[] => Object.keys(choices).filter(name => choices[name]!.includes(file));

/** The files any choice picked: those more choices picked first, then the shortest, so a catch comes soon. */
function inOrder(choices: Choices, weight: (file: string) => number): string[] {
	const picked = new Map<string, number>();
	for (const files of Object.values(choices)) for (const file of files) picked.set(file, (picked.get(file) ?? 0) + 1);
	return [...picked.keys()].sort((a, b) => picked.get(b)! - picked.get(a)! || weight(a) - weight(b) || a.localeCompare(b));
}

/**
 * Run what the choices picked for one planted bug, which is in place already,
 * until each has caught it or all it picked has run. The full run includes
 * these files, so a bug any of them catches needs no full run.
 */
export async function scoreAlone(bench: Bench, choices: Choices, weight: (file: string) => number): Promise<Alone> {
	const caughtBy = new Set<string>();
	const able = Object.keys(choices).filter(name => choices[name]!.length > 0);
	const result: Alone = { caughtBy: [], failures: [], flaky: [] };
	await inParallel(inOrder(choices, weight), async file => {
		const { real, flaky } = await check(bench, file);
		result.flaky.push(...flaky);
		if (real.length === 0) return;
		result.failures.push({ file, names: real });
		for (const name of choicesWith(choices, file)) caughtBy.add(name);
	}, () => caughtBy.size === able.length);
	result.caughtBy = able.filter(name => caughtBy.has(name));
	return result;
}

export interface Found { bug: Mutant; failure: Failure }

export interface GroupOutcome {
	/** Bugs a test outside every choice catches: the misses. */
	found: Found[];
	/** Bugs every test passes with. */
	escaped: Mutant[];
	/** Bugs left when a file fails only with several of them together: neither caught nor escaped. */
	unresolved: Mutant[];
	/** Bugs not settled before the time ran out. */
	unfinished: Mutant[];
	flaky: Flaky[];
}

/** Run a test file with these bugs, keeping what was flaky. */
async function failsWith(bench: Bench, bugs: Mutant[], file: string, flaky: Flaky[]): Promise<string[]> {
	await bench.plant(bugs);
	const checked = await check(bench, file);
	flaky.push(...checked.flaky);
	return checked.real;
}

/** The single bugs of `bugs`, which together fail `file`, that fail it alone, found by halving. */
async function halve(bench: Bench, bugs: Mutant[], names: string[], file: string, flaky: Flaky[]): Promise<Found[]> {
	if (bugs.length === 1) return [{ bug: bugs[0]!, failure: { file, names } }];
	const middle = Math.ceil(bugs.length / 2);
	const found: Found[] = [];
	for (const half of [bugs.slice(0, middle), bugs.slice(middle)]) {
		const failed = await failsWith(bench, half, file, flaky);
		if (failed.length > 0) found.push(...await halve(bench, half, failed, file, flaky));
	}
	return found;
}

/** Which bugs fail `file`: by halving, and when no half does, each alone. */
async function culprits(bench: Bench, bugs: Mutant[], names: string[], file: string, flaky: Flaky[]): Promise<Found[]> {
	const found = await halve(bench, bugs, names, file, flaky);
	if (found.length > 0) return found;
	for (const bug of bugs) {
		const failed = await failsWith(bench, [bug], file, flaky);
		if (failed.length > 0) found.push({ bug, failure: { file, names: failed } });
	}
	return found;
}

/** Where a group stands: what is left to run, against which bugs. */
interface Group {
	live: Mutant[];
	queue: string[];
	/** Files that passed with the live bugs in place. */
	passed: string[];
	/** Files that fail with the live bugs together, and with none of them alone. */
	stuck: string[];
}

/** Told what the group runs settle, as they do, so that a run which stops leaves it kept. Each is told once. */
export type Keep = (news: Partial<GroupOutcome>) => void;

/** Confirm that a file which failed still does, narrow it down, and take those bugs out of the group. */
async function settle(bench: Bench, group: Group, file: string, outcome: GroupOutcome, keep: Keep): Promise<void> {
	const names = await failsWith(bench, group.live, file, outcome.flaky);
	if (names.length === 0) {
		group.passed.push(file);
		return;
	}
	const found = await culprits(bench, group.live, names, file, outcome.flaky);
	if (found.length === 0) {
		group.stuck.push(file);
		return;
	}
	outcome.found.push(...found);
	keep({ found });
	group.live = group.live.filter(bug => !found.some(entry => entry.bug.id === bug.id));
	// The file runs again, and so does every file run with the bugs now gone.
	group.queue.push(file, ...group.passed, ...group.stuck);
	group.passed = [];
	group.stuck = [];
}

/**
 * Run every test file with the group planted. A file that fails is narrowed
 * down to the bugs that fail it, which leave the group. Removing one can show
 * another it hid, so the run goes round until every file has run against the
 * same bugs.
 */
export async function scoreGroup(bench: Bench, bugs: Mutant[], files: string[], late: () => boolean, keep: Keep = () => {}): Promise<GroupOutcome> {
	const outcome: GroupOutcome = { found: [], escaped: [], unresolved: [], unfinished: [], flaky: [] };
	const group: Group = { live: [...bugs], queue: [...files], passed: [], stuck: [] };
	while (group.live.length > 0 && group.queue.length > 0 && !late()) {
		await bench.plant(group.live);
		const failed: string[] = [];
		group.queue = await inParallel(group.queue, async file => {
			const { real, flaky } = await check(bench, file);
			outcome.flaky.push(...flaky);
			(real.length > 0 ? failed : group.passed).push(file);
		}, () => failed.length > 0 || late());
		for (const file of failed) if (group.live.length > 0) await settle(bench, group, file, outcome, keep);
	}
	await bench.plant([]);
	const unfinished = group.queue.length > 0 && late();
	const rest = unfinished ? outcome.unfinished : group.stuck.length > 0 ? outcome.unresolved : outcome.escaped;
	rest.push(...group.live);
	const { escaped, unresolved, flaky } = outcome;
	keep({ escaped, unresolved, unfinished: outcome.unfinished, flaky });
	return outcome;
}

/** The bugs no choice caught, in groups of at most `size`, each run under every test. */
export async function scoreSurvivors(bench: Bench, bugs: Mutant[], files: string[], size: number, late: () => boolean, keep?: Keep): Promise<GroupOutcome> {
	const all: GroupOutcome = { found: [], escaped: [], unresolved: [], unfinished: [], flaky: [] };
	for (const group of groupsOf(bugs, size)) {
		const outcome = await scoreGroup(bench, group, files, late, keep);
		for (const key of ["found", "escaped", "unresolved", "unfinished", "flaky"] as const) (all[key] as unknown[]).push(...outcome[key]);
	}
	return all;
}

export interface Past {
	/** The files with a real failure: none means it was not reproduced. */
	failures: Failure[];
	flaky: Flaky[];
}

/** A past failed run, checked out already: run the files its log named. */
export async function scorePast(bench: Bench, files: string[]): Promise<Past> {
	const past: Past = { failures: [], flaky: [] };
	await inParallel(files, async file => {
		const { real, flaky } = await check(bench, file);
		past.flaky.push(...flaky);
		if (real.length > 0) past.failures.push({ file, names: real });
	}, () => false);
	past.failures.sort((a, b) => a.file.localeCompare(b.file));
	return past;
}
