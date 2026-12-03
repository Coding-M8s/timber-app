import { type IssueListRequest, type IssueListResult, SUGGESTION_LISTS, type SuggestionList } from "../../shared/issue-lists";
import { type IssueTrackers, defaultSuggestionTracker } from "../../shared/issue-trackers";
import type { IssueTracker } from "../../shared/model";

/**
 * What the New worktree dialog's issue suggestions are made from, read
 * ahead for the selected repository and kept, so the dialog opens with them
 * (see docs/architecture.md, "Issue suggestions"). Per repository: its
 * issue trackers, and for a tracker the `open`, `assigned`, and `my-sprint`
 * lists. The dialog shows what is kept at once and reads again behind it.
 *
 * Only answers that will not change by themselves are kept: a list, an
 * empty one, a setting that is missing, a login that is refused, or a
 * Timber without the command. An offline or failed read is returned but
 * never replaces what was kept, so a passing failure never empties a list
 * that was read before. One read of each list runs at a time: a second
 * asker shares it.
 */

/** How long after a read, worked or not, `prefetch` leaves it alone. */
export const SUGGESTIONS_STALE_MS = 5 * 60_000;

export interface SuggestionReads {
	readIssueTrackers(repository: string): Promise<IssueTrackers>;
	listIssues(request: IssueListRequest): Promise<IssueListResult>;
}

/** One list of the suggestions: which repository, tracker, and list. */
export interface SuggestionListRequest {
	repository: string;
	tracker: IssueTracker;
	list: SuggestionList;
}

export interface IssueSuggestionCache {
	/** The trackers kept for a repository, or undefined before a read worked. */
	keptTrackers(repository: string): IssueTrackers | undefined;
	/** Read a repository's trackers, keeping the answer when it worked. */
	readTrackers(repository: string): Promise<IssueTrackers>;
	/** The list kept, or undefined. */
	keptList(request: SuggestionListRequest): IssueListResult | undefined;
	/** Read a list; an offline or failed read answers with the kept list, when there is one. */
	readList(request: SuggestionListRequest): Promise<IssueListResult>;
	/** Read whatever was not read, nor tried, in the last `SUGGESTIONS_STALE_MS`: the trackers, then the lists of the tracker the dialog would use. So an offline tracker is tried again every five minutes, not on every call. */
	prefetch(repository: string): Promise<void>;
	/** Drop what is kept for one repository, or for all with null, such as after a settings save, so nothing read before it is shown. */
	forget(repository: string | null): void;
}

interface Kept<Value> { value: Value; at: number }

/** Whether a list's answer stays true until something changes in the tracker or the settings, so it is kept. */
function lasting(result: IssueListResult): boolean {
	if (!result.ok) return result.unsupported;
	return result.outcome !== "failed" || (result.reason !== "offline" && result.reason !== "failed");
}

const listKey = ({ repository, tracker, list }: SuggestionListRequest) => `${repository}\n${tracker}\n${list}`;

/** `now` gives the time in milliseconds; tests pass their own. */
export function createIssueSuggestionCache(reads: SuggestionReads, now: () => number = Date.now): IssueSuggestionCache {
	const trackers = new Map<string, Kept<IssueTrackers>>();
	const lists = new Map<string, Kept<IssueListResult>>();
	const running = new Map<string, Promise<unknown>>();
	/** When each trackers read or list read last started, worked or not, by repository or list key. */
	const tried = new Map<string, number>();
	/** The latest trackers read of each repository, so an older one that answers later never replaces it. */
	const latestTrackers = new Map<string, number>();
	/** Bumped by `forget`, for all repositories or one, so a read begun before it keeps nothing. */
	let generation = 0;
	const generations = new Map<string, number>();
	const generationOf = (repository: string) => `${generation}/${generations.get(repository) ?? 0}`;

	/** Run `read` unless the same one runs already; then share it. */
	function once<Value>(key: string, read: () => Promise<Value>): Promise<Value> {
		const ongoing = running.get(key);
		if (ongoing) return ongoing as Promise<Value>;
		const started: Promise<Value> = read().finally(() => {
			if (running.get(key) === started) running.delete(key);
		});
		running.set(key, started);
		return started;
	}

	const recent = (key: string) => { const at = tried.get(key); return at !== undefined && now() - at < SUGGESTIONS_STALE_MS; };

	/** Never shared: a read asked for after a settings change must not take an answer begun before it. */
	async function readTrackers(repository: string): Promise<IssueTrackers> {
		const read = (latestTrackers.get(repository) ?? 0) + 1;
		const begun = generationOf(repository);
		latestTrackers.set(repository, read);
		tried.set(`trackers\n${repository}`, now());
		const answer = await reads.readIssueTrackers(repository);
		if (answer.ok && read === latestTrackers.get(repository) && begun === generationOf(repository)) trackers.set(repository, { value: answer, at: now() });
		return answer.ok ? answer : trackers.get(repository)?.value ?? answer;
	}

	function readList(request: SuggestionListRequest): Promise<IssueListResult> {
		const key = listKey(request);
		return once(`list\n${key}`, async () => {
			const begun = generationOf(request.repository);
			tried.set(key, now());
			const answer = await reads.listIssues(request);
			if (lasting(answer) && begun === generationOf(request.repository)) lists.set(key, { value: answer, at: now() });
			return lists.get(key)?.value ?? answer;
		});
	}

	return {
		keptTrackers: repository => trackers.get(repository)?.value,
		readTrackers,
		keptList: request => lists.get(listKey(request))?.value,
		readList,
		async prefetch(repository) {
			const read = recent(`trackers\n${repository}`) ? trackers.get(repository)?.value : await readTrackers(repository);
			const tracker = defaultSuggestionTracker(read);
			if (tracker === null) return;
			const due = SUGGESTION_LISTS.filter(list => !recent(listKey({ repository, tracker, list })));
			await Promise.all(due.map(list => readList({ repository, tracker, list })));
		},
		forget(repository) {
			if (repository === null) generation++;
			else generations.set(repository, (generations.get(repository) ?? 0) + 1);
			const mine = (key: string) => repository === null || key.startsWith(`${repository}\n`) || key === `trackers\n${repository}`;
			if (repository === null) trackers.clear();
			else trackers.delete(repository);
			for (const key of [...lists.keys()]) if (mine(key)) lists.delete(key);
			for (const key of [...tried.keys()]) if (mine(key)) tried.delete(key);
			// A read begun before is no longer shared, so the next asker reads anew.
			for (const key of [...running.keys()]) if (mine(key.slice("list\n".length))) running.delete(key);
		},
	};
}
