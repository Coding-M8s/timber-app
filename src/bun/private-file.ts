import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Files beside the settings file that hold secrets (agent-keys.json,
 * slack-tokens.json, computers.json; see ./secret-store.ts for what moves to the system
 * keyring): made for this user only, and written to a temporary
 * file that is then renamed over the old one, so a crash leaves the old file
 * or the new one, never half of either. A temporary file left by a crash is
 * never read. It imports nothing of Electrobun.
 */

/** The file's text, made private first when others could read it, or null when there is none. Throws when it cannot be read. */
export function readPrivateFile(file: string): string | null {
	if (!existsSync(file)) return null;
	if (process.platform !== "win32" && (statSync(file).mode & 0o077) !== 0) chmodSync(file, 0o600);
	return readFileSync(file, "utf8");
}

/** Write the file for this user only, by temporary file and rename. False when it could not be written; the old file is then kept. */
export function writePrivateFile(file: string, text: string): boolean {
	const temporary = `${file}.${randomBytes(6).toString("hex")}.tmp`;
	try {
		// A secret may be saved before the settings file was ever written.
		mkdirSync(dirname(file), { recursive: true });
		const descriptor = openSync(temporary, "wx", 0o600);
		try {
			writeSync(descriptor, text);
			fsyncSync(descriptor);
		} finally {
			closeSync(descriptor);
		}
		renameSync(temporary, file);
		return true;
	} catch {
		rmSync(temporary, { force: true });
		return false;
	}
}
