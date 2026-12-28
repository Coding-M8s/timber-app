import {
	CHOPS_FILE, type ChopApprovals, type ChopList, type ChopsFileState, type Chop, type PersonalChop, type RunChopRequest, type RunChopResult,
	approvesChop, changedAgent, chopDigestInput, chopSessionProblem, chopToRun, findListedChop, isChopApproved, listedChops, mergeChops, noPromptAgent, parseChopsFile, withAsking, withChopApproval,
} from "../../shared/chops";
import { type AgentSetting, findAgent } from "../../shared/agent";
import { type AgentLocation, defaultAgent, whyNoDefaultAgent } from "../../shared/agent-lookup";
import { type FileChopSounds, chopSoundToPlay } from "../../shared/chop-sounds";
import { sessionChopOf } from "../../shared/session-chop";
import type { SoundChoice } from "../../shared/sound-setting";
import type { ChopTerminals } from "./mock-terminals";
import type { EmitEngineEvent } from "../../shared/engine-events";

/**
 * The repository chops files of the sample repositories, by the path of the
 * main checkout, as text, read through the same parser and merge as the
 * desktop app. The sample Timber repository shares a few, the API server has
 * a damaged file, and the rest have none.
 */
export const sampleChopsFiles: Readonly<Record<string, string>> = {
	"/work/timber": `${JSON.stringify({
		version: 1,
		chops: [
			{ name: "Test", kind: "command", text: "bun test", description: "Run every test once" },
			{ name: "Dev server", kind: "command", text: "bun run dev:web", description: "The interface in a browser, with sample data" },
			{ name: "Review the diff", kind: "prompt", text: "Review the changes on this branch against main.\nList risks and missing tests, most serious first.", agent: "Claude Code" },
		],
	}, null, "\t")}\n`,
	"/work/api-server": `{ "version": 1, "chops": [ { "name": "Lint", "kind": "script", "text": "bun run lint" } ] }\n`,
};

export interface ChopsControls {
	/** Decide the text of a repository's chops file, by its main checkout, or null for no file. Heard through `onChopsChanged`, as the main process's watch would. */
	setChopsFile(repository: string, text: string | null): void;
	/** The approvals the mock keeps, by repository, as digest inputs (`chopDigestInput`). */
	chopApprovals(): ChopApprovals;
	/** The chop sounds played as chops started, oldest first: the chop's name and its sound. */
	chopSounds(): { chop: string; sound: SoundChoice }[];
}

/** What the mock's chops keep between calls. */
interface ChopsState {
	files: Map<string, string>;
	approvals: ChopApprovals;
	/** Say a repository's chops changed, heard after what changed them has answered. */
	changed: (repository: string) => void;
	/** Say a chop ran, heard as `changed` is. */
	ran: (repository: string, chop: string) => void;
	/** The chop sounds played, oldest first. */
	played: { chop: string; sound: SoundChoice }[];
}

/** How a repository's chops file reads, as the desktop app reads it, and the chops in it. */
export function readChopsText(text: string | undefined): { file: ChopsFileState; chops: Chop[] } {
	if (text === undefined) return { file: { state: "missing" }, chops: [] };
	const reading = parseChopsFile(text);
	return reading.ok ? { file: { state: "read" }, chops: reading.chops } : { file: { state: "damaged", message: reading.message }, chops: [] };
}

/** The answer for a repository that is listed: its file read as the desktop app reads it, merged with the saved chops. */
function listChops(state: ChopsState, repository: string, personal: readonly PersonalChop[], fileSounds: FileChopSounds = {}): ChopList {
	const { file, chops } = readChopsText(state.files.get(repository));
	const list: ChopList = { outcome: "listed", file, path: `${repository}/${CHOPS_FILE}`, ...mergeChops(personal, repository, chops, Object.hasOwn(fileSounds, repository) ? fileSounds[repository] : []) };
	return withAsking(list, state.approvals, repository, chopDigestInput);
}

/**
 * As the main process: the chop is read once, a repository chop runs once
 * its text is approved, a command's shell is named after it, and a prompt
 * goes to the session named or to a new agent: the chop's, or the default
 * agent, the one the repository names (`pick`) or the first saved one `locations` found (`defaultAgent`). Once it started, its sound plays, unless chop sounds are off.
 */
async function runChop(state: ChopsState, request: RunChopRequest, listed: ChopList, terminals: ChopTerminals, agents: readonly AgentSetting[], locations: readonly AgentLocation[], playChopSounds = true, pick: string | null = null): Promise<RunChopResult> {
	const result = await startChop(state, request, listed, terminals, agents, locations, pick);
	if (result.outcome === "opened" || result.outcome === "sent") {
		const chop = findListedChop(listedChops(listed), request.chop)!;
		state.ran(request.repository, chop.name);
		const sound = chopSoundToPlay(chop, playChopSounds);
		if (sound !== null) state.played.push({ chop: chop.name, sound: structuredClone(sound) });
	}
	return result;
}

/** Why a request that names a session cannot run the chop, or null (see ../../shared/chops.ts). */
export const sessionProblem = chopSessionProblem;

/** The agent a chop starts: none for a command or a prompt sent to a session, else the chop's or the default one, or why there is none. */
export function chopAgent(chop: Chop, request: Pick<RunChopRequest, "session">, agents: readonly AgentSetting[], locations: readonly AgentLocation[], pick: string | null): { ok: true; agent: AgentSetting | null } | { ok: false; message: string } {
	if (chop.kind !== "prompt" || request.session !== undefined) return { ok: true, agent: null };
	const agent = chop.agent === null ? defaultAgent(agents, locations, pick) : findAgent(agents, chop.agent);
	return agent === null ? { ok: false, message: noPromptAgent(chop, whyNoDefaultAgent(agents, locations, pick)) } : { ok: true, agent };
}

async function startChop(state: ChopsState, request: RunChopRequest, listed: ChopList, terminals: ChopTerminals, agents: readonly AgentSetting[], locations: readonly AgentLocation[], pick: string | null): Promise<RunChopResult> {
	if (listed.outcome !== "listed") return { outcome: listed.outcome === "not-listed" ? "not-listed" : "failed", message: listed.message };
	const picked = chopToRun(listedChops(listed), request);
	if (!picked.ok) return structuredClone(picked.answer);
	const { chop } = picked;
	const agent = chopAgent(chop, request, agents, locations, pick);
	if (!agent.ok) return { outcome: "not-configured", message: agent.message };
	const changed = changedAgent(request, chop, agent.agent);
	if (changed !== null) return structuredClone(changed);
	// The browser has no SHA-256 to call at once; the digest input stands in, in memory only.
	const digest = chopDigestInput(chop);
	if (!isChopApproved(state.approvals, request.repository, chop, digest)) {
		if (!approvesChop(request, chop)) return { outcome: "needs-approval", chop: structuredClone(chop), path: listed.path };
		state.approvals = withChopApproval(state.approvals, request.repository, digest);
		// As the main process: the list no longer says this one asks.
		state.changed(request.repository);
	}
	return openChop(request, chop, picked.text, agent.agent, terminals);
}

/** Start an approved chop: a command or a new agent in a new session, or a prompt typed into the session named. */
async function openChop(request: RunChopRequest, chop: Chop, text: string, agent: AgentSetting | null, terminals: ChopTerminals): Promise<RunChopResult> {
	const where = { repository: request.repository, worktree: request.worktree, cols: request.cols, rows: request.rows };
	const recorded = sessionChopOf(chop);
	if (chop.kind === "command") return terminals.openChopTerminal(where, { kind: "command", name: chop.name, text, chop: recorded });
	if (agent !== null) return terminals.openChopTerminal({ ...where, agent: agent.name }, { kind: "prompt", text, chop: recorded });
	const sent = terminals.sendPrompt(request.session!, request.repository, request.worktree, text, recorded);
	if (sent.outcome !== "pasted") return sent;
	const target = terminals.sessionById(request.session!);
	return target === null ? { outcome: "gone", message: "The session has ended." } : { outcome: "sent", session: target };
}

/** The mock's chops: files by main checkout, approvals in memory, and running through the pretend terminals. */
export function createMockChops(emit: EmitEngineEvent) {
	const changed = (repository: string) => void Promise.resolve().then(() => emit("chopsChanged", repository));
	const ran = (repository: string, chop: string) => void Promise.resolve().then(() => emit("chopRan", { repository, chop }));
	const state: ChopsState = { files: new Map<string, string>(Object.entries(sampleChopsFiles)), approvals: {}, changed, ran, played: [] };

	return {
		list: (repository: string, personal: readonly PersonalChop[], fileSounds?: FileChopSounds): ChopList => listChops(state, repository, personal, fileSounds),
		run: (request: RunChopRequest, listed: ChopList, terminals: ChopTerminals, agents: readonly AgentSetting[], locations: readonly AgentLocation[], playChopSounds?: boolean, pick?: string | null): Promise<RunChopResult> =>
			runChop(state, request, listed, terminals, agents, locations, playChopSounds, pick),
		controls: {
			setChopsFile(repository, text) {
				if (text === null) state.files.delete(repository);
				else state.files.set(repository, text);
				changed(repository);
			},
			chopApprovals: () => structuredClone(state.approvals),
			chopSounds: () => structuredClone(state.played),
		} satisfies ChopsControls,
	};
}
