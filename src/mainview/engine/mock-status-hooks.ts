import { type AgentSetting, agentCommand } from "../../shared/agent";
import { type AgentId, agentById } from "../../shared/agent-registry";
import { agentProgram } from "../../shared/agent-resume";
import { agentWordsOf } from "../../shared/env-command";
import type { Engine } from "../../shared/engine";
import {
	type HookDetails, type HookState, RETIRED_GEMINI_FILE, type RetiredHookRequest, type RetiredHookResult, type RetiredHookView,
	STATUS_HOOK_SCRIPT, type StatusHookRequest, type StatusHookResult, type StatusHookView,
	hookKind, hookedAgent, planHook, planRetiredGeminiHook, reportedStates,
} from "../../shared/status-hooks";

/** Where the mock's script is, as a main process on Linux would put it. */
const SCRIPT_PATH = "/home/you/.config/timber-app/status-hook";
const HOME = "/home/you";

/** How an agent's file stands in the mock, for tests and screenshots of each state. */
export interface MockHookFile {
	/** The file's text, or null when there is none. */
	text: string | null;
	/** Why the app would not write it (a link, not writable), or null. */
	byHand?: string | null;
	/** The script the entries run is missing. */
	scriptMissing?: boolean;
}

export interface StatusHookControls {
	/** Set how an agent's hook file stands, without telling the interface. */
	setStatusHookFile(agent: AgentId, file: MockHookFile): void;
	/** What the mock's file of an agent holds now. */
	statusHookFile(agent: AgentId): MockHookFile;
	/** Set how Gemini CLI's `settings.json` stands, for the retired hook's entries, without telling the interface. */
	setRetiredHookFile(file: MockHookFile): void;
	/** What the mock's Gemini CLI `settings.json` holds now. */
	retiredHookFile(): MockHookFile;
}

/** What the mock's status hooks keep: the saved agents, and each agent's file. */
interface StatusHookStore {
	agents: () => readonly AgentSetting[];
	files: Map<AgentId, MockHookFile>;
	/** Gemini CLI's `settings.json`, for the retired hook's entries. */
	retired: MockHookFile;
}

/** An agent's hook as inspected: what is shown, and the file's text once turned on or removed (undefined when it cannot be). */
export interface InspectedHook {
	details: HookDetails;
	installed: string | null;
	removed: string | null | undefined;
}

/** What Turn on or Remove answers, and the file it leaves when it changes one. */
export interface HookStep {
	outcome: StatusHookResult["outcome"];
	message: string;
	file?: MockHookFile;
}

const fileOf = (store: StatusHookStore, agent: AgentId) => store.files.get(agent) ?? { text: null };
const tokenOf = (file: MockHookFile) => file.text === null ? "missing" : `text:${file.text.length}:${file.text}`;

function programOf(agent: AgentSetting): AgentId | null {
	const built = agentCommand(agent);
	if (!built.ok) return agent.agent ?? null;
	// A command that starts with `env` is the agent it runs, as in the main process (issue 659).
	const words = agentWordsOf(built.executable, built.arguments, program => agentProgram(program, null, agent.agent ?? null) !== null);
	return agentProgram(words.executable, null, agent.agent ?? null);
}

function inspect(store: StatusHookStore, agent: AgentId): InspectedHook | null {
	const definition = hookedAgent(agent);
	if (definition === null) return null;
	const hook = definition.status.hook;
	const file = fileOf(store, agent);
	const plan = planHook(file.text, hook, SCRIPT_PATH, agent);
	const shownFile = `~/${hook.file.join("/")}`;
	const kind = hookKind(hook);
	let state: HookState = plan.state;
	if (kind === "file" && state.kind === "broken") state = { kind: "broken", reason: `${shownFile} is there, but the app did not write it.` };
	if (kind === "entries" && (state.kind === "on" || state.kind === "changed") && file.scriptMissing) state = { kind: "broken", reason: `The script its entries run, ${SCRIPT_PATH.replace(HOME, "~")}, is missing.` };
	const byHand = file.byHand ?? (plan.comments ? `${shownFile} holds comments, which the app would drop if it wrote the file.` : plan.unsafe ? `${shownFile} holds a value the app could not write back exactly.` : null);
	return {
		details: {
			agent, agentName: definition.name, file: shownFile, exists: file.text !== null, state, byHand, token: tokenOf(file),
			entries: plan.entries, present: plan.present, kind,
			script: kind === "entries" ? STATUS_HOOK_SCRIPT : null, scriptPath: kind === "entries" ? SCRIPT_PATH.replace(HOME, "~") : null,
			checked: hook.checked, run: hook.run,
		},
		installed: byHand === null ? plan.installed : null,
		removed: byHand === null ? plan.removed : undefined,
	};
}

async function statusHooks(store: StatusHookStore): Promise<StatusHookView[]> {
	return store.agents().map(row => {
		const agent = programOf(row);
		const definition = agent === null ? null : agentById(agent);
		return {
			name: row.name,
			agent,
			source: definition?.status.source ?? "none",
			reports: definition === null ? [] : reportedStates(definition),
			hook: agent === null ? null : inspect(store, agent)?.details ?? null,
		};
	});
}

/** Turn on a hook the app writes: only one that is off. */
export function installStep(found: InspectedHook, file: MockHookFile): HookStep {
	const { details } = found;
	if (details.state.kind !== "off" || found.installed === null) return { outcome: "refused", message: `The ${details.agentName} status hook is not off. Nothing was written.` };
	return { outcome: "done", message: `The ${details.agentName} status hook is on, in ${details.file}.`, file: { ...file, text: found.installed, scriptMissing: false } };
}

/** Remove a hook the app writes: only one whose entries, or plugin, are there. */
export function removeStep(found: InspectedHook, file: MockHookFile): HookStep {
	const { details } = found;
	const own = details.kind === "file";
	if (details.present.length === 0 || found.removed === undefined) {
		return { outcome: "refused", message: own ? `${details.file} is not the app's plugin. Nothing was deleted.` : `The app's entries are not in ${details.file}. Nothing was written.` };
	}
	const next = { ...file, text: found.removed };
	if (own) return { outcome: "done", message: `The ${details.agentName} status hook is off: the app's plugin, ${details.file}, was deleted.`, file: next };
	return { outcome: "done", message: found.removed === null ? `The ${details.agentName} status hook is off, and ${details.file}, left empty, was deleted.` : `The ${details.agentName} status hook is off. The app's entries were taken out of ${details.file}.`, file: next };
}

/**
 * What Turn on or Remove does with an agent's inspected hook, given the token
 * shown and the agent's file now. Entries the app cannot write still get the
 * script put in place, for adding them by hand.
 */
export function hookChange(found: InspectedHook, token: string, action: "install" | "remove", file: MockHookFile): HookStep {
	const { details } = found;
	if (details.token !== token) return { outcome: "changed-since", message: `${details.file} changed since it was shown. Nothing was written; look at it again.` };
	if (details.kind !== "file" && details.byHand !== null && action === "install" && details.state.kind === "off") {
		return { outcome: "done", message: `The script is in place at ${details.scriptPath}. Add the entries to ${details.file} by hand.`, file: { ...file, scriptMissing: false } };
	}
	if (details.byHand !== null) return { outcome: "refused", message: `${details.byHand} Nothing was written.` };
	return action === "install" ? installStep(found, file) : removeStep(found, file);
}

async function change(store: StatusHookStore, request: StatusHookRequest, action: "install" | "remove"): Promise<StatusHookResult> {
	const answer = async (outcome: StatusHookResult["outcome"], message: string): Promise<StatusHookResult> => ({ outcome, message, hooks: await statusHooks(store) });
	if (!store.agents().some(row => programOf(row) === request.agent)) return answer("refused", "No saved agent in Settings, Agents runs that agent. Nothing was written.");
	const found = inspect(store, request.agent);
	if (found === null) return answer("refused", "That agent has no status hook. Nothing was written.");
	const step = hookChange(found, request.token, action, fileOf(store, request.agent));
	if (step.file) store.files.set(request.agent, step.file);
	return answer(step.outcome, step.message);
}

const RETIRED_FILE = `~/${RETIRED_GEMINI_FILE.join("/")}`;

/** The retired Gemini CLI entries in the mock's file, and the file without them, or null when there are none. */
function inspectRetired(store: StatusHookStore): { view: RetiredHookView; removed: string | null | undefined } | null {
	const file = store.retired;
	const plan = planRetiredGeminiHook(file.text, SCRIPT_PATH);
	if (plan.present.length === 0) return null;
	const byHand = file.byHand ?? (plan.comments ? `${RETIRED_FILE} holds comments, which the app would drop if it wrote the file.` : plan.unsafe ? `${RETIRED_FILE} holds a value the app could not write back exactly.` : null);
	return { view: { file: RETIRED_FILE, present: plan.present, byHand, token: tokenOf(file) }, removed: byHand === null ? plan.removed : undefined };
}

/** Take the retired entries out of the mock's file, as the main process does. */
function removeRetired(store: StatusHookStore, request: RetiredHookRequest): RetiredHookResult {
	const answer = (outcome: RetiredHookResult["outcome"], message: string): RetiredHookResult => ({ outcome, message, retired: inspectRetired(store)?.view ?? null });
	const found = inspectRetired(store);
	if (found === null) return answer("refused", "The app's Gemini CLI entries are not there. Nothing was written.");
	if (found.view.token !== request.token) return answer("changed-since", `${RETIRED_FILE} changed since it was shown. Nothing was written; look at it again.`);
	if (found.view.byHand !== null || found.removed === undefined) return answer("refused", `${found.view.byHand ?? `${RETIRED_FILE} cannot be written.`} Nothing was written.`);
	store.retired = { ...store.retired, text: found.removed };
	return answer("done", found.removed === null ? `The app's Gemini CLI entries were taken out, and ${RETIRED_FILE}, left empty, was deleted.` : `The app's Gemini CLI entries were taken out of ${RETIRED_FILE}.`);
}

/**
 * The status hooks of the mock engine: each agent's file kept in memory,
 * planned and changed as the main process plans and changes it
 * (src/bun/status-hook-files.ts), with the same answers. Enough for the
 * interface: the script is never different or unreadable here, the
 * settings folder has no quote in its path, and the platform is not Windows.
 */
export function createMockStatusHooks(agents: () => readonly AgentSetting[]): Pick<Engine, "statusHooks" | "installStatusHook" | "removeStatusHook" | "retiredStatusHook" | "removeRetiredStatusHook"> & StatusHookControls {
	const store: StatusHookStore = { agents, files: new Map(), retired: { text: null } };
	return {
		statusHooks: () => statusHooks(store),
		installStatusHook: request => change(store, request, "install"),
		removeStatusHook: request => change(store, request, "remove"),
		setStatusHookFile: (agent, file) => void store.files.set(agent, { ...file }),
		statusHookFile: agent => ({ ...fileOf(store, agent) }),
		retiredStatusHook: async () => inspectRetired(store)?.view ?? null,
		removeRetiredStatusHook: async request => removeRetired(store, request),
		setRetiredHookFile: file => void (store.retired = { ...file }),
		retiredHookFile: () => ({ ...store.retired }),
	};
}
