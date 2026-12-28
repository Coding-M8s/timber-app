// Recorded by tests/record.test.ts: real Git, one function of src run and one only loaded, and a program started
// without the recording's preload, which reads its sources as whole files.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shellQuote } from "../../../src/shared/shell-quote";
import { worktreeLabel } from "../../../src/shared/worktree-label";

test("a repository is made", () => {
	const folder = mkdtempSync(join(tmpdir(), "record-git-"));
	expect(Bun.spawnSync(["git", "init", "--quiet", folder]).exitCode).toBe(0);
	expect(shellQuote("a b")).toBe("'a b'");
	expect(typeof worktreeLabel).toBe("function");
	const other = join(import.meta.dir, "../../../src/shared/worktree-origin.ts");
	const bare = Bun.spawnSync([process.execPath, "-e", `await import(${JSON.stringify(other)})`], { env: {} });
	expect(bare.exitCode).toBe(0);
	rmSync(folder, { recursive: true, force: true });
});
