import type { DispatchParts } from "../shared/dispatch-runner";
import type { RunGit } from "./fetch-git";

/**
 * `gh-merge-base` of one branch (issue 1241), in the repository's own Git
 * config: the branch `gh pr create` opens its pull request into. Timber has
 * no command for it. Only the value the caller names is replaced.
 */
export function createMergeBaseWriter(runGit: RunGit): DispatchParts["setMergeBase"] {
	return async (repository, branch, next, onlyIf) => {
		const key = `branch.${branch}.gh-merge-base`;
		const run = async (args: readonly string[], fine: readonly number[] = [0]) => {
			const { exitCode, stdout, stderr } = await runGit(["config", ...args], { network: false, cwd: repository });
			if (exitCode === null || !fine.includes(exitCode)) throw new Error(stderr.trim() || "Git could not change its config.");
			return exitCode === 0 ? stdout.replace(/\n$/, "") : null;
		};
		// Exit 1 says that it is not set.
		const current = await run(["--get", key], [0, 1]);
		if (current === next) return true;
		if (current !== onlyIf) return false;
		await run(next === null ? ["--unset", key] : [key, next]);
		return true;
	};
}
