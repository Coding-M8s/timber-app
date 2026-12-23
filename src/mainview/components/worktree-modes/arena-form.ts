import { type ArenaCreation, type ArenaPreset, type NewArenaRequest, type OfferedArenaTool, offeredArenaTools } from "../../../shared/arenas";
import { type ArenaGroupDraft, describeArenaCreated, firstGroupDraft, fitGroups, groupOf, modelTool } from "../../arena-format";
import type { ArenaModelSuggestions } from "../../arena-models-format";
import type { AppStore } from "../../store/store";
import type { Submission } from "../../store/submission";
import type { ModeRun } from "./agent-choice";
import type { SuggestedIssue } from "../../../shared/issue-search";
import { type BaseEntry, NO_BASE, baseArgument } from "../../../shared/rebase-command";
import type { TrackerOptions } from "./tracker-choice";

export interface ArenaFormState {
	/** A name or ticket key, as typed. Timber decides the arena's name from it. */
	name: string;
	/** The task. It goes to Timber in a private file only, never on the command line. */
	task: string;
	groups: readonly ArenaGroupDraft[];
	/** "Start from", the ref every attempt starts from: its text, and a picked local branch's full ref. Empty for Timber's default. */
	base: BaseEntry;
	/**
	 * The tools offered: the registry's agents the Timber found runs natively.
	 * Until they are read, and when they cannot be, those every Timber with
	 * arenas for apps runs.
	 */
	tools: readonly OfferedArenaTool[];
	/** Why the tools could not be read, or null. The tools every such Timber runs are offered either way. */
	toolsProblem: string | null;
	/** The repository's saved presets, offered beside the tools. Empty until read. */
	presets: readonly ArenaPreset[];
	/** Why the presets could not be read, or null. The tools are offered either way. */
	presetsProblem: string | null;
	/**
	 * Each tool's models, to suggest in its groups' Model field, by `--tool`
	 * value. A tool is asked about once, when a group first shows it after the
	 * tools are read, so a dialog never runs a tool it does not show.
	 */
	models: Readonly<Record<string, ArenaModelSuggestions>>;
	/**
	 * What Timber reserved before a create stopped, or null. A reserved arena
	 * keeps its name, so the same name is not offered again.
	 */
	reserved: ArenaCreation | null;
	/** The trackers the repository has set up, for the issue suggestions: undefined until read. */
	trackers: TrackerOptions;
}

/**
 * The name a picked issue fills in: its key as Timber reads a ticket, `GH-<n>`
 * for GitHub, as Timber names a GitHub issue's branch, and the key in
 * capitals for Jira and Linear. Timber makes the arena's name from it and
 * looks for the ticket's branch.
 */
export function issueArenaName(issue: Pick<SuggestedIssue, "tracker" | "key">): string {
	return issue.tracker === "github" ? `GH-${issue.key}` : issue.key.toUpperCase();
}

/** The task a picked issue fills in: its title, then its link. */
export function issueArenaTask(issue: Pick<SuggestedIssue, "title" | "url">): string {
	return `${issue.title}\n\n${issue.url}`;
}

/**
 * The fields of the "Arena" mode and what running them does, kept apart from
 * React so it can be tested without a window (see ./arena.tsx for the hook
 * and the fields themselves).
 */
export interface ArenaForm {
	getState(): ArenaFormState;
	/** Hear about every change of state. Returns a function that stops listening. */
	subscribe(listener: () => void): () => void;
	setName(name: string): void;
	setTask(task: string): void;
	setGroups(groups: readonly ArenaGroupDraft[]): void;
	setBase(base: BaseEntry): void;
	/**
	 * Take a picked issue: `name` (see `issueArenaName`) becomes the name, and
	 * the issue's title and link the task, unless the person wrote the task:
	 * only an empty task, or one the last pick filled in, is replaced.
	 */
	pickIssue(name: string, issue: SuggestedIssue): void;
	/** Read the repository's trackers, for the issue suggestions, once. Never throws. */
	readTrackers(): Promise<void>;
	/**
	 * Read the Timber's tools and the repository's presets, once: later calls
	 * read nothing, as each read runs Timber. Then, and whenever a group
	 * shows a tool not asked about yet, that tool's models are read.
	 */
	readChoices(): Promise<void>;
	/**
	 * Run `timber arena new` with the fields as they are now. It answers once
	 * Timber made the attempts: the store starts each attempt's agent itself,
	 * in the background, so the run reports no worktree for the dialog to
	 * start one in. The toast says whether the agents start (issue 781). A
	 * create that stopped keeps what Timber reserved.
	 */
	/** `tag` is given to every attempt Timber creates. */
	run(tag?: string): Promise<ModeRun>;
}

/** The request the fields make. The dialog words its command from the same fields, and `run` sends this. */
export function arenaRequest(repository: string, state: Pick<ArenaFormState, "name" | "task" | "groups" | "base">): NewArenaRequest {
	return { repository, name: state.name.trim(), task: state.task, groups: state.groups.map(groupOf), base: baseArgument(state.base) };
}

/** `repository` is the path of the primary checkout. */
export function createArenaForm(
	store: Pick<AppStore, "newArena" | "listArenaPresets" | "listArenaTools" | "listArenaModels" | "readIssueTrackers"> & Partial<Pick<AppStore, "keptIssueTrackers">>,
	repository: string,
	submission: Pick<Submission, "clearFailure">,
): ArenaForm {
	const tools = offeredArenaTools({ state: "older" });
	let state: ArenaFormState = { name: "", task: "", groups: [firstGroupDraft(tools)], base: NO_BASE, tools, toolsProblem: null, presets: [], presetsProblem: null, models: {}, reserved: null, trackers: store.keptIssueTrackers?.(repository) };
	const listeners = new Set<() => void>();
	let choicesAsked = false;
	let trackersAsked = false;
	/** The task the last pick filled in, or null. */
	let filled: string | null = null;
	let choicesRead = false;
	/** False for a Timber without `__app-arena tools`, which has no `models` action either, so it is not asked. */
	let modelsListed = true;

	function update(change: Partial<ArenaFormState>): void {
		state = { ...state, ...change };
		for (const listener of [...listeners]) listener();
	}

	/** Ask Timber once for the models of each tool a group shows. Typing never waits for the answer. */
	function readModels(): void {
		if (!choicesRead) return;
		for (const tool of new Set(state.groups.flatMap(group => modelTool(group.choice) ?? []))) {
			if (state.models[tool] !== undefined) continue;
			if (!modelsListed) {
				update({ models: { ...state.models, [tool]: { state: "none" } } });
				continue;
			}
			update({ models: { ...state.models, [tool]: { state: "reading" } } });
			void store.listArenaModels({ repository, tool }).then(list => update({ models: { ...state.models, [tool]: list } }));
		}
	}

	/** An edit puts an earlier failure away, as in the other modes. */
	function edit(change: Partial<ArenaFormState>): void {
		update(change);
		submission.clearFailure();
	}

	return {
		getState: () => state,
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		setName: name => edit({ name }),
		setTask: task => edit({ task }),
		setGroups(groups) {
			edit({ groups });
			readModels();
		},
		setBase: base => edit({ base }),
		pickIssue(name, issue) {
			const keep = state.task.trim() !== "" && state.task !== filled;
			const task = keep ? state.task : issueArenaTask(issue);
			if (!keep) filled = task;
			edit({ name, task });
		},
		async readTrackers() {
			if (trackersAsked) return;
			trackersAsked = true;
			update({ trackers: await store.readIssueTrackers(repository) });
		},
		async readChoices() {
			if (choicesAsked) return;
			choicesAsked = true;
			const [listed, answer] = await Promise.all([store.listArenaTools(repository), store.listArenaPresets(repository)]);
			const tools = offeredArenaTools(listed);
			update({
				tools,
				toolsProblem: listed.state === "failed" ? listed.message : null,
				// A group typed meanwhile keeps what it can: a tool no longer offered becomes the first one offered.
				groups: fitGroups(state.groups, tools),
				...(answer.ok ? { presets: answer.presets, presetsProblem: null } : { presets: [], presetsProblem: answer.message }),
			});
			choicesRead = true;
			modelsListed = listed.state !== "older";
			readModels();
		},
		async run(tag) {
			const result = await store.newArena(arenaRequest(repository, state), tag);
			if (result.outcome === "created") {
				const { name, attempts } = result.arena;
				const agents = !attempts.some(attempt => attempt.tool !== "manual") ? "none" : result.agentsStart ? "start" : "off";
				return { outcome: { ok: true, toast: describeArenaCreated(name, attempts.length, agents) }, created: null, setup: null };
			}
			if (result.arena) update({ reserved: result.arena });
			return { outcome: { ok: false, failure: result.failure }, created: null, setup: null };
		},
	};
}
