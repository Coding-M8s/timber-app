import { closeSync, existsSync, openSync, readSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import type { AgentWorktreeParents } from "../shared/agent-worktrees";
import type { Repository } from "../shared/model";

/**
 * Which worktree's session made an agent worktree, read from Claude Code's
 * own transcripts (issue 503). A subagent started with its own worktree
 * keeps its transcript under its parent session's folder:
 *
 *     <config>/projects/<folder>/<session>/subagents/agent-<id>.jsonl
 *     <config>/projects/<folder>/<session>.jsonl
 *
 * The subagent's first record with a `cwd` (marked `isSidechain`) names its
 * worktree; the parent session's first record with a `cwd` names the folder
 * the session ran in, which is the worktree that holds it. The folder name
 * is a lossy slug of the session's working folder, so it only chooses where
 * to look, never what the parent is.
 *
 * Read-only: nothing under the configuration folder is written. Only the
 * start of each file is read, and a file is read again only when its size or
 * modification time changed. A file that cannot be read, or holds no record
 * with a `cwd` in its start, names nothing. The format is Claude Code's own
 * and undocumented; when it changes, nothing is found and rows stay at the
 * top level of the sidebar.
 */

/** How much of a transcript's start is read, at most, for its first `cwd`. Claude Code writes it within the first few records. */
export const TRANSCRIPT_START_LIMIT = 256 * 1024;
const PIECE = 64 * 1024;

/**
 * Claude Code's name for a working folder's folder under `projects`: every
 * character but a letter or a digit becomes `-`. Used only to choose where
 * to look.
 */
export function projectFolderName(path: string): string {
	return path.replace(/[^A-Za-z0-9]/g, "-");
}

/**
 * Claude Code cuts a long name and adds a hash after it, and a session may
 * run in a folder inside a worktree, whose name is longer than the
 * worktree's: a folder whose name starts with a worktree's name, up to this
 * many characters, is looked in.
 */
const NAME_START = 200;

/** The first record with a `cwd` in a transcript's start: that folder, and whether the record says it is a subagent's. */
export interface FirstRecord {
	cwd: string;
	sidechain: boolean;
}

/** The names in a folder, or none when it cannot be read. */
function namesIn(folder: string): string[] {
	try {
		return readdirSync(folder);
	} catch {
		return [];
	}
}

/** A folder with every link followed, or itself when that cannot be read. */
function realFolder(folder: string): string {
	try {
		return realpathSync(folder);
	} catch {
		return folder;
	}
}

/** A transcript line's record, when it is one with a `cwd` that is text. */
function recordOfLine(line: string): FirstRecord | null {
	let record: unknown;
	try {
		record = JSON.parse(line);
	} catch {
		return null;
	}
	if (typeof record !== "object" || record === null || Array.isArray(record)) return null;
	const { cwd, isSidechain } = record as { cwd?: unknown; isSidechain?: unknown };
	return typeof cwd === "string" && cwd !== "" ? { cwd, sidechain: isSidechain === true } : null;
}

/** The first record with a `cwd` among these whole lines, or null. */
function firstAmong(lines: readonly string[]): FirstRecord | null {
	for (const line of lines) {
		if (line.trim() === "") continue;
		const record = recordOfLine(line);
		if (record !== null) return record;
	}
	return null;
}

/**
 * The first record with a `cwd` among the whole lines in the first `limit`
 * bytes of a transcript, read a piece at a time and no further than that
 * record. A line that is not JSON is passed over; a line cut off at the
 * limit is not read. Null when none is found or the file cannot be read.
 */
export function firstRecord(path: string, limit = TRANSCRIPT_START_LIMIT): FirstRecord | null {
	let descriptor: number;
	try {
		descriptor = openSync(path, "r");
	} catch {
		return null;
	}
	try {
		let pending = Buffer.alloc(0);
		let offset = 0;
		while (offset < limit) {
			const piece = Buffer.allocUnsafe(Math.min(PIECE, limit - offset));
			const read = readSync(descriptor, piece, 0, piece.length, offset);
			// The file ended: what is left is its last line, whole.
			if (read === 0) return firstAmong([pending.toString("utf8")]);
			offset += read;
			pending = Buffer.concat([pending, piece.subarray(0, read)]);
			const end = pending.lastIndexOf(10);
			if (end < 0) continue;
			const found = firstAmong(pending.subarray(0, end).toString("utf8").split("\n"));
			if (found !== null) return found;
			pending = pending.subarray(end + 1);
		}
		return null;
	} catch {
		return null;
	} finally {
		closeSync(descriptor);
	}
}

/** The `cwd` of a transcript's first record that has one, or null. */
export function firstCwd(path: string, limit = TRANSCRIPT_START_LIMIT): string | null {
	return firstRecord(path, limit)?.cwd ?? null;
}

interface Cached {
	size: number;
	modified: number;
	record: FirstRecord | null;
}

/** A listed worktree as the transcripts may name it: its path as given, and with links followed. */
interface Listed {
	path: string;
	forms: string[];
}

export interface AgentWorktreeReader {
	/**
	 * For each of these worktree paths a subagent transcript names as its
	 * folder, the worktree among them that holds the folder its parent
	 * session ran in.
	 */
	parents(worktrees: readonly string[]): AgentWorktreeParents;
}

export interface AgentWorktreeReaderOptions {
	/** Claude Code's configuration folder now: `CLAUDE_CONFIG_DIR` or `~/.claude` (see `claudeConfigFolder`). */
	configFolder: () => string;
	/** How a transcript's first record is read. Tests count the reads. */
	read?: (path: string) => FirstRecord | null;
}

/** The forms a folder is compared in: resolved, and with links followed. */
const formsOf = (path: string) => [...new Set([resolve(path), realFolder(resolve(path))])];

/** The listed worktree a folder is, by its forms, or null. */
function worktreeAt(forms: readonly string[], listed: readonly Listed[]): Listed | null {
	return listed.find(worktree => worktree.forms.some(form => forms.includes(form))) ?? null;
}

/** The listed worktree that holds a folder, by its forms, the deepest when one holds another, or null. */
function worktreeHolding(forms: readonly string[], listed: readonly Listed[]): Listed | null {
	let best: { worktree: Listed; length: number } | null = null;
	for (const worktree of listed) {
		for (const form of worktree.forms) {
			const holds = forms.some(candidate => candidate === form || candidate.startsWith(form.endsWith(sep) ? form : form + sep));
			if (holds && (best === null || form.length > best.length)) best = { worktree, length: form.length };
		}
	}
	return best?.worktree ?? null;
}

export function createAgentWorktreeReader(options: AgentWorktreeReaderOptions): AgentWorktreeReader {
	const read = options.read ?? (path => firstRecord(path));
	const cache = new Map<string, Cached>();

	/** A transcript's first record and modification time, read again only when its size or time changed. Null when it is gone. */
	function recordOf(path: string, seen: Set<string>): { record: FirstRecord | null; modified: number } | null {
		let size: number;
		let modified: number;
		try {
			const stats = statSync(path);
			if (!stats.isFile()) return null;
			size = stats.size;
			modified = stats.mtimeMs;
		} catch {
			cache.delete(path);
			return null;
		}
		seen.add(path);
		const cached = cache.get(path);
		if (cached && cached.size === size && cached.modified === modified) return { record: cached.record, modified };
		const record = read(path);
		cache.set(path, { size, modified, record });
		return { record, modified };
	}

	/** The folders under `projects` a session that ran in one of these worktrees, or a folder inside one, could have written to. */
	function sessionFolders(projects: string, listed: readonly Listed[]): string[] {
		const starts = [...new Set(listed.flatMap(worktree => worktree.forms).map(form => projectFolderName(form).slice(0, NAME_START)))];
		return namesIn(projects).filter(name => starts.some(start => name.startsWith(start))).map(name => join(projects, name));
	}

	/** One look through the transcripts for these worktrees: what it found, and which transcripts it saw. */
	function scan(listed: readonly Listed[]) {
		const seen = new Set<string>();
		const parents: Record<string, string> = {};
		// The newest subagent transcript wins when two name the same worktree.
		const newest = new Map<string, number>();
		// Many transcripts name the same folder: its links are followed once per scan.
		const forms = new Map<string, string[]>();
		const formsOfCwd = (cwd: string): string[] => {
			let known = forms.get(cwd);
			if (known === undefined) forms.set(cwd, (known = formsOf(cwd)));
			return known;
		};

		/** The listed worktree a subagent transcript names as its own, with the transcript's time, or null. */
		const childOf = (file: string): { child: Listed; modified: number } | null => {
			const found = recordOf(file, seen);
			if (found === null || found.record === null || !found.record.sidechain) return null;
			const child = worktreeAt(formsOfCwd(found.record.cwd), listed);
			return child === null ? null : { child, modified: found.modified };
		};

		/** The listed worktree that holds the folder a session ran in, as its own transcript says, or null. */
		const parentOf = (folder: string, session: string): Listed | null => {
			const cwd = recordOf(join(folder, `${session}.jsonl`), seen)?.record?.cwd;
			return cwd === undefined ? null : worktreeHolding(formsOfCwd(cwd), listed);
		};

		/** Whether a subagent transcript of this time is the newest seen yet for its worktree. */
		const isNewest = ({ child, modified }: { child: Listed; modified: number }) => (newest.get(child.path) ?? -Infinity) <= modified;

		/** Note a worktree's parent, from the transcript of this time, unless the parent is the worktree itself. */
		const note = ({ child, modified }: { child: Listed; modified: number }, parent: Listed | null): void => {
			if (parent === null || parent.path === child.path) return;
			parents[child.path] = parent.path;
			newest.set(child.path, modified);
		};

		/** Note the parent of each listed worktree one session's subagents name. The parent transcript is read only when one does. */
		const readSession = (folder: string, session: string): void => {
			const subagents = join(folder, session, "subagents");
			let parent: Listed | null | undefined;
			for (const name of namesIn(subagents).filter(name => name.startsWith("agent-") && name.endsWith(".jsonl"))) {
				const found = childOf(join(subagents, name));
				if (found === null || !isNewest(found)) continue;
				if (parent === undefined) parent = parentOf(folder, session);
				note(found, parent);
			}
		};

		return { seen, parents, readSession };
	}

	/**
	 * Forget the transcripts under these folders that a scan did not see and
	 * that are gone. One it only did not need, such as a parent transcript
	 * read for another repository whose folder name starts the same, stays.
	 */
	function forgetGone(folders: readonly string[], seen: ReadonlySet<string>): void {
		for (const path of cache.keys()) {
			if (!seen.has(path) && folders.some(folder => path.startsWith(folder + sep)) && !existsSync(path)) cache.delete(path);
		}
	}

	return {
		parents(worktrees) {
			if (worktrees.length === 0) return {};
			const listed: Listed[] = worktrees.map(path => ({ path, forms: formsOf(path) }));
			const folders = sessionFolders(join(options.configFolder(), "projects"), listed);
			const looking = scan(listed);
			for (const folder of folders) for (const session of namesIn(folder)) looking.readSession(folder, session);
			forgetGone(folders, looking.seen);
			return looking.parents;
		},
	};
}

export interface AgentWorktreeParentsOptions {
	/** Whether a repository, by the path of its primary checkout, is in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	/** The repository's latest listing, as the read-only views use it (see ./recent-listings.ts), or null. */
	recent: (repository: string) => Promise<Repository | null>;
	reader: AgentWorktreeReader;
}

/**
 * The engine's `agentWorktreeParents`: for a repository in the list, the
 * parents the transcripts name among the worktrees of its latest listing.
 * Nothing for a repository that is not listed, or whose listing failed.
 * Never fails: a read that goes wrong names no parent.
 */
export function createAgentWorktreeParents(options: AgentWorktreeParentsOptions): (repository: string) => Promise<AgentWorktreeParents> {
	return async repository => {
		try {
			if (!(await options.isListed(repository))) return {};
			const listing = await options.recent(repository);
			if (listing === null || !listing.available || listing.failure !== null) return {};
			return options.reader.parents(listing.worktrees.map(worktree => worktree.path));
		} catch {
			return {};
		}
	};
}
