// The real checkout the checks run in (issue 1537): a clone of the scratch clone, set up as CI sets one
// up, with tests chosen by this repository's test:change.
import { existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { keptMap, fetchMap } from "../test-change/map";
import { createCheckout, setUp, switchTo } from "../test-choice/checkout";
import { capture, runTestFile, TOOL_ROOT } from "../test-choice/run";
import type { Checker, Written } from "./check";

const LIMIT_MS = 10 * 60_000;

function write(dir: string, { path, text }: Written): void {
	const file = join(dir, path);
	if (text === null) return rmSync(file, { force: true });
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, text);
}

function typecheckCommand(dir: string): string[] {
	const pack = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { scripts?: Record<string, string> };
	return pack.scripts?.typecheck ? [process.execPath, "run", "typecheck"] : [process.execPath, "x", "--no-install", "tsc", "--noEmit"];
}

/** The map this repository keeps, downloaded when it has none. */
function mapArguments(): string[] {
	const map = keptMap(TOOL_ROOT);
	if (!existsSync(map)) fetchMap(TOOL_ROOT, map);
	return existsSync(map) ? ["--map", map] : [];
}

/** The last line a command said, which is where it says why it failed. */
export const lastLine = (said: string): string => said.trim().split("\n").at(-1)!.trim() || "it said nothing";

/** A checkout in `dir`, which is made anew, of the clone at `clone`. */
export function checkoutChecker(clone: string, dir: string): Checker {
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dirname(dir), { recursive: true });
	const checkout = createCheckout(clone, dir);
	const map = mapArguments();
	const inCheckout = (command: string[]) => capture(command, { cwd: dir, env: checkout.env, limitMs: LIMIT_MS });
	const chooser = async (commit: string, what: "--list" | "--paths") => {
		const ran = await inCheckout([process.execPath, join(TOOL_ROOT, "scripts/test-change.ts"), what, "--as-recorded", "--base", commit, ...map]);
		if (ran.code !== 0) throw new Error(`the choice of tests ${ran.timedOut ? "ran out of time" : `ended with ${ran.code}`}: ${lastLine(ran.stderr)}`);
		return ran.stdout;
	};
	return {
		load: async (commit, files) => {
			await switchTo(checkout, commit);
			await setUp(checkout);
			for (const file of files) write(dir, file);
		},
		typecheck: async () => (await inCheckout(typecheckCommand(dir))).code === 0,
		choose: async commit => {
			const why = /^Every test runs: (.*)\.$/m.exec(await chooser(commit, "--list"))?.[1];
			if (why !== undefined) return { why };
			return { files: (await chooser(commit, "--paths")).split("\n").filter(Boolean) };
		},
		run: file => runTestFile(dir, file, checkout.env, LIMIT_MS),
	};
}
