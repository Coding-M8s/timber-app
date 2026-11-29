import type { Repository } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import type { TerminalChange, TerminalSession } from "../shared/terminal";
import { DEFAULT_TAGS, type SidebarTags, type Tag, emptySidebarTags } from "../shared/worktree-tags";
import { messageOf } from "../shared/error-message";

/**
 * How the phone page reads the workspace and keeps it live (issue 452): the
 * whole list, and one repository again after the desktop said it changed. A
 * change heard while the whole list is being read is read again once that
 * list has answered, so an older list never hides it, and only the newest
 * read of a repository counts. No React here, so it is tested on its own.
 */

export interface Workspace {
	repositories: Repository[] | null;
	sessions: TerminalSession[];
	/** The saved tags, with their names and colors. */
	tags: readonly Tag[];
	/** Which tag each worktree has. */
	sidebarTags: SidebarTags;
	problem: string | null;
	refreshing: boolean;
}

export const EMPTY: Workspace = { repositories: null, sessions: [], tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), problem: null, refreshing: false };

/** The sessions after one change: a session that is gone leaves, a new one joins at the end, and a changed one keeps its place. */
export function withTerminalChange(sessions: readonly TerminalSession[], change: TerminalChange): TerminalSession[] {
	if (change.session === null) return sessions.filter(session => session.id !== change.id);
	const at = sessions.findIndex(session => session.id === change.id);
	if (at === -1) return [...sessions, change.session];
	const next = [...sessions];
	next[at] = change.session;
	return next;
}

/** The reads the page asks of the desktop's Engine. */
export type ReadingEngine = Pick<PhoneEngine, "listRepositories" | "listTerminals" | "listSidebarTags" | "listTags" | "loadRepository">;

export interface WorkspaceReadsOptions<E extends ReadingEngine> {
	/** The engine connected now, or null. A read of an engine since replaced changes nothing but that it refreshes. */
	engine: () => E | null;
	/** Change the workspace, as React's state setter does. */
	update: (change: (before: Workspace) => Workspace) => void;
	/** The repositories on screen now. */
	shown: () => readonly Repository[] | null;
}

export interface WorkspaceReads<E extends ReadingEngine> {
	/** Read everything again: the repositories, the sessions, and the tags. */
	load: () => Promise<void>;
	/** Read one repository again, with the tags, after `current` said it changed. */
	reload: (current: E, path: string) => Promise<void>;
}

type RepositoryRead = [Repository | null, SidebarTags, Tag[]];

const stopRefreshing = (before: Workspace): Workspace => ({ ...before, refreshing: false });

export function createWorkspaceReads<E extends ReadingEngine>(options: WorkspaceReadsOptions<E>): WorkspaceReads<E> {
	const { engine, update, shown } = options;
	/** How many whole lists are being read, and the repositories that changed meanwhile, to read again after. */
	let loading = 0;
	const changed = new Set<string>();
	/** The last read of each repository asked for. */
	const reads = new Map<string, number>();

	/** While a whole list is read, a change waits for it to answer. Answers whether it waits. */
	const deferred = (path: string): boolean => {
		if (loading === 0) return false;
		changed.add(path);
		return true;
	};

	/** The changes heard while the last whole list was read, read again now that it has answered. */
	const readChanged = (current: E) => {
		if (loading !== 0 || engine() !== current) return;
		const paths = [...changed];
		changed.clear();
		for (const path of paths) void reload(current, path);
	};

	/** Everything but the sessions, which count as soon as they answer: a change heard after them arrives after them. */
	const readAll = (current: E) => {
		const sessions = current.listTerminals().then(listed => {
			if (engine() === current) update(before => ({ ...before, sessions: listed }));
		});
		return Promise.all([current.listRepositories(), current.listSidebarTags(), current.listTags(), sessions]);
	};

	const load = async () => {
		const current = engine();
		if (current === null) return;
		loading += 1;
		update(before => ({ ...before, refreshing: before.repositories !== null }));
		try {
			const [repositories, sidebarTags, tags] = await readAll(current);
			update(engine() === current ? before => ({ ...before, repositories, sidebarTags, tags, problem: null, refreshing: false }) : stopRefreshing);
		} catch (error) {
			update(engine() === current ? before => ({ ...before, problem: messageOf(error), refreshing: false }) : stopRefreshing);
		} finally {
			loading -= 1;
			readChanged(current);
		}
	};

	/** A repository read again, put in place of the one on screen. One the list does not have, or no longer has, reads the whole list. */
	const apply = (path: string, [repository, sidebarTags, tags]: RepositoryRead) => {
		const listed = shown()?.some(each => each.path === path) ?? false;
		if (repository === null || !listed) return void load();
		update(before => ({
			...before, sidebarTags, tags,
			repositories: before.repositories?.map(each => each.path === path ? repository : each) ?? null,
		}));
	};

	/** Whether a read that answered no longer counts: its engine went, a newer read was asked, or a whole list is being read. */
	const outdated = (current: E, path: string, asked: number) => engine() !== current || reads.get(path) !== asked || deferred(path);

	const reload = async (current: E, path: string) => {
		if (deferred(path)) return;
		const asked = (reads.get(path) ?? 0) + 1;
		reads.set(path, asked);
		const read = await readRepository(current, path);
		if (read !== null && !outdated(current, path, asked)) apply(path, read);
	};

	return { load, reload };
}

/** One repository and the tags, or null when the read failed: the next change or refresh reads it again. */
async function readRepository(current: ReadingEngine, path: string): Promise<RepositoryRead | null> {
	try {
		return await Promise.all([current.loadRepository(path), current.listSidebarTags(), current.listTags()]);
	} catch {
		return null;
	}
}
