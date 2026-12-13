import { type FetchResult, type RepositoryFetch, fetchEnded } from "../shared/git-fetch";
import type { Repository } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import type { PullRequestList } from "../shared/pull-requests";
import { type RepositoryGroups, emptyGroups } from "../shared/repository-groups";
import { applyOrder, sameOrder } from "../shared/repository-order";
import type { SidebarState } from "../shared/sidebar-state";
import type { TerminalChange, TerminalSession } from "../shared/terminal";
import { DEFAULT_TAGS, type SidebarTags, type Tag, emptySidebarTags } from "../shared/worktree-tags";
import { messageOf } from "../shared/error-message";

/**
 * How the phone page reads the workspace and keeps it live (issue 452): the
 * whole list, and one repository again after the desktop said it changed. A
 * change heard while the whole list is being read is read again once that
 * list has answered, so an older list never hides it, and only the newest
 * read of a repository counts. No React here, so it is tested on its own.
 *
 * The rows of the sidebar (issue 464) need three more: each repository's pull
 * requests, read after the list has answered and again after a fetch of it
 * ended, as the window's store does; its fetch status, which the desktop
 * passes on; and the groups. Pull requests are read one or two at a time and
 * never in one burst, since the bridge answers "busy" past 8 reads in flight,
 * and one repository's read that fails is that repository's problem text, not
 * the list's.
 *
 * What only the settings file holds (issue 867: the tags, the groups, the list
 * and its order, the order of each repository's worktrees) is told by the
 * desktop as `sidebarChanged`, and applied at once with no read. So a state
 * heard while a read was on its way is newer than that read's answer, and is
 * applied over it.
 */

export interface Workspace {
	repositories: Repository[] | null;
	sessions: TerminalSession[];
	/** The saved tags, with their names and colors. */
	tags: readonly Tag[];
	/** Which tag each worktree has. */
	sidebarTags: SidebarTags;
	/** Each repository's pull requests, or why they could not be read. A repository not read yet has none. */
	pullRequests: Record<string, PullRequestList>;
	/** Each repository's fetch status, as the desktop last said it. */
	fetches: Record<string, RepositoryFetch>;
	groups: RepositoryGroups;
	problem: string | null;
	refreshing: boolean;
}

export const EMPTY: Workspace = { repositories: null, sessions: [], tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), pullRequests: {}, fetches: {}, groups: emptyGroups(), problem: null, refreshing: false };

/** How many repositories' pull requests are read at once. */
export const PULL_READS_AT_ONCE = 2;

/** The sessions after one change: a session that is gone leaves, a new one joins at the end, and a changed one keeps its place. */
export function withTerminalChange(sessions: readonly TerminalSession[], change: TerminalChange): TerminalSession[] {
	if (change.session === null) return sessions.filter(session => session.id !== change.id);
	const at = sessions.findIndex(session => session.id === change.id);
	if (at === -1) return [...sessions, change.session];
	const next = [...sessions];
	next[at] = change.session;
	return next;
}

/**
 * How Fetch now ended: the desktop's answer, or `unheard` when the call threw (no answer in time, busy, not
 * connected). The fetch may still have run, so nothing is shown as failed: the status stays as it was known, and the
 * desktop's `fetchChanged` brings the truth.
 */
export type FetchAnswer = FetchResult | { outcome: "unheard"; message: string };

/** The reads the page asks of the desktop's Engine. */
export type ReadingEngine = Pick<PhoneEngine, "listRepositories" | "listTerminals" | "listSidebarTags" | "listTags" | "loadRepository" | "listRepositoryGroups" | "fetchStatuses" | "readPullRequests" | "fetchNow">;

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
	/** Read one repository again after `current` said it changed. The tags come with `sidebarChanged`. */
	reload: (current: E, path: string) => Promise<void>;
	/** Read one repository's pull requests again. Reads of one repository never overlap: one asked meanwhile runs after. */
	readPulls: (current: E, path: string) => Promise<void>;
	/** The desktop said what the sidebar draws from the settings file changed: applied at once, and a repository the page does not show reads the whole list. */
	sidebarChanged: (current: E, state: SidebarState) => void;
	/** The desktop said a pull request was created or a Push worked in a repository: its pull requests are read again. */
	pullRequestsChanged: (current: E, path: string) => void;
	/** The desktop said where a repository's fetch stands: kept, and when a fetch ended, its pull requests are read again. */
	fetchChanged: (current: E, status: RepositoryFetch) => void;
	/** Fetch now for a repository: the answer's status is shown as the desktop shows it. Null when the engine went meanwhile. */
	fetchNow: (current: E, path: string) => Promise<FetchAnswer | null>;
}

/** The workspace with what a `sidebarChanged` says: the tags and groups as they are, repositories no longer listed dropped, the rest in the new order, and each one's worktrees in their saved order. A repository the state has and the workspace has not is not made up here: the caller reads the list. */
export function withSidebarState(before: Workspace, state: SidebarState): Workspace {
	const byPath = new Map((before.repositories ?? []).map(each => [each.path, each]));
	const repositories = before.repositories === null ? null : state.repositories.flatMap(path => {
		const each = byPath.get(path);
		return each === undefined ? [] : [withWorktreeOrder(each, state.worktreeOrders[path])];
	});
	return { ...before, repositories, tags: state.tags, sidebarTags: state.sidebarTags, groups: state.groups };
}

/** The repository with its worktrees in the saved order, or as they are while it has none. */
function withWorktreeOrder(repository: Repository, order: readonly string[] | undefined): Repository {
	if (order === undefined) return repository;
	const worktrees = applyOrder(repository.worktrees, order);
	return sameOrder(worktrees, repository.worktrees) ? repository : { ...repository, worktrees };
}

/** Whether the state lists a repository that `shown` does not have. */
const lacks = (shown: readonly Repository[], state: SidebarState): boolean => state.repositories.some(path => !shown.some(each => each.path === path));

const stopRefreshing = (before: Workspace): Workspace => ({ ...before, refreshing: false });

/** What a whole read answered. The groups are null when they could not be read. */
type WholeAnswer = Pick<Workspace, "repositories" | "sidebarTags" | "tags"> & { groups: Workspace["groups"] | null };

/** The workspace with a whole read's answer. A state heard while it was read is newer than the answer: the answer's tags, groups, and order never hide it. */
function withAnswer(before: Workspace, answer: WholeAnswer, newer: SidebarState | null): Workspace {
	const answered = { ...before, ...answer, groups: answer.groups ?? before.groups, problem: null, refreshing: false };
	return newer === null ? answered : { ...withSidebarState(answered, newer), refreshing: false };
}

const withProblem = (message: string) => (before: Workspace): Workspace => ({ ...before, problem: message, refreshing: false });

export function createWorkspaceReads<E extends ReadingEngine>(options: WorkspaceReadsOptions<E>): WorkspaceReads<E> {
	const { engine, update, shown } = options;
	/** How many whole lists are being read, and the repositories that changed meanwhile, to read again after. */
	let loading = 0;
	const changed = new Set<string>();
	/** The last read of each repository asked for. */
	const reads = new Map<string, number>();
	/** How many states were heard, and the last one: a read begun before the last one answers older than it. */
	let heardStates = 0;
	let lastState: SidebarState | null = null;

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

	/** The fetch status of each repository last said, so a change can tell whether a fetch ended. */
	const lastFetches = new Map<string, RepositoryFetch>();
	/** The pull request list last kept for each repository, so a read that threw can leave it as it was. */
	const lists = new Map<string, PullRequestList>();
	/** The engine everything above was read from: another engine starts from nothing, and no read of the old one is waited for. */
	let known: E | null = null;
	const adopt = (current: E) => {
		if (known === current) return;
		known = current;
		lastFetches.clear();
		lists.clear();
		pullsRunning.clear();
		pullsAgain.clear();
		update(before => ({ ...before, pullRequests: {}, fetches: {} }));
	};
	/** The repositories whose fetch status was heard since the last whole list was asked for: it is newer than the list's answer. */
	let heardFetches = new Set<string>();

	/** Keep one repository's fetch status, as the desktop's store does: and when a fetch ended, read its pull requests again. */
	const showFetch = (current: E, status: RepositoryFetch) => {
		const ended = fetchEnded(lastFetches.get(status.repository), status);
		lastFetches.set(status.repository, status);
		update(before => ({ ...before, fetches: { ...before.fetches, [status.repository]: status } }));
		if (ended) void readPulls(current, status.repository);
	};

	const fetchChanged = (current: E, status: RepositoryFetch) => {
		if (engine() !== current) return;
		adopt(current);
		heardFetches.add(status.repository);
		showFetch(current, status);
	};

	/** The fetch status of every repository, except those heard of while the answer was on its way. Nothing is known until a fetch reports itself when this fails. */
	const readFetches = (current: E, heard: ReadonlySet<string>) => current.fetchStatuses().then(statuses => {
		if (engine() !== current) return;
		const fresh = statuses.filter(status => !heard.has(status.repository));
		for (const status of fresh) lastFetches.set(status.repository, status);
		update(before => ({ ...before, fetches: { ...before.fetches, ...Object.fromEntries(fresh.map(status => [status.repository, status])) } }));
	}, () => undefined);

	/** Everything but the sessions, which count as soon as they answer: a change heard after them arrives after them. */
	const readAll = (current: E, heard: ReadonlySet<string>) => {
		const sessions = current.listTerminals().then(listed => {
			if (engine() === current) update(before => ({ ...before, sessions: listed }));
		});
		const groups = current.listRepositoryGroups().catch(() => null);
		const fetches = readFetches(current, heard);
		return Promise.all([current.listRepositories(), current.listSidebarTags(), current.listTags(), groups, sessions, fetches]);
	};

	/** At most PULL_READS_AT_ONCE pull request reads run, and each repository has one at a time. */
	let pullReadsRunning = 0;
	const pullQueue: Array<() => void> = [];
	const pullsRunning = new Map<string, Promise<void>>();
	const pullsAgain = new Set<string>();

	const turn = async <T>(task: () => Promise<T>): Promise<T> => {
		if (pullReadsRunning >= PULL_READS_AT_ONCE) await new Promise<void>(go => pullQueue.push(go));
		pullReadsRunning += 1;
		try {
			return await task();
		} finally {
			pullReadsRunning -= 1;
			pullQueue.shift()?.();
		}
	};

	/**
	 * One read of a repository's pull requests: its answer, or why there is none, which is that repository's problem
	 * text. A read that threw (no answer in time, busy, not connected) leaves a list already kept as it was, since
	 * that says nothing about the pull requests; with none yet it is the problem.
	 */
	const readPullList = async (current: E, path: string) => {
		let list: PullRequestList;
		try {
			list = await current.readPullRequests(path);
		} catch (error) {
			if (lists.has(path)) return;
			list = { ok: false, message: messageOf(error) };
		}
		if (engine() !== current || known !== current) return;
		lists.set(path, list);
		update(before => ({ ...before, pullRequests: { ...before.pullRequests, [path]: list } }));
	};

	const readPulls = (current: E, path: string): Promise<void> => {
		if (engine() !== current) return Promise.resolve();
		adopt(current);
		const running = pullsRunning.get(path);
		if (running !== undefined) {
			pullsAgain.add(path);
			return running;
		}
		const done: Promise<void> = (async () => {
			do {
				pullsAgain.delete(path);
				await turn(() => readPullList(current, path));
			} while (pullsAgain.has(path) && engine() === current);
		})().finally(() => {
			if (pullsRunning.get(path) === done) pullsRunning.delete(path);
		});
		pullsRunning.set(path, done);
		return done;
	};

	/**
	 * The pull requests of the available repositories that have no list yet, or only one that could not be read, once
	 * the list has answered, and none kept of one no longer listed. A good list already kept is read again only when a fetch of its repository ends or
	 * after the phone's push, so refreshing the page costs no `timber __app-pr`. Started, never waited for.
	 */
	const readAllPulls = (current: E, repositories: readonly Repository[]) => {
		const listed = new Set(repositories.map(repository => repository.path));
		for (const path of [...lists.keys()]) if (!listed.has(path)) lists.delete(path);
		update(before => ({ ...before, pullRequests: Object.fromEntries(Object.entries(before.pullRequests).filter(([path]) => listed.has(path))) }));
		for (const repository of repositories) {
			if (repository.available && lists.get(repository.path)?.ok !== true) void readPulls(current, repository.path);
		}
	};

	const fetchNow = async (current: E, path: string): Promise<FetchAnswer | null> => {
		let answer: FetchAnswer;
		try {
			answer = await current.fetchNow(path);
		} catch (error) {
			answer = { outcome: "unheard", message: messageOf(error) };
		}
		if (engine() !== current) return null;
		if (answer.outcome === "unheard") return answer;
		adopt(current);
		if (answer.outcome !== "not-listed") showFetch(current, answer.fetch);
		else {
			// Nothing ran, or it stopped early: the marker on the repository says why, quietly, as for a failed fetch.
			const before = lastFetches.get(path) ?? { repository: path, fetching: false, lastFetched: null, failure: null };
			showFetch(current, { ...before, fetching: false, failure: { kind: "failed", message: answer.message, at: Date.now() } });
		}
		return answer;
	};

	/** One whole read, its answer or its problem put on screen. Answers the repositories read, and whether a state heard meanwhile has a repository this answer lacks: it was made after the read began. */
	const readWhole = async (current: E, heard: ReadonlySet<string>, heardBefore: number): Promise<{ listed: Repository[] | null; again: boolean }> => {
		try {
			const [repositories, sidebarTags, tags, groups] = await readAll(current, heard);
			const newer = heardStates !== heardBefore ? lastState : null;
			update(engine() === current ? before => withAnswer(before, { repositories, sidebarTags, tags, groups }, newer) : stopRefreshing);
			return { listed: repositories, again: engine() === current && newer !== null && lacks(repositories, newer) };
		} catch (error) {
			update(engine() === current ? withProblem(messageOf(error)) : stopRefreshing);
			return { listed: null, again: false };
		}
	};

	const load = async () => {
		const current = engine();
		if (current === null) return;
		adopt(current);
		loading += 1;
		const heard = new Set<string>();
		heardFetches = heard;
		const heardBefore = heardStates;
		update(before => ({ ...before, refreshing: before.repositories !== null }));
		let answer: Awaited<ReturnType<typeof readWhole>>;
		try {
			answer = await readWhole(current, heard, heardBefore);
		} finally {
			loading -= 1;
			readChanged(current);
		}
		const { listed, again } = answer;
		if (listed !== null && engine() === current) readAllPulls(current, listed);
		// The state heard meanwhile has a repository this answer lacks: it was made after the read began.
		if (again && engine() === current) void load();
	};

	/** A repository read again, put in place of the one on screen. One the list does not have, or no longer has, reads the whole list. */
	const apply = (path: string, repository: Repository | null, newer: SidebarState | null) => {
		const listed = shown()?.some(each => each.path === path) ?? false;
		if (repository === null || !listed) return void load();
		const placed = newer === null ? repository : withWorktreeOrder(repository, newer.worktreeOrders[path]);
		update(before => ({ ...before, repositories: before.repositories?.map(each => each.path === path ? placed : each) ?? null }));
	};

	/** Whether a read that answered no longer counts: its engine went, a newer read was asked, or a whole list is being read. */
	const outdated = (current: E, path: string, asked: number) => engine() !== current || reads.get(path) !== asked || deferred(path);

	const reload = async (current: E, path: string) => {
		if (deferred(path)) return;
		const asked = (reads.get(path) ?? 0) + 1;
		reads.set(path, asked);
		const heardBefore = heardStates;
		const read = await readRepository(current, path);
		// The order of its worktrees may have been told while it was read: the told one is newer.
		if (read !== null && !outdated(current, path, asked)) apply(path, read.repository, heardStates !== heardBefore ? lastState : null);
	};

	const sidebarChanged = (current: E, state: SidebarState) => {
		if (engine() !== current) return;
		adopt(current);
		heardStates += 1;
		lastState = state;
		update(before => withSidebarState(before, state));
		// A whole list being read applies the state over its answer, and reads again if it still lacks a repository.
		const on = shown();
		if (loading === 0 && on !== null && lacks(on, state)) void load();
	};

	const pullRequestsChanged = (current: E, path: string) => {
		if (engine() === current) void readPulls(current, path);
	};

	return { load, reload, readPulls, fetchChanged, fetchNow, sidebarChanged, pullRequestsChanged };
}

/** One repository, or null when the read failed: the next change or refresh reads it again. */
async function readRepository(current: ReadingEngine, path: string): Promise<{ repository: Repository | null } | null> {
	try {
		return { repository: await current.loadRepository(path) };
	} catch {
		return null;
	}
}
