import { chopOptionsOf } from "../shared/chop-options";
import type { Engine } from "../shared/engine";
import type { BotOverviews } from "./bot-overviews";
import { readBranches } from "./git-engine";
import type { CommitHistory } from "./commit-history";
import type { FileChanges } from "./file-changes";
import type { SavedPreferences } from "./preferences";
import type { RepositoryList } from "./repository-list";
import type { TerminalSessions } from "./terminals";
import type { TrialSections } from "./trial-sections";

/**
 * The requests of the `Engine` contract that the main process answers from
 * its parts alone, with plain arguments. The handler table in ./index.ts
 * calls these, and so do the engine contract suites in
 * tests/engine-contract/, which build the same parts on a temporary
 * repository and check that the mock engine answers as these do.
 *
 * Left out on purpose, and kept in ./index.ts: the force-push marks, sidebar
 * tags, and seen reviews added to `listRepositories` and `loadRepository`,
 * and the quit save told what came of `openTerminal`. They are about the
 * app's own state, not the repository. How the parts are built is written
 * twice, in ./index.ts and in tests/engine-contract/engines.ts: change both.
 */
export type EngineCore = Pick<Engine,
	| "listRepositories"
	| "loadRepository"
	| "listBranches"
	| "readFileChanges"
	| "stageFiles"
	| "unstageFiles"
	| "resolveConflict"
	| "finishOperation"
	| "readCommitHistory"
	| "readCommitFiles"
	| "readCommitFileDiff"
	| "readTrialSections"
	| "listTerminals"
	| "openTerminal"
	| "readTerminal"
	| "renameTerminal"
	| "closeTerminal"
	| "listSessionStarts"
	| "readChopOptions"
	| "shareBotOverview"
	| "readBotOverview"
>;

export interface EngineCoreParts {
	repositories: Pick<RepositoryList, "list" | "reload" | "includes" | "agentOf">;
	fileChanges: Pick<FileChanges, "read" | "stage" | "unstage" | "resolveConflict" | "finishOperation">;
	terminals: Pick<TerminalSessions, "list" | "open" | "read" | "rename" | "close" | "sessionStarts" | "locateAgents">;
	commitHistory: CommitHistory;
	trialSections: TrialSections;
	preferences: Pick<SavedPreferences, "load">;
	botOverviews: Pick<BotOverviews, "share" | "read">;
}

export function createEngineCore({ repositories, fileChanges, terminals, commitHistory, trialSections, preferences, botOverviews }: EngineCoreParts): EngineCore {
	return {
		listRepositories: () => repositories.list(),
		// Only a repository in the list, so a request cannot read Git, or run Timber, anywhere else.
		loadRepository: async path => await repositories.includes(path) ? repositories.reload(path) : null,
		listBranches: async repository => await repositories.includes(repository) ? readBranches(repository) : null,
		readFileChanges: request => fileChanges.read(request),
		stageFiles: request => fileChanges.stage(request),
		unstageFiles: request => fileChanges.unstage(request),
		resolveConflict: request => fileChanges.resolveConflict(request),
		finishOperation: request => fileChanges.finishOperation(request),
		readCommitHistory: request => commitHistory.read(request),
		readCommitFiles: request => commitHistory.files(request),
		readCommitFileDiff: request => commitHistory.fileDiff(request),
		readTrialSections: request => trialSections.read(request),
		listTerminals: async () => terminals.list(),
		openTerminal: request => terminals.open(request),
		readTerminal: async id => terminals.read(id),
		renameTerminal: async (id, name) => terminals.rename(id, name),
		closeTerminal: id => terminals.close(id),
		listSessionStarts: () => terminals.sessionStarts(),
		// The default agent is looked for as a prompt chop looks for it when it runs (see ./chops.ts).
		readChopOptions: async repository => {
			if (!await repositories.includes(repository)) return null;
			const [saved, locations, pick] = await Promise.all([preferences.load(), terminals.locateAgents(), repositories.agentOf(repository)]);
			return chopOptionsOf(saved, repository, saved.agents, locations, pick);
		},
		shareBotOverview: (repository, overview) => botOverviews.share(repository, overview),
		readBotOverview: repository => botOverviews.read(repository),
	};
}
