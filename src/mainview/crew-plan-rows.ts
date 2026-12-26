import { type AgentSetting, findAgent } from "../shared/agent";
import type { AgentLocation } from "../shared/agent-lookup";
import { choiceOf } from "../shared/agent-model";
import type { AgentSignInKinds } from "../shared/agent-rules";
import type { AgentSignIn } from "../shared/agent-sign-in";
import { type CrewRow, readRows, rowProblem } from "../shared/crew-plan";
import { programByName } from "../shared/dispatch-offer";
import { type RowChange, editedRow, movedRow } from "./crew-plan-format";
import type { ArenaModelSuggestions } from "./arena-models-format";
import { type ModelAsked, modelAsked } from "./dispatch-models";

/**
 * A row of the orchestrator's plan as its card edits and approves it (issue
 * 1238), the same in the window and on a phone (issue 1243). Pure.
 */

/** What the card needs to know of the agents. */
export interface PlanAgents {
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	signIns: readonly AgentSignIn[] | null;
	kinds: AgentSignInKinds;
	lists: Readonly<Record<string, ArenaModelSuggestions>>;
}

/** The model and effort a row starts with, as its fields show them and as they are sent. */
export function askedModel(row: CrewRow, { agents, lists }: PlanAgents): ModelAsked | null {
	const setting = findAgent(agents, row.agent);
	return setting === null ? null : modelAsked({ source: "pick", agent: setting, workflow: null, unread: false }, undefined, lists, choiceOf(row));
}

/** A row as approving sends it: a model whose level is part of its name is sent by that name. */
export function sentRow(row: CrewRow, from: PlanAgents): CrewRow {
	const asked = askedModel(row, from);
	if (asked === null || asked.pick === null) return row;
	const { model: _model, effort: _effort, unsure, ...rest } = row;
	return { ...rest, ...choiceOf(asked.choice), ...(unsure === undefined ? {} : { unsure }) };
}

/** Why a row holds approval back: what cannot be read of it, then what its agent or issue cannot do. */
export function problemOf(row: CrewRow, from: PlanAgents): string | null {
	const read = readRows([row]);
	return read.ok ? rowProblem(row, { agents: from.agents, programOf: programByName, kinds: from.kinds }) : read.reason;
}

/** What a row's controls do to the rows: each hands `change` the whole new list. */
export const rowControls = (rows: readonly CrewRow[], at: number, change: (next: CrewRow[]) => void) => ({
	edit: (next: RowChange) => change(rows.map((row, index) => index === at ? editedRow(row, next) : row)),
	move: (by: -1 | 1) => change(movedRow(rows, at, by)),
	remove: () => change(rows.filter((_, index) => index !== at)),
});
