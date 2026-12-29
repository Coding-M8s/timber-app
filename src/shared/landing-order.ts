// The order branches land in (issue 1537): the fewest conflicts to resolve on the way. Pure, and the same input
// gives the same answer.

export interface OrderInput {
	/** In the order the person chose them: what ties go by. */
	branches: readonly string[];
	/** Pairs that conflict, and the files. */
	conflicts: readonly { branch: string; with: string | null; files: readonly string[] }[];
	/** For each branch, those it is built on: they land first. */
	dependsOn?: ReadonlyMap<string, readonly string[]>;
}

/** Components up to this size are ordered exactly. */
export const EXACT_LIMIT = 14;
/** A branch that meets an earlier one costs more than any number of files. */
const MEETING = 1_000_000;

interface Graph {
	size: number;
	/** `files[a].get(b)`: the files a and b conflict in. */
	files: Map<number, readonly string[]>[];
	needs: number[][];
}

function graphOf({ branches, conflicts, dependsOn }: OrderInput): Graph {
	const at = new Map(branches.map((name, index) => [name, index]));
	const files = branches.map(() => new Map<number, readonly string[]>());
	for (const conflict of conflicts) {
		const a = at.get(conflict.branch);
		const b = conflict.with === null ? undefined : at.get(conflict.with);
		if (a === undefined || b === undefined || a === b) continue;
		files[a]!.set(b, conflict.files);
		files[b]!.set(a, conflict.files);
	}
	const needs = branches.map(name => (dependsOn?.get(name) ?? []).flatMap(other => at.get(other) ?? []));
	return { size: branches.length, files, needs };
}

/** What it costs to land `branch` after those `placed` says are in already. */
function stepCost(graph: Graph, branch: number, placed: (other: number) => boolean): number {
	const met = new Set<string>();
	let meets = false;
	for (const [other, files] of graph.files[branch]!) {
		if (!placed(other)) continue;
		meets = true;
		for (const file of files) met.add(file);
	}
	return (meets ? MEETING : 0) + met.size;
}

/** The cost of a whole order: branches that meet an earlier one first, then (branch, file) meetings. */
export function orderCost(input: OrderInput, order: readonly string[]): number {
	const graph = graphOf(input);
	const at = new Map(input.branches.map((name, index) => [name, index]));
	const placed = new Set<number>();
	let cost = 0;
	for (const name of order) {
		const branch = at.get(name)!;
		cost += stepCost(graph, branch, other => placed.has(other));
		placed.add(branch);
	}
	return cost;
}

/** The branches that conflict or depend on each other, directly or through others: each group is ordered alone. */
function components(graph: Graph): number[][] {
	const links = graph.files.map(files => new Set(files.keys()));
	graph.needs.forEach((needs, branch) => needs.forEach(other => {
		links[branch]!.add(other);
		links[other]!.add(branch);
	}));
	const seen = new Set<number>();
	const found: number[][] = [];
	for (let start = 0; start < graph.size; start++) {
		if (seen.has(start)) continue;
		const group = [start];
		seen.add(start);
		for (const branch of group) {
			for (const other of links[branch]!) {
				if (seen.has(other)) continue;
				seen.add(other);
				group.push(other);
			}
		}
		found.push(group.sort((a, b) => a - b));
	}
	return found;
}

/** The cheapest order of a group, and of equally cheap ones the earliest by input, over every set of its branches. */
function exactOrder(graph: Graph, group: readonly number[]): number[] {
	const bit = new Map(group.map((branch, index) => [branch, 1 << index]));
	const needs = group.map(branch => graph.needs[branch]!.reduce((mask, other) => mask | (bit.get(other) ?? 0), 0));
	const full = (1 << group.length) - 1;
	// The cheapest way to finish from each set, and the branch that starts it.
	const rest = new Array<number>(full + 1).fill(Number.POSITIVE_INFINITY);
	const next = new Array<number>(full + 1).fill(-1);
	rest[full] = 0;
	for (let placed = full - 1; placed >= 0; placed--) {
		for (let index = 0; index < group.length; index++) {
			const own = 1 << index;
			if ((placed & own) !== 0 || (needs[index]! & placed) !== needs[index]) continue;
			const cost = stepCost(graph, group[index]!, other => (placed & (bit.get(other) ?? 0)) !== 0) + rest[placed | own]!;
			if (cost < rest[placed]!) {
				rest[placed] = cost;
				next[placed] = index;
			}
		}
	}
	const order: number[] = [];
	for (let placed = 0; placed !== full && next[placed]! >= 0; placed |= 1 << next[placed]!) order.push(group[next[placed]!]!);
	return order;
}

function groupCost(graph: Graph, order: readonly number[]): number {
	const placed = new Set<number>();
	let cost = 0;
	for (const branch of order) {
		cost += stepCost(graph, branch, other => placed.has(other));
		placed.add(branch);
	}
	return cost;
}

const keepsNeeds = (graph: Graph, order: readonly number[]): boolean => {
	const placed = new Set<number>();
	return order.every(branch => {
		const ready = graph.needs[branch]!.every(other => placed.has(other) || !order.includes(other));
		placed.add(branch);
		return ready;
	});
};

/** The cheapest branch to add next; of equals the one with the fewest conflicts still to come. */
function cheapestNext(graph: Graph, left: readonly number[], placed: ReadonlySet<number>): number {
	const ready = left.filter(branch => graph.needs[branch]!.every(other => !left.includes(other)));
	const score = (branch: number): [number, number] => [
		stepCost(graph, branch, other => placed.has(other)),
		[...graph.files[branch]!.keys()].filter(other => left.includes(other)).length,
	];
	return ready.reduce((best, branch) => {
		const [cost, degree] = score(branch);
		const [bestCost, bestDegree] = score(best);
		return cost < bestCost || (cost === bestCost && degree < bestDegree) ? branch : best;
	});
}

function greedyOrder(graph: Graph, group: readonly number[]): number[] {
	const order: number[] = [];
	const placed = new Set<number>();
	let left = [...group];
	while (left.length > 0) {
		const branch = cheapestNext(graph, left, placed);
		order.push(branch);
		placed.add(branch);
		left = left.filter(other => other !== branch);
	}
	return order;
}

/** Every order one move or one swap away. */
function* neighbours(order: readonly number[]): Generator<number[]> {
	for (let from = 0; from < order.length; from++) {
		for (let to = 0; to < order.length; to++) {
			if (from === to) continue;
			const moved = order.filter((_, index) => index !== from);
			moved.splice(to, 0, order[from]!);
			yield moved;
			const swapped = [...order];
			[swapped[from], swapped[to]] = [order[to]!, order[from]!];
			yield swapped;
		}
	}
}

/** A greedy order, improved by moves and swaps until none helps. */
function heuristicOrder(graph: Graph, group: readonly number[]): number[] {
	let order = greedyOrder(graph, group);
	let cost = groupCost(graph, order);
	for (let better = true; better;) {
		better = false;
		for (const candidate of neighbours(order)) {
			const found = groupCost(graph, candidate);
			if (found >= cost || !keepsNeeds(graph, candidate)) continue;
			order = candidate;
			cost = found;
			better = true;
			break;
		}
	}
	return order;
}

/** Groups do not touch each other's cost, so they are woven back by taking whichever head was chosen first. */
function weave(groups: number[][]): number[] {
	const order: number[] = [];
	let left = groups.filter(group => group.length > 0);
	while (left.length > 0) {
		const first = left.reduce((best, group) => (group[0]! < best[0]! ? group : best));
		order.push(first.shift()!);
		left = left.filter(group => group.length > 0);
	}
	return order;
}

/** The order to land in. `exactLimit` is for tests that compare the two ways. */
export function landingOrder(input: OrderInput, exactLimit = EXACT_LIMIT): string[] {
	const graph = graphOf(input);
	const orders = components(graph).map(group => (group.length <= exactLimit ? exactOrder(graph, group) : heuristicOrder(graph, group)));
	return weave(orders).map(index => input.branches[index]!);
}
