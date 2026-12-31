import { readModelChoice } from "./agent-model";
import { isConversationId, isRestoreTag } from "./saved-sessions";
import type { OpenTerminalRequest, TerminalSession } from "./terminal";
import { isFields } from "./timber-record";

/** The chat picked: one that runs, or one to start, which wakes a sleeping one or is new. */
export type PickedChat = { session: string } | { open: OpenTerminalRequest };

/**
 * Make a chat of the main checkout the repository's orchestrator (issue 1557).
 * `message` is what the person was shown it is sent (`pickMessage` in
 * ./orchestrator.ts), null for nothing: nothing happens once it would be other.
 */
export interface PickOrchestratorRequest {
	repository: string;
	chat: PickedChat;
	message: string | null;
}

export type PickOrchestratorAnswer = { outcome: "picked"; session: TerminalSession } | { outcome: "refused"; message: string };

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

/** What a saved chat brings to its start: its name, its conversation, where it is saved, and what it was sent. */
function readSaved({ name, resume, restore, briefed }: Record<string, unknown>): Partial<OpenTerminalRequest> {
	return {
		...(typeof name === "string" ? { name } : {}),
		...(isConversationId(resume) ? { resume } : {}),
		...(isRestoreTag(restore) ? { restore } : {}),
		...(briefed === true ? { briefed: true } : {}),
	};
}

const sizeOr = (value: unknown, fallback: number): number => typeof value === "number" ? value : fallback;

/** How a chat is to start, with nothing but what a pick may ask: it starts in the main checkout, as the orchestrator. */
function readOpen(repository: string, value: unknown): OpenTerminalRequest | null {
	if (!isFields(value) || !isText(value.agent)) return null;
	const { agent, cols, rows } = value;
	const choice = readModelChoice(value);
	if (choice === null) return null;
	return { repository, worktree: repository, agent, ...choice, orchestrator: {}, cols: sizeOr(cols, 80), rows: sizeOr(rows, 24), ...readSaved(value) };
}

function readChat(repository: string, value: unknown): PickedChat | null {
	if (!isFields(value)) return null;
	if (isText(value.session)) return { session: value.session };
	const open = readOpen(repository, value.open);
	return open === null ? null : { open };
}

/** A pick as it crossed the bridge, its shape checked, or null. */
export function readPick(value: unknown): PickOrchestratorRequest | null {
	if (!isFields(value) || !isText(value.repository) || (value.message !== null && typeof value.message !== "string")) return null;
	const chat = readChat(value.repository, value.chat);
	return chat === null ? null : { repository: value.repository, chat, message: value.message };
}
