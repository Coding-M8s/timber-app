import type { DispatchedWorker } from "./dispatch";
import type { SavedDispatches } from "./dispatch-queue";
import { dispatchedCommand } from "./dispatch-offer";
import { commandModels } from "./agent-model";
import { messageOf } from "./error-message";
import type { Preferences } from "./preferences";
import type { PullRequestHistoryAnswer } from "./pull-request-history";
import type { PullRequestList } from "./pull-requests";
import { type ClearScorecardAnswer, type ScorecardEntry, type RanWith, type ScorecardRecord, type SeenPull, clearedScorecard, isNoted, needsHistory, pickedOf, withHistory, withSeenPull } from "./scorecard";
import type { WorkflowList } from "./workflows";

/**
 * Keeping the scorecard (issue 1248, ./scorecard.ts): each read of a
 * repository's pull requests notes those of its dispatched workers, and the
 * history of a merged one is asked of Timber. The main process and the mock
 * engine run this same code over their own parts.
 */
export interface ScorecardParts {
	/** What Dispatch keeps, where the scorecard is kept too. */
	saved: {
		read(repository: string): Promise<SavedDispatches>;
		change(repository: string, next: (saved: SavedDispatches) => SavedDispatches): Promise<void>;
	};
	/** Whether a repository is in the app's list. */
	includes(repository: string): Promise<boolean>;
	preferences(): Promise<Pick<Preferences, "agents">>;
	workflows(repository: string): Promise<WorkflowList>;
	/** Run `timber __app-pr history`. */
	history(repository: string, branch: string): Promise<PullRequestHistoryAnswer>;
	/** Why another running copy of the app has the saved workers, or null when this one does. */
	elsewhere(): string | null;
	/** The time. The system's by default; tests stand in. */
	now?(): number;
}

export interface ScorecardRunner {
	/** Hear every read of a repository's pull requests. Settles once it is noted. */
	pullRequestsRead(repository: string, list: PullRequestList): Promise<void>;
	/** The merged pull requests, after asking Timber for what is still missing. Null for a repository not in the list. */
	read(repository: string): Promise<ScorecardRecord | null>;
	clear(repository: string): Promise<ClearScorecardAnswer>;
}

/** How many histories are read at once, and after how long no more are started. */
const AT_ONCE = 4;
const START_FOR_MILLISECONDS = 10_000;

export function createScorecardRunner(parts: ScorecardParts): ScorecardRunner {
	const now = () => parts.now?.() ?? Date.now();
	/** The pull requests the latest listing of each repository showed. */
	const listed = new Map<string, Set<string>>();
	/** When each pull request's history was last asked for, in this run. */
	const tried = new Map<string, number>();
	/** Why each repository's last history was not answered. Until the scorecard is opened, no listing asks again. */
	const problems = new Map<string, string>();

	const entriesOf = async (repository: string) => (await parts.saved.read(repository)).scorecard ?? [];

	/** Save what `next` makes of the entries, only when it changes them: most reads change nothing. */
	async function write(repository: string, next: (entries: readonly ScorecardEntry[], saved: SavedDispatches) => ScorecardEntry[]): Promise<void> {
		const changed = (saved: SavedDispatches) => {
			const entries = next(saved.scorecard ?? [], saved);
			return JSON.stringify(entries) === JSON.stringify(saved.scorecard ?? []) ? null : entries;
		};
		if (changed(await parts.saved.read(repository)) === null) return;
		await parts.saved.change(repository, saved => {
			const scorecard = changed(saved);
			return scorecard === null ? saved : { ...saved, scorecard };
		});
	}

	/** The model and effort level a worker's command sets, where the choice left one to it. Null when its workflow could not be read. */
	async function ranWith(repository: string, worker: DispatchedWorker): Promise<RanWith | null> {
		const picked = pickedOf(worker);
		if (worker.model !== undefined && worker.effort !== undefined) return { picked };
		const own = worker.agent === null && worker.workflow !== null;
		const [{ agents }, workflows] = await Promise.all([parts.preferences(), own ? parts.workflows(repository) : null]);
		if (workflows?.ok === false) return null;
		const workflow = workflows?.workflows.find(each => each.name === worker.workflow) ?? null;
		const command = dispatchedCommand(worker, agents, workflow);
		const takes = command === null ? null : commandModels(command.executable, command.arguments, command.chosen);
		return { picked, ...(takes?.fixedModel ? { model: takes.fixedModel } : {}), ...(takes?.fixedEffort ? { effort: takes.fixedEffort } : {}) };
	}

	/** The pull requests of dispatched workers in a listing, with the command of each worker read only for one not noted yet. */
	async function seenIn(repository: string, list: Extract<PullRequestList, { ok: true }>): Promise<SeenPull[]> {
		const { workers, scorecard = [] } = await parts.saved.read(repository);
		return Promise.all(list.worktrees.flatMap(entry => {
			const worker = workers.find(each => each.worktree === entry.path);
			if (entry.outcome !== "found" || entry.branch === null || worker === undefined) return [];
			const { url, number, state } = entry.pullRequest;
			const seen = { worktree: entry.path, branch: entry.branch, pull: { url, number, state } };
			const read = isNoted(scorecard, worker, url) ? Promise.resolve(null) : ranWith(repository, worker).catch(() => null);
			return [read.then(ran => ({ ...seen, ran }))];
		}));
	}

	/** Ask Timber for the history of each, merged ones and those waiting longest first. A failure is the whole repository's, so it ends the batch. */
	async function readHistories(repository: string, entries: readonly ScorecardEntry[]): Promise<void> {
		const rank = (entry: ScorecardEntry) => (entry.state === "merged" ? 0 : 1);
		const queue = [...entries].sort((a, b) => rank(a) - rank(b) || (tried.get(a.url) ?? 0) - (tried.get(b.url) ?? 0));
		const started = now();
		let failed = false;
		const next = async () => {
			for (let entry = queue.shift(); entry !== undefined && !failed && now() - started < START_FOR_MILLISECONDS; entry = queue.shift()) {
				const { url, branch } = entry;
				tried.set(url, now());
				const answer = await parts.history(repository, branch).catch((error: unknown): PullRequestHistoryAnswer => ({ ok: false, message: messageOf(error) }));
				if (!answer.ok) {
					failed = true;
					problems.set(repository, answer.message);
				} else if (parts.elsewhere() === null) {
					await write(repository, known => withHistory(known, url, answer.pullRequest));
				}
			}
		};
		if (queue.length > 0) problems.delete(repository);
		await Promise.all(Array.from({ length: AT_ONCE }, next));
	}

	return {
		async pullRequestsRead(repository, list) {
			if (!list.ok || parts.elsewhere() !== null) return;
			listed.set(repository, new Set(list.worktrees.flatMap(entry => entry.outcome === "found" ? [entry.pullRequest.url] : [])));
			const seen = await seenIn(repository, list);
			const at = new Date(now()).toISOString();
			await write(repository, (entries, saved) => seen.reduce((all, pull) => withSeenPull(all, saved, pull, at), [...entries]));
			if (problems.has(repository)) return;
			// A newly merged one is read once by itself; the scorecard asks again when it is opened.
			const merged = (await entriesOf(repository)).filter(entry => entry.state === "merged" && entry.final !== true && !tried.has(entry.url));
			await readHistories(repository, merged);
		},
		async read(repository) {
			if (!await parts.includes(repository)) return null;
			if (parts.elsewhere() === null) await readHistories(repository, (await entriesOf(repository)).filter(entry => needsHistory(entry, listed.get(repository))));
			const entries = (await entriesOf(repository)).filter(entry => entry.state === "merged");
			const unread = entries.filter(entry => entry.final !== true).length;
			const problem = unread > 0 ? problems.get(repository) : undefined;
			return { repository, entries, unread, ...(problem === undefined ? {} : { problem }) };
		},
		async clear(repository) {
			const refused = (message: string): ClearScorecardAnswer => ({ outcome: "refused", message });
			if (!await parts.includes(repository)) return refused(`${repository} is not a repository in the app's list.`);
			const elsewhere = parts.elsewhere();
			if (elsewhere !== null) return refused(elsewhere);
			try {
				await write(repository, (entries, saved) => clearedScorecard(entries, saved.workers));
			} catch (error) {
				return refused(`The record was not cleared: ${messageOf(error)}`);
			}
			return { outcome: "cleared" };
		},
	};
}
