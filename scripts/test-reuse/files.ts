// What a path holds, as part of a result's key: its bytes, never its text, so that two binary files differ.
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { join } from "node:path";

export const hashOf = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex");

/** A file's bytes and whether it can be run, a link's target and what is there, or that there is nothing or a folder. */
export function stateOf(path: string): string {
	try {
		const found = lstatSync(path);
		if (found.isSymbolicLink()) {
			const led = statSync(path, { throwIfNoEntry: false });
			return `link:${readlinkSync(path)}:${led?.isFile() ? hashOf(readFileSync(path)) : led ? "there" : "missing"}`;
		}
		if (found.isFile()) return `file:${found.mode & 0o111 ? "x" : "-"}:${hashOf(readFileSync(path))}`;
		return found.isDirectory() ? "folder" : "other";
	} catch {
		return "missing";
	}
}

/** Folders whose content says nothing of a test: Git's own, the packages, which are hashed apart, and caches. */
const UNLISTED = new Set([".git", "node_modules", ".fallow"]);

/** Every name under a folder, sorted, folders included; empty for one that is not there. */
export function namesUnder(folder: string): string[] {
	let entries;
	try {
		entries = readdirSync(folder, { withFileTypes: true });
	} catch {
		return [];
	}
	return entries.filter(entry => !UNLISTED.has(entry.name))
		.flatMap(entry => (entry.isDirectory() ? [`${entry.name}/`, ...namesUnder(join(folder, entry.name)).map(name => `${entry.name}/${name}`)] : [entry.name]))
		.sort();
}
