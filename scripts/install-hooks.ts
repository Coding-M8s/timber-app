/**
 * Turns on the repository's Git hooks in .githooks for this clone, and so for
 * every worktree of it. `bun install` runs this as the `prepare` script.
 *
 * It does nothing unless `cwd` is the top of a Git work tree, so a source
 * download, even one unpacked inside another repository, never changes a
 * repository's config, and installing never fails because of it. A clone that
 * already points core.hooksPath somewhere else keeps its setting.
 */

const HOOKS = ".githooks";

function git(args: readonly string[], cwd: string): { ok: boolean; out: string } {
	try {
		const result = Bun.spawnSync(["git", ...args], { cwd, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
		return { ok: result.exitCode === 0, out: result.stdout.toString().trim() };
	} catch {
		return { ok: false, out: "" };
	}
}

/** Set core.hooksPath to .githooks in the clone at `cwd`, and say what was done. */
export function installHooks(cwd: string): "set" | "already" | "kept" | "failed" | "not-a-repository" {
	const top = git(["rev-parse", "--is-inside-work-tree", "--show-prefix"], cwd);
	if (!top.ok || top.out !== "true") return "not-a-repository";
	const current = git(["config", "--local", "--get", "core.hooksPath"], cwd);
	if (current.ok && current.out === HOOKS) return "already";
	if (current.ok && current.out !== "") return "kept";
	return git(["config", "--local", "core.hooksPath", HOOKS], cwd).ok ? "set" : "failed";
}

if (import.meta.main) {
	const outcome = installHooks(process.cwd());
	if (outcome === "kept") console.warn(`core.hooksPath is set to something other than ${HOOKS}, so the repository's hooks are off. To turn them on: git config core.hooksPath ${HOOKS}`);
	if (outcome === "failed") console.warn(`Could not set core.hooksPath, so the repository's hooks are off. To turn them on: git config core.hooksPath ${HOOKS}`);
}
