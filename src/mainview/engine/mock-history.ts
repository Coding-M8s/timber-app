import {
	type CommitFile, type CommitFileDiffResult, type CommitFilesResult, type CommitHistoryRequest, type CommitHistoryResult, type CommitRef, type CommitSummary,
	HISTORY_PAGE, commitFileProblem, historyRequestProblem,
} from "../../shared/commit-history";
import { diffImageSides } from "../../shared/diff-images";
import type { Engine, RepositoryRemote } from "../../shared/engine";
import { isCommitHash, readDiffOutput } from "../../shared/file-changes";
import type { BranchSuggestion, Repository, Worktree } from "../../shared/model";
import { type MockFileChange, type MockImages, mockLineCounts, modifiedSample, untrackedSample } from "./mock-file-changes";
import { mockImage } from "./mock-images";
import { parseRemoteBranches } from "../../shared/remote-branches";
import type { LocalBranch, RepositoryFactsRequest, Stash } from "../../shared/repository-facts";

/**
 * The commit graph's history and what Branches, Stashes, Remotes, and
 * Repository show (issues 836 and 1618), acted out over pretend commits. Each repository gets a sample history made from its
 * worktrees unless a test gives one with `setHistory`: a long line of
 * commits on the default branch, a branch from it for each linked worktree,
 * a merged branch, a tag, and an incoming commit on the first worktree's
 * remote branch, so every lane color and badge shows in the browser build.
 */

/** One pretend commit, newest first in its list. Its refs are by name; which branch is current depends on the worktree asking. */
export interface MockCommit {
	hash: string;
	parents: string[];
	author: string;
	at: number;
	subject: string;
	message?: string;
	branches?: string[];
	remotes?: string[];
	tags?: string[];
	files?: CommitFile[];
	/** Each file's patch as Git prints it, by path, in place of the made-up one. */
	patches?: Record<string, string>;
	/** The pictures of a changed image, by path: its diff is Git's binary one. */
	images?: Record<string, MockImages>;
}

export interface MockHistory {
	/** Newest first: every commit after all of its children. */
	commits: MockCommit[];
	stashes?: Stash[];
}

export interface MockHistoryControls {
	/** Replace a repository's pretend history, by the path of its primary checkout. */
	setHistory(repository: string, history: MockHistory): void;
	/** The history requests so far, oldest first. */
	historyRequests(): CommitHistoryRequest[];
	/** The reads of Branches, Stashes, Remotes, and Repository so far, oldest first. */
	factsRequests(): FactsRequest[];
	/** A new stash, at the top of the repository's list, holding `files`. */
	addStash(repository: string, message: string, files?: readonly MockFileChange[]): void;
	/** The repository's stashes now, and what the one with this hash holds. */
	stashesOf(repository: string): { hashes: string[]; files(hash: string): MockFileChange[] };
	dropStash(repository: string, index: number): void;
	/** The last commit of a branch, and the commits that no other branch, remote branch, or tag holds, newest first. */
	branchTip(repository: string, branch: string): { tip: MockCommit | null; lost: MockCommit[] };
	/** Take a deleted branch's name off the pretend commits. */
	forgetBranch(repository: string, branch: string): void;
}

type FactsRequest = "readLocalBranches" | "readStashes" | "readRepositoryCounts" | "readRemoteBranches";

export type MockHistoryCapabilities = Pick<Engine, "readCommitHistory" | "readCommitFiles" | "readCommitFileDiff" | "readCommitImage" | FactsRequest>;

type Listed = { ok: true; worktree: Worktree } | { ok: false; outcome: "not-listed" | "failed"; message: string };

export interface MockHistoryDependencies {
	/** The worktree asked about, with the same checks as the Changes view, a refusal ended by `consequence`. */
	listed(repository: string, worktree: string, consequence: string): Listed;
	/** The repository of the app's list at this path. */
	repository(path: string): Repository | undefined;
	/** The branches the pretend Git knows, worktrees' and spare ones. */
	branches(repository: Repository): BranchSuggestion[];
	/** The repository's remotes, without credentials. */
	remotes(path: string): Promise<RepositoryRemote[]>;
	/** Now, for the sample's times. */
	now?: () => number;
}

const HOUR = 60 * 60 * 1000;

/** A made-up full hash, the same for the same text. */
export function mockHash(text: string): string {
	let hex = "";
	let seed = 2166136261;
	for (let round = 0; hex.length < 40; round++) {
		for (const char of `${text}#${round}`) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0;
		hex += seed.toString(16).padStart(8, "0");
	}
	return hex.slice(0, 40);
}

const SUBJECTS = [
	"Read the config once", "Show the base in the header", "Keep the filter for each worktree", "Fix the focus after a commit",
	"Name the command before it runs", "List untracked files on their own", "Stop the spinner when the read fails", "Wrap long paths in the tooltip",
	"Count the lines of an untracked file", "Remember the panel's side", "Close a diff tab with its file", "Speak the counts once",
	"Refresh the row after a push", "Tidy the settings search", "Draw the merged name in purple", "Ask before discarding",
];
const AUTHORS = ["Ada Example", "Grace Example", "Rafal", "Sam"];
const FILE_POOL = ["src/config.ts", "src/app.tsx", "src/list.ts", "docs/design.md", "tests/list.test.ts", "src/format.ts", "README.md"];

/** The pretend commit of a stash's untracked files. */
const untrackedOf = (stash: string): string => mockHash(`${stash} untracked`);

/** What the sample's stashes hold, the newest first. */
const sampleStashed = (): MockFileChange[][] => [
	[modifiedSample("src/lanes.ts"), untrackedSample("src/lanes-canvas.ts", "export const canvas = true;")],
	[modifiedSample("docs/lanes.md")],
];

/** Some of a stash's files as one commit's, a file that was staged and edited again listed once, as Git has it. */
function stashCommit(hash: string, held: readonly MockFileChange[]): MockCommit {
	const files = new Map<string, CommitFile>();
	for (const { change } of held) {
		const before = files.get(change.path);
		const kind = change.kind === "untracked" ? "added" : change.kind as CommitFile["kind"];
		files.set(change.path, before ?? { kind, path: change.path, previousPath: change.previousPath, added: null, removed: null });
	}
	// The first entry of a path gives its patch, as it gives its kind.
	const patches = Object.fromEntries(held.toReversed().map(file => [file.change.path, file.patch]));
	return {
		hash, parents: [], author: "", at: 0, subject: "A stash",
		files: [...files.values()].map(file => ({ ...file, ...mockLineCounts(file, patches[file.path]!) })),
		patches,
		images: Object.fromEntries(held.flatMap(file => (file.images === undefined ? [] : [[file.change.path, file.images]]))),
	};
}

/** A sample history for a repository, built from its worktrees and spare branches. */
export function sampleHistory(repository: Repository, spare: readonly BranchSuggestion[], now: number): MockHistory {
	const main = repository.worktrees.find(worktree => worktree.primary)?.branch ?? "main";
	const commits: MockCommit[] = [];
	const at = (hoursAgo: number) => now - hoursAgo * HOUR;
	const line = Array.from({ length: 140 }, (_, index) => mockHash(`${repository.path} main ${index}`));
	// Index 0 is the newest; each commit of the line has the next one as its parent.
	const mainCommit = (index: number, extra: Partial<MockCommit> = {}): MockCommit => ({
		hash: line[index]!, parents: index + 1 < line.length ? [line[index + 1]!] : [], author: AUTHORS[index % AUTHORS.length]!,
		at: at(index * 5 + 1), subject: SUBJECTS[index % SUBJECTS.length]!, ...extra,
	});
	const byHash = new Map<string, MockCommit>();
	for (let index = 0; index < line.length; index++) byHash.set(line[index]!, mainCommit(index));
	byHash.get(line[0]!)!.branches = [main];
	byHash.get(line[0]!)!.remotes = [`origin/${main}`];
	byHash.get(line[24]!)!.tags = ["v0.3.0"];
	// A branch merged into the default branch at index 12, made of two commits from index 18.
	const merged = [mockHash(`${repository.path} merged 0`), mockHash(`${repository.path} merged 1`)];
	byHash.set(merged[0]!, { hash: merged[0]!, parents: [merged[1]!], author: "Grace Example", at: at(12 * 5 + 3), subject: "Read pages of the list" });
	byHash.set(merged[1]!, { hash: merged[1]!, parents: [line[18]!], author: "Grace Example", at: at(12 * 5 + 8), subject: "Add the list reader" });
	byHash.get(line[12]!)!.parents.push(merged[0]!);
	byHash.get(line[12]!)!.subject = "Merge branch 'feat/list-pages'";
	const linked = repository.worktrees.filter(worktree => !worktree.primary && worktree.branch !== null);
	for (const [order, worktree] of linked.entries()) {
		const branch = worktree.branch!;
		const fork = 3 + order * 4;
		const count = 2 + (order % 3);
		const hashes = Array.from({ length: count }, (_, index) => mockHash(`${repository.path} ${branch} ${index}`));
		hashes.forEach((hash, index) => byHash.set(hash, {
			hash, parents: [index + 1 < count ? hashes[index + 1]! : line[fork]!], author: AUTHORS[(order + index) % AUTHORS.length]!,
			at: at(fork * 5 - 1 - (count - index) * 0.5), subject: `${SUBJECTS[(order * 3 + index + 5) % SUBJECTS.length]} (${branch})`,
		}));
		byHash.get(hashes[0]!)!.branches = [branch];
		if (order === 0) {
			// Pushed from elsewhere: one commit on the remote branch that the worktree does not have yet.
			const incoming = mockHash(`${repository.path} ${branch} incoming`);
			byHash.set(incoming, { hash: incoming, parents: [hashes[0]!], author: "Sam", at: at(0.2), subject: "Fix lint from the review", remotes: [`origin/${branch}`] });
		} else if (count > 2) byHash.get(hashes[1]!)!.remotes = [`origin/${branch}`];
	}
	for (const [index, suggestion] of spare.filter(candidate => candidate.kind === "local").entries()) {
		const commit = byHash.get(line[30 + index * 7]!);
		if (commit) commit.branches = [...(commit.branches ?? []), suggestion.selector];
	}
	commits.push(...byHash.values());
	commits.sort((one, other) => other.at - one.at);
	return {
		commits,
		stashes: [
			{ index: 0, hash: mockHash(`${repository.path} stash 0`), message: `On ${main}: try the lanes as a canvas`, at: at(4), untracked: untrackedOf(mockHash(`${repository.path} stash 0`)) },
			{ index: 1, hash: mockHash(`${repository.path} stash 1`), message: `WIP on ${main}: ${line[2]!.slice(0, 7)} ${SUBJECTS[2]}`, at: at(50), untracked: null },
		],
	};
}

/**
 * The pretend branches as `remoteBranchArguments` prints them. A worktree's
 * branch follows its sync's upstream; another local branch follows the remote
 * branch of its own name, when there is one.
 */
function refLines({ history, worktrees, known }: { history: MockHistory; worktrees: readonly Worktree[]; known: readonly BranchSuggestion[] }, read: number): string {
	const remote = known.filter(branch => branch.kind === "remote").map(branch => branch.selector);
	const seconds = (name: string) => Math.floor((history.commits.find(commit => commit.remotes?.includes(name))?.at ?? read) / 1000);
	const lines = remote.map(name => [`refs/remotes/${name}`, seconds(name), "", "", ""]);
	for (const { selector: name } of known.filter(branch => branch.kind === "local")) {
		const worktree = worktrees.find(candidate => candidate.branch === name);
		const sync = worktree?.sync;
		const namesake = remote.find(candidate => candidate.slice(candidate.indexOf("/") + 1) === name);
		const upstream = sync?.kind === "tracking" ? sync.upstream : worktree ? undefined : namesake;
		lines.push([`refs/heads/${name}`, 0, upstream === undefined ? "" : `refs/remotes/${upstream}`, worktree?.path ?? "", ""]);
	}
	return lines.map(line => line.join("\0")).join("\n");
}

/** A commit's refs as the worktree on `branch` sees them. */
function refsOf(commit: MockCommit, branch: string | null, detachedHere: boolean): CommitRef[] {
	return [
		...(detachedHere ? [{ kind: "head" as const }] : []),
		...(commit.branches ?? []).map(name => ({ kind: "branch" as const, name, current: name === branch })),
		...(commit.remotes ?? []).map(name => ({ kind: "remote" as const, name })),
		...(commit.tags ?? []).map(name => ({ kind: "tag" as const, name })),
	];
}

/** Every commit reachable from `tips`, in the list's order. */
function reachable(commits: readonly MockCommit[], tips: readonly string[]): MockCommit[] {
	const byHash = new Map(commits.map(commit => [commit.hash, commit]));
	const seen = new Set<string>();
	const waiting = [...tips];
	while (waiting.length > 0) {
		const hash = waiting.pop()!;
		if (seen.has(hash)) continue;
		seen.add(hash);
		waiting.push(...(byHash.get(hash)?.parents ?? []));
	}
	return commits.filter(commit => seen.has(commit.hash));
}

/** The files a commit changed: those a test gave, or some of the pool, picked by its hash. */
function filesOf(commit: MockCommit): CommitFile[] {
	if (commit.files) return commit.files;
	const count = 1 + (parseInt(commit.hash.slice(0, 2), 16) % 4);
	const start = parseInt(commit.hash.slice(2, 4), 16) % FILE_POOL.length;
	return Array.from({ length: count }, (_, index) => FILE_POOL[(start + index) % FILE_POOL.length]!).map((path, index) => {
		const kind = commit.parents.length === 0 ? "added" : index === 1 && count > 2 ? "added" : "modified";
		const seed = parseInt(commit.hash.slice(4 + index * 2, 6 + index * 2), 16);
		return { kind, path, previousPath: null, added: 1 + (seed % 40), removed: kind === "added" ? 0 : seed % 9 };
	});
}

/** A small patch for one file of a commit, as Git would print it. */
function patchOf(file: Pick<CommitFile, "kind" | "path">, subject: string): string {
	const header = `diff --git a/${file.path} b/${file.path}\n`;
	if (file.kind === "added") return `${header}new file mode 100644\n--- /dev/null\n+++ b/${file.path}\n@@ -0,0 +1,2 @@\n+// ${subject}\n+export const ready = true;\n`;
	if (file.kind === "deleted") return `${header}deleted file mode 100644\n--- a/${file.path}\n+++ /dev/null\n@@ -1 +0,0 @@\n-export const ready = false;\n`;
	return `${header}--- a/${file.path}\n+++ b/${file.path}\n@@ -1,3 +1,4 @@\n // ${file.path}\n-export const ready = false;\n+// ${subject}\n+export const ready = true;\n export default ready;\n`;
}

export function createMockHistory({ listed, repository, branches, remotes, now = Date.now }: MockHistoryDependencies): MockHistoryCapabilities & MockHistoryControls {
	const histories = new Map<string, MockHistory>();
	const asked: CommitHistoryRequest[] = [];
	const factsAsked: FactsRequest[] = [];
	/** What each stash holds, by its hash. A dropped one stays readable by it, as in Git. */
	const stashed = new Map<string, MockFileChange[]>();
	let stashesMade = 0;

	const historyOf = (path: string): MockHistory => {
		const known = histories.get(path);
		if (known) return known;
		const listedRepository = repository(path);
		const made: MockHistory = listedRepository ? sampleHistory(listedRepository, branches(listedRepository), now()) : { commits: [] };
		const samples = sampleStashed();
		made.stashes?.forEach((stash, at) => stashed.set(stash.hash, samples[at] ?? []));
		histories.set(path, made);
		return made;
	};

	/** A commit by its hash: one of the history's, a stash's, or the one of a stash's untracked files. */
	function commitOf(path: string, hash: string): MockCommit | undefined {
		const known = historyOf(path).commits.find(candidate => candidate.hash === hash);
		if (known) return known;
		for (const [stash, held] of stashed) {
			const untracked = hash === untrackedOf(stash);
			if (hash === stash || untracked) return stashCommit(hash, held.filter(file => (file.change.kind === "untracked") === untracked));
		}
		return undefined;
	}

	/** Where a section's read acts, noted for `factsRequests`: the listed repository's history, worktrees, and branches. */
	function facts(read: FactsRequest, request: RepositoryFactsRequest, consequence: string) {
		factsAsked.push(read);
		const found = listed(request.repository, request.worktree, consequence);
		if (!found.ok) return { ok: false as const, refusal: { outcome: found.outcome, message: found.message } };
		const place = repository(request.repository);
		return { ok: true as const, history: historyOf(request.repository), worktrees: place?.worktrees ?? [], known: place ? branches(place) : [] };
	}

	/** The commit the worktree's HEAD is on: its branch's, or the default branch's tip for a detached one. */
	const headOf = (history: MockHistory, worktree: Worktree): MockCommit | undefined =>
		history.commits.find(commit => worktree.branch !== null && commit.branches?.includes(worktree.branch)) ?? (worktree.head === null ? undefined : history.commits.find(commit => commit.hash === worktree.head));

	function firstTips(history: MockHistory, request: CommitHistoryRequest, worktree: Worktree): string[] {
		if (request.scope === "ref") return history.commits.filter(commit => commit.branches?.includes(request.ref ?? "")).map(commit => commit.hash).slice(0, 1);
		if (request.scope === "remote") return history.commits.filter(commit => commit.remotes?.includes(request.ref ?? "")).map(commit => commit.hash).slice(0, 1);
		const head = headOf(history, worktree);
		if (request.scope === "branch") return head ? [head.hash] : [];
		const refs = history.commits.filter(commit => (commit.branches?.length ?? 0) + (commit.remotes?.length ?? 0) + (commit.tags?.length ?? 0) > 0);
		return [...new Set([...(head ? [head.hash] : []), ...refs.map(commit => commit.hash)])];
	}

	return {
		branchTip(repository, branch) {
			const { commits } = historyOf(repository);
			const byHash = new Map(commits.map(commit => [commit.hash, commit]));
			const reach = (from: readonly MockCommit[]) => {
				const seen = new Set<string>();
				const next = from.map(commit => commit.hash);
				for (let hash = next.pop(); hash !== undefined; hash = next.pop()) {
					const commit = byHash.get(hash);
					if (seen.has(hash) || !commit) continue;
					seen.add(hash);
					next.push(...commit.parents);
				}
				return seen;
			};
			const tip = commits.find(commit => commit.branches?.includes(branch)) ?? null;
			const held = reach(commits.filter(commit => commit.branches?.some(name => name !== branch) || commit.remotes?.length || commit.tags?.length));
			const own = tip === null ? new Set<string>() : reach([tip]);
			return { tip, lost: commits.filter(commit => own.has(commit.hash) && !held.has(commit.hash)) };
		},
		forgetBranch(repository, branch) {
			for (const commit of historyOf(repository).commits) {
				if (commit.branches) commit.branches = commit.branches.filter(name => name !== branch);
			}
		},
		setHistory(path, history) {
			histories.set(path, structuredClone(history));
		},
		historyRequests: () => structuredClone(asked),
		factsRequests: () => [...factsAsked],
		addStash(path, message, files = []) {
			const history = historyOf(path);
			const hash = mockHash(`${path} made ${stashesMade++}`);
			stashed.set(hash, structuredClone([...files]));
			const untracked = files.some(file => file.change.kind === "untracked") ? untrackedOf(hash) : null;
			const stashes = [{ index: 0, hash, message, at: now(), untracked }, ...(history.stashes ?? [])].map((stash, index) => ({ ...stash, index }));
			histories.set(path, { ...history, stashes });
		},
		stashesOf: path => ({
			hashes: (historyOf(path).stashes ?? []).map(stash => stash.hash),
			files: hash => structuredClone(stashed.get(hash) ?? []),
		}),
		dropStash(path, at) {
			const history = historyOf(path);
			const stashes = (history.stashes ?? []).filter(stash => stash.index !== at).map((stash, index) => ({ ...stash, index }));
			histories.set(path, { ...history, stashes });
		},
		async readCommitHistory(request) {
			asked.push(structuredClone(request));
			const problem = historyRequestProblem(request);
			if (problem !== null) return { outcome: "failed", message: `${problem} The history was not read.` };
			const found = listed(request.repository, request.worktree, "The history was not read.");
			if (!found.ok) return { outcome: found.outcome, message: found.message } as CommitHistoryResult;
			const history = historyOf(request.repository);
			const tips = request.tips ?? firstTips(history, request, found.worktree);
			if (tips.length === 0) return { outcome: "empty" };
			const head = headOf(history, found.worktree);
			const walked = reachable(history.commits, tips);
			const page = walked.slice(request.skip, request.skip + HISTORY_PAGE).map((commit): CommitSummary => ({
				hash: commit.hash, parents: [...commit.parents], author: commit.author, at: commit.at, subject: commit.subject,
				refs: refsOf(commit, found.worktree.branch, found.worktree.branch === null && commit === head),
			}));
			return { outcome: "read", commits: page, more: walked.length > request.skip + HISTORY_PAGE, tips: [...tips] };
		},
		async readCommitFiles(request) {
			if (!isCommitHash(request.commit)) return { outcome: "failed", message: "That is not a commit's full hash. Its files were not read." };
			const found = listed(request.repository, request.worktree, "Its files were not read.");
			if (!found.ok) return { outcome: found.outcome, message: found.message } as CommitFilesResult;
			const commit = commitOf(request.repository, request.commit);
			if (!commit) return { outcome: "failed", message: `fatal: bad object ${request.commit}` };
			return { outcome: "read", message: commit.message ?? commit.subject, files: structuredClone(filesOf(commit)), more: false };
		},
		async readCommitFileDiff(request) {
			const problem = isCommitHash(request.commit) ? commitFileProblem(request.file) : "That is not a commit's full hash.";
			if (problem !== null) return { outcome: "failed", message: `${problem} The diff was not read.` };
			const found = listed(request.repository, request.worktree, "The diff was not read.");
			if (!found.ok) return { outcome: found.outcome, message: found.message } as CommitFileDiffResult;
			const commit = commitOf(request.repository, request.commit);
			const file = commit && filesOf(commit).find(candidate => candidate.path === request.file.path);
			if (!commit || !file) return { outcome: "read", file: null, diff: { kind: "unchanged" } };
			if (commit.images?.[file.path] !== undefined) return { outcome: "read", file: null, diff: { kind: "binary" } };
			return { outcome: "read", file: null, diff: readDiffOutput(commit.patches?.[file.path] ?? patchOf(file, commit.subject), false) };
		},
		async readCommitImage(request) {
			const notRead = "The picture was not read.";
			const problem = isCommitHash(request.commit) ? commitFileProblem(request.file) : "That is not a commit's full hash.";
			if (problem !== null) return { outcome: "failed", message: `${problem} ${notRead}` };
			const found = listed(request.repository, request.worktree, notRead);
			if (!found.ok) return { outcome: found.outcome, message: found.message };
			const commit = commitOf(request.repository, request.commit);
			const file = commit && filesOf(commit).find(candidate => candidate.kind === request.file.kind && candidate.path === request.file.path && candidate.previousPath === request.file.previousPath);
			if (!commit || !file) return { outcome: "failed", message: `That is not a file the commit changed. ${notRead}` };
			if (!diffImageSides(file.kind).includes(request.side)) return { outcome: "absent" };
			return mockImage(file.path, commit.images?.[file.path]?.[request.side]);
		},
		async readLocalBranches(request) {
			const found = facts("readLocalBranches", request, "The branches were not read.");
			if (!found.ok) return found.refusal;
			const { history, worktrees, known } = found;
			const syncOf = (name: string) => worktrees.find(worktree => worktree.branch === name)?.sync ?? null;
			// One time for the whole read: branches with no commit of their own keep their order, as Git's do.
			const read = now();
			const tipAt = (name: string) => history.commits.find(commit => commit.branches?.includes(name))?.at ?? read;
			const local: LocalBranch[] = known.filter(branch => branch.kind === "local").map(({ selector: name }) => ({ name, sync: syncOf(name), at: tipAt(name) }));
			return { outcome: "read", branches: local.sort((one, other) => other.at - one.at) };
		},
		async readStashes(request) {
			const found = facts("readStashes", request, "The stashes were not read.");
			return found.ok ? { outcome: "read", stashes: structuredClone(found.history.stashes ?? []) } : found.refusal;
		},
		async readRemoteBranches(request) {
			const found = facts("readRemoteBranches", request, "The remote branches were not read.");
			if (!found.ok) return found.refusal;
			const listedRemotes = await remotes(request.repository);
			return { outcome: "read", remotes: parseRemoteBranches(refLines(found, now()), listedRemotes), fetchedAt: now() - 6 * 60_000 };
		},
		async readRepositoryCounts(request) {
			const found = facts("readRepositoryCounts", request, "The repository's counts were not read.");
			if (!found.ok) return found.refusal;
			const count = (kind: BranchSuggestion["kind"]) => found.known.filter(branch => branch.kind === kind).length;
			const tags = found.history.commits.reduce((sum, commit) => sum + (commit.tags?.length ?? 0), 0);
			return { outcome: "read", counts: { localBranches: count("local"), remoteBranches: count("remote"), tags, sizeKib: 18_432, fetchedAt: now() - 6 * 60_000 } };
		},
	};
}
