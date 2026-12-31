// The practice set (issue 1550): merge commits of another project's public history that had conflicts. The two
// parents and their one merge base are what a merge gets; the merge commit is the answer. Only Git objects are
// read. A merge in which a person wrote more than a way out of the conflicts is no case, by the pull set's rules,
// which look at the base, the sides and what landed alone.
import { git, inParallel, readObjects, tryGit } from "./git";
import { addCase, caseFiles, type Rebase } from "./pull-set";
import { mergeAll } from "./scratch";
import type { CaseWriter } from "./store";
import { count, leftOf, type Tally } from "./tally";
import type { Cases } from "./types";

/** Files a program writes: no person merges them by hand. */
const GENERATED = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|[^/]*\.snap|[^/]*\.min\.(js|css)|[^/]*\.map)$|(^|\/)(dist|build|__snapshots__)\//;
/** Past this many bytes a conflicted file is not hand-written code. */
const MOST_BYTES = 400_000;

export const isGenerated = (path: string): boolean => GENERATED.test(path);

/** Which practice cases are kept aside, to be looked at as a score only: a third, by the case's name alone. */
export function isAside(id: string): boolean {
	const hash = new Bun.CryptoHasher("sha256").update(`practice ${id}`).digest("hex");
	return BigInt(`0x${hash}`) % 3n === 0n;
}

/** The merge commits with two parents, newest first, as `[merge, first parent, second parent]`. */
export function parseMerges(log: string): [string, string, string][] {
	return log.split("\n").map(line => line.split(" ")).filter((names): names is [string, string, string] => names.length === 3);
}

async function sidesOf(clone: string, [merge, ours, theirs]: [string, string, string]): Promise<Rebase | string> {
	const bases = (await tryGit(clone, ["merge-base", "--all", ours, theirs])).stdout.toString().trim().split("\n").filter(Boolean);
	if (bases.length !== 1) return bases.length === 0 ? "no common history" : "more than one merge base";
	return { push: { pr: 0, before: theirs, after: merge }, base: bases[0]!, ours, theirs };
}

async function tooLarge(clone: string, rebase: Rebase, paths: string[]): Promise<boolean> {
	for (const path of paths) {
		const size = await tryGit(clone, ["cat-file", "-s", `${rebase.push.after}:${path}`]);
		if (size.code === 0 && Number(size.stdout.toString()) > MOST_BYTES) return true;
	}
	return false;
}

/** Writes up to `most` cases of the clone's merges, the newest first, to `cases`, and says what became none and why. */
export async function practiceSet(clone: string, head: string, most: number, cases: CaseWriter): Promise<Cases["left"]> {
	const left: Tally = new Map();
	const merges = parseMerges(await git(clone, ["rev-list", "--parents", "--min-parents=2", "--max-parents=2", head]));
	const found = await inParallel(merges, merge => sidesOf(clone, merge));
	const sides = found.flatMap(each => {
		if (typeof each !== "string") return [each];
		count(left, each);
		return [];
	});
	const merged = await mergeAll(clone, sides);
	const objects = readObjects(clone);
	const seen = new Set<string>();
	try {
		for (const [at, rebase] of sides.entries()) {
			if (cases.count("pull") >= most) break;
			const merge = merged[at]!;
			if (merge.clean) {
				count(left, "merges without a conflict");
				continue;
			}
			const paths = [...new Set(merge.stages.map(stage => stage.path))];
			if (paths.some(isGenerated)) count(left, "a generated file is in conflict");
			else if (await tooLarge(clone, rebase, paths)) count(left, "a file is too large");
			else {
				const files = await caseFiles(clone, objects, rebase, merge);
				if (typeof files === "string") count(left, files);
				else addCase(cases, seen, rebase, files, left);
			}
		}
	} finally {
		await objects.close();
	}
	return leftOf("pull", left);
}
