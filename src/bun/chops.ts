import { createHash } from "node:crypto";
import { constants, statSync } from "node:fs";
import { type FileHandle, lstat, open } from "node:fs/promises";
import { join } from "node:path";
import { messageOf } from "../shared/error-message";
import {
	CHOPS_FILE, CHOPS_FILE_BYTES, type ChopApprovals, type ChopList, type ChopsFileState, type ChopsRequest, type Chop, type ListedChop, type PersonalChop, type RunChopRequest, type RunChopResult,
	approvesChop, changedAgent, chopDigestInput, chopToRun, noPromptAgent, isChopApproved, listedChops, mergeChops, parseChopsFile, withAsking,
} from "../shared/chops";
import { type AgentSetting, findAgent } from "../shared/agent";
import { type AgentLookup, defaultAgent, whyNoDefaultAgent } from "../shared/agent-lookup";
import { type FileChopSounds, chopSoundToPlay } from "../shared/chop-sounds";
import type { SoundChoice } from "../shared/sound-setting";
import { sessionChopOf } from "../shared/session-chop";
import { removalRefusal } from "../shared/removals";
import type { StartGate } from "../shared/sleeping-sessions";
import type { OpenTerminalRequest, OpenTerminalResult, PasteResult, SessionChop, TerminalSession } from "../shared/terminal";
import type { FindRepository } from "./listed-worktree";
import type { ChopInput } from "./terminals";
import { readAgentChoice } from "./saved-agents";

export interface ChopsDependencies {
	findRepository: FindRepository;
	/** The personal chops as saved now. Read for every request, so a save shows at once. */
	personal: () => Promise<readonly PersonalChop[]>;
	/** The approvals of repository chops as saved now. None when left out. */
	approvals?: () => Promise<ChopApprovals>;
	/** Keep an approval, and say the repository's chops changed, as fewer of them ask now. Throws when it could not be saved. */
	approve?: (repository: string, digest: string) => Promise<void>;
	/** Start the person's shell with a command chop typed into it, or an agent with a prompt to send (`TerminalSessions.open`). Without it, nothing runs. */
	openTerminal?: (request: OpenTerminalRequest, chop: ChopInput, gate?: StartGate) => Promise<OpenTerminalResult>;
	/** Send a prompt to a running agent session of a worktree (`TerminalSessions.sendPrompt`). Without it, no prompt goes to a running agent. */
	sendPrompt?: (id: string, repository: string, worktreePath: string, text: string, chop: SessionChop) => PasteResult;
	/** The session with this id now, for the answer after a prompt went to it. */
	session?: (id: string) => TerminalSession | null;
	/** The agents as saved in Settings, for the agent a prompt chop starts. None when left out. */
	agents?: () => Promise<readonly AgentSetting[]>;
	/**
	 * Whether a saved agent can start, looked for as its session looks for it
	 * (`TerminalSessions.locateAgent`). A prompt chop that names no agent
	 * starts the default agent: the one `repositoryAgent` names, or the first
	 * saved one this finds (`defaultAgent` in ../shared/agent-lookup.ts).
	 */
	locate: (agent: AgentSetting) => AgentLookup;
	/** The name of the agent a repository has as its default, by its primary checkout, or null for none. None when left out. */
	repositoryAgent?: (checkout: string) => Promise<string | null>;
	/** The sounds kept for file chops, and whether chop sounds play, as saved now. None, and on, when left out. */
	chopSounds?: () => Promise<{ play: boolean; file: FileChopSounds }>;
	/** Play a chop's sound as it starts, without waiting, through the app's one sound player. Without it, nothing plays. */
	playSound?: (choice: SoundChoice) => void;
	/** Say that a chop ran, by its repository's primary checkout and its name, whoever asked. */
	ran?: (checkout: string, chop: string) => void;
	warn?: (message: string) => void;
}

export interface Chops {
	/** A repository's chops, with the main checkout's file read anew. Read-only: nothing is written or created. */
	list(request: ChopsRequest): Promise<ChopList>;
	/**
	 * Run a command chop, or send a prompt chop, in a worktree, as `Engine.runChop` says. `removing` is a phone's (issue
	 * 1623): whether the worktree waits to be removed or is being removed, asked before anything is read and again right
	 * before the program starts or the prompt is sent.
	 */
	run(request: RunChopRequest, removing?: () => boolean): Promise<RunChopResult>;
}

/** The digest an approval keeps: SHA-256 of the kind, the text, and a prompt's agent (`chopDigestInput`), in hex. */
export function chopDigest(chop: Pick<Chop, "kind" | "text"> & { agent?: string | null }): string {
	return createHash("sha256").update(chopDigestInput(chop), "utf8").digest("hex");
}

function isFolder(path: string): boolean {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code;

/** Whether a failure means there is no file there: the folder or the file is missing, or a part of the path is a file. */
const isAbsent = (error: unknown) => codeOf(error) === "ENOENT" || codeOf(error) === "ENOTDIR";

/** A phone's run refused for a worktree that is being removed (issue 1623), or null. */
function refusedForRemoval({ session }: RunChopRequest, removing: (() => boolean) | undefined): RunChopResult | null {
	return removing?.() === true ? { outcome: "failed", message: removalRefusal(session === undefined ? "started" : "sent") } : null;
}

export type ChopsFileRead = { file: ChopsFileState; chops: Chop[] };

/** The answer for a repository file that is not there. */
const missing = (): ChopsFileRead => ({ file: { state: "missing" }, chops: [] });

/** The answer for a repository file that is there but not read, and why, which never quotes it. */
const damaged = (message: string): ChopsFileRead => ({ file: { state: "damaged", message }, chops: [] });

/**
 * The answer when the `.timber` folder or the file in it is not what may be
 * opened (see `readChopsFile`), or null when both are: a folder and a
 * regular file, neither a symbolic link.
 */
async function chopsFilePlaceProblem(folder: string, path: string): Promise<ChopsFileRead | null> {
	try {
		const info = await lstat(folder);
		if (info.isSymbolicLink()) return damaged("The .timber folder is a symbolic link, so the app does not follow it.");
		if (!info.isDirectory()) return missing();
		const fileInfo = await lstat(path);
		if (fileInfo.isSymbolicLink()) return damaged("It is a symbolic link, so the app does not follow it.");
		if (!fileInfo.isFile()) return damaged("It is not a regular file.");
	} catch (error) {
		if (isAbsent(error)) return missing();
		return damaged(`Could not read it: ${messageOf(error)}`);
	}
	return null;
}

/**
 * The text of the opened repository file, or the answer when it is not a
 * regular file, larger than `CHOPS_FILE_BYTES`, or not UTF-8. A failure to
 * read it is thrown.
 */
async function chopsFileText(handle: FileHandle): Promise<{ ok: true; text: string } | { ok: false; answer: ChopsFileRead }> {
	const refuse = (message: string) => ({ ok: false as const, answer: damaged(message) });
	const info = await handle.stat();
	if (!info.isFile()) return refuse("It is not a regular file.");
	if (info.size > CHOPS_FILE_BYTES) return refuse(`It is larger than ${CHOPS_FILE_BYTES / 1024} KB.`);
	const buffer = Buffer.alloc(CHOPS_FILE_BYTES + 1);
	let size = 0;
	// Read up to one byte past the limit, in case the file grew after the size was checked.
	while (size < buffer.length) {
		const { bytesRead } = await handle.read(buffer, size, buffer.length - size, size);
		if (bytesRead === 0) break;
		size += bytesRead;
	}
	if (size > CHOPS_FILE_BYTES) return refuse(`It is larger than ${CHOPS_FILE_BYTES / 1024} KB.`);
	try {
		return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, size)) };
	} catch {
		return refuse("It is not UTF-8 text.");
	}
}

/**
 * Read the repository file of a main checkout, safely, since its content comes
 * from the repository:
 *
 * - `.timber` must be a folder and `chops.json` a regular file, neither a
 *   symbolic link, so the file cannot point elsewhere on the machine. A link,
 *   a folder, or a device is reported as damaged and never opened.
 * - It is opened without following a link and without blocking, so a link
 *   put there after the check, or a named pipe, cannot hang or redirect the
 *   read, and its size is checked on what was opened.
 * - It must be UTF-8 and at most `CHOPS_FILE_BYTES`.
 * - A reason never quotes the file.
 *
 * Nothing is written, and a missing folder is not created.
 */
export async function readChopsFile(checkout: string): Promise<ChopsFileRead> {
	const folder = join(checkout, ".timber");
	const path = join(checkout, ...CHOPS_FILE.split("/"));
	const placed = await chopsFilePlaceProblem(folder, path);
	if (placed !== null) return placed;

	let text: string;
	try {
		// O_NOFOLLOW and O_NONBLOCK are not there on Windows, where 0 leaves them out.
		const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
		try {
			const read = await chopsFileText(handle);
			if (!read.ok) return read.answer;
			text = read.text;
		} finally {
			await handle.close();
		}
	} catch (error) {
		if (isAbsent(error)) return missing();
		if (codeOf(error) === "ELOOP") return damaged("It is a symbolic link, so the app does not follow it.");
		return damaged(`Could not read it: ${messageOf(error)}`);
	}

	const reading = parseChopsFile(text);
	return reading.ok ? { file: { state: "read" }, chops: reading.chops } : damaged(reading.message);
}

/**
 * The chops of a repository: the person's saved chops merged with the file
 * in the repository's main checkout (`mergeChops` in ../shared/chops.ts), the
 * same for every worktree. Only a repository in the app's list whose primary
 * checkout's folder is there. The file is read on every call and never
 * cached, so a change to it shows on the next read.
 */
export function createChops({
	findRepository, personal, approvals = async () => ({}), approve = async () => {}, openTerminal, sendPrompt, session: sessionOf = () => null, agents = async () => [], locate, repositoryAgent = async () => null,
	chopSounds = async () => ({ play: true, file: {} }), playSound, ran, warn = console.warn,
}: ChopsDependencies): Chops {
	/** The chop sounds as saved, or none with a warning when they cannot be read: a sound never stops a chop. */
	async function savedSounds(): Promise<{ play: boolean; file: FileChopSounds }> {
		try {
			return await chopSounds();
		} catch (error) {
			warn(`Could not read the chop sounds: ${messageOf(error)}`);
			return { play: false, file: {} };
		}
	}

	/** The list, and the primary checkout it was read for, which keys both the merge and the approvals. */
	async function read(request: ChopsRequest): Promise<{ list: ChopList; checkout: string; play: boolean }> {
		const notRead = "No chops were read.";
		const answer = (list: ChopList, checkout = request.repository, play = false) => ({ list, checkout, play });
		let repository;
		try {
			repository = await findRepository(request.repository);
		} catch (error) {
			return answer({ outcome: "failed", message: `Could not read the repository at ${request.repository}: ${messageOf(error)}. ${notRead}` });
		}
		if (repository === null) return answer({ outcome: "not-listed", message: `${request.repository} is not a repository in this app's list. ${notRead}` });
		if (!isFolder(repository.path)) return answer({ outcome: "not-listed", message: `The folder of the main checkout, ${repository.path}, is missing. ${notRead}` });
		let saved: readonly PersonalChop[];
		try {
			saved = await personal();
		} catch (error) {
			return answer({ outcome: "failed", message: `Could not read the saved chops: ${messageOf(error)}` });
		}
		const { file, chops } = await readChopsFile(repository.path);
		const sounds = await savedSounds();
		const merged = mergeChops(saved, repository.path, chops, Object.hasOwn(sounds.file, repository.path) ? sounds.file[repository.path] : []);
		return answer({ outcome: "listed", file, path: join(repository.path, ...CHOPS_FILE.split("/")), ...merged }, repository.path, sounds.play);
	}

	/** The approvals as saved, or none with a warning when they cannot be read: then every repository chop asks. */
	async function savedApprovals(): Promise<ChopApprovals> {
		try {
			return await approvals();
		} catch (error) {
			warn(`Could not read the chop approvals: ${messageOf(error)}`);
			return {};
		}
	}

	/** Start a chop that may run: a command's shell, a new agent with a prompt, or a prompt to a running agent. */
	async function start(request: RunChopRequest, chop: ListedChop, agent: AgentSetting | null, text: string, removing: (() => boolean) | undefined): Promise<RunChopResult> {
		const where = { repository: request.repository, worktree: request.worktree, cols: request.cols, rows: request.rows };
		// The chop's own text, not the one edited for this run, says which chop it is.
		const recorded = sessionChopOf(chop);
		const gate: StartGate | undefined = removing && (() => removing() ? removalRefusal("started") : null);
		if (chop.kind === "command") return openTerminal!(where, { kind: "command", name: chop.name, text, chop: recorded }, gate);
		if (agent !== null) return openTerminal!({ ...where, agent: agent.name }, { kind: "prompt", text, chop: recorded }, gate);
		if (sendPrompt === undefined) return { outcome: "unsupported", message: "Prompts cannot be sent here. Nothing was sent." };
		// Nothing is awaited between here and the send.
		const held = refusedForRemoval(request, removing);
		if (held !== null) return held;
		// The session must be in this repository's worktree: an approval for one repository never reaches another's agent.
		const sent = sendPrompt(request.session!, request.repository, request.worktree, text, recorded);
		if (sent.outcome !== "pasted") return sent;
		const target = sessionOf(request.session!);
		return target === null ? { outcome: "gone", message: "The session has ended." } : { outcome: "sent", session: target };
	}

	/** The agent a prompt chop starts in a new session, none for anything else, or the answer when there is none to start. */
	async function agentToStart(request: RunChopRequest, chop: ListedChop, checkout: string): Promise<{ ok: true; agent: AgentSetting | null } | { ok: false; answer: RunChopResult }> {
		if (chop.kind !== "prompt" || request.session !== undefined) return { ok: true, agent: null };
		const choice = await readAgentChoice(agents, repositoryAgent, locate, checkout);
		if (!choice.ok) return { ok: false, answer: { outcome: "failed", message: choice.message } };
		const { saved, locations, pick } = choice;
		// A chop that names an agent gets that one, found or not, or none, never another. One that names none gets the default agent: the repository's, or the first saved one found.
		const agent = chop.agent === null ? defaultAgent(saved, locations, pick) : findAgent(saved, chop.agent);
		if (agent === null) return { ok: false, answer: { outcome: "not-configured", message: noPromptAgent(chop, whyNoDefaultAgent(saved, locations, pick)) } };
		const changed = changedAgent(request, chop, agent);
		return changed === null ? { ok: true, agent } : { ok: false, answer: changed };
	}

	/**
	 * The answer asking for approval when the chop is not approved and the
	 * person did not agree to this run, or null when it may run. An approval
	 * the person gave is kept.
	 */
	async function approval(request: RunChopRequest, chop: ListedChop, checkout: string, path: string): Promise<RunChopResult | null> {
		const digest = chopDigest(chop);
		if (isChopApproved(await savedApprovals(), checkout, chop, digest)) return null;
		if (!approvesChop(request, chop)) return { outcome: "needs-approval", chop, path };
		try {
			await approve(checkout, digest);
		} catch (error) {
			// The person agreed to this run: it goes ahead, and the next one asks again.
			warn(`Could not save the approval of a chop: ${messageOf(error)}`);
		}
		return null;
	}

	/** The chop started: it is told, and its sound plays, as read with the chop, through the player's own rules (one at a time, at most 4 seconds). */
	function started(chop: ListedChop, checkout: string, play: boolean): void {
		ran?.(checkout, chop.name);
		const sound = chopSoundToPlay(chop, play);
		if (sound !== null) playSound?.(sound);
	}

	return {
		async list(request) {
			const { list, checkout } = await read(request);
			return withAsking(list, await savedApprovals(), checkout, chopDigest);
		},
		async run(request, removing) {
			// Also before anything is read, so no approval is asked or kept for a chop that cannot run.
			const held = refusedForRemoval(request, removing);
			if (held !== null) return held;
			if (openTerminal === undefined) return { outcome: "unsupported", message: "Chops cannot run here. Nothing was started." };
			if (typeof request.chop !== "string") return { outcome: "no-chop", message: "The request names no chop. Nothing was started." };
			// Read once: the text approved is the text that runs.
			const { list: listed, checkout, play } = await read({ repository: request.repository });
			if (listed.outcome !== "listed") return { outcome: listed.outcome === "not-listed" ? "not-listed" : "failed", message: listed.message };
			const picked = chopToRun(listedChops(listed), request);
			if (!picked.ok) return picked.answer;
			const { chop, text } = picked;
			// The agent a new session starts is found before asking for approval, so a prompt that cannot go asks nothing.
			const agent = await agentToStart(request, chop, checkout);
			if (!agent.ok) return agent.answer;
			const unapproved = await approval(request, chop, checkout, listed.path);
			if (unapproved !== null) return unapproved;
			const result = await start(request, chop, agent.agent, text, removing);
			if (result.outcome === "opened" || result.outcome === "sent") started(chop, checkout, play);
			return result;
		},
	};
}
