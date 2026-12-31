import { orchestratorStarter } from "../shared/orchestrator-start";
import type { SleepingSession } from "../shared/sleeping-sessions";
import type { OpenTerminalRequest } from "../shared/terminal";
import type { OrchestratorSources } from "./orchestrator-format";
import { LOCKED_NOTE, PICKER_TEXT, type PickerEntry, type waitingOf, leadsAlready, messageFor } from "./orchestrator-pick-format";
import { restoreRequest } from "./store/restore";
import type { PickedChatChoice } from "./store/store";

/**
 * What a press in the orchestrator's list does, and what the dialog behind it
 * says before its own press (issue 1557). Pure, so it is tested without a window.
 */

/** The last entry: another chat, or while an approved plan is under way, a handover. */
export const LAST = { new: "new", switch: "switch" } as const;

/** What the list of one repository holds, as far as a press needs it. */
export interface PickList {
	sources: OrchestratorSources;
	waiting: ReturnType<typeof waitingOf>;
	locked: boolean;
	entries: readonly PickerEntry[];
}

export type PickStep =
	| { dialog: { kind: "switch-orchestrator"; repository: string } | { kind: "pick-orchestrator"; repository: string; chat: string | null } }
	/** A running chat with nothing to be sent is picked at once. */
	| { session: string };

/** What a press on an entry does, or null for nothing. */
export function pickStep(repository: string, key: string, { entries, waiting }: PickList): PickStep | null {
	if (key === LAST.switch) return { dialog: { kind: "switch-orchestrator", repository } };
	if (key === LAST.new) return { dialog: { kind: "pick-orchestrator", repository, chat: null } };
	const entry = entries.find(candidate => candidate.id === key);
	if (entry === undefined || entry.off || leadsAlready(entry.chat)) return null;
	if (entry.chat.kind === "running" && messageFor(entry.chat, waiting) === null) return { session: key };
	return { dialog: { kind: "pick-orchestrator", repository, chat: key } };
}

/** What a press on the dialog's button does, once all it shows is known. */
export interface Plan {
	name: string;
	/** What is said first of what happens. */
	leads: string;
	/** What runs, or null while it is looked for. */
	command: string | null;
	/** What it is sent, or null for nothing. */
	message: string | null;
	heading: string;
	choice: PickedChatChoice;
}

/** What the dialog is about, or `why` there is nothing to press. */
export interface Planned {
	plan: Plan | null;
	why: string | null;
}

/** The list, with the chat that leads now unless it is the one asked for. */
type Asked = PickList & { old: string | null };

/** What the dialog for `chat` reads of the list: who leads now, and the sleeping chat whose command is to be read ("" for none). */
export function askedOf(list: PickList, chat: string | null): { old: string | null; asleep: string } {
	const old = list.entries.find(candidate => candidate.current && candidate.id !== chat)?.name ?? null;
	const asleep = list.entries.find(candidate => candidate.id === chat)?.chat.kind === "asleep" ? chat! : "";
	return { old, asleep };
}

/** The request that wakes a sleeping chip, without a conversation that is gone, as it will start. */
function wakeRequest(entry: PickerEntry & { chat: { kind: "asleep" } }, lost: boolean): OpenTerminalRequest {
	const { resume, briefed, ...request } = restoreRequest(entry.chat.chip);
	return lost ? request : { ...request, ...(resume === undefined ? {} : { resume }), ...(briefed === undefined ? {} : { briefed }) };
}

/** A new chat: what Start would start, and what it is sent. */
function newPlan(repository: { path: string; name: string }, { sources, waiting, old }: Asked): Planned {
	const starter = orchestratorStarter(sources);
	if ("why" in starter) return { plan: null, why: starter.why };
	const { agent, choice, command } = starter;
	const request = { repository: repository.path, worktree: repository.path, cols: 80, rows: 24, agent, ...choice };
	return {
		why: null,
		plan: {
			name: agent, leads: PICKER_TEXT.newLeads(agent, repository.name, old), command: command === null ? PICKER_TEXT.unread : PICKER_TEXT.runs(command),
			message: messageFor(null, waiting), heading: PICKER_TEXT.startsWith, choice: { chip: null, request },
		},
	};
}

/** A chat that runs: nothing starts. */
function runningPlan(entry: PickerEntry, { waiting }: Asked, shared: Pick<Plan, "name" | "leads" | "heading">): Planned {
	const message = messageFor(entry.chat, waiting);
	return { why: null, plan: { ...shared, message, command: message === null ? PICKER_TEXT.nothing : PICKER_TEXT.running(entry.name), choice: { session: entry.id } } };
}

/** A sleeping chat: it is woken first, so its command is read. */
function asleepPlan(entry: PickerEntry & { chat: { kind: "asleep" } }, { waiting }: Asked, shared: Pick<Plan, "name" | "leads" | "heading">, read: SleepingSession | undefined): Planned {
	const lost = read?.lost === true;
	const command = read === undefined ? null : read.command === null ? read.what : PICKER_TEXT.runs(read.command);
	return {
		why: read?.problem ?? null,
		plan: { ...shared, command, message: messageFor(entry.chat, waiting, lost), choice: { chip: entry.id, request: wakeRequest(entry, lost) } },
	};
}

/** The dialog for a chat of the list, or for a new one (`chat` null). */
export function planned(repository: { path: string; name: string }, chat: string | null, list: Asked, read: (index: number) => SleepingSession | undefined): Planned {
	if (list.locked) return { plan: null, why: LOCKED_NOTE };
	if (chat === null) return newPlan(repository, list);
	const entry = list.entries.find(candidate => candidate.id === chat);
	if (entry === undefined) return { plan: null, why: PICKER_TEXT.gone };
	if (entry.off) return { plan: null, why: entry.note };
	const shared = { name: entry.name, leads: PICKER_TEXT.leads(entry.name, repository.name, list.old), heading: PICKER_TEXT.sent(entry.name) };
	if (entry.chat.kind === "running") return runningPlan(entry, list, shared);
	return asleepPlan({ ...entry, chat: entry.chat }, list, shared, read(entry.chat.chip.index));
}

/** The dialog's words for a new chat, or for one of the list, and the command shown before the press. */
export function dialogWords(chat: string | null, plan: Plan | null): { title: string; submitLabel: string; command: string | null } {
	const command = plan?.command ?? null;
	return chat === null ? { title: PICKER_TEXT.newTitle, submitLabel: PICKER_TEXT.start, command } : { title: PICKER_TEXT.title(plan?.name ?? "it"), submitLabel: PICKER_TEXT.make, command };
}
