// Keeping people out of what the replay writes (issue 1537). Pure.

/** The project's own names, which a person may share with it. */
const PROJECT = new Set(["timber", "coding-m8s", "codingm8s", "timber-app"]);

const EMAIL = "(?<![\\p{L}\\p{N}._%+-])[\\p{L}\\p{N}._%+-]+@(?:[\\p{L}\\p{N}-]+\\.)+\\p{L}{2,}";

const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Replace every person and email address by "someone", in one pass. */
export function redactor(people: string[]): (text: string) => string {
	const names = [...new Set(people.map(name => name.trim()))]
		.filter(name => name.length > 1 && !PROJECT.has(name.toLowerCase()))
		// The longest first, so that a full name is taken whole.
		.sort((a, b) => b.length - a.length)
		.map(escaped);
	const words = names.length === 0 ? "" : `|(?<![\\p{L}\\p{N}_])(?:${names.join("|")})(?![\\p{L}\\p{N}_])`;
	const pattern = new RegExp(`${EMAIL}${words}`, "giu");
	return text => text.replace(pattern, "someone");
}

/** The same value with every string in it redacted. */
export function redactAll<T>(value: T, redact: (text: string) => string): T {
	if (typeof value === "string") return redact(value) as T;
	if (Array.isArray(value)) return value.map(each => redactAll(each, redact)) as T;
	if (value === null || typeof value !== "object") return value;
	return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, redactAll(each, redact)])) as T;
}
