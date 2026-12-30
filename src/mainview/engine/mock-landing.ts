// The mock's landings (issue 1537): the steps the shared runner (../../shared/landing-runner.ts) takes, acted out over
// the sample worktrees, and the controls of that pretend world.
// tests/engine-contract/suites/landings.ts holds the two engines to the same answers.

import type { Engine } from "../../shared/engine";
import type { EmitEngineEvent } from "../../shared/engine-events";
import type { FinishTrouble } from "../../shared/landing-finish";
import type { LandedBranch, Landing, LandingConflict, LandingMergeAnswer, MergedFile, MergeInput, SetAside } from "../../shared/landing";
import { landingMergeSide } from "../../shared/landing-merge-side";
import { type CombineStep, type Combined, type LandingFacts, type LandingSteps, createLandingCore } from "../../shared/landing-runner";
import type { Repository, Worktree } from "../../shared/model";
import { mockHash } from "./mock-history";
import { mockPatch } from "./mock-patch";

export type LandingCapabilities = Pick<Engine, "planLanding" | "readLanding" | "startLanding" | "changeLanding" | "approveLanding" | "readLandingMerge" | "suggestLandingCheck" | "planLandingFinish" | "closeLandedPullRequests">;

/**
 * A conflict of the mock: the files Git cannot merge. A file with its texts here is merged by the real merge by
 * structure, which decides or refuses it; one without is refused.
 */
export type MockLandingConflict = LandingConflict & { texts?: MergeInput[] };

export interface LandingControls {
	/** The landing's pull request is merged, as on the host (issue 1552). */
	mergeLandingPullRequest(repository: string): void;
	/** Closing this branch's pull request fails with `reason`; null: it works again. */
	failLandedClose(branch: string, reason: string | null): void;
	/** The branch, or its pull request, got commits the mass-merge did not have. */
	moveLandedBranch(repository: string, branch: string, what?: "branch" | "pull-request"): void;
	/** Which branches Git cannot merge by itself (`with` null: with main). */
	setLandingConflicts(repository: string, conflicts: MockLandingConflict[]): void;
	/** The check command `suggestLandingCheck` answers for a repository; "bun run test" without this. */
	setLandingCheckSuggestion(repository: string, check: string | null): void;
	/**
	 * The check fails while `branch` is in the combination with all of `together`. Null: nothing breaks it any more.
	 * As in the app, what a landing already combined or checked is not done again: this and the conflicts reach a
	 * stopped landing only for what it has not tried.
	 */
	breakLanding(repository: string, branch: string | null, together?: string[]): void;
	/** The next check fails once, as a flaky test does: it passes when run again. */
	failLandingCheckOnce(repository: string): void;
	/** Main gets a commit, as when a teammate's pull request is merged. */
	moveLandingMain(repository: string): void;
	/** Wait before each stage until `stepLanding`, or run through again. */
	holdLanding(held: boolean): void;
	/** Let a held landing go one stage on. Resolves when it waits again or has ended. */
	stepLanding(repository: string): Promise<void>;
	/** Resolves when the landing runs no more, or, while held, waits for a step. */
	landingSettled(repository: string): Promise<void>;
}

export interface MockLandingOptions {
	/** A repository of the pretend list, as it is read. */
	repository(path: string): Repository | undefined;
	/** Its local branches by name. */
	branches(repository: Repository): string[];
	/** The mock's own `newWorktree` and `createPullRequest`, standing in for Timber. */
	create: Engine["newWorktree"];
	pullRequest: Engine["createPullRequest"];
	/** The mock's pull requests (issue 1552). */
	pullRequests: Engine["readPullRequests"];
	setPullRequestState(repository: string, number: number, state: "merged" | "closed"): void;
	emit: EmitEngineEvent;
	/** A repository's landing moved on. */
	moved?(repository: string): void;
	/** How long each stage takes. 0: it runs through at once. */
	stepMilliseconds: number;
}

/** What the controls made of a repository, and where its landing waits. */
interface World {
	conflicts: MockLandingConflict[];
	suggestion: string | null;
	breaks: { branch: string; together: string[] } | null;
	failOnce: boolean;
	mainMoves: number;
	/** Resolves at the next wait for a step. */
	rest: PromiseWithResolvers<void>;
	/** Set while a landing waits for a step. */
	step: (() => void) | null;
}

/** What the merge says of a file it does not merge by structure. */
const REFUSED_FILE = "Git's line rules find a conflict, and this kind of file is not merged by structure.";

function uncommittedIn(worktrees: readonly Worktree[], branch: string): string | null {
	const found = worktrees.find(worktree => worktree.branch === branch && worktree.changes.kind === "known" && worktree.changes.modified.length + worktree.changes.untracked.length > 0);
	return found?.path ?? null;
}

function mainBranchRef(repository: Repository): string | null {
	const primary = repository.worktrees.find(worktree => worktree.primary)?.branch;
	return repository.fallbackBase ?? (primary ? `refs/heads/${primary}` : null);
}

const headOf = (branch: string) => mockHash(`branch ${branch}`);

/** Why a chosen branch cannot take part, or null when it can. */
function unfit(repository: Repository, known: ReadonlySet<string>, mainRef: string, branch: string): SetAside["reason"] | null {
	if (!known.has(branch)) return { kind: "unreadable", why: "There is no local branch of this name" };
	const worktree = uncommittedIn(repository.worktrees, branch);
	if (worktree !== null) return { kind: "uncommitted", worktree };
	return mainRef.endsWith(`/${branch}`) ? { kind: "nothing-to-land" } : null;
}

/** The local branch a branch's worktree was started from, unless that is main. */
function startedFrom(repository: Repository, mainRef: string, branch: string): string | null {
	const base = repository.worktrees.find(worktree => worktree.branch === branch)?.base;
	if (base?.kind !== "assigned" || !base.ref.startsWith("refs/heads/")) return null;
	const from = base.ref.slice("refs/heads/".length);
	return mainRef.endsWith(`/${from}`) ? null : from;
}

/** The other chosen branches `branch` is built on: a worktree's saved base stands in for "holds its commits". */
function builtOn(repository: Repository, chosen: ReadonlySet<string>, mainRef: string, branch: string): string[] {
	const seen = new Set([branch]);
	for (let at = startedFrom(repository, mainRef, branch); at !== null && !seen.has(at); at = startedFrom(repository, mainRef, at)) seen.add(at);
	return [...seen].filter(name => name !== branch && chosen.has(name));
}

export function createMockLanding(options: MockLandingOptions): LandingCapabilities & LandingControls {
	const worlds = new Map<string, World>();
	const closeFailures = new Map<string, string>();
	/** What the controls moved, as `repository branch`. */
	const moved = { branch: new Set<string>(), "pull-request": new Set<string>() };
	/** Each repository's landing pull request, as last told. */
	const opened = new Map<string, number>();
	let held = false;
	let ids = 0;
	/** The texts of merged files, by the object names told for them. */
	const texts = new Map<string, string>();
	const keep = (text: string | null): string | null => {
		if (text === null) return null;
		const id = mockHash(`blob ${text}`);
		texts.set(id, text);
		return id;
	};
	/** The branches on each pretend commit; none on any other, as main's. */
	const onCommit = new Map<string, string[]>();

	const world = (path: string): World => {
		const found = worlds.get(path) ?? { conflicts: [], suggestion: "bun run test", breaks: null, failOnce: false, mainMoves: 0, rest: Promise.withResolvers<void>(), step: null };
		worlds.set(path, found);
		return found;
	};
	const listed = (path: string): Repository => {
		const repository = options.repository(path);
		if (repository === undefined) throw new Error(`${path} is not a repository in the app's list.`);
		return repository;
	};
	const mainAt = (path: string, ref: string) => mockHash(`${path} ${ref} ${world(path).mainMoves}`);

	/** Whether a conflict says this branch writes the file. */
	const touches = (path: string, branch: string, file: string): boolean =>
		world(path).conflicts.some(conflict => (conflict.branch === branch || conflict.with === branch) && conflict.files.includes(file));

	function readMerge(landing: Landing, landed: LandedBranch, file: MergedFile): LandingMergeAnswer {
		const textOf = (id: string | null) => (id === null ? null : texts.get(id)!);
		const base = textOf(file.objects.base);
		const side = (id: string | null) => {
			const text = textOf(id);
			return landingMergeSide(mockPatch(file.path, base, text ?? ""), text);
		};
		const before = landing.landed.slice(0, landing.landed.indexOf(landed));
		return {
			outcome: "read",
			oursFrom: before.filter(entry => entry.merged.some(other => other.path === file.path) || touches(landing.repository, entry.branch, file.path)).map(entry => entry.branch),
			ours: side(file.objects.ours),
			theirs: side(file.objects.theirs),
			result: side(file.objects.result),
		};
	}

	/** One stage's time: a step while held, else the pace. A stop ends either wait. */
	async function pause(path: string, signal: AbortSignal, milliseconds = options.stepMilliseconds): Promise<void> {
		signal.throwIfAborted();
		const state = world(path);
		const released = Promise.withResolvers<void>();
		const release = () => {
			if (state.step === release) {
				state.step = null;
				state.rest = Promise.withResolvers();
			}
			released.resolve();
		};
		signal.addEventListener("abort", release, { once: true });
		if (held) {
			state.step = release;
			state.rest.resolve();
		} else if (milliseconds > 0) setTimeout(release, milliseconds);
		else release();
		await released.promise;
		signal.removeEventListener("abort", release);
		signal.throwIfAborted();
	}

	function facts(repository: Repository, names: readonly string[], mainRef: string): LandingFacts {
		const known = new Set(options.branches(repository));
		const chosen = [...new Set(names)];
		const setAside: SetAside[] = chosen.flatMap(branch => {
			const reason = unfit(repository, known, mainRef, branch);
			return reason === null ? [] : [{ branch, reason }];
		});
		const taking = chosen.filter(name => !setAside.some(entry => entry.branch === name));
		const conflicts = world(repository.path).conflicts
			.filter(conflict => taking.includes(conflict.branch) && (conflict.with === null || taking.includes(conflict.with)))
			.map(({ branch, with: other, files }) => ({ branch, with: other, files }));
		const existing = chosen.filter(name => known.has(name));
		const among = new Set(existing);
		return {
			branches: existing.map(name => ({ name, head: headOf(name) })),
			taking,
			conflicts,
			setAside,
			builtOn: Object.fromEntries(existing.map(name => [name, builtOn(repository, among, mainRef, name)])),
		};
	}

	/** The conflicted files `branch` meets when it lands after `before`, with their texts where the mock was given them. */
	function meeting(path: string, branch: string, before: readonly string[]): { file: string; input: MergeInput | undefined }[] {
		const meets = (conflict: LandingConflict) => (conflict.branch === branch && (conflict.with === null || before.includes(conflict.with)))
			|| (conflict.with === branch && before.includes(conflict.branch));
		const found = world(path).conflicts.filter(meets).flatMap(conflict => conflict.files.map(file => ({ file, input: conflict.texts?.find(text => text.path === file) })));
		return found.filter(({ file }, at) => found.findIndex(other => other.file === file) === at);
	}

	/** The files merged for one branch, or the first the merge refuses. */
	async function decide(files: ReturnType<typeof meeting>): Promise<MergedFile[] | { file: string; why: string }> {
		const merged: MergedFile[] = [];
		for (const { file, input } of files) {
			if (input === undefined) return { file, why: REFUSED_FILE };
			// Loaded when a mock landing first merges: its parsers are no part of the window's start.
			const { mergeFile } = await import("../../shared/structural-merge");
			const answer = mergeFile(input);
			if (!answer.ok) return { file, why: answer.reason };
			const objects = { base: keep(input.base), ours: keep(input.ours), theirs: keep(input.theirs), result: keep(answer.text) };
			merged.push({ path: file, rules: answer.rules, objects });
		}
		return merged;
	}

	/** One branch after those on `tip`: its commit, or why the merge refused it. */
	async function combine({ landing, branch, tip, signal }: CombineStep): Promise<Combined> {
		// A combination that is shown shares a stage's time out over its branches; a search's trial takes none.
		if (landing.phase === "combining") await pause(landing.repository, signal, options.stepMilliseconds / landing.order.length);
		const before = onCommit.get(tip) ?? [];
		const merged = await decide(meeting(landing.repository, branch, before));
		if (!Array.isArray(merged)) return { kind: "refused", ...merged };
		const commit = mockHash(`${tip} ${branch}`);
		onCommit.set(commit, [...before, branch]);
		return { kind: "landed", landed: { branch, commit, merged } };
	}

	async function check(landing: Landing, commit: string, signal: AbortSignal): Promise<{ passed: boolean; output: string }> {
		await pause(landing.repository, signal);
		const state = world(landing.repository);
		const names = onCommit.get(commit) ?? [];
		const flaked = state.failOnce;
		state.failOnce = false;
		const broken = state.breaks !== null && [state.breaks.branch, ...state.breaks.together].every(name => names.includes(name));
		return { passed: !flaked && !broken, output: `1 test failed${names.length === 0 ? "" : ` with ${names.join(", ")}`}` };
	}

	/** What became of a branch of a merged landing since it was landed, as far as the mock can tell. */
	function finishTrouble(repository: Repository, own: boolean, branch: string): FinishTrouble | null {
		if (!own && !options.branches(repository).includes(branch)) return "gone";
		if (moved.branch.has(`${repository.path} ${branch}`)) return "moved";
		return uncommittedIn(repository.worktrees, branch) === null ? null : "uncommitted";
	}

	/** The pretend world's answers: the worktree is fine, main did not move, and setup passes. */
	const steps: LandingSteps = {
		repository: async path => options.repository(path) ?? null,
		heads: async path => new Map(options.branches(listed(path)).map(name => [name, headOf(name)])),
		async mainNow(repository) {
			const ref = mainBranchRef(repository);
			return ref === null ? null : { ref, commit: mainAt(repository.path, ref) };
		},
		whereIsMain: async (path, ref) => mainAt(path, ref),
		async takenNames(path) {
			const taken = new Set(options.branches(listed(path)));
			return name => taken.has(name);
		},
		async plan(repository, names, main, signal) {
			if (signal !== undefined) await pause(repository.path, signal);
			return facts(listed(repository.path), names, main.ref);
		},
		combine,
		content: async (_repository, commit) => commit,
		commitAt: async () => null,
		trouble: async () => null,
		move: async () => null,
		check,
		async create(request, signal) {
			await pause(request.repository, signal);
			const made = await options.create(request);
			if (made.outcome === "succeeded") options.emit("repositoryChanged", request.repository);
			return made;
		},
		pullRequest: request => options.pullRequest(request),
		setUp: async () => null,
		readMerge: async (landing, landed, file) => readMerge(landing, landed, file),
		pullRequests: repository => options.pullRequests(repository),
		finishFacts: async ({ landing }, repository) => ({
			worktreeOf: branch => repository.worktrees.find(worktree => worktree.branch === branch)?.path ?? null,
			trouble: branch => finishTrouble(repository, branch === landing.branch, branch),
			// The sample pull requests have made-up heads: only the control moves one.
			sameHead: branch => !moved["pull-request"].has(`${repository.path} ${branch}`),
		}),
		async closePullRequest(repository, branch, number) {
			const why = closeFailures.get(branch);
			if (why !== undefined) return why;
			options.setPullRequestState(repository, number, "closed");
			return null;
		},
	};

	const runner = createLandingCore({
		steps,
		// A mock lasts as long as its page: nothing is loaded again.
		store: { load: () => [], save: () => {} },
		changed(landing, repository) {
			if (landing?.pullRequest) opened.set(repository, landing.pullRequest.number);
			else opened.delete(repository);
			options.emit("landingChanged", { repository, landing });
			options.moved?.(repository);
		},
		newId: () => `mock-landing-${++ids}`,
	});
	/** Resolves when the landing waits for a step, or runs no more. */
	const rests = (repository: string) => Promise.race([world(repository).rest.promise, runner.settled(repository)]);

	return {
		planLanding: runner.plan,
		readLanding: runner.read,
		startLanding: runner.start,
		changeLanding: runner.change,
		approveLanding: runner.approve,
		readLandingMerge: runner.readMerge,
		planLandingFinish: runner.planFinish,
		closeLandedPullRequests: runner.closeLanded,
		mergeLandingPullRequest(repository) {
			const number = opened.get(repository);
			if (number !== undefined) options.setPullRequestState(repository, number, "merged");
		},
		failLandedClose(branch, reason) {
			if (reason === null) closeFailures.delete(branch);
			else closeFailures.set(branch, reason);
		},
		moveLandedBranch(repository, branch, what = "branch") {
			moved[what].add(`${repository} ${branch}`);
		},
		async suggestLandingCheck(repository) {
			return options.repository(repository) === undefined ? null : world(repository).suggestion;
		},
		setLandingCheckSuggestion(repository, check) {
			world(repository).suggestion = check;
		},
		setLandingConflicts(repository, conflicts) {
			world(repository).conflicts = structuredClone(conflicts);
		},
		breakLanding(repository, branch, together = []) {
			world(repository).breaks = branch === null ? null : { branch, together: [...together] };
		},
		failLandingCheckOnce(repository) {
			world(repository).failOnce = true;
		},
		moveLandingMain(repository) {
			world(repository).mainMoves += 1;
		},
		holdLanding(next) {
			held = next;
			if (!next) for (const state of worlds.values()) state.step?.();
		},
		async stepLanding(repository) {
			await rests(repository);
			const release = world(repository).step;
			if (release === null) return;
			release();
			await rests(repository);
		},
		landingSettled: rests,
	};
}
