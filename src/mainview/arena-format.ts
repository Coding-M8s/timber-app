import { baseName } from "../shared/base-name";
import {
	type Arena, type ArenaAttempt, type ArenaGroup, type ArenaList, type ArenaPreset, type ArenaRename, type ArenaToolList, type AttemptComparison, type AttemptState, type OfferedArenaTool,
	type ArenaInspection, type PickArenaResult, type PickedAttempt, offeredArenaTools, TASK_FILE_PLACEHOLDER, arenaNewArguments, arenaPickArguments,
	tookArenaName,
} from "../shared/arenas";
import { AGENTS, type AgentId } from "../shared/agent-registry";
import type { TimberFailure, Worktree } from "../shared/model";
import type { TerminalSession } from "../shared/terminal";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../shared/timber-result";

/**
 * Words and rules for arenas in the interface. Pure, so they can be tested
 * without a window. Timber calls its arena commands beta, and so does every
 * place the app offers them.
 */
export const BETA = "Beta";
export const NEW_ARENA_LABEL = "New arena (Beta)";
/** On the New worktree dialog's switch, beside New branch and Existing branch. */
export const ARENA_MODE_LABEL = "Arena (Beta)";
export const ARENA_BETA_NOTE = "Arenas are beta in Timber: the commands and what they report may still change.";
export const NEW_ARENA_NOTE = "Timber makes one worktree per attempt, all from the same commit. The task goes to Timber in a private file, never on the command line.";
/** Where the repository's agent is set to start by itself, `[agent] enabled` in Timber. */
const AGENT_SETTING = "\"Start it by itself when opening a workspace\" (Settings, Repository, Agent)";

/**
 * The footer's line above the launch command (issue 781): what happens to
 * the attempts' agents, by whether the repository's agent starts by itself
 * (`AppState.agentStarts`). Both ways are said while that is not read.
 */
export function arenaAgentsFollowUp(starts: boolean | undefined): string {
	if (starts === false) return `No agent starts by itself, as ${AGENT_SETTING} is off. Each attempt offers Start agent, which asks Timber what its agent runs, as below. A manual attempt has none.`;
	const unless = starts === undefined ? `, unless ${AGENT_SETTING} is off` : "";
	return `Then, once the dialog closes, for each attempt the app asks Timber what its agent runs, as below, and starts that in the attempt's own session, in the background${unless}. A manual attempt gets none.`;
}
export const LAUNCH_COMMAND = "timber __app-arena launch <arena> --attempt <label>";
export const PICK_NOTE = "Pick keeps this attempt and removes the others. The app first ends its sessions in the others, and keeps this one's open. Timber saves the work of any attempt it removes under a refs/timber/arena ref first.";

/** What Keep does with a Timber whose pick takes the arena's name (issue 530). */
export const pickRenameNote = (arena: string) =>
	`Pick keeps this attempt, removes the others, and gives it the arena's name: its branch becomes ${arena}, and its folder moves to the one timber new ${arena} would use. The app first ends its sessions in the others. Timber saves the work of any attempt it removes under a refs/timber/arena ref first.`;

/** What becomes of the winner's sessions when its folder moves. */
export const describeCarried = (sessions: readonly string[]) => sessions.length === 0
	? "No session of the app is open in it."
	: `Stops these sessions first and starts them again in the new folder: ${sessions.join(", ")}. Agents go back to their conversations; the agent Timber started for the attempt starts again by its own name, without the attempt's model or other options.`;

/** Whether Keep gives the winner the arena's name: only when this Timber's help lists `--take-name`, so the command shown is the one that runs. */
export const pickTakesArenaName = (inspection: ArenaInspection | null | undefined) => inspection?.state === "inspected" && inspection.takesName;

/** Whether Compare offers to start an attempt's agent: one Timber names, not running, for an attempt that kept its own name. */
export const offersAttemptAgent = (attempt: { tool: string; branch: string }, arena: string, running: boolean) =>
	attempt.tool !== "manual" && !running && !tookArenaName(attempt, arena);

/**
 * The name of an attempt's agent when Timber lists its tool as ending after
 * its task (`interactive: false`, such as Amp), so Start agent runs the whole
 * task again for one turn: the registry's name, else the tool's own word.
 * Null for a tool that stays open, and while the tools are not read or could
 * not be, as Compare and the dashboard then show no warning (issues 774 and 940).
 */
export function oneTurnAgentOf(tool: string, tools: ArenaToolList | null): string | null {
	if (tools?.state !== "listed") return null;
	const entry = tools.tools.find(candidate => candidate.tool === tool);
	if (entry === undefined || entry.interactive) return null;
	return AGENTS.find(agent => agent.arenaTool === tool)?.name ?? tool;
}

/** What Compare and an arena's dashboard ask before Start agent runs a one-turn agent's task again. */
export const startAgainNote = (agent: string) => `${agent} runs the task again, for one turn, on this attempt's current work. Start it?`;

/** The failure a pick shows, with Timber's reason when the winner did not take the arena's name. */
export function pickFailure(result: Extract<PickArenaResult, { outcome: "failed" }>): TimberFailure {
	const reason = result.pick?.renameReason ?? null;
	return reason === null ? result.failure : { ...result.failure, diagnostic: `${result.failure.diagnostic} ${reason}` };
}

/** What Keep says while it runs: first the chosen attempt's sessions stop, when they start again in its new folder. */
export const pickRunningLabel = (winner: string, stopsWinner: boolean) =>
	`${stopsWinner ? `Stopping ${winner}'s sessions and ending` : "Ending"} the other attempts' sessions, then keeping ${winner}`;

/** With a Timber whose pick cannot take the arena's name, such as the released 0.3.0. */
export const PICK_NO_RENAME_NOTE = "The Timber found cannot give the kept attempt the arena's name, so it stays on its attempt branch and folder. Update Timber for that.";

/** Why New arena cannot be offered for a repository, or null when it can: only a Timber with no arenas for apps rules it out. */
export function arenasUnavailable(list: ArenaList | undefined): string | null {
	return list?.state === "unsupported" ? "The Timber found has no arenas for apps. Install a newer Timber." : null;
}

/** One group of attempts as the dialog holds it, as typed. */
export interface ArenaGroupDraft {
	/** `tool:codex` for a tool, or `preset:<name>` for a saved preset. */
	choice: string;
	model: string;
	effort: string;
	runs: string;
}

export const toolChoice = (tool: string) => `tool:${tool}`;
export const presetChoice = (preset: string) => `preset:${preset}`;
const MANUAL = toolChoice("manual");

/** What the dialog says when the Timber's tools could not be read, naming the tools it offers then. */
export function toolsUnreadNote(problem: string): string {
	const names = offeredArenaTools({ state: "older" }).map(tool => tool.name);
	return `The tools of the Timber found could not be read, so only ${names.slice(0, -1).join(", ")}, and ${names.at(-1)} are offered: ${problem}`;
}

/** A fresh group, run twice so a new arena has the two attempts it needs: the first tool offered, or a manual one when none is. */
export const firstGroupDraft = (tools: readonly OfferedArenaTool[]): ArenaGroupDraft => ({ choice: tools[0] ? toolChoice(tools[0].tool) : MANUAL, model: "", effort: "", runs: "2" });

/**
 * The choices a group offers: the tools the Timber found runs, by their
 * agents' names, then a manual attempt, then the repository's saved presets.
 * A tool that ends after its task says so, as Timber's own picker does.
 */
export function groupChoices(tools: readonly OfferedArenaTool[], presets: readonly ArenaPreset[]): { value: string; label: string }[] {
	return [
		...tools.map(tool => ({ value: toolChoice(tool.tool), label: tool.interactive ? tool.name : `${tool.name} (one turn, no replies)` })),
		{ value: MANUAL, label: "Manual (no agent)" },
		...presets.map(preset => ({ value: presetChoice(preset.name), label: `Preset: ${preset.name} (${preset.tool})` })),
	];
}

const offeredOf = (choice: string, tools: readonly OfferedArenaTool[]) => tools.find(tool => toolChoice(tool.tool) === choice);

/** Whether a group's choice takes a model: a coding tool does, a preset and a manual attempt do not. */
export function takesModel(choice: string): boolean {
	return choice.startsWith("tool:") && choice !== MANUAL;
}

/** The `--tool` value whose models a group's Model field suggests, or null for a choice that takes no model. */
export function modelTool(choice: string): string | null {
	return takesModel(choice) ? choice.slice("tool:".length) : null;
}

/** Whether a group's choice takes an effort: only a coding tool Timber can ask for one. */
export function takesEffort(choice: string, tools: readonly OfferedArenaTool[]): boolean {
	return offeredOf(choice, tools)?.effort === true;
}

/** How a tool's model is written and whether it ends after its task, for `groupNote`; empty for a preset or a manual attempt. */
function toolNotes(choice: string, tools: readonly OfferedArenaTool[]): string[] {
	const offered = offeredOf(choice, tools);
	if (offered === undefined) return [];
	const example = AGENTS.find(candidate => candidate.id === offered.agent)?.arenaModelExample ?? null;
	const model = example === null ? null
		: example.required ? `${offered.name} models are written provider/name, such as ${example.model}.`
		: `A model for ${offered.name} can name its provider too, as provider/model, such as ${example.model}.`;
	const oneTurn = offered.interactive ? null : `${offered.name} runs the task for one turn and takes no replies. Its session then becomes a shell.`;
	return [model, oneTurn].filter(part => part !== null);
}

/**
 * What a group says under its fields, or null for nothing: for a tool, how
 * its model is written, when its agent's row has an example, and that a tool
 * which ends after its task leaves its session as a shell; for a tool or a
 * saved preset of one, whose plan the attempts run on, when its agent's row
 * says so (`arenaOwnPlan`).
 */
export function groupNote(choice: string, tools: readonly OfferedArenaTool[], presets: readonly ArenaPreset[] = []): string | null {
	const id = groupAgent(choice, tools, presets);
	const agent = AGENTS.find(candidate => candidate.id === id);
	const plan = agent?.arenaOwnPlan ? [`Each ${agent.name} attempt runs on your own ${agent.label} plan, through its own sign-in.`] : [];
	const parts = [...toolNotes(choice, tools), ...plan];
	return parts.length === 0 ? null : parts.join(" ");
}

/**
 * The agent whose mark a group shows: its tool's, or a saved preset's when
 * Timber says it runs a tool of the registry. Null for a manual attempt, a
 * wrapper preset, or anything else.
 */
export function groupAgent(choice: string, tools: readonly OfferedArenaTool[], presets: readonly ArenaPreset[]): AgentId | null {
	if (choice.startsWith("preset:")) {
		const tool = presets.find(preset => presetChoice(preset.name) === choice)?.tool;
		return AGENTS.find(agent => agent.arenaTool !== null && agent.arenaTool === tool)?.id ?? null;
	}
	return offeredOf(choice, tools)?.agent ?? null;
}

/**
 * The groups as they stand once the offered tools are known: a group whose
 * tool is no longer offered takes the first one offered, without the model
 * typed for the other, and a group whose tool takes no effort drops the
 * effort typed.
 */
export function fitGroups(groups: readonly ArenaGroupDraft[], tools: readonly OfferedArenaTool[]): ArenaGroupDraft[] {
	return groups.map(group => {
		const kept = !takesModel(group.choice) || offeredOf(group.choice, tools) !== undefined ? group : { ...group, choice: firstGroupDraft(tools).choice, model: "", effort: "" };
		return takesModel(kept.choice) ? { ...kept, effort: takesEffort(kept.choice, tools) ? kept.effort : "" } : { ...kept, model: "", effort: "" };
	});
}

/** The group a draft stands for. A count that is not a whole number stays one, so Timber's rules say what is wrong. */
export function groupOf(draft: ArenaGroupDraft): ArenaGroup {
	const runs = /^\d+$/.test(draft.runs.trim()) ? Number(draft.runs.trim()) : Number.NaN;
	if (draft.choice.startsWith("preset:")) return { kind: "preset", preset: draft.choice.slice("preset:".length), runs };
	const tool = draft.choice.slice("tool:".length);
	const typed = (text: string) => takesModel(draft.choice) && text.trim() !== "" ? text.trim() : null;
	return { kind: "tool", tool, model: typed(draft.model), effort: typed(draft.effort), runs };
}

/** The base as typed: null when left empty, for Timber's default. */
export const baseOf = (text: string): string | null => text.trim() === "" ? null : text.trim();

/** The exact command New arena runs, as the dialog shows it. The task never appears in it. */
export function newArenaCommandFor(name: string, groups: readonly ArenaGroupDraft[], base: string): string {
	return describeTimberCommand(arenaNewArguments({ name: name.trim(), groups: groups.map(groupOf), base: baseOf(base) }, TASK_FILE_PLACEHOLDER, RESULT_FILE_PLACEHOLDER));
}

/** The exact command Keep runs, as the Compare dialog shows it before it runs: with `--take-name` when this Timber has it. */
export function pickCommandFor(arena: string, winner: string, takeName = false): string {
	return describeTimberCommand(arenaPickArguments({ arena, winner, takeName }, RESULT_FILE_PLACEHOLDER));
}

/**
 * What Keep says before it runs (issue 920), for the desktop's confirm step
 * and a phone's sheet alike: the exact command, the sentences in the order
 * they are shown, and the names of the app's sessions it ends (in the other
 * attempts) and keeps (in the winner, which stop and start again in its new
 * folder when it takes the arena's name). `sessions` may hold the sessions
 * of other repositories: only those of `repository` count.
 */
export function describePick(input: { repository: string; arena: string; winner: string; inspection: ArenaInspection | null; sessions: readonly TerminalSession[] }): { command: string; notes: string[]; ending: string[]; keeping: string[] } {
	const { repository, arena, winner, inspection, sessions } = input;
	const takesName = pickTakesArenaName(inspection);
	const attempts = inspection?.state === "inspected" ? inspection.attempts : [];
	const others = attempts.filter(attempt => attempt.label !== winner && !attempt.removed).map(attempt => attempt.label);
	// As the main process does: every session in the other attempts ends, and the chosen one's stay.
	const chosenPath = attempts.find(attempt => attempt.label === winner)?.path;
	const otherPaths = attempts.filter(attempt => attempt.label !== winner).map(attempt => attempt.path);
	const inRepository = sessions.filter(session => session.repository === repository);
	const ending = inRepository.filter(session => otherPaths.includes(session.path)).map(session => session.name);
	const keeping = inRepository.filter(session => session.path === chosenPath).map(session => session.name);
	const notes = [
		takesName ? pickRenameNote(arena) : PICK_NOTE,
		others.length > 0 ? `Removed: ${others.join(", ")}.` : "No other attempt is left to remove.",
		ending.length > 0 ? `Ends these sessions first: ${ending.join(", ")}.` : "No session of the app is open in the other attempts.",
	];
	if (takesName) notes.push(describeCarried(keeping));
	if (!takesName && keeping.length > 0) notes.push(`Keeps open: ${keeping.join(", ")}.`);
	if (!takesName && inspection?.state === "inspected") notes.push(PICK_NO_RENAME_NOTE);
	return { command: pickCommandFor(arena, winner, takesName), notes, ending, keeping };
}

/** What an attempt runs, in a few words: "codex, gpt-5, high effort", "stub preset (wrapper)", or "manual". */
export function describeAttemptTool(attempt: Pick<ArenaAttempt, "tool" | "preset" | "model" | "effort">): string {
	const tool = attempt.preset !== attempt.tool && attempt.preset !== "manual" ? `${attempt.preset} preset (${attempt.tool})` : attempt.tool;
	return [tool, attempt.model, attempt.effort === null ? null : `${attempt.effort} effort`].filter(Boolean).join(", ");
}

const STATE_WORDS: Record<AttemptState, string> = {
	"incomplete": "Not finished",
	"prepared": "Ready",
	"setup-failed": "Setup failed",
	"launched": "Started by Timber",
	"picked": "Kept",
	"archived": "Archived",
};

/** Where an attempt stands, as Timber recorded it, in words. */
export function describeAttemptState(state: AttemptState): string {
	return STATE_WORDS[state];
}

/** Whether a session is or was an agent: one started as an agent, as an attempt's agent is again after a restart, one that ended and left a shell (`endedAgent`), or one the person typed into a Terminal chip (`typed`, issue 791). */
export const isAgentSession = (session: TerminalSession) => session.kind === "agent" || session.endedAgent !== undefined || session.typed !== undefined;

/**
 * Where an attempt's agent stands in this app: its newest agent session,
 * running or ended, or none. An agent that ended and left a shell in its
 * chip (`endedAgent`) counts as the agent, and still counts as running, since
 * its chip is a working shell. With nothing running, an agent's sleeping chip
 * (`asleep`), such as the attempt's agent saved at quit (issue 791), counts as
 * running too, so Start agent does not run the task again beside it.
 */
export function describeAttemptSession(sessions: readonly TerminalSession[], asleep = false): { text: string; running: boolean } {
	const newest = sessions.filter(isAgentSession).at(-1);
	const running = sessions.some(session => session.state.kind === "running");
	if (!running && asleep) return { text: "Agent asleep", running: true };
	if (!newest) return { text: running ? "A terminal runs" : "No agent", running };
	if (newest.state.kind === "running") {
		if (newest.endedAgent === undefined) return { text: "Agent running", running: true };
		return { text: describeEndedAgent(newest.endedAgent), running: true };
	}
	if (newest.endedAgent !== undefined) return { text: describeEndedAgent(newest.endedAgent), running };
	const { exitCode, signal } = newest.state;
	return { text: exitCode === null ? `Agent stopped by ${signal ?? "a signal"}` : `Agent exited with ${exitCode}`, running };
}

const describeEndedAgent = ({ exitCode, signal }: { exitCode: number | null; signal: string | null }) =>
	exitCode === null ? `Agent stopped by ${signal ?? "a signal"}` : `Agent exited with ${exitCode}`;

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** Committed or uncommitted changes, as "3 files, +40 -5", or "none". */
export function describeChangeCount(count: { files: number; insertions: number; deletions: number }): string {
	return count.files === 0 ? "none" : `${plural(count.files, "file")}, +${count.insertions} -${count.deletions}`;
}

/** How an attempt differs from the arena's base, as the Compare dialog's cells say it. */
export function describeAttemptComparison(comparison: AttemptComparison): { commits: string; committed: string; uncommitted: string; untracked: string } {
	return {
		commits: plural(comparison.commits, "commit"),
		committed: describeChangeCount(comparison.committed),
		uncommitted: describeChangeCount(comparison.uncommitted),
		untracked: comparison.untracked === 0 ? "none" : plural(comparison.untracked, "file"),
	};
}

/** What pick did to one attempt, in words, with Timber's reason where it gave one. */
export function describePickOutcome(attempt: PickedAttempt): string {
	switch (attempt.outcome) {
		case "winner":
			return "Kept as the winner";
		case "removed":
			return "Removed: it held no work of its own";
		case "archived":
			return `Removed, its work saved under ${attempt.archiveRef ?? "an archive ref"}`;
		case "already-removed":
			return attempt.archiveRef ? `Already removed, its work saved under ${attempt.archiveRef}` : "Already removed";
		case "kept":
			return `Kept by Timber: ${attempt.reason ?? "it did not say why."}`;
		case "partly-removed":
			return `Partly removed: ${attempt.reason ?? "it did not say why."}`;
	}
}

/** The toast after a pick that worked, and where the winner went when it took the arena's name. */
export const describePicked = (winner: string, rename: ArenaRename | null = null) => rename === null
	? `Kept ${winner}; the other attempts were removed`
	: `Kept ${winner} as ${rename.toBranch} in ${rename.toPath}; the other attempts were removed`;

/**
 * The one toast for the attempts whose agents did not start in the
 * background after a create (issue 781). Start agent starts one again, and
 * its pane then says why.
 */
export function describeArenaAgentsNotStarted(arena: string, labels: readonly string[]): string {
	const which = labels.length === 1 ? `The agent of ${labels[0]} did not` : `The agents of ${labels.join(", ")} did not`;
	return `${which} start in arena ${arena}. Start each again with Start agent to see why.`;
}

/**
 * The toast once an arena is created: its attempts, then whether their
 * agents start in the background ("start"), do not as the repository's agent
 * does not start by itself ("off"), or there are none, as every attempt is
 * manual ("none").
 */
export function describeArenaCreated(name: string, count: number, agents: "start" | "off" | "none" = "none"): string {
	const created = `Arena ${name} created with ${plural(count, "attempt")}`;
	if (agents === "start") return `${created}. Their agents start in the background.`;
	if (agents === "off") return `${created}. No agent was started, as ${AGENT_SETTING} is off. Start each with Start agent.`;
	return created;
}

/** One arena under a repository in the sidebar: its attempts that Git still has, each with its listed worktree. */
export interface ArenaRows {
	name: string;
	arena: Extract<Arena, { outcome: "read" }>;
	rows: { worktree: Worktree; attempt: ArenaAttempt }[];
}

/**
 * Split a repository's worktrees into the plain ones and the arenas they
 * belong to, in Timber's order of each. A worktree is an attempt only by
 * its path, and only while Timber says Git still has it as it was created:
 * never by its branch or folder name. An arena with no such worktree left,
 * as after a pick, keeps its row only for its winner. A winner that took the
 * arena's name (issue 530) is a plain worktree again.
 */
export function groupArenaRows(worktrees: readonly Worktree[], list: ArenaList | undefined): { plain: Worktree[]; arenas: ArenaRows[] } {
	if (list?.state !== "listed") return { plain: [...worktrees], arenas: [] };
	const taken = new Set<string>();
	const arenas: ArenaRows[] = [];
	for (const arena of list.arenas) {
		if (arena.outcome !== "read") continue;
		const rows = arena.attempts.flatMap(attempt => {
			if (attempt.git !== "ok" || tookArenaName(attempt, arena.name)) return [];
			const worktree = worktrees.find(candidate => candidate.path === attempt.path && !candidate.primary);
			if (!worktree || taken.has(worktree.path)) return [];
			taken.add(worktree.path);
			return [{ worktree, attempt }];
		});
		if (rows.length > 0) arenas.push({ name: arena.name, arena, rows });
	}
	return { plain: worktrees.filter(worktree => !taken.has(worktree.path)), arenas };
}

/** An arena's name as its header, its dashboard, and the title bar say it. */
export const arenaTitle = (name: string) => `Arena ${name}`;

/** The sidebar's words for an arena's header. Its base is named by `baseName`, with the repository's `remotes` when known. */
export function describeArenaHeader(arena: ArenaRows, remotes?: readonly string[]): { title: string; detail: string } {
	const { winner, base } = arena.arena;
	const attempts = plural(arena.rows.length, "attempt");
	return {
		title: arenaTitle(arena.name),
		detail: winner ? `${attempts}, ${winner} kept` : `${attempts} from ${baseName(base.ref, remotes)} @ ${base.commit.slice(0, 7)}`,
	};
}
