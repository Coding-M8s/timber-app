// Plain `git merge` as a merge under test (issue 1537), the baseline: each file the way git's own
// strategy merges it.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MergeAnswer, MergeInput } from "../../src/shared/landing";

/** git removed a file on one side and left it alone on the other. */
function oneSided({ base, ours, theirs }: MergeInput): MergeAnswer {
	if (ours === base) return { ok: true, text: theirs, rules: ["git"] };
	if (theirs === base) return { ok: true, text: ours, rules: ["git"] };
	return { ok: false, reason: "git merge leaves a conflict: one side has no file" };
}

export function mergeFile(input: MergeInput): MergeAnswer {
	const { base, ours, theirs } = input;
	if (ours === null || theirs === null) return oneSided(input);
	const folder = mkdtempSync(join(tmpdir(), "replay-git-"));
	try {
		const paths = [ours, base ?? "", theirs].map((text, index) => {
			const path = join(folder, String(index));
			writeFileSync(path, text);
			return path;
		});
		const ran = Bun.spawnSync(["git", "merge-file", "-p", "--diff-algorithm=histogram", ...paths], { cwd: folder, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
		if (ran.exitCode === 0) return { ok: true, text: ran.stdout.toString(), rules: ["git"] };
		// merge-file answers with the number of conflicts, and 255 when it cannot merge at all.
		return { ok: false, reason: ran.exitCode > 0 && ran.exitCode < 128 ? `git merge leaves ${ran.exitCode} conflict${ran.exitCode === 1 ? "" : "s"}` : "git merge cannot merge this file" };
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}
