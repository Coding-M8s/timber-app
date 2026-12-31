const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/** Two names as a person reads them: case and numbers as in a file manager, ties by code point. One language, so every device agrees. Pure. */
export function compareNames(one: string, other: string): number {
	return collator.compare(one, other) || (one < other ? -1 : one > other ? 1 : 0);
}
