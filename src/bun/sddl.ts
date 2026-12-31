/**
 * Windows access lists as SDDL text, read and written without calling
 * Windows, so they can be tested anywhere (see ./windows-security.ts and
 * "Windows: the private connection" in docs/decision-kept-sessions.md).
 */

/** Who may hold an allow entry of a private file, folder, or pipe besides its user: the system, and Administrators, who can take any file anyway. */
const TRUSTED = new Set(["SY", "S-1-5-18", "BA", "S-1-5-32-544", "OW", "S-1-3-4", "CO", "S-1-3-0"]);

/**
 * The access list that leaves a file, folder, or pipe to the system and
 * `user` alone, with nothing inherited from above. A folder's entries pass to
 * what is made in it.
 */
export function privateAccessList(user: string, folder: boolean): string {
	const inherit = folder ? "OICI" : "";
	return `D:P(A;${inherit};FA;;;SY)(A;${inherit};FA;;;${user})`;
}

/**
 * The SDDL parts after `O:`, `G:`, `D:`, and `S:`. Outside parentheses such a
 * letter and colon only ever start a part: a SID has no colon, and neither do
 * the flags before a list's entries.
 */
function partsOf(sddl: string): Map<string, string> {
	const parts = new Map<string, string>();
	let depth = 0;
	let name: string | null = null;
	let start = 0;
	for (let at = 0; at < sddl.length; at += 1) {
		const char = sddl[at]!;
		if (char === "(") depth += 1;
		else if (char === ")") depth = Math.max(0, depth - 1);
		else if (depth === 0 && "OGDS".includes(char) && sddl[at + 1] === ":") {
			if (name !== null) parts.set(name, sddl.slice(start, at));
			name = char;
			start = at + 2;
			at += 1;
		}
	}
	if (name !== null) parts.set(name, sddl.slice(start));
	return parts;
}

/** The entries of an access list's text, each as its six fields. */
function entriesOf(list: string): string[][] {
	return [...list.matchAll(/\(([^()]*)\)/g)].map(entry => entry[1]!.split(";"));
}

/** Whether SDDL's text for a SID names `user`: Windows writes the built-in Administrator and Guest accounts by their aliases. */
function isUser(text: string | undefined, user: string): boolean {
	return text === user || (text === "LA" && user.endsWith("-500")) || (text === "LG" && user.endsWith("-501"));
}

/**
 * Whether only `user`, the system, and Administrators can open what this SDDL
 * describes: `user` owns it (or Administrators do, as for what an elevated
 * program of the person's made), it has an access list, and no allow entry is
 * for anyone else. Deny entries take nothing away from the person, so they pass.
 */
export function privateTo(sddl: string, user: string): boolean {
	const parts = partsOf(sddl.trim());
	const owner = parts.get("O");
	if (!isUser(owner, user) && owner !== "BA" && owner !== "S-1-5-32-544") return false;
	const list = parts.get("D");
	if (list === undefined || list.startsWith("NO_ACCESS_CONTROL")) return false;
	return entriesOf(list).every(([type, , , , , sid]) => type === "D" || type === "OD" || isUser(sid, user) || TRUSTED.has(sid ?? ""));
}
