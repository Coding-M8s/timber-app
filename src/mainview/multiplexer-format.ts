// Whole file. The Multiplexers section of Settings, as pure rules like the Agents ones in ./agent-format.ts.
import { type AgentDraft } from "./agent-format";
import { MULTIPLEXER_LIMIT, MULTIPLEXER_PRESETS, type MultiplexerSetting, describeMultiplexerCommand, multiplexerProblem, sameMultiplexerSettings } from "../shared/multiplexer";
import { sameAgentName } from "../shared/agent";
import { cleanSessionName } from "../shared/terminal";

/** What a multiplexer row says: why it cannot be saved, and the exact command it runs. */
export interface MultiplexerRowModel {
	key: string;
	problem: string | null;
	example: string | null;
}

export interface MultiplexersDraftModel {
	rows: MultiplexerRowModel[];
	/** What Save would save, with names cleaned up. */
	multiplexers: MultiplexerSetting[];
	error: string | null;
	canSave: boolean;
}

/** The presets that no row has yet, by name, to offer as one click each. */
export function multiplexerPresetsToAdd(drafts: readonly AgentDraft[]): MultiplexerSetting[] {
	return MULTIPLEXER_PRESETS.filter(preset => !drafts.some(draft => sameAgentName(cleanSessionName(draft.name) ?? "", preset.name)));
}

/**
 * What the Multiplexers section's rows amount to. A name is cleaned up as a
 * session name, and must differ, ignoring case, from "Terminal", every agent
 * (`agentNames`), and the multiplexers before it.
 */
export function multiplexersDraftModel(drafts: readonly AgentDraft[], saved: readonly MultiplexerSetting[], agentNames: readonly string[]): MultiplexersDraftModel {
	const multiplexers: MultiplexerSetting[] = [];
	const rows: MultiplexerRowModel[] = drafts.map(draft => {
		const setting = { name: cleanSessionName(draft.name) ?? "", command: draft.command.trim() };
		const problem = multiplexerProblem(setting, multiplexers.map(item => item.name), agentNames);
		multiplexers.push(setting);
		return { key: draft.key, problem, example: describeMultiplexerCommand(setting) };
	});
	const error = drafts.length > MULTIPLEXER_LIMIT ? `The list can hold ${MULTIPLEXER_LIMIT} multiplexers at most. Remove ${drafts.length - MULTIPLEXER_LIMIT}.` : null;
	const valid = error === null && rows.every(row => row.problem === null);
	return { rows, multiplexers, error, canSave: valid && !sameMultiplexerSettings(multiplexers, saved) };
}
