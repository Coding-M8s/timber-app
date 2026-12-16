// The message of a thrown value, for showing to the person or writing to a log.
export function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Words for a request the app did not hear back about: "The app did not hear <what>: <the error's message><then>". */
export function notHeard(what: string, message: string, then = ""): string {
	return `The app did not hear ${what}: ${message}${then}`;
}
