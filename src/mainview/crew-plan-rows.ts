import { type AgentSetting, findAgent } from "../shared/agent";
import type { AgentLocation } from "../shared/agent-lookup";
import { choiceOf } from "../shared/agent-model";
import type { AgentSignInKinds } from "../shared/agent-rules";
import type { AgentSignIn } from "../shared/agent-sign-in";
import { type ArenaToolList, offeredArenaTools } from "../shared/arenas";
import type { RaceHere } from "../shared/race";
import type { Racer } from "../shared/racers";
import { type AddAnswer, requestRow } from "../shared/crew-add";
import { type CrewAddRequest, type CrewRow, readRows, rowProblem } from "../shared/crew-plan";
import type { DispatchState } from "../shared/dispatch";
import { programByName } from "../shared/dispatch-offer";
import { type AddDraft, type RowChange, addDraft, addDraftKey, editedRow, movedRow } from "./crew-plan-format";
import type { ArenaModelSuggestions } from "./arena-models-format";
import { type ModelAsked, modelAsked } from "./dispatch-models";
import { type PlannedRace, RACE_TEXT, type RacerDraft } from "./race-format";

/**
 * A row of the orchestrator's plan as its card edits and approves it (issue
 * 1238), the same in the window and on a phone (issue 1243). Pure.
 */

/**
 * What a race is held to before approval (issue 1325). A list that could not be read says nothing of the tools: the
 * desktop judges it on the press, so one failed read does not hold Approve back.
 */
export function raceHereOf(dispatches: Pick<DispatchState, "limit"> | null | undefined, tools: ArenaToolList | null, unsupported: boolean): RaceHere {
	return {
		limit: dispatches?.limit ?? null,
		tools: tools === null || tools.state === "failed" ? null : offeredArenaTools(tools),
		noArenas: unsupported ? RACE_TEXT.unsupported : null,
	};
}

/** What the card needs to know of the agents. */
export interface PlanAgents {
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	signIns: readonly AgentSignIn[] | null;
	kinds: AgentSignInKinds;
	lists: Readonly<Record<string, ArenaModelSuggestions>>;
	/** What a race is held to here (issue 1325), as far as this screen read it. */
	here?: RaceHere;
}

/** The model and effort a row starts with, as its fields show them and as they are sent. */
export function askedModel(row: Pick<CrewRow, "agent" | "model" | "effort">, { agents, lists }: PlanAgents): ModelAsked | null {
	const setting = findAgent(agents, row.agent);
	return setting === null ? null : modelAsked({ source: "pick", agent: setting, workflow: null, unread: false }, undefined, lists, choiceOf(row));
}

/** A racer's model and effort as a row's own are asked (issue 1244). */
const askedRacer = (row: CrewRow, racer: Racer, from: PlanAgents): ModelAsked | null => {
	const { model: _model, effort: _effort, racers: _racers, ...rest } = row;
	return askedModel({ ...rest, ...racer }, from);
};

/** A racer with what its fields ask, by the name a model is sent by. One whose agent takes no model keeps what was proposed. */
function sentRacer(row: CrewRow, racer: Racer, from: PlanAgents): Racer {
	const asked = askedRacer(row, racer, from);
	return asked === null || asked.pick === null ? racer : { agent: racer.agent, ...choiceOf(asked.choice) };
}

/** A raced row's agents as the race fields show and change them. */
export function rowRacers(row: CrewRow, from: PlanAgents): { drafts: RacerDraft[]; race: PlannedRace } {
	const planned = (row.racers ?? []).map(racer => ({ racer, asked: askedRacer(row, racer, from) }));
	return {
		drafts: planned.map(({ racer, asked }) => ({ agent: racer.agent, ...(asked?.pick ? { fields: asked.pick.fields } : {}) })),
		race: { racers: planned.map(({ racer, asked }) => ({ agent: racer.agent, model: asked?.pick ?? null, choice: asked?.choice ?? {}, problem: asked?.problem ?? null })), problem: null },
	};
}

/** The racers a change of the race fields leaves the row with. */
export const racersFromDrafts = (drafts: readonly RacerDraft[]): Racer[] =>
	drafts.map(({ agent, fields }) => ({ agent, ...(fields === undefined ? {} : choiceOf({ model: fields.model.trim() || undefined, effort: fields.effort || undefined })) }));

/** A row raced, with these agents, or given back to the first of them. The one agent's model and effort go either way. */
export function raceChange(row: CrewRow, drafts: readonly RacerDraft[] | null): RowChange {
	return drafts === null
		? { agent: row.racers?.[0]?.agent ?? "", racers: undefined, model: undefined, effort: undefined }
		: { agent: "", racers: racersFromDrafts(drafts), model: undefined, effort: undefined };
}

/** A row as approving sends it: a model whose level is part of its name is sent by that name. */
export function sentRow(row: CrewRow, from: PlanAgents): CrewRow {
	if (row.racers !== undefined) return { ...row, racers: row.racers.map(racer => sentRacer(row, racer, from)) };
	const asked = askedModel(row, from);
	if (asked === null || asked.pick === null) return row;
	const { model: _model, effort: _effort, unsure, ...rest } = row;
	return { ...rest, ...choiceOf(asked.choice), ...(unsure === undefined ? {} : { unsure }) };
}

/** The rows the requests to add with no worker are as the person has them (issue 1343). */
export const addRows = (adds: readonly CrewAddRequest[], kept: (key: string) => AddDraft | undefined): CrewRow[] =>
	adds.filter(add => add.running !== true).map(add => requestRow(add, addDraft(add, kept(addDraftKey(add))), 1));

/** The tools whose models these rows ask for, space apart, so a card reads each one's list. */
export function modelTools(rows: readonly CrewRow[], from: PlanAgents): string {
	const asked = rows.flatMap(row => [askedModel(row, from), ...rowRacers(row, from).race.racers.map(racer => ({ pick: racer.model }))]);
	return [...new Set(asked.flatMap(one => one?.pick?.tool ?? []))].join(" ");
}

/** The press of "Add to plan" on a request (issue 1343): a worker that runs as it is, else its task as the card has it. */
export function addAnswer(running: boolean, row: CrewRow, from: PlanAgents): AddAnswer {
	if (running) return { approve: true, running };
	const { brief, agent, model, effort, fallback } = sentRow(row, from);
	return { approve: true, running, brief, agent, ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }), ...(fallback === undefined ? {} : { fallback }) };
}

/** Why a row holds approval back: what cannot be read of it, then what its agent or issue cannot do. */
export function problemOf(row: CrewRow, from: PlanAgents): string | null {
	const read = readRows([row]);
	if (!read.ok) return read.reason;
	const { agents, kinds, here } = from;
	return rowProblem(row, { agents, kinds, programOf: programByName, ...(here === undefined ? {} : { here }) });
}

/** What a row's controls do to the rows: each hands `change` the whole new list. */
export const rowControls = (rows: readonly CrewRow[], at: number, change: (next: CrewRow[]) => void) => ({
	edit: (next: RowChange) => change(rows.map((row, index) => index === at ? editedRow(row, next) : row)),
	move: (by: -1 | 1) => change(movedRow(rows, at, by)),
	remove: () => change(rows.filter((_, index) => index !== at)),
});
