/**
 * Runs `bun run build:web` and fails when it prints a warning, so that a
 * warning that matters is not lost among ones that are always there (issue
 * 1354). Vite and Rolldown write every warning to stderr, where a clean build
 * writes only Bun's echo of each command.
 */
import { resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";

/** The lines of a build's stderr that are not blank, color, or Bun's `$ command` echo. */
export function buildWarnings(stderr: string): string[] {
	return stripVTControlCharacters(stderr).split("\n").filter(line => line.trim() !== "" && !line.startsWith("$ "));
}

if (import.meta.main) {
	const build = Bun.spawn([process.execPath, "run", "build:web"], { cwd: resolve(import.meta.dir, ".."), stdout: "inherit", stderr: "pipe" });
	// Passed on as it comes, so a warning stands by the build it is about.
	const decoder = new TextDecoder();
	let stderr = "";
	for await (const chunk of build.stderr) {
		process.stderr.write(chunk);
		stderr += decoder.decode(chunk, { stream: true });
	}
	const code = await build.exited;
	const warnings = buildWarnings(stderr);
	if (code === 0 && warnings.length > 0) console.error(`\nbuild:web printed a warning (${warnings.length} lines above on stderr). Fix it rather than hide it.`);
	process.exit(code !== 0 ? code : warnings.length > 0 ? 1 : 0);
}
