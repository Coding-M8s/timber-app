// `test:change --quick` (issue 1542; docs/test-change.md): how far down the picked list a run goes, and what it
// says of the rest. What is picked, and the list's order, are not decided here.
import { TEST_FILE } from "../test";
import { type Picked, Tier } from "./choice";
import { changesSince, git } from "./git";

/** The usual test time a quick run takes, the branch's own new and changed tests apart. */
export const QUICK_MS = 120_000;

/** The picked list in two parts, each in the list's order. */
export interface Cut {
	run: Picked[];
	left: Picked[];
}

type Weight = (file: string) => number;

/**
 * The order in which picks are given time: the list's, but for the tests that differ from the map's commit and
 * were not changed here, which `main` changed before the map was recorded or since. Being at the top of the
 * list for that would take the time from the tests of this change. Each takes the turn it would have were it
 * not a changed test, and the last one where nothing else picks it.
 */
function turns(picked: Picked[], changed: ReadonlySet<string>, weight: Weight): Picked[] {
	const theirs = ({ file, tier }: Picked) => tier === Tier.changed && !changed.has(file);
	const queue = picked.filter(pick => !theirs(pick));
	const last: Picked[] = [];
	for (const pick of picked.filter(theirs)) {
		const as = pick.otherwise;
		if (as === undefined) {
			last.push(pick);
			continue;
		}
		const at = queue.findIndex(({ file, tier }) => tier > as || (tier === as && weight(file) > weight(pick.file)));
		queue.splice(at < 0 ? queue.length : at, 0, pick);
	}
	return [...queue, ...last];
}

/**
 * The `changed` files run whatever they take, and count toward the time. The others run in their turns until
 * the next one would pass the limit; none after it runs, however quick. Both parts keep the list's order.
 * `known` is false where the branch's own tests cannot all be told apart, and then the turns are the list's.
 */
export function quickCut(picked: Picked[], changed: ReadonlySet<string>, weight: Weight, known = true): Cut {
	const taken = new Set(picked.filter(({ file }) => changed.has(file)).map(({ file }) => file));
	let total = picked.reduce((sum, { file }) => sum + (taken.has(file) ? weight(file) : 0), 0);
	for (const { file } of known ? turns(picked, changed, weight) : picked) {
		if (taken.has(file)) continue;
		if (total + weight(file) > QUICK_MS) break;
		total += weight(file);
		taken.add(file);
	}
	return { run: picked.filter(({ file }) => taken.has(file)), left: picked.filter(({ file }) => !taken.has(file)) };
}

/**
 * The picked list with the branch's tests the choice passed over at its top, such as one that is the same as
 * where the map was recorded: a quick run takes every test the branch changed.
 */
export function withBranchTests(picked: Picked[], changed: ReadonlySet<string>, tests: string[]): Picked[] {
	const listed = new Set(picked.map(({ file }) => file));
	const passed = tests.filter(file => changed.has(file) && !listed.has(file));
	return [...passed.map(file => ({ file, tier: Tier.changed, reasons: ["changed on this branch"] })), ...picked];
}

/** The test files this branch added or changed since it left `base`, those not committed too. */
export function branchTests(root: string, base: string): { files: Set<string>; warning: string | null } {
	let from = "HEAD";
	let warning: string | null = null;
	try {
		from = git(root, "merge-base", base, "HEAD").trim();
	} catch {
		warning = `No merge base with ${base}: of this branch's tests, only those with changes not committed are sure to run.`;
	}
	const files = changesSince(root, from).filter(({ path, status }) => status !== "removed" && TEST_FILE.test(path)).map(({ path }) => path);
	return { files: new Set(files), warning };
}

export const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
export const usual = (picked: Picked[], weight: Weight): number => picked.reduce((sum, { file }) => sum + weight(file), 0);
export const count = (files: Picked[]): string => `${files.length} ${files.length === 1 ? "file" : "files"}`;

/** What is said before a quick run. */
export function quickHead({ run, left }: Cut, weight: Weight): string[] {
	const head = `--quick takes ${run.length} of the ${run.length + left.length} picked test files, ${seconds(usual(run, weight))} of usual test time.`;
	return [head, left.length === 0 ? "It leaves none out." : `It leaves out ${count(left)}, ${seconds(usual(left, weight))}.`];
}

/** The last thing said after a quick run that left files out, so that what passed is not taken for all of it. */
export const quickTail = (left: Picked[], weight: Weight): string =>
	`NOT every picked test ran: --quick left out ${count(left)}, ${seconds(usual(left, weight))} of usual test time. CI runs every test.`;
