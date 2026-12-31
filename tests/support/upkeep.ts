import { type RepositoryUpkeep, type RepositoryUpkeepOptions, createRepositoryUpkeep } from "../../src/bun/repository-upkeep";
import type { RepositoryWatcher } from "../../src/bun/repository-watcher";

/** A watcher that hears nothing, so only what a test does itself is passed on. */
export const quietWatcher = (): RepositoryWatcher => ({ sync: () => {}, watching: () => null, stop: () => {} });

/**
 * The main process's repository upkeep (src/bun/repository-upkeep.ts) over the
 * repository list given, with every other part a stand-in that does nothing
 * unless the test gives its own.
 */
export function quietUpkeep(given: Partial<RepositoryUpkeepOptions> & Pick<RepositoryUpkeepOptions, "repositories">): RepositoryUpkeep {
	return createRepositoryUpkeep({
		hostFolders: { locate: async folder => ({ outcome: "outside", message: `${folder} is not used here.` }) },
		listings: { forget: () => {} },
		fetcher: { sync: () => {}, marks: () => ({}), allMarks: () => ({}), forget: () => false, remove: () => {} },
		chopsWatcher: { sync: () => {} },
		sidebarTags: { mark: () => 0, forgetRemoved: async () => {} },
		reviewsSeen: { mark: repository => repository, remove: () => {} },
		workers: { mark: () => 0, forgetRemoved: async () => [] },
		slackBots: { forget: () => {} },
		watchRunner: { forget: () => {} },
		botOverviews: { forget: () => {} },
		orchestration: () => ({ listed: () => {}, repositoryRemoved: () => {} }),
		announce: () => {},
		createWatcher: quietWatcher,
		...given,
	});
}
