import { type ArenaList, type NewArenaRequest, type NewArenaResult, arenaSight, isArenaName } from "../shared/arenas";
import { messageOf } from "../shared/error-message";
import type { Repository } from "../shared/model";
import { defaultPreferences } from "../shared/preferences";
import { sidebarTagsOf } from "../shared/sidebar-state";
import type { SavedRepository, Settings } from "../shared/settings";
import {
	type HeaderTarget,
	type SetWorktreeTagRequest,
	type SidebarTags,
	type SidebarTagsResult,
	type TagColor,
	WORK_TAG_ID,
	emptySidebarTags,
	isTagColor,
	isTaggablePath,
	withWorktreeTag,
} from "../shared/worktree-tags";
import { overrideRepositoryPaths } from "./git-engine";
import type { SettingsHolder } from "./settings";

/** The worktree tags and header colors, kept in the settings file. See `Engine.listSidebarTags`. */
export interface SidebarTagStore {
	list(): Promise<SidebarTags>;
	/** See `Engine.setWorktreeTag`. */
	setWorktreeTag(request: SetWorktreeTagRequest): Promise<SidebarTagsResult>;
	/** See `Engine.setHeaderColor`. */
	setHeaderColor(target: HeaderTarget, color: TagColor | null): Promise<SidebarTagsResult>;
	/**
	 * A mark to take before a listing starts. A tag set after it is newer than
	 * what the listing saw, so `forgetRemoved` keeps it.
	 */
	mark(): number;
	/**
	 * Drop the tags of worktrees that listings no longer name, so a worktree
	 * made later at the same path is Work. Only a listing that worked counts:
	 * a repository that is missing or that Timber could not list keeps its
	 * tags. A tag set since `mark` is kept, as its worktree may be newer than
	 * the listing.
	 */
	forgetRemoved(repositories: readonly Repository[], mark: number): Promise<void>;
	/** A mark to take before a listing of a repository's arenas starts, for `seeArenas`. */
	startArenaListing(): ArenaListingMark;
	/**
	 * What a listing of a repository's arenas found (`arenaSight` in
	 * src/shared/arenas.ts), or null when there was no list (issue 891). The
	 * arenas shown are the ones whose header can take a color, until a newer
	 * listing says otherwise; an older listing that answers late changes
	 * nothing. The colors of arenas it does not keep go, unless set since
	 * the listing started.
	 */
	seeArenas(repository: string, sight: ArenaSight | null, started: ArenaListingMark): Promise<void>;
	/** An arena was created, or reserved, with this name: a color left from an earlier arena of the same name goes. */
	forgetArena(repository: string, name: string): Promise<void>;
}

/** When a listing of arenas started: the count of changes, and the count of listings. */
export interface ArenaListingMark {
	changes: number;
	listing: number;
}

export interface ArenaSight {
	shown: ReadonlySet<string>;
	kept: ReadonlySet<string>;
}

/** The listings that worked: one that is missing or that Timber could not list says nothing of which worktrees are gone. */
export const goodListings = (repositories: readonly Repository[]) => repositories.filter(repository => repository.available && repository.failure === null);

/** The request as the bridge sent it, checked: its shape is never assumed. */
function readTagRequest(value: unknown): SetWorktreeTagRequest | null {
	if (typeof value !== "object" || value === null) return null;
	const { repository, worktree, tag } = value as Record<string, unknown>;
	if (typeof repository !== "string" || repository === "" || !isTaggablePath(worktree) || typeof tag !== "string" || tag === "") return null;
	return { repository, worktree, tag };
}

/** How each kind of header a request may name is read from it. */
const HEADER_TARGET_READERS: Record<HeaderTarget["kind"], (fields: Record<string, unknown>) => HeaderTarget | null> = {
	repository: ({ path }) => (typeof path === "string" && path !== "" ? { kind: "repository", path } : null),
	group: ({ id }) => (typeof id === "string" && id !== "" ? { kind: "group", id } : null),
	// An arena by its repository's primary checkout and a name in Timber's form.
	arena: ({ repository, name }) => (typeof repository === "string" && repository !== "" && isArenaName(name) ? { kind: "arena", repository, name } : null),
};

function readHeaderTarget(value: unknown): HeaderTarget | null {
	if (typeof value !== "object" || value === null) return null;
	const fields = value as Record<string, unknown>;
	const { kind } = fields;
	return typeof kind === "string" && Object.hasOwn(HEADER_TARGET_READERS, kind) ? HEADER_TARGET_READERS[kind as HeaderTarget["kind"]](fields) : null;
}

/** A saved repository with one arena's color set, or taken away when null. The field goes once no arena has a color. */
function withArenaColor(entry: SavedRepository, name: string, color: TagColor | null): SavedRepository {
	const { arenaColors: _, ...rest } = entry;
	const next = { ...entry.arenaColors };
	if (color === null) delete next[name];
	else next[name] = color;
	return Object.keys(next).length > 0 ? { ...rest, arenaColors: next } : rest;
}

/**
 * Worktree tags and header colors, kept in the settings file beside each
 * saved repository and group. Every change takes its turn with the other
 * changes to the file. Nothing in a repository, its folder, or Timber's
 * metadata is touched.
 */
export function createSidebarTags(holder: SettingsHolder, environment: Record<string, string | undefined> = process.env): SidebarTagStore {
	const overridden = () => overrideRepositoryPaths(environment) !== null;
	// A count of changes, and the count each worktree's tag was last set at in this run. A tag read from the file was set before any listing.
	let changes = 0;
	const setAt = new Map<string, number>();
	const key = (repository: string, worktree: string) => `${repository}\u0000${worktree}`;
	const arenaKey = (repository: string, name: string) => `${repository}\u0000arena\u0000${name}`;
	// The arenas each repository's latest listing showed, and which listing that was, so an older one answering late changes nothing.
	let listings = 0;
	const seen = new Map<string, { listing: number; shown: ReadonlySet<string> }>();

	/** Change the file in its turn when `change` gives new settings; most calls change nothing and never wait for the turn. */
	async function tidy(change: (current: Settings) => Settings | null): Promise<void> {
		if (change(await holder.current()) === null) return;
		await holder.inTurn(async () => {
			const current = await holder.current();
			const next = change(current);
			if (next === null) return;
			try {
				await holder.save(next);
			} catch {
				// Only tidying: the next listing tries again.
			}
		});
	}

	async function save(next: Settings): Promise<SidebarTagsResult> {
		try {
			await holder.save(next);
		} catch (error) {
			return { outcome: "failed", message: `Could not save settings to ${holder.file}: ${messageOf(error)}` };
		}
		return { outcome: "saved", tags: sidebarTagsOf(next) };
	}

	return {
		async list() {
			if (overridden()) return emptySidebarTags();
			return sidebarTagsOf(await holder.current());
		},

		async setWorktreeTag(requested) {
			if (overridden()) return { outcome: "overridden" };
			const request = readTagRequest(requested);
			if (!request) return { outcome: "failed", message: "The request for a tag is not complete." };
			return holder.inTurn(async () => {
				const current = await holder.current();
				const tags = (current.preferences ?? defaultPreferences()).tags;
				const index = current.repositories.findIndex(entry => entry.path === request.repository);
				if (index === -1 || (request.tag !== WORK_TAG_ID && !tags.some(tag => tag.id === request.tag))) return { outcome: "unknown" };
				const entry = current.repositories[index]!;
				const { worktreeTags: _, ...rest } = entry;
				const worktreeTags = withWorktreeTag(entry.worktreeTags, request.worktree, request.tag);
				const repositories = current.repositories.map((known, at) => (at === index ? (Object.keys(worktreeTags).length > 0 ? { ...rest, worktreeTags } : rest) : known));
				setAt.set(key(request.repository, request.worktree), ++changes);
				return save({ ...current, repositories });
			});
		},

		async setHeaderColor(requestedTarget, requestedColor) {
			if (overridden()) return { outcome: "overridden" };
			const target = readHeaderTarget(requestedTarget);
			if (!target || (requestedColor !== null && !isTagColor(requestedColor))) return { outcome: "failed", message: "The request for a color is not complete." };
			const color = requestedColor;
			return holder.inTurn(async () => {
				const current = await holder.current();
				const paint = <Entry extends { color?: TagColor }>(entry: Entry): Entry => {
					const { color: _, ...rest } = entry;
					return (color === null ? rest : { ...rest, color }) as Entry;
				};
				if (target.kind === "arena") {
					const index = current.repositories.findIndex(entry => entry.path === target.repository);
					// Only an arena the latest listing showed: one that is gone, or never was, has no header to color.
					if (index === -1 || seen.get(target.repository)?.shown.has(target.name) !== true) return { outcome: "unknown" };
					setAt.set(arenaKey(target.repository, target.name), ++changes);
					return save({ ...current, repositories: current.repositories.map((entry, at) => (at === index ? withArenaColor(entry, target.name, color) : entry)) });
				}
				if (target.kind === "repository") {
					if (!current.repositories.some(entry => entry.path === target.path)) return { outcome: "unknown" };
					return save({ ...current, repositories: current.repositories.map(entry => (entry.path === target.path ? paint(entry) : entry)) });
				}
				if (!(current.groups ?? []).some(group => group.id === target.id)) return { outcome: "unknown" };
				return save({ ...current, groups: current.groups!.map(group => (group.id === target.id ? paint(group) : group)) });
			});
		},

		mark: () => changes,

		async forgetRemoved(repositories, mark) {
			if (overridden()) return;
			const read = goodListings(repositories);
			if (read.length === 0) return;
			const tidied = (current: Settings) => {
				let changed = false;
				const next = current.repositories.map(entry => {
					const listing = read.find(repository => repository.path === entry.path);
					if (!listing || !entry.worktreeTags) return entry;
					const listed = new Set(listing.worktrees.map(worktree => worktree.path));
					const kept = Object.entries(entry.worktreeTags).filter(([path]) => listed.has(path) || (setAt.get(key(entry.path, path)) ?? 0) > mark);
					if (kept.length === Object.keys(entry.worktreeTags).length) return entry;
					changed = true;
					const { worktreeTags: _, ...rest } = entry;
					return kept.length > 0 ? { ...rest, worktreeTags: Object.fromEntries(kept) } : rest;
				});
				return changed ? { ...current, repositories: next } : null;
			};
			// Most listings drop nothing: those never wait for the other changes to the file.
			await tidy(tidied);
		},

		startArenaListing: () => ({ changes, listing: ++listings }),

		async seeArenas(repository, sight, started) {
			if (overridden() || sight === null) return;
			const before = seen.get(repository);
			if (before !== undefined && before.listing > started.listing) return;
			seen.set(repository, { listing: started.listing, shown: new Set(sight.shown) });
			await tidy(current => {
				const entry = current.repositories.find(known => known.path === repository);
				if (!entry?.arenaColors) return null;
				const gone = Object.keys(entry.arenaColors).filter(name => !sight.kept.has(name) && (setAt.get(arenaKey(repository, name)) ?? 0) <= started.changes);
				if (gone.length === 0) return null;
				return { ...current, repositories: current.repositories.map(known => (known === entry ? gone.reduce((kept, name) => withArenaColor(kept, name, null), known) : known)) };
			});
		},

		async forgetArena(repository, name) {
			if (overridden()) return;
			setAt.delete(arenaKey(repository, name));
			await tidy(current => {
				const entry = current.repositories.find(known => known.path === repository);
				if (!entry?.arenaColors || !Object.hasOwn(entry.arenaColors, name)) return null;
				return { ...current, repositories: current.repositories.map(known => (known === entry ? withArenaColor(known, name, null) : known)) };
			});
		},
	};
}

/**
 * Listing and creating arenas, with their headers' colors kept in step
 * (issue 891): every listing tells the store what it saw, before it
 * answers, and an arena created or reserved under a name loses a color left
 * from an earlier arena of that name.
 */
export function arenasWithColors(store: Pick<SidebarTagStore, "startArenaListing" | "seeArenas" | "forgetArena">, arenas: { list(repository: string): Promise<ArenaList>; create(request: NewArenaRequest): Promise<NewArenaResult> }) {
	return {
		async list(repository: string): Promise<ArenaList> {
			const started = store.startArenaListing();
			const list = await arenas.list(repository);
			await store.seeArenas(repository, arenaSight(list), started);
			return list;
		},
		async create(request: NewArenaRequest): Promise<NewArenaResult> {
			const result = await arenas.create(request);
			if (result.arena !== null) await store.forgetArena(request.repository, result.arena.name);
			return result;
		},
	};
}
