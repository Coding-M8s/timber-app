// The names to keep out of everything the replay writes (issue 1537). Pure.
/** GitHub's own name on the commits its website makes, and no person. */
const NOT_PEOPLE = new Set(["github", "noreply@github.com"]);

/** A name or address, a GitHub login taken from a no-reply address, and the parts of a name. */
function formsOf(value: string): string[] {
	const login = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/.exec(value)?.[1];
	// Parts under three letters are words of the code as often as of a name.
	const parts = value.includes("@") ? [] : value.split(/\s+/).filter(part => part.length >= 3);
	return [value, ...(login ? [login] : []), ...parts];
}

/** Every form of the names and addresses, the longest first so that none is replaced in part. */
export function peopleOf(values: string[]): string[] {
	const forms = values.map(value => value.trim()).filter(value => value && !NOT_PEOPLE.has(value.toLowerCase())).flatMap(formsOf);
	return [...new Set(forms)].sort((a, b) => b.length - a.length || a.localeCompare(b));
}
