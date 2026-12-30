// Reads the files the check suggestion looks at (issue 1538), in the primary checkout. Nothing is run.
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { CHECK_FILES, type CheckFiles, suggestedCheck } from "../shared/landing-check-suggestion";

/** None of these is this large; a file that is, or that is not a regular file, counts as not there. */
const LARGEST_BYTES = 1024 * 1024;

async function textOf(path: string): Promise<string | null> {
	try {
		const found = await stat(path);
		return found.isFile() && found.size <= LARGEST_BYTES ? await readFile(path, "utf8") : null;
	} catch {
		return null;
	}
}

export async function suggestedCheckIn(folder: string): Promise<string | null> {
	const files: CheckFiles = {};
	for (const name of CHECK_FILES) {
		const text = await textOf(join(folder, name));
		if (text !== null) files[name] = text;
	}
	return suggestedCheck(files);
}
