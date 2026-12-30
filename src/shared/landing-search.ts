// Finding the branch that breaks the check (issue 1537). Pure: whoever calls it builds and checks the combinations.

/**
 * Whether main with these branches passes the check. Null: the combination cannot be built. With `sure`, a failure
 * must be certain, as one that failed twice is. Without, one failed run is enough to answer: most combinations a
 * search tries decide nothing by themselves, and only the one that does is asked again.
 */
export type Probe = (branches: readonly string[], sure: boolean) => Promise<boolean | null>;

export interface Blame {
	branch: string;
	/** The earlier branches it breaks together with; empty when it breaks alone. */
	with: string[];
}

export interface SearchInput {
	/** The branches of a combination that fails, in landing order. Main alone passes. */
	branches: readonly string[];
	/** For each branch, those it is built on. */
	dependsOn?: ReadonlyMap<string, readonly string[]>;
	probe: Probe;
}

/** `chosen` with all they are built on, in landing order. */
function closure(input: SearchInput, chosen: readonly string[]): string[] {
	const wanted = new Set(chosen);
	for (const name of wanted) for (const other of input.dependsOn?.get(name) ?? []) wanted.add(other);
	return input.branches.filter(name => wanted.has(name));
}

type Fails = (count: number, sure: boolean) => Promise<boolean | null>;

/** Counts known to pass and to fail. `certain`: the failing one is. `told`: no count between them could not be told. */
interface Span {
	passing: number;
	failing: number;
	certain: boolean;
	told: boolean;
}

/** Halves between a count that passes and one that fails for certain, until they meet or one cannot be told. */
async function narrow(from: number, all: number, fails: Fails): Promise<Span> {
	let [passing, failing, certain] = [from, all, true];
	while (failing - passing > 1) {
		const middle = Math.floor((passing + failing) / 2);
		const failed = await fails(middle, false);
		if (failed === null) return { passing, failing, certain, told: false };
		if (failed) [failing, certain] = [middle, false];
		else passing = middle;
	}
	return { passing, failing, certain, told: true };
}

/**
 * The smallest count in 1..`all` for which `fails` holds, when it holds for `all` for certain and not for 0. A count
 * that cannot be told ends the search at the smallest one known to fail. The count it ends at is asked again for
 * certain: when that one passes after all, its failure was not the branches', and the search goes on above it.
 */
async function firstFailing(all: number, fails: Fails): Promise<{ count: number; sure: boolean }> {
	let span = await narrow(0, all, fails);
	while (!span.certain) {
		const again = await fails(span.failing, true);
		if (again === null) return { count: span.failing, sure: false };
		span = again ? { ...span, certain: true } : await narrow(span.failing, all, fails);
	}
	return { count: span.failing, sure: span.told };
}

/** Which of the `earlier` branches `branch` needs beside it to fail, smallest first. */
async function companions(input: SearchInput, branch: string, earlier: string[]): Promise<string[]> {
	const kept: string[] = [];
	const passes = (more: readonly string[], sure: boolean) => input.probe(closure(input, [...kept, ...more, branch]), sure);
	let left = earlier;
	while (left.length > 0 && (kept.length === 0 || await passes([], true) === true)) {
		const found = await firstFailing(left.length, async (count, sure) => {
			const passed = await passes(left.slice(0, count), sure);
			return passed === null ? null : !passed;
		});
		if (!found.sure) return [...kept, ...left.slice(0, found.count)];
		kept.push(left[found.count - 1]!);
		left = left.slice(0, found.count - 1);
	}
	return kept;
}

/** The first branch that makes the combination fail, and with whom. */
export async function findBreaker(input: SearchInput): Promise<Blame> {
	const { branches, probe } = input;
	const found = await firstFailing(branches.length, async (count, sure) => {
		const passed = await probe(branches.slice(0, count), sure);
		return passed === null ? null : !passed;
	});
	const branch = branches[found.count - 1]!;
	const own = closure(input, [branch]);
	const alone = await probe(own, true);
	if (alone === false) return { branch, with: [] };
	const earlier = branches.slice(0, found.count - 1).filter(name => !own.includes(name));
	const together = await companions(input, branch, earlier);
	return { branch, with: branches.filter(name => together.includes(name)) };
}
