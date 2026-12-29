// Finding the branch that breaks the check (issue 1537). Pure: whoever calls it builds and checks the combinations.

/** Whether main with these branches passes the check. Null: the combination cannot be built. */
export type Probe = (branches: readonly string[]) => Promise<boolean | null>;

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

/**
 * The smallest count in 1..`all` for which `fails` holds, when it holds for `all` and not for 0. A count that cannot
 * be told ends the search at the smallest one known to fail.
 */
async function firstFailing(all: number, fails: (count: number) => Promise<boolean | null>): Promise<{ count: number; sure: boolean }> {
	let passing = 0;
	let failing = all;
	while (failing - passing > 1) {
		const middle = Math.floor((passing + failing) / 2);
		const failed = await fails(middle);
		if (failed === null) return { count: failing, sure: false };
		if (failed) failing = middle;
		else passing = middle;
	}
	return { count: failing, sure: true };
}

/** Which of the `earlier` branches `branch` needs beside it to fail, smallest first. */
async function companions(input: SearchInput, branch: string, earlier: string[]): Promise<string[]> {
	const kept: string[] = [];
	const passes = (more: readonly string[]) => input.probe(closure(input, [...kept, ...more, branch]));
	let left = earlier;
	while (left.length > 0 && (kept.length === 0 || await passes([]) === true)) {
		const found = await firstFailing(left.length, async count => {
			const passed = await passes(left.slice(0, count));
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
	const found = await firstFailing(branches.length, async count => {
		const passed = await probe(branches.slice(0, count));
		return passed === null ? null : !passed;
	});
	const branch = branches[found.count - 1]!;
	const own = closure(input, [branch]);
	const alone = await probe(own);
	if (alone === false) return { branch, with: [] };
	const earlier = branches.slice(0, found.count - 1).filter(name => !own.includes(name));
	const together = await companions(input, branch, earlier);
	return { branch, with: branches.filter(name => together.includes(name)) };
}
