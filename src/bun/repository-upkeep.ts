import type { Attention } from "../shared/attention";
import { messageOf } from "../shared/error-message";
import { type ForcePushMarks, withForcePushes } from "../shared/git-fetch";
import { type AddRepositoryResult, type RemoveRepositoryResult, type Repository, goodListings } from "../shared/model";
import type { Orchestration } from "../shared/orchestration-wiring";
import type { AddHostRepositoryResult } from "../shared/host-folders";
import type { BotOverviews } from "./bot-overviews";
import type { ChopsWatcher } from "./chops-watcher";
import type { createDispatchedWorkers } from "./dispatched-workers";
import type { Fetcher } from "./fetcher";
import { type FirstLookOptions, createFirstLook } from "./first-look";
import { type HostFolders, addConfinedFolder } from "./host-folders";
import { createListingPace } from "./listing-pace";
import type { RecentListings, RecentListingsOptions } from "./recent-listings";
import { createRefreshPolicy } from "./refresh-policy";
import type { RepositoryList, WhyNot } from "./repository-list";
import { type RepositoryWatcher, type RepositoryWatcherOptions, type WatchTarget, createRepositoryWatcher } from "./repository-watcher";
import type { ReviewsSeen } from "./reviews-seen";
import type { SidebarTagStore } from "./sidebar-tags";
import type { WatchRunner } from "./watch-runner";
import type { SlackBots } from "./slack-bots";
import { type ReadStamp, createWorktreeLooks, createWorktreeStamps } from "./worktree-stamp";

/*
 * Repository upkeep: what happens when the app's repositories are listed,
 * change, are added, or are removed (issue 1578). It reads the list with the
 * marks a listing is judged by taken first, forgets what was kept for worktrees
 * and repositories that are gone, passes changes heard on to the window at the
 * listing pace, and keeps the watches on exactly the repositories in the list.
 * The app (./index.ts) and the engine contract suites build it here.
 */

export interface RepositoryUpkeepOptions {
	repositories: Pick<RepositoryList, "list" | "reload" | "add" | "addPrimary" | "remove" | "watchTargets">;
	/** The folders a phone may add a repository from. */
	hostFolders: Pick<HostFolders, "locate">;
	/** The kept listings (see ./recent-listings.ts), which a change heard forgets. */
	listings: Pick<RecentListings, "forget">;
	fetcher: Pick<Fetcher, "sync" | "marks" | "allMarks" | "forget" | "remove">;
	chopsWatcher: Pick<ChopsWatcher, "sync">;
	sidebarTags: Pick<SidebarTagStore, "mark" | "forgetRemoved">;
	reviewsSeen: Pick<ReviewsSeen, "mark" | "remove">;
	/** The workers Dispatch made (see ./dispatched-workers.ts). */
	workers: Pick<ReturnType<typeof createDispatchedWorkers>, "mark" | "forgetRemoved">;
	slackBots: Pick<SlackBots, "forget">;
	/** The watch bots' jobs (see ./watch-runner.ts). */
	watchRunner: Pick<WatchRunner, "forget">;
	botOverviews: Pick<BotOverviews, "forget">;
	/** A function, as the app makes Orchestration later. It is asked only once a repository is listed or removed. */
	orchestration: () => Pick<Orchestration, "listed" | "repositoryRemoved">;
	/** Tell the window and the phones that a repository changed, by its primary checkout. */
	announce: (path: string) => void;
	/** The changes the window shows of a worktree (see ./shown-listings.ts), for the first look at a new selection. */
	shownChanges?: FirstLookOptions["shownChanges"];
	createWatcher?: (options: RepositoryWatcherOptions) => RepositoryWatcher;
}

export interface RepositoryUpkeep {
	/** For the `listings` of the list parts (./engine-parts.ts): each read of a repository goes through the pace. */
	listing: NonNullable<RecentListingsOptions["listing"]>;
	/** For the `listings` of the list parts too: which watch hears a repository. */
	watching: RepositoryWatcher["watching"];
	/** Every listed repository with its marks: what `listRepositories` answers, on the window and on a phone. */
	list(): Promise<Repository[]>;
	/** One repository read again with its marks: what `loadRepository` answers. */
	load(path: string): Promise<Repository | null>;
	/** A change in a repository's Git: listings read before it are not reused, and the window is told when it should be. */
	heard(path: string): void;
	/** Have the window told of a repository whose listing still holds, as after an edit of a file or a mark seen. */
	passOn(path: string): void;
	/** How the window is (see ./refresh-policy.ts). */
	attend(attention: Attention): void;
	/** Whether the watch of a worktree's edits owns its timed check (see ./worktree-edits.ts). */
	watched(place: { repository: string; worktree: string }, active: boolean): void;
	/** A worktree's stamp, read in one of the watched repositories. */
	readStamp: ReadStamp;
	/** The repositories watched, as of the last `watch`. */
	targets(): readonly WatchTarget[];
	add(): Promise<AddRepositoryResult>;
	/** Add the repository in a folder a phone chose. */
	addFolder(folder: string, whyNot?: WhyNot): Promise<AddHostRepositoryResult>;
	/** Forget a repository for the window, or for a phone, which brings `whyNot`. Nothing in the repository or its folder changes. */
	remove(path: string, whyNot?: WhyNot): Promise<RemoveRepositoryResult>;
	/**
	 * Watch exactly the repositories in the list: at start, after adding or removing one, and when the window returns.
	 * One runs at a time, so an older answer never replaces a newer one.
	 */
	watch(): Promise<void>;
	/** Stop passing changes on, and every watch. */
	stop(): void;
}

export function createRepositoryUpkeep(options: RepositoryUpkeepOptions): RepositoryUpkeep {
	const { repositories, hostFolders, listings, fetcher, chopsWatcher, sidebarTags, reviewsSeen, workers, slackBots, watchRunner, botOverviews, orchestration, announce } = options;
	const { shownChanges = async () => null, createWatcher = createRepositoryWatcher } = options;
	let watchTargets: readonly WatchTarget[] = [];
	const targets = () => watchTargets;
	/*
	 * Every read of a repository's worktrees is paced (see ./listing-pace.ts), and the read-only views reuse the one the
	 * sidebar just read (see ./recent-listings.ts), so a background change costs one `timber ls`, not one per view.
	 * Opening a session or the external editor reuses the last listing for longer, while the watcher still hears the
	 * repository as it did when that listing began.
	 */
	const pace = createListingPace({ send: announce, resend: path => policy.changed(path) });
	// It hears nothing until the first `watch`.
	const watcher = createWatcher({ onChange: heard });
	const readStamp = createWorktreeStamps({ targets });
	const policy = createRefreshPolicy({
		announce: path => pace.announce(path),
		readStamp,
		readFirst: createFirstLook({ readLook: createWorktreeLooks({ targets }), shownChanges }),
		onReturn: () => void watch(),
	});

	function heard(path: string): void {
		listings.forget(path);
		policy.changed(path);
	}

	/**
	 * A repository as read, with its branches marked force-pushed where a fetch found a rewrite nobody saw yet. `marks`
	 * were taken before the read, so a mark that a fetch made while Git answered is never judged by an older read: it
	 * shows on the next one, which that fetch asks for.
	 */
	function marked(repository: Repository, marks: ForcePushMarks[string] | undefined): Repository {
		const { repository: shown, stale } = withForcePushes(repository, marks);
		if (stale.length > 0) fetcher.forget(repository.path, stale);
		return reviewsSeen.mark(shown);
	}

	/**
	 * Take the marks, then read. What is kept for a worktree the read no longer names goes before it answers, so the
	 * window never shows a tag or a worker on a new worktree at the same path. The window is told of dropped workers.
	 */
	async function forgetting<Read>(read: () => Promise<Read>, listed: (answer: Read) => readonly Repository[] | null): Promise<Read> {
		const tagMark = sidebarTags.mark();
		const workerMark = workers.mark();
		const answer = await read();
		const found = listed(answer);
		if (found === null) return answer;
		await sidebarTags.forgetRemoved(found, tagMark);
		orchestration().listed(goodListings(found), await workers.forgetRemoved(found, workerMark));
		return answer;
	}

	let watchSync: Promise<void> = Promise.resolve();
	function watch(): Promise<void> {
		watchSync = watchSync.then(async () => {
			try {
				watchTargets = await repositories.watchTargets();
				watcher.sync(watchTargets);
				chopsWatcher.sync(watchTargets.map(target => target.path));
				fetcher.sync(watchTargets);
			} catch (error) {
				console.warn(`Could not read which repositories to watch: ${messageOf(error)}`);
			}
		});
		return watchSync;
	}

	async function added<Result extends { outcome: string }>(result: Result): Promise<Result> {
		if (result.outcome === "added") await watch();
		return result;
	}

	return {
		listing: (path, task) => pace.listing(path, task),
		watching: path => watcher.watching(path),
		async list() {
			const marks = fetcher.allMarks();
			const listed = await forgetting(() => repositories.list(), found => found);
			return listed.map(repository => marked(repository, marks[repository.path]));
		},
		async load(path) {
			const marks = fetcher.marks(path);
			const repository = await forgetting(() => repositories.reload(path), found => found && [found]);
			return repository && marked(repository, marks);
		},
		heard,
		passOn: path => policy.changed(path),
		attend: attention => policy.attend(attention),
		watched: (place, active) => policy.watched(place, active),
		readStamp,
		targets,
		add: async () => added(await repositories.add()),
		addFolder: async (folder, whyNot) => added(await addConfinedFolder(hostFolders, repositories, folder, whyNot)),
		async remove(path, whyNot) {
			const result = await repositories.remove(path, whyNot);
			if (result.outcome === "removed") {
				fetcher.remove(path);
				reviewsSeen.remove(path);
				slackBots.forget(path);
				watchRunner.forget(path);
				botOverviews.forget(path);
				orchestration().repositoryRemoved(path);
			}
			// Also after a failure: what is watched is read from the list again.
			await watch();
			return result;
		},
		watch,
		stop() {
			policy.stop();
			pace.stop();
			watcher.stop();
		},
	};
}
