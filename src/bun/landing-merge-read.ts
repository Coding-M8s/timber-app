// Both sides and the result of a file the merge decided (issue 1538), read from Git when Review asks: landings.json
// keeps the blobs' names and never their texts.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LandedBranch, Landing, LandingMergeAnswer, LandingMergeSide, MergedFile } from "../shared/landing";
import { landingMergeSide } from "../shared/landing-merge-side";
import type { Git } from "./landing-git";

const failed = (message: string): LandingMergeAnswer => ({ outcome: "failed", message });

/** As the app's other diffs: no colors, no program of the person's, and line ends as the blobs have them. */
const DIFF = ["-c", "core.autocrlf=false", "-c", "core.safecrlf=false", "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--no-index", "--"];

/** `git diff` between two texts, in files of their own: a side without a file is an empty one, and nothing is written to the repository. */
async function patch(git: Git, folder: string, base: Uint8Array, side: Uint8Array): Promise<string> {
	await Promise.all([writeFile(join(folder, "base"), base), writeFile(join(folder, "side"), side)]);
	const ran = await git.attempt(folder, [...DIFF, "base", "side"]);
	if (ran.code > 1) throw new Error(ran.stderr.trim());
	return ran.stdout;
}

/** The landed branches before this one that had changed the file, in landing order. */
async function changedBy(git: Git, landing: Landing, landed: LandedBranch, path: string): Promise<string[]> {
	const range = `${landing.main.commit}..${landed.commit}^`;
	const commits = new Set((await git.run(landing.repository, ["--literal-pathspecs", "log", "--format=%H", range, "--", path])).split("\n"));
	return landing.landed.filter(entry => commits.has(entry.commit)).map(entry => entry.branch);
}

export async function readLandingMergeSides(git: Git, landing: Landing, landed: LandedBranch, file: MergedFile): Promise<LandingMergeAnswer> {
	const { base, ours, theirs, result } = file.objects;
	const ids = [base, ours, theirs, result];
	if (ids.every(id => id === null)) return failed("This merge was made by an older version of the app, which did not keep its texts.");
	let folder: string | null = null;
	try {
		const blobs = await git.blobs(landing.repository, [...new Set(ids.filter(id => id !== null))]);
		const bytes = (id: string | null) => (id === null ? new Uint8Array() : blobs.get(id)!);
		folder = await mkdtemp(join(tmpdir(), "timber-landing-diff-"));
		const side = async (id: string | null): Promise<LandingMergeSide> =>
			landingMergeSide(await patch(git, folder!, bytes(base), bytes(id)), id === null ? null : new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes(id)));
		return {
			outcome: "read",
			oursFrom: await changedBy(git, landing, landed, file.path),
			// One at a time: they share the folder.
			ours: await side(ours),
			theirs: await side(theirs),
			result: await side(result),
		};
	} catch {
		return failed("Git no longer has the texts of this merge.");
	} finally {
		if (folder !== null) await rm(folder, { recursive: true, force: true });
	}
}
