import type { AgentSetting } from "../../../shared/agent";
import { type AgentLocation, defaultAgent } from "../../../shared/agent-lookup";
import { type CrewSettings, renameRoleAgents, sameCrewSettings } from "../../../shared/crews";
import type { AgentDraft, AgentsDraftModel, GenerateOption } from "../../agent-format";

/**
 * The choices in Settings, Agents worked out from its data alone. Pure, so
 * they can be tested without a window.
 */

/**
 * Whether the Agents section has something to save: the rows themselves, or
 * a changed choice of which agent writes text or starts by default, while
 * every row and the list as a whole are fine.
 */
export function agentsSavable(model: Pick<AgentsDraftModel, "canSave" | "rows" | "error">, choicesChanged: boolean): boolean {
	return model.canSave || (choicesChanged && model.rows.every(row => row.problem === null) && model.error === null);
}

/** The option "Generate text with" shows for `key`, where "" is the first found that can, or undefined when the picked agent cannot. */
export function shownGenerateOption(options: readonly GenerateOption[], key: string): GenerateOption | undefined {
	return options.find(option => option.key === key) ?? (key === "" ? options[0] : undefined);
}

/** The row that writes text: its key ("" for the first found, "gone" for a saved name no row has), the name to save, and whether that differs from what is saved. */
export interface GeneratePick {
	key: string;
	name: string;
	changed: boolean;
}

/**
 * Which row writes text, from the name saved (`generateWith`) and the row the
 * person picked (`pickedKey`, null while not changed). A rename keeps the
 * pick and a removal clears it; a saved name no row has stays as it is until
 * the person picks another.
 */
export function generatePick(generateWith: string, fromSaved: readonly AgentDraft[], drafts: readonly AgentDraft[], draftAgents: readonly AgentSetting[], pickedKey: string | null): GeneratePick {
	const savedKey = generateWith === "" ? "" : fromSaved.find(draft => draft.name === generateWith)?.key ?? "gone";
	const chosen = pickedKey ?? savedKey;
	const key = chosen === "" || drafts.some(draft => draft.key === chosen) ? chosen : pickedKey === null && savedKey === "gone" ? "gone" : "";
	const name = generateName(key, generateWith, drafts, draftAgents);
	return { key, name, changed: name !== generateWith };
}

function generateName(key: string, generateWith: string, drafts: readonly AgentDraft[], draftAgents: readonly AgentSetting[]): string {
	if (key === "") return "";
	if (key === "gone") return generateWith;
	return draftAgents[drafts.findIndex(draft => draft.key === key)]?.name ?? "";
}

/** The agents whose rows were renamed, from each saved name to the new one, so crew roles follow (issue 1231). `draftAgents` are what `drafts` save. */
export function renamedAgents(fromSaved: readonly AgentDraft[], drafts: readonly AgentDraft[], draftAgents: readonly AgentSetting[]): Map<string, string> {
	return new Map(drafts.flatMap((draft, index) => {
		const before = fromSaved.find(saved => saved.key === draft.key)?.name;
		const after = draftAgents[index]!.name;
		return before === undefined || before === after ? [] : [[before, after] as const];
	}));
}

/** The crews to save with the agents, only when a rename changes them. */
export function crewsAfterRenames(crews: CrewSettings, renames: ReadonlyMap<string, string>): { crews?: CrewSettings } {
	const after = renameRoleAgents(crews, renames);
	return sameCrewSettings(crews, after) ? {} : { crews: after };
}

/**
 * The choice of a repository's default agent that picks none: it names the
 * saved agent that starts now, the first one found, or says only "First
 * agent found" while that is not known.
 */
export function firstFoundLabel(saved: readonly AgentSetting[], locations: readonly AgentLocation[] | null): string {
	const name = defaultAgent(saved, locations, null)?.name;
	return name === undefined ? "First agent found" : `First found (${name})`;
}
