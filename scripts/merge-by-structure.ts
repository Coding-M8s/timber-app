// Merges one file three ways by its structure, without Git:
//   bun scripts/merge-by-structure.ts base.ts ours.ts theirs.ts
//   bun scripts/merge-by-structure.ts /tmp/1 /tmp/2 /tmp/3 --path src/shared/engine.ts
// The kind of file comes from --path, else from the name of ours, theirs or
// base. /dev/null as a file means that side has no file. Merged: the text goes
// to stdout exactly as it is, the rules used to stderr, one a line, exit 0; a
// merged deletion prints nothing on stdout and says so on stderr. Refused: the
// reason on stderr, nothing on stdout, exit 1. Wrong usage, or a file that
// cannot be read as UTF-8 text: exit 2.
import { readFileSync } from "node:fs";
import { mergeFile } from "../src/shared/structural-merge.ts";

export interface Outcome {
	code: 0 | 1 | 2;
	stdout: string;
	stderr: string;
}

const USAGE = "Usage: bun scripts/merge-by-structure.ts <base> <ours> <theirs> [--path <name>]\n";
const NONE = "/dev/null";

/** The text of a file, its byte order mark kept; a file that is not UTF-8 is an error, so no byte is changed. */
export function readText(file: string): string {
	return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(file));
}

interface Arguments { files: [string, string, string]; path: string }

function argumentsOf(args: readonly string[]): Arguments | null {
	const files = [...args];
	const flag = files.indexOf("--path");
	const path = flag < 0 ? undefined : files.splice(flag, 2)[1];
	if (files.length !== 3 || (flag >= 0 && path === undefined) || files.some(file => file.startsWith("--"))) return null;
	const [base, ours, theirs] = files as [string, string, string];
	return { files: [base, ours, theirs], path: path ?? [ours, theirs, base].find(file => file !== NONE) ?? NONE };
}

export function main(args: readonly string[], read: (file: string) => string = readText): Outcome {
	const parsed = argumentsOf(args);
	if (!parsed) return { code: 2, stdout: "", stderr: USAGE };
	const texts: (string | null)[] = [];
	for (const file of parsed.files) {
		try {
			texts.push(file === NONE ? null : read(file));
		} catch (error) {
			return { code: 2, stdout: "", stderr: `Cannot read ${file}: ${error instanceof Error ? error.message : String(error)}\n` };
		}
	}
	const [base, ours, theirs] = texts as [string | null, string | null, string | null];
	const result = mergeFile({ path: parsed.path, base, ours, theirs });
	if (!result.ok) return { code: 1, stdout: "", stderr: `${result.reason}\n` };
	const rules = result.text === null ? [...result.rules, "The merge deletes the file."] : result.rules;
	return { code: 0, stdout: result.text ?? "", stderr: rules.map(rule => `${rule}\n`).join("") };
}

if (import.meta.main) {
	const outcome = main(process.argv.slice(2));
	process.stdout.write(outcome.stdout);
	process.stderr.write(outcome.stderr);
	process.exitCode = outcome.code;
}
