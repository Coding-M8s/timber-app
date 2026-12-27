import {
	NOTHING_RUN, otherKeptRefusal, type Arena, type ArenaAttempt, type ArenaGroup, type ArenaLaunch, type ArenaList, type ArenaModelList, type ArenaPreset, type ArenaToolList, OLDER_ARENA_TOOLS, type InspectedAttempt, TASK_FILE_PLACEHOLDER, arenaNewArguments, arenaOf, arenaPickArguments,
	type NewArenaRequest, type PickArenaRequest, type PickArenaResult, isArenaName, isAttemptLabel, newArenaProblem, readNewArenaResult, readPickArenaResult,
} from "../../shared/arenas";
import { AGENTS } from "../../shared/agent-registry";
import type { Engine } from "../../shared/engine";
import type { IssueLink, Repository, TimberStatus } from "../../shared/model";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand, readTimberResult } from "../../shared/timber-result";
import { sampleIssueLink } from "./mock-issue-lists";

/** The part of the engine about arenas. */
export type ArenaCapabilities = Pick<Engine, "listArenas" | "listArenaPresets" | "listArenaTools" | "listArenaModels" | "inspectArena" | "newArena" | "pickArena">;

/**
 * How an acted create or pick ends: as asked ("works"), with setup that
 * fails at the first attempt ("setup-fails"), or with the last loser kept by
 * Timber ("keeps").
 */
export const ARENA_ENDINGS = ["works", "setup-fails", "keeps"] as const;
export type ArenaEnding = typeof ARENA_ENDINGS[number];

export interface ArenaControls {
	/** Decide what the arenas of one repository answer from now on, or null for the sample. */
	setArenas(repository: string, list: ArenaList | null): void;
	/** Decide the saved arena presets of a repository. */
	setArenaPresets(repository: string, presets: ArenaPreset[]): void;
	/** Decide what `timber __app-arena tools` answers from now on, or null for the sample, a Timber that lists every tool. */
	setArenaTools(list: ArenaToolList | null): void;
	/** Decide what `timber __app-arena models <tool>` answers for one tool from now on, or null for the sample. */
	setArenaModels(tool: string, list: ArenaModelList | null): void;
	/** Decide how creates and picks end from now on. "works" at the start. */
	endArenaCommands(ending: ArenaEnding): void;
	/** Act a Timber whose pick has `--take-name` (true at the start), or the released 0.3.0, which has none. */
	setArenaTakesName(takes: boolean): void;
	/** What the last create was asked, for tests: the command shown, and the task as Timber would get it in its file. */
	lastArenaTask(): { command: string; task: string } | null;
	/** What Timber would say an attempt's agent runs, as `__app-arena launch` (see ./mock-terminals.ts). */
	arenaLaunch(repository: string, worktree: string, arena: string, attempt: string): ArenaLaunch;
}

/** A repository named here acts out a Timber without arenas for apps; any other starts with none. */
export const sampleArenas: Readonly<Record<string, ArenaList>> = {
	"/work/billing": { state: "unsupported" },
};

interface MockArenaOptions {
	/** The repository in the list with this primary checkout, there on disk, or undefined. */
	listed: (path: string) => Repository | undefined;
	timber: () => TimberStatus;
	/** Add an attempt's worktree to the pretend disk, as Timber would, linked to the issue an issue selector named. */
	addWorktree: (repository: string, path: string, branch: string, issue: Extract<IssueLink, { kind: "linked" }> | null) => void;
	/** Remove a worktree from the pretend disk, as pick would. */
	removeWorktree: (repository: string, path: string) => void;
	/** End the app's sessions in these folders, as the main process does before a pick, and answer the names of those still running. */
	endSessionsIn: (paths: readonly string[]) => Promise<string[]>;
	/** The names of the app's sessions still running in these folders. */
	runningIn: (paths: readonly string[]) => Promise<string[]>;
	/** Whether a branch of this name is in the repository, as a winner taking the arena's name must not find. */
	hasBranch: (repository: string, branch: string) => boolean;
	/** How long a create or pick takes. */
	delay: () => number;
}

/**
 * What a Timber with every native tool lists, as `timber __app-arena tools`
 * printed it in Timber 0.5.2, without Gemini CLI, which the app no longer
 * offers (issue 1061): the registry's agents, one of which (Amp) ends
 * after its task, and Antigravity CLI last, with effort.
 */
export const sampleArenaTools: ArenaToolList = {
	state: "listed",
	tools: [
		...["codex", "claude", "cursor"].map(tool => ({ tool, effort: true, interactive: true })),
		...["grok", "opencode", "copilot", "qwen"].map(tool => ({ tool, effort: false, interactive: true })),
		{ tool: "amp", effort: false, interactive: false },
		{ tool: "pi", effort: false, interactive: true },
		{ tool: "antigravity", effort: true, interactive: true },
	],
};

/**
 * What `timber __app-arena models <tool>` lists for each tool with
 * discovery, shaped as Timber 0.3.0 printed it: Codex from its cache,
 * Claude's aliases with Timber's advice about effort, a few of Cursor's
 * many, and a few of Antigravity CLI's, as Timber 0.5.2 printed them. Any
 * other tool lists none.
 */
export const sampleArenaModels: Readonly<Record<string, ArenaModelList>> = {
	codex: {
		state: "listed",
		models: ["gpt-5.3-codex", "gpt-5.3-codex-spark", "gpt-5.2", "gpt-5.1-codex-max", "gpt-5.1-codex-mini"].map(value => ({ value, label: `${value.replace(/^gpt/, "GPT").replace(/-codex/, " Codex")} (${value})`, efforts: ["low", "medium", "high", "xhigh"] })),
		warning: null,
	},
	claude: {
		state: "listed",
		models: ["sonnet", "opus", "haiku"].map(value => ({ value, label: `${value} (native alias; account availability checked by Claude)` })),
		warning: "Claude model-specific effort capabilities are unavailable. Use native effort defaults; select effort inside Claude when supported.",
	},
	cursor: {
		state: "listed",
		models: [
			{ value: "auto", label: "Auto (default) (auto)" },
			{ value: "gpt-5.3-codex", label: "Codex 5.3 (gpt-5.3-codex)" },
			{ value: "gpt-5.3-codex-high", label: "Codex 5.3 High (gpt-5.3-codex-high)", efforts: ["high"] },
			{ value: "sonnet-4.5", label: "Claude 4.5 Sonnet (sonnet-4.5)" },
			{ value: "sonnet-4.5-thinking", label: "Claude 4.5 Sonnet Thinking (sonnet-4.5-thinking)" },
			{ value: "composer-1", label: "Composer 1 (composer-1)" },
		],
		warning: null,
	},
	antigravity: {
		state: "listed",
		models: [
			{ value: "gemini-4-neon-high", label: "Gemini 4 Neon (High) (gemini-4-neon-high)", efforts: ["high"] },
			{ value: "gemini-4-carbon-medium", label: "Gemini 4 Carbon (Medium) (gemini-4-carbon-medium)", efforts: ["medium"] },
			{ value: "gemini-pro-orchestrator", label: "Orchestrator (Carbon) (gemini-pro-orchestrator)" },
			{ value: "claude-sonnet-5-5-high", label: "Claude Sonnet 5.5 (High) (claude-sonnet-5-5-high)", efforts: ["high"] },
		],
		warning: null,
	},
};

const COMMIT = "2222222222222222222222222222222222222222";
/** The program Timber starts for each tool: the registry agent's own executable, as Timber's table has it. */
const PROGRAMS: Record<string, string> = {
	...Object.fromEntries(AGENTS.flatMap(agent => agent.arenaTool === null ? [] : [[agent.arenaTool, agent.executables[0]!]])),
	wrapper: "/usr/local/bin/arena-wrapper",
};

/** What the mock's arenas keep between calls. */
interface ArenaState {
	options: MockArenaOptions;
	lists: Map<string, ArenaList>;
	presets: Map<string, ArenaPreset[]>;
	ending: ArenaEnding;
	tools: ArenaToolList;
	models: Map<string, ArenaModelList>;
	lastTask: { command: string; task: string } | null;
	takesName: boolean;
}

type ArenaAnswer<K extends keyof ArenaCapabilities> = ReturnType<ArenaCapabilities[K]>;
type ReadArena = Extract<Arena, { outcome: "read" }>;

function listOf(state: ArenaState, path: string): ArenaList {
	if (!state.lists.has(path)) state.lists.set(path, structuredClone(sampleArenas[path] ?? { state: "listed", arenas: [] }));
	return state.lists.get(path)!;
}

function problemOf(state: ArenaState, repository: string): string | null {
	if (!state.options.listed(repository)) return `${repository} is not a repository in the app's list.`;
	return state.options.timber().state === "ready" ? null : "Timber is not ready.";
}

async function wait(state: ArenaState) {
	const milliseconds = state.options.delay();
	if (milliseconds > 0) await new Promise(resolve => setTimeout(resolve, milliseconds));
}

const notRun = (diagnostic: string) => ({ outcome: "failed" as const, ran: false, failure: { command: null, diagnostic: `${diagnostic} ${NOTHING_RUN}`, output: null } });
const envelope = (command: "arena-new" | "arena-pick", repository: string, diagnostic: string | null, fields: object) => JSON.stringify({
	schemaVersion: 1, command, outcome: diagnostic === null ? "succeeded" : "failed", exitCode: diagnostic === null ? 0 : 1,
	repository: { commonGitDir: `${repository}/.git`, primaryWorktreeRoot: repository, currentWorktreeRoot: repository },
	worktree: null, materialized: false, diagnostic, ...fields,
});

/** Pretend counts for an attempt: the first of each arena did the most. */
export const comparisonOf = (index: number) => ({
	commits: index === 0 ? 2 : index % 2,
	committed: { files: 3 - Math.min(index, 2), insertions: 40 - index * 7, deletions: 5 + index },
	uncommitted: { files: index % 2, insertions: index % 2 ? 4 : 0, deletions: 0 },
	untracked: index === 1 ? 2 : 0,
	ignored: 0,
});

/** One attempt as inspect compares it: a removed one has no counts. */
export function inspectedAttempt(attempt: ArenaAttempt, index: number): InspectedAttempt {
	const removed = attempt.git === "missing";
	return {
		label: attempt.label, tool: attempt.tool, preset: attempt.preset, model: attempt.model, effort: attempt.effort, branch: attempt.branch, path: attempt.path,
		state: attempt.state, stage: attempt.stage, removed, archiveRef: attempt.archive?.ref ?? null,
		comparison: removed ? null : comparisonOf(index), reason: removed ? "The attempt's worktree was removed." : null,
	};
}

/** The arena name Timber makes of what was typed: a ticket key in lowercase, an issue selector as its key, anything else as it is. */
export function arenaNameOf(typed: string): string {
	const selected = /^(github|jira|linear):(.+)$/.exec(typed);
	if (selected !== null) return selected[1] === "github" ? `gh-${selected[2]}` : selected[2]!.toLowerCase();
	return /^[A-Z][A-Z0-9]*-\d+$/.test(typed) ? typed.toLowerCase() : typed;
}

/** Why Timber would refuse a create once it reads it, in its words, or null when it makes the arena. */
export function newArenaRefusal(list: ArenaList, typed: string, arenaName: string, groups: readonly ArenaGroup[], tools: ArenaToolList): string | null {
	if (!isArenaName(arenaName)) return `Invalid arena name: ${typed}. Use lowercase letters, digits, - and _.`;
	// As Timber does, in its words, a tool it does not run natively, or an effort for one that takes none, is refused before anything is made.
	const native = tools.state === "listed" ? tools.tools : OLDER_ARENA_TOOLS;
	const runs = [...native.map(entry => entry.tool), "manual"];
	if (groups.some(group => group.kind === "tool" && !runs.includes(group.tool))) return `No matching agent tool. Choices: ${runs.join(", ")}.`;
	const effortless = groups.find(group => group.kind === "tool" && group.effort !== null && native.some(entry => entry.tool === group.tool && !entry.effort));
	if (effortless?.kind === "tool") return `${AGENTS.find(agent => agent.arenaTool === effortless.tool)?.name ?? effortless.tool} effort is not supported in arena; use its native default.`;
	// A model in a form the tool refuses, as Timber 0.5.1 checks Amp's: provider/name.
	for (const group of groups) {
		if (group.kind !== "tool" || group.model === null) continue;
		const agent = AGENTS.find(candidate => candidate.arenaTool === group.tool);
		const example = agent?.arenaModelExample;
		if (agent && example?.required && !/^[^/\s]+\/\S+$/u.test(group.model.trim())) return `${agent.name} models are written provider/name, such as ${example.model}.`;
	}
	if (list.state === "listed" && arenaOf(list, arenaName)) return "Arena already exists; inspect its retained state or choose another name.";
	return null;
}

/** One attempt a create makes from a group, under its label. A preset's tool is the saved preset's, or the wrapper. */
export function newAttempt(group: ArenaGroup, label: string, arenaName: string, repository: string, saved: readonly ArenaPreset[] | undefined): ArenaAttempt {
	const preset = group.kind === "preset" ? group.preset : group.tool;
	const tool = group.kind === "preset" ? (saved?.find(candidate => candidate.name === preset)?.tool ?? "wrapper") : group.tool;
	return {
		label, tool, preset, model: group.kind === "tool" ? group.model : null, effort: group.kind === "tool" ? group.effort : null,
		branch: `arena/${arenaName}/${label}`, path: `${repository}-worktrees/arena-${arenaName}-${label}`,
		state: "prepared" as const, stage: "ready", git: "ok" as const, archive: null,
	};
}

/** The attempts a create makes, each preset or tool numbered from 1 in its label. */
export function newAttempts(groups: readonly ArenaGroup[], arenaName: string, repository: string, saved: readonly ArenaPreset[] | undefined): ArenaAttempt[] {
	const counts = new Map<string, number>();
	return groups.flatMap(group => Array.from({ length: group.runs }, () => {
		const preset = group.kind === "preset" ? group.preset : group.tool;
		const number = (counts.get(preset) ?? 0) + 1;
		counts.set(preset, number);
		return newAttempt(group, `${preset}-${number}`, arenaName, repository, saved);
	}));
}

/** The attempts as a setup that fails at the first leaves them: that one failed, and none after it. */
export function failedAtSetup(attempts: readonly ArenaAttempt[]): ArenaAttempt[] {
	return [{ ...attempts[0]!, state: "setup-failed", stage: "failed" }];
}

/** The base every attempt starts from: the branch asked for, or main. */
export const arenaBaseRef = (base: string | null) => ({ ref: base === null ? "refs/heads/main" : `refs/heads/${base.trim()}`, commit: COMMIT });

/** What Timber's record of a create says about it. */
export function newArenaReport(arenaName: string, baseRef: { ref: string; commit: string }, attempts: readonly ArenaAttempt[], failing: boolean) {
	return {
		name: arenaName, id: "00000000-0000-4000-8000-000000000000", base: baseRef,
		failure: failing ? { stage: "setup", attempt: attempts[0]!.label } : null,
		attempts: attempts.map(attempt => ({
			label: attempt.label, tool: attempt.tool, preset: attempt.preset, model: attempt.model, effort: attempt.effort, branch: attempt.branch, path: attempt.path,
			created: true, stage: attempt.stage, failedStage: failing ? "setup" : null,
		})),
	};
}

/** A create's answer, read with the same code as the real one's from the record Timber would write. */
function newArenaEnded(command: string, repository: string, diagnostic: string | null, fields: object) {
	const exitCode = diagnostic === null ? 0 : 1;
	return readNewArenaResult({ command, result: readTimberResult("arena-new", envelope("arena-new", repository, diagnostic, fields), exitCode), output: { text: "", truncated: false } });
}

/**
 * What pick does to each attempt: the winner wins, one already gone stays
 * gone, `kept` is kept by Timber, and the rest are removed, archived first
 * when they hold work.
 */
export function pickOutcomes(found: ReadArena, winner: string, kept: ArenaAttempt | undefined, arena: string) {
	return found.attempts.map((attempt, index) => {
		if (attempt.label === winner) return { label: attempt.label, outcome: "winner", archiveRef: null, reason: null };
		if (attempt.git !== "ok") return { label: attempt.label, outcome: "already-removed", archiveRef: attempt.archive?.ref ?? null, reason: null };
		if (attempt === kept) return { label: attempt.label, outcome: "kept", archiveRef: null, reason: "Arena attempt identity is missing, stale, or replaced; inspect Git worktrees and private markers. Nothing was recreated." };
		const archived = comparisonOf(index).commits > 0 || comparisonOf(index).untracked > 0;
		return { label: attempt.label, outcome: archived ? "archived" : "removed", archiveRef: archived ? `refs/timber/arena/${arena}/${attempt.label}` : null, reason: null };
	});
}

type PickOutcome = ReturnType<typeof pickOutcomes>[number];

/** Write what pick did into the listed arena and the pretend disk. */
function applyPick(state: ArenaState, repository: string, found: ReadArena, outcomes: readonly PickOutcome[]) {
	for (const attempt of found.attempts) {
		const outcome = outcomes.find(candidate => candidate.label === attempt.label)!;
		if (outcome.outcome === "removed" || outcome.outcome === "archived") {
			state.options.removeWorktree(repository, attempt.path);
			attempt.git = "missing";
		}
		if (outcome.outcome === "winner") attempt.state = "picked";
		if (outcome.outcome === "archived") {
			attempt.state = "archived";
			attempt.archive = { ref: outcome.archiveRef!, commit: COMMIT, present: true };
		}
	}
}

async function listArenas(state: ArenaState, repository: string): ArenaAnswer<"listArenas"> {
	const problem = problemOf(state, repository);
	if (problem) return { state: "failed", message: problem };
	return structuredClone(listOf(state, repository));
}

async function listArenaPresets(state: ArenaState, repository: string): ArenaAnswer<"listArenaPresets"> {
	const problem = problemOf(state, repository);
	if (problem) return { ok: false, message: problem };
	return { ok: true, presets: structuredClone(state.presets.get(repository) ?? []) };
}

async function listArenaTools(state: ArenaState, repository: string): ArenaAnswer<"listArenaTools"> {
	const problem = problemOf(state, repository);
	if (problem) return { state: "failed", message: problem };
	// A Timber without arenas for apps has no tools action either.
	if (listOf(state, repository).state === "unsupported") return { state: "older" };
	return structuredClone(state.tools);
}

async function listArenaModels(state: ArenaState, { repository, tool }: Parameters<ArenaCapabilities["listArenaModels"]>[0]): ArenaAnswer<"listArenaModels"> {
	const problem = problemOf(state, repository);
	if (problem) return { state: "failed", message: problem };
	await wait(state);
	// A Timber that lists no tools has no models action either, and one that does not know the tool exits 1 with nothing printed.
	if (listOf(state, repository).state === "unsupported" || state.tools.state !== "listed") return { state: "none" };
	if (!state.tools.tools.some(entry => entry.tool === tool)) return { state: "none" };
	return structuredClone(state.models.get(tool) ?? sampleArenaModels[tool] ?? { state: "listed", models: [], warning: null });
}

async function inspectArena(state: ArenaState, { repository, arena }: Parameters<ArenaCapabilities["inspectArena"]>[0]): ArenaAnswer<"inspectArena"> {
	const problem = problemOf(state, repository);
	if (problem) return { state: "failed", message: problem };
	const list = listOf(state, repository);
	if (list.state === "unsupported") return { state: "unsupported" };
	const found = arenaOf(list, arena);
	if (found === null || found.outcome !== "read") return { state: "failed", message: `timber arena pick ${arena} --inspect --json could not compare the attempts: Arena ${arena} was not found.` };
	return { state: "inspected", arena, base: found.base, winner: found.winner, attempts: found.attempts.map(inspectedAttempt), takesName: state.takesName };
}

async function newArena(state: ArenaState, request: NewArenaRequest): ArenaAnswer<"newArena"> {
	const { repository, name, task, groups, base } = request;
	const problem = newArenaProblem({ name, task, groups, base }) ?? problemOf(state, repository);
	if (problem) return { ...notRun(problem), arena: null };
	await wait(state);
	const command = describeTimberCommand(arenaNewArguments({ name, groups, base }, TASK_FILE_PLACEHOLDER, RESULT_FILE_PLACEHOLDER));
	state.lastTask = { command, task };
	const list = listOf(state, repository);
	const typed = name.trim();
	const arenaName = arenaNameOf(typed);
	if (list.state === "unsupported") return { ...notRun("The Timber found has no arenas for apps."), arena: null };
	const refusal = newArenaRefusal(list, typed, arenaName, groups, state.tools);
	if (refusal !== null) return newArenaEnded(command, repository, refusal, {});

	const made = newAttempts(groups, arenaName, repository, state.presets.get(repository));
	const failing = state.ending === "setup-fails";
	const attempts = failing ? failedAtSetup(made) : made;
	const issue = /^(github|jira|linear):/.test(typed) ? sampleIssueLink(typed) : null;
	for (const attempt of attempts) state.options.addWorktree(repository, attempt.path, attempt.branch, issue);
	const baseRef = arenaBaseRef(base);
	if (list.state === "listed") {
		list.arenas = [...list.arenas, { name: arenaName, outcome: "read" as const, base: baseRef, createdAt: new Date().toISOString(), ticket: arenaName === typed ? null : typed, active: false, winner: null, attempts }]
			.sort((one, other) => one.name.localeCompare(other.name));
	}
	const report = newArenaReport(arenaName, baseRef, attempts, failing);
	return newArenaEnded(command, repository, failing ? "Command returned a nonzero exit status; reconcile the worktree inventory before retrying." : null, { arenaNew: report });
}

/** The folder `timber new <arena>` would plan beside an attempt's: the arena's name in the same folder of worktrees. */
const namedPath = (attemptPath: string, arena: string) => `${attemptPath.slice(0, attemptPath.lastIndexOf("/"))}/${arena}`;

/** Before a pick that takes the arena's name changes anything, as the main process and Timber check: why it cannot, or null. */
async function renameProblem(state: ArenaState, found: ReadArena, winner: string): Promise<string | null> {
	if (!state.takesName) return `The Timber found cannot give ${winner} the arena's name. Update Timber, then keep ${winner} again.`;
	const chosen = found.attempts.find(attempt => attempt.label === winner)!;
	const running = await state.options.runningIn([chosen.path]);
	if (running.length > 0) return `These sessions in ${winner} still run: ${running.join(", ")}. Close them, then keep ${winner} again.`;
	return null;
}

/** Move the winner to the arena's name, as `--take-name` does once the others are gone, and say where it went. */
function takeName(state: ArenaState, repository: string, found: ReadArena, arena: string, winner: string) {
	const chosen = found.attempts.find(attempt => attempt.label === winner)!;
	if (chosen.branch === arena) return { fromBranch: arena, toBranch: arena, fromPath: chosen.path, toPath: chosen.path };
	const rename = { fromBranch: chosen.branch, toBranch: arena, fromPath: chosen.path, toPath: namedPath(chosen.path, arena) };
	// The folder moves with its link.
	const link = state.options.listed(repository)?.worktrees.find(worktree => worktree.path === chosen.path)?.issue;
	state.options.removeWorktree(repository, chosen.path);
	state.options.addWorktree(repository, rename.toPath, arena, link?.kind === "linked" ? link : null);
	chosen.branch = arena;
	chosen.path = rename.toPath;
	return rename;
}

/** The arena a pick names, read as the main process reads the list, or why there is none to pick in. */
function arenaToPick(state: ArenaState, { repository, arena, winner }: PickArenaRequest): ReadArena | string {
	if (!isArenaName(arena) || !isAttemptLabel(winner)) return "The request for timber arena pick is not complete.";
	const problem = problemOf(state, repository);
	if (problem) return problem;
	const found = arenaOf(listOf(state, repository), arena);
	if (found === null || found.outcome !== "read") return `Timber lists no arena called ${arena}.`;
	const kept = otherKeptRefusal(found.winner, winner);
	if (kept !== null) return kept;
	return found.attempts.some(attempt => attempt.label === winner) ? found : `Timber lists no attempt ${winner} in arena ${arena}.`;
}

/** What the main process checks before a pick runs: the arena it names, and every session in the others ended. Why not, or the arena. */
async function checkPick(state: ArenaState, request: PickArenaRequest): Promise<{ refused: string } | { found: ReadArena }> {
	const { winner } = request;
	const found = arenaToPick(state, request);
	if (typeof found === "string") return { refused: found };
	const renaming = request.takeName === true ? await renameProblem(state, found, winner) : null;
	if (renaming !== null) return { refused: renaming };
	const running = await state.options.endSessionsIn(found.attempts.filter(attempt => attempt.label !== winner).map(attempt => attempt.path));
	if (running.length > 0) return { refused: `These sessions in the other attempts did not end: ${running.join(", ")}. Close them, then keep ${winner} again.` };
	return { found };
}

/** Whether a branch other than the winner's own already has the arena's name. */
function nameTaken(state: ArenaState, { repository, arena, winner }: PickArenaRequest, found: ReadArena): boolean {
	return found.attempts.find(attempt => attempt.label === winner)!.branch !== arena && state.options.hasBranch(repository, arena);
}

/** The winner takes the arena's name only once every other attempt is gone; else why not. */
function renamed(state: ArenaState, { repository, arena, winner }: PickArenaRequest, found: ReadArena, kept: ArenaAttempt | undefined) {
	if (kept) return { rename: null, renameReason: `${kept.label} was kept, so ${winner} keeps its name. Fix the reason and keep ${winner} again.` };
	return { rename: takeName(state, repository, found, arena, winner), renameReason: null };
}

/** What pick does to the arena and the pretend disk, as Timber would, and the record it writes. */
function pickFound(state: ArenaState, request: PickArenaRequest, found: ReadArena): PickArenaResult {
	const { repository, arena, winner } = request;
	const renaming = request.takeName === true;
	const command = describeTimberCommand(arenaPickArguments({ arena, winner, takeName: renaming }, RESULT_FILE_PLACEHOLDER));
	const read = (text: string, exitCode: number) => readPickArenaResult({ command, result: readTimberResult("arena-pick", text, exitCode), output: { text: "", truncated: false } }, { arena, winner, takeName: renaming });
	// A taken name stops the whole pick before anything changes, as Timber checks first.
	if (renaming && nameTaken(state, request, found)) {
		return read(envelope("arena-pick", repository, `Branch ${arena} already exists. Use timber open instead. The winner cannot take the arena's name. Nothing was changed.`, {}), 1);
	}
	const losers = found.attempts.filter(attempt => attempt.label !== winner && attempt.git === "ok");
	const kept = state.ending === "keeps" ? losers.at(-1) : undefined;
	const outcomes = pickOutcomes(found, winner, kept, arena);
	applyPick(state, repository, found, outcomes);
	found.winner = winner;
	const { rename, renameReason } = renaming ? renamed(state, request, found, kept) : { rename: null, renameReason: null };
	const diagnostic = kept ? "Command returned a nonzero exit status; reconcile the worktree inventory before retrying." : null;
	const text = envelope("arena-pick", repository, diagnostic, { arenaPick: { name: arena, winner, attempts: outcomes, rename, renameReason } });
	return read(text, diagnostic === null ? 0 : 1);
}

async function pickArena(state: ArenaState, request: PickArenaRequest): ArenaAnswer<"pickArena"> {
	const checked = await checkPick(state, request);
	if ("refused" in checked) return { ...notRun(checked.refused), pick: null };
	await wait(state);
	return pickFound(state, request, checked.found);
}

/** What Timber would say an attempt's agent runs, as `__app-arena launch`. */
export function arenaLaunchOf(list: ArenaList | undefined, repository: string, worktree: string, arena: string, attempt: string): ArenaLaunch {
	const found = arenaOf(list, arena);
	const entry = found?.outcome === "read" ? found.attempts.find(candidate => candidate.label === attempt) : undefined;
	if (!entry) return { outcome: "failed", message: `No attempt "${attempt}" in arena ${arena}; use an exact label from __app-arena list. Nothing was started.` };
	if (entry.tool === "manual") return { outcome: "no-agent" };
	// As Timber does: a winner that took the arena's name opens as any worktree.
	if (entry.branch === arena) return { outcome: "failed", message: `Attempt ${attempt} took the arena's name ${arena}; open it like any other worktree. Nothing was started.` };
	const program = PROGRAMS[entry.tool] ?? entry.tool;
	const environment = { TIMBER_TASK_FILE: `${repository}/.git/timber/arenas/${arena}/task.txt`, TIMBER_ARENA: arena, TIMBER_ATTEMPT: attempt, TIMBER_REPO: repository, TIMBER_WORKTREE: worktree, TIMBER_BRANCH: entry.branch };
	return { outcome: "ready", argv: [program, ...(entry.model ? ["--model", entry.model] : []), environment.TIMBER_TASK_FILE], cwd: entry.path, environment, unset: ["TIMBER_TASK_ID", "TIMBER_WORKFLOW"] };
}

/**
 * Arenas acted out in memory, for the browser build and tests. As the main
 * process does, a repository must be in the list and Timber must be ready,
 * and pick first ends the sessions in the attempts it removes. Each create and
 * pick is written as Timber's record and read with the same code as the real
 * one. The task is kept only for `lastArenaTask`, never in a record.
 */
export function createMockArenas(options: MockArenaOptions): ArenaCapabilities & ArenaControls {
	const state: ArenaState = { options, lists: new Map(), presets: new Map(), ending: "works", tools: sampleArenaTools, models: new Map(), lastTask: null, takesName: true };
	return {
		listArenas: repository => listArenas(state, repository),
		listArenaPresets: repository => listArenaPresets(state, repository),
		listArenaTools: repository => listArenaTools(state, repository),
		listArenaModels: request => listArenaModels(state, request),
		inspectArena: request => inspectArena(state, request),
		newArena: request => newArena(state, request),
		pickArena: request => pickArena(state, request),
		setArenas(repository, list) {
			if (list === null) state.lists.delete(repository);
			else state.lists.set(repository, structuredClone(list));
		},
		setArenaPresets(repository, next) {
			state.presets.set(repository, structuredClone(next));
		},
		setArenaTools(next) {
			state.tools = next === null ? sampleArenaTools : structuredClone(next);
		},
		setArenaModels(tool, next) {
			if (next === null) state.models.delete(tool);
			else state.models.set(tool, structuredClone(next));
		},
		endArenaCommands(next) {
			state.ending = next;
		},
		setArenaTakesName(takes) {
			state.takesName = takes;
		},
		lastArenaTask: () => state.lastTask,
		arenaLaunch: (repository, worktree, arena, attempt) => arenaLaunchOf(state.lists.get(repository), repository, worktree, arena, attempt),
	};
}
