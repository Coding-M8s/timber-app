// "B without A" (issue 1537): B's file with exactly the lines A added removed and those A removed put back.
// Where that has more than one reading, it says why and makes no file. Pure.

/** Lines `a` to `b` of the old file became lines `c` to `d` of the new one, counted from 0, ends left out. */
export interface Hunk {
	a: number;
	b: number;
	c: number;
	d: number;
}

/** The hunks of a `git diff -U0`. */
export function parseHunks(diff: string): Hunk[] {
	return [...diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map(match => {
		const [before, removed, after, added] = [1, 2, 3, 4].map(at => Number(match[at] ?? 1)) as [number, number, number, number];
		// With no lines, Git names the line the hunk comes after.
		const a = removed ? before - 1 : before;
		const c = added ? after - 1 : after;
		return { a, b: a + removed, c, d: c + added };
	});
}

/** Where each line of Y that B kept is in Z. */
function keptLines(y: number, z: number, hunks: Hunk[]): Map<number, number> {
	const kept = new Map<number, number>();
	let [fromY, fromZ] = [0, 0];
	for (const hunk of [...hunks, { a: y, b: y, c: z, d: z }]) {
		for (let at = 0; at < hunk.a - fromY; at++) kept.set(fromY + at, fromZ + at);
		[fromY, fromZ] = [hunk.b, hunk.d];
	}
	return kept;
}

/** Where in Z the lines go that A removed at `gap` of Y, adding none: null when B wrote there. */
function gapIn(kept: Map<number, number>, gap: number, y: number, z: number): number | null {
	let low = gap - 1;
	while (low >= 0 && !kept.has(low)) low--;
	let high = gap;
	while (high < y && !kept.has(high)) high++;
	const before = low >= 0 ? kept.get(low)! : -1;
	const after = high < y ? kept.get(high)! : z;
	return after - before === 1 ? after : null;
}

export type Without = { ok: true; text: string } | { ok: false; reason: string };

interface Undo {
	drop: number[];
	/** The line of Z before which X's lines go back. */
	at: number;
}

/** What undoing one of A's hunks does to Z, or why it cannot be done. */
function undoOf(hunk: Hunk, kept: Map<number, number>, y: number, z: number): Undo | string {
	const added = Array.from({ length: hunk.d - hunk.c }, (_, at) => hunk.c + at);
	if (added.some(line => !kept.has(line))) return "B changed a line A added";
	const drop = added.map(line => kept.get(line)!);
	// Lines B wrote among them would stay behind on their own. Right above or below them is a place X has too.
	if (drop.some((line, at) => line !== drop[0]! + at)) return hunk.b === hunk.a ? "B wrote inside A's addition" : "B wrote inside A's replacement";
	if (hunk.b === hunk.a) return { drop, at: 0 };
	if (drop.length === 0) {
		const at = gapIn(kept, hunk.c, y, z);
		return at === null ? "B wrote where A only removed" : { drop, at };
	}
	return { drop, at: drop[0]! };
}

/** Only the last line may lack its end: any other would run into the next one. */
const joined = (lines: string[]): string => lines.map((line, at) => (at < lines.length - 1 && !line.endsWith("\n") ? `${line}\n` : line)).join("");

/** X, Y and Z as lines with their ends; `a` is the diff of X and Y, `b` of Y and Z. */
export function withoutA(x: string[], y: string[], z: string[], a: Hunk[], b: Hunk[]): Without {
	const kept = keptLines(y.length, z.length, b);
	const drop = new Set<number>();
	const back = new Map<number, string[]>();
	for (const hunk of a) {
		const undo = undoOf(hunk, kept, y.length, z.length);
		if (typeof undo === "string") return { ok: false, reason: undo };
		for (const line of undo.drop) drop.add(line);
		if (hunk.b > hunk.a) back.set(undo.at, [...(back.get(undo.at) ?? []), ...x.slice(hunk.a, hunk.b)]);
	}
	const out: string[] = [];
	for (let at = 0; at <= z.length; at++) {
		out.push(...(back.get(at) ?? []));
		if (at < z.length && !drop.has(at)) out.push(z[at]!);
	}
	return { ok: true, text: joined(out) };
}
