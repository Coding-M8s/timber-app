/**
 * Edits of files not saved yet (issue 823), kept on this phone so a reload or
 * a lost connection does not lose them: one for each file, under the file's
 * repository, worktree, and path. Nothing of them is sent anywhere until the
 * person saves. They go when the file is saved, when the person discards
 * them, when the desktop is forgotten, and after `DRAFT_KEEP_MS`.
 */
export interface FileDraft {
	/** The edited text, with plain new lines. */
	text: string;
	/** The digest of the text it started from (`EditBase.digest` in edit-session.ts). */
	base: string;
	crlf: boolean;
	/** When it was kept, in milliseconds since the epoch. */
	at: number;
}

/** How long an edit nobody came back to is kept. */
export const DRAFT_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** Where the phone keeps them, each a value under a name of its own. */
export interface DraftStorage {
	get(name: string): string | null;
	/** Answers false when the phone has no room, or keeps nothing for this page. */
	set(name: string, value: string): boolean;
	remove(name: string): void;
	names(): string[];
}

export interface FilePlace {
	repository: string;
	worktree: string;
	path: string;
}

export interface FileDrafts {
	read(place: FilePlace): FileDraft | null;
	/** Keeps the draft in place of the one before. False when it could not be kept. */
	keep(place: FilePlace, draft: FileDraft): boolean;
	remove(place: FilePlace): void;
	/** The folders of a repository's worktrees with a draft, as kept now. */
	worktreesIn(repository: string): string[];
	/** The paths of the files of one worktree with a draft, as kept now, in order (issue 458). */
	filesIn(place: Omit<FilePlace, "path">): string[];
	/** Every draft, as when the desktop is forgotten. */
	clear(): void;
}

const nameOf = ({ repository, worktree, path }: FilePlace): string => JSON.stringify([repository, worktree, path]);

/** The file a kept name is for, or null for a name that is none of these. */
function placeNamed(name: string): FilePlace | null {
	try {
		const parts = JSON.parse(name) as unknown;
		if (!Array.isArray(parts) || parts.length !== 3 || !parts.every(part => typeof part === "string")) return null;
		const [repository, worktree, path] = parts as [string, string, string];
		return { repository, worktree, path };
	} catch {
		return null;
	}
}

/** A kept value as a draft, or null for anything else. */
export function parseDraft(value: string | null): FileDraft | null {
	if (value === null) return null;
	try {
		const { text, base, crlf, at } = JSON.parse(value) as Partial<Record<keyof FileDraft, unknown>>;
		if (typeof text !== "string" || typeof base !== "string" || typeof crlf !== "boolean" || typeof at !== "number") return null;
		return { text, base, crlf, at };
	} catch {
		return null;
	}
}

export function createFileDrafts(storage: DraftStorage, now: () => number = Date.now): FileDrafts {
	// A worktree that is gone leaves its drafts behind: the old ones go when the page opens.
	for (const name of storage.names()) {
		const draft = parseDraft(storage.get(name));
		if (draft === null || now() - draft.at > DRAFT_KEEP_MS) storage.remove(name);
	}
	return {
		read: place => parseDraft(storage.get(nameOf(place))),
		keep: (place, draft) => storage.set(nameOf(place), JSON.stringify(draft)),
		remove: place => storage.remove(nameOf(place)),
		worktreesIn(repository) {
			const places = storage.names().flatMap(name => placeNamed(name) ?? []);
			return [...new Set(places.filter(place => place.repository === repository).map(place => place.worktree))];
		},
		filesIn({ repository, worktree }) {
			const places = storage.names().flatMap(name => placeNamed(name) ?? []);
			return places.filter(place => place.repository === repository && place.worktree === worktree).map(place => place.path).sort();
		},
		clear() {
			for (const name of storage.names()) storage.remove(name);
		},
	};
}

/** Drafts held in memory only, as in the demo. */
export function memoryDrafts(): DraftStorage {
	const held = new Map<string, string>();
	return {
		get: name => held.get(name) ?? null,
		set: (name, value) => {
			held.set(name, value);
			return true;
		},
		remove: name => void held.delete(name),
		names: () => [...held.keys()],
	};
}
