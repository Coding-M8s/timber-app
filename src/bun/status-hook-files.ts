import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, chmod, lstat, mkdir, readFile, readlink, realpath, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { type AgentHook, type AgentId, agentById } from "../shared/agent-registry";
import { messageOf } from "../shared/error-message";
import {
	type HookDetails, type HookState, RETIRED_GEMINI_FILE, type RetiredHookRequest, type RetiredHookResult, type RetiredHookView,
	type StatusHookRequest, type StatusHookResult, type StatusHookView,
	hookCommand, hookKind, hookedAgent, isPowerShellScript, planHook, planRetiredGeminiHook, reportedStates, statusHookScript,
} from "../shared/status-hooks";

/** An agent's file larger than this is not read: hook files are a few kilobytes. */
const FILE_LIMIT = 1024 * 1024;

export interface StatusHookFilesDependencies {
	/** The home folder the agents read their files from. */
	home: string;
	/**
	 * Where the script the entries run is written: the app's settings folder,
	 * named by `statusHookName`. A `.ps1` gets the PowerShell script, which
	 * Cursor CLI runs on Windows, and entries that call it with `&`.
	 */
	scriptPath: string;
	/** The agent each saved row runs, in the order saved (`TerminalSessions.savedPrograms`). */
	savedPrograms: () => Promise<{ name: string; agent: AgentId | null }[]>;
	/**
	 * The app's own `XDG_CONFIG_HOME`, for an agent whose file moves with it
	 * (`xdgFile`): used only when it is a full path. The app reads its own
	 * environment, not a session's.
	 */
	xdgConfigHome?: string | undefined;
	/** The operating system, as `process.platform` names it. An earlier version wrote no Gemini CLI entries on Windows, so none are looked for there. */
	platform?: NodeJS.Platform;
}

/**
 * Status hooks in the agents' own files (see ../shared/status-hooks.ts and
 * docs/decision-agent-status-hooks.md).
 *
 * - Only an agent a saved row runs, only its file in the home folder (or
 *   `XDG_CONFIG_HOME`) that the registry names, and only the app's own
 *   entries, or its own plugin file. The window names the agent, never a
 *   file.
 * - A file that is a link, cannot be written, or holds comments is never
 *   written: its entries are shown to add or take out by hand.
 * - Before writing, the file is read again and checked against what was
 *   shown (`token`, a hash of its bytes); a change since stops the write.
 *   Written to a temporary file beside it with the same mode, then renamed
 *   over it. No backup copy is kept: the file can hold secrets.
 * - Nothing of the file but the app's entries leaves this module.
 *
 * The entries an earlier version added to Gemini CLI's `settings.json`,
 * whose hook the app no longer offers (issue 1061), are found and taken out
 * the same way, whatever the saved rows run (`retired`, `removeRetired`).
 */
export interface StatusHookFiles {
	list(): Promise<StatusHookView[]>;
	install(request: StatusHookRequest): Promise<StatusHookResult>;
	remove(request: StatusHookRequest): Promise<StatusHookResult>;
	retired(): Promise<RetiredHookView | null>;
	removeRetired(request: RetiredHookRequest): Promise<RetiredHookResult>;
}

/** What the agent's file is, read. */
interface FileRead {
	path: string;
	exists: boolean;
	text: string | null;
	token: string;
	/** Why the app does not write it, or null. */
	byHand: string | null;
	/** Why it cannot be read, or null. */
	unreadable: string | null;
	mode: number;
}

const tokenOf = (bytes: Uint8Array | null) => bytes === null ? "missing" : createHash("sha256").update(bytes).digest("hex");

/** The script the entries run, as found: as the app writes it, missing, unreadable or not to be run, or something else. */
type ScriptState = "same" | "missing" | "unusable" | "different";

/** The agent's file inspected: what the window shows, the file as read, and what the app would write. */
interface Inspected {
	details: HookDetails;
	file: FileRead;
	installed: string | null;
	removed: string | null | undefined;
}

/** An outcome and its message, before the hooks are listed again for the answer. */
type Reply = [StatusHookResult["outcome"], string];

/**
 * The hook's state from the file as read: why it cannot be read, or the
 * plan's. `label` is the file as shown.
 */
export function fileState(unreadable: string | null, planned: HookState, kind: "entries" | "file", label: string): HookState {
	if (unreadable !== null) return { kind: "broken", reason: unreadable };
	// A file of that name not written by the app is named, as no dialog shows it.
	if (kind === "file" && planned.kind === "broken") return { kind: "broken", reason: `${label} is there, but the app did not write it.` };
	return planned;
}

/**
 * Why the app does not write the file: the reason found reading it, else
 * its comments or a value it could not write back, else null. `label` is
 * the file as shown.
 */
export function planByHand(byHand: string | null, plan: { comments: boolean; unsafe: boolean }, label: string): string | null {
	if (byHand !== null) return byHand;
	if (plan.comments) return `${label} holds comments, which the app would drop if it wrote the file.`;
	if (plan.unsafe) return `${label} holds a value the app could not write back exactly.`;
	return null;
}

/** The state of entries that are on or changed, given the script they run. `label` is the script as shown. */
export function withScript(state: HookState, script: ScriptState, label: string): HookState {
	if (script === "missing") return { kind: "broken", reason: `The script its entries run, ${label}, is missing.` };
	if (script === "unusable") return { kind: "broken", reason: `The script its entries run, ${label}, cannot be read or run.` };
	if (script === "different") return { kind: "changed", reason: `The script its entries run, ${label}, is not as the app writes it.`, script: true };
	return state;
}

/** Why the app does not replace the script it found (`label` as shown), or null when it is as written or missing. */
export function scriptRefusal(script: ScriptState, label: string | null): string | null {
	if (script !== "different" && script !== "unusable") return null;
	return `${label} is there but ${script === "unusable" ? "cannot be read or run" : "not as the app writes it"}, so the app does not replace it. Nothing was written.`;
}

/** The answer when the file (`label` as shown) changed since it was shown. */
const changedSince = (label: string): Reply => ["changed-since", `${label} changed since it was shown. Nothing was written; look at it again.`];

/** The message once the hook is off: the app's plugin deleted, the file left empty deleted, or the entries taken out. */
export function removedMessage(name: string, label: string, own: boolean, deleted: boolean): string {
	if (own) return `The ${name} status hook is off: the app's plugin, ${label}, was deleted.`;
	return deleted ? `The ${name} status hook is off, and ${label}, left empty, was deleted.` : `The ${name} status hook is off. The app's entries were taken out of ${label}.`;
}

export function createStatusHookFiles({ home, scriptPath, savedPrograms, xdgConfigHome, platform = process.platform }: StatusHookFilesDependencies): StatusHookFiles {
	// Status hooks were not offered on Windows before issue 1595, so no retired Gemini CLI entries of the app's are there.
	const retiredHere = platform !== "win32";
	// The script as the app writes it at its path.
	const scriptText = statusHookScript(scriptPath);
	// As xdg-basedir reads it, but only a full path: a relative one would follow each session's folder.
	const xdg = xdgConfigHome !== undefined && isAbsolute(xdgConfigHome) ? resolve(xdgConfigHome) : null;

	/** The agent's file: in `XDG_CONFIG_HOME` when it moves with it and that is set, otherwise in the home folder. */
	const pathOf = (hook: AgentHook) => hook.format === "opencode-plugin" && hook.xdgFile !== null && xdg !== null ? join(xdg, ...hook.xdgFile) : join(home, ...hook.file);
	const shown = (path: string) => path === home ? "~" : path.startsWith(home + sep) ? `~${path.slice(home.length)}` : path;

	async function writable(path: string): Promise<boolean> {
		return access(path, constants.W_OK).then(() => true, () => false);
	}

	/**
	 * Why the folders between the home folder and the file are not plain
	 * folders of the home folder, or null. A folder that is a link, as stow
	 * makes for a dotfiles repository, may lead into a repository.
	 */
	async function linkedFolder(path: string): Promise<string | null> {
		// The folders checked start below the home folder, or below XDG_CONFIG_HOME for a file there, which may be outside it.
		const root = xdg !== null && path.startsWith(xdg + sep) && !xdg.startsWith(home + sep) ? xdg : home;
		const realRoot = await realpath(root).catch(() => root);
		let folder = dirname(path);
		// A folder not there yet is made under the first one that is.
		while (!(await lstat(folder).then(() => true, () => false)) && dirname(folder) !== folder) folder = dirname(folder);
		if (folder === root || !folder.startsWith(root + sep)) return null;
		const real = await realpath(folder).catch(() => null);
		const expected = join(realRoot, folder.slice(root.length + 1));
		if (real === expected) return null;
		return `${shown(folder)} is a link to ${real ?? "somewhere that cannot be read"}, so the app does not write in it: it may be in a repository.`;
	}

	async function readAgentFile(path: string): Promise<FileRead> {
		const linked = await linkedFolder(path);
		const base = { path, exists: false, text: null, token: "missing", byHand: linked, unreadable: null, mode: 0o644 };
		const info = await lstat(path).catch((error: NodeJS.ErrnoException) => error.code === "ENOENT" ? null : error);
		if (info instanceof Error) return { ...base, exists: true, token: "unreadable", unreadable: `It cannot be read: ${messageOf(info)}.` };
		if (info === null) return readMissingFile(base);
		const byHand = info.isSymbolicLink() ? await linkedFile(path) : linked;
		return readPresentFile(base, byHand);
	}

	/** A file not there yet, read: why the app would not make it, or null. */
	async function readMissingFile(base: FileRead): Promise<FileRead> {
		// A new file goes in the agent's folder, made if need be, under a home folder that can be written.
		let folder = dirname(base.path);
		while (!(await stat(folder).then(() => true, () => false)) && dirname(folder) !== folder) folder = dirname(folder);
		return { ...base, byHand: base.byHand ?? (await writable(folder) ? null : `${shown(folder)} cannot be written, so the app does not make the file.`) };
	}

	/** Why the app does not write a file that is a link. */
	async function linkedFile(path: string): Promise<string> {
		const target = await readlink(path).catch(() => "another file");
		return `${shown(path)} is a link to ${target}, so the app does not write it: it may be in a repository.`;
	}

	/** A file that is there, read, with why the app does not write it so far (`byHand`). */
	async function readPresentFile(base: FileRead, known: string | null): Promise<FileRead> {
		const { path } = base;
		let byHand = known;
		const real = await stat(path).catch(() => null);
		if (real === null) return { ...base, exists: true, token: "unreadable", byHand, unreadable: "It is a link that leads nowhere." };
		if (!real.isFile()) return { ...base, exists: true, token: "unreadable", byHand, unreadable: "It is not a file." };
		if (real.size > FILE_LIMIT) return { ...base, exists: true, token: "unreadable", byHand, unreadable: "It is too large to read." };
		let bytes: Uint8Array;
		try {
			bytes = await readFile(path);
		} catch (error) {
			return { ...base, exists: true, token: "unreadable", byHand, unreadable: `It cannot be read: ${messageOf(error)}.` };
		}
		if (byHand === null && !(await writable(path))) byHand = `${shown(path)} cannot be written, so the app does not change it.`;
		// The file is replaced by a rename, which needs its folder to be writable too.
		if (byHand === null && !(await writable(dirname(path)))) byHand = `${shown(dirname(path))} cannot be written, so the app does not change ${shown(path)}.`;
		return { path, exists: true, text: new TextDecoder().decode(bytes), token: tokenOf(bytes), byHand, unreadable: null, mode: real.mode & 0o777 };
	}

	/** The script as found: as the app writes it, missing, unreadable or not to be run, or something else. */
	async function scriptState(): Promise<ScriptState> {
		try {
			if ((await readFile(scriptPath, "utf8")) !== scriptText) return "different";
			// PowerShell runs a script with `&` whatever its mode, and Windows keeps no execute bit.
			if (isPowerShellScript(scriptPath)) return "same";
			return (await stat(scriptPath)).mode & 0o100 ? "same" : "unusable";
		} catch (error) {
			return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unusable";
		}
	}

	async function inspect(agent: AgentId): Promise<Inspected | null> {
		const definition = hookedAgent(agent);
		if (definition === null) return null;
		const hook = definition.status.hook;
		// A file of the app's own reports itself: it runs no script.
		const kind = hookKind(hook);
		const path = pathOf(hook);
		const file = await readAgentFile(path);
		const plan = planHook(file.text, hook, scriptPath, agent);
		let state = fileState(file.unreadable, plan.state, kind, shown(path));
		let byHand = planByHand(file.byHand, plan, shown(path));
		if (kind === "entries" && byHand === null && hookCommand(scriptPath, agent, "x") === null) byHand = `The app's settings folder, ${shown(dirname(scriptPath))}, has a quote in its path, which the entries cannot hold.`;
		if (kind === "entries" && (state.kind === "on" || state.kind === "changed")) state = withScript(state, await scriptState(), shown(scriptPath));
		return {
			details: {
				agent, agentName: definition.name, file: shown(path), exists: file.exists, state, byHand, token: file.token,
				entries: plan.entries, present: plan.present, kind,
				script: kind === "entries" ? scriptText : null, scriptPath: kind === "entries" ? shown(scriptPath) : null,
				checked: hook.checked, run: hook.run,
			},
			file,
			installed: byHand === null ? plan.installed : null,
			removed: byHand === null ? plan.removed : undefined,
		};
	}

	async function list(): Promise<StatusHookView[]> {
		const rows = await savedPrograms();
		const found = new Map<AgentId, HookDetails | null>();
		const views: StatusHookView[] = [];
		for (const row of rows) {
			const definition = row.agent === null ? null : agentById(row.agent);
			if (row.agent !== null && definition?.status.source === "hook" && !found.has(row.agent)) found.set(row.agent, (await inspect(row.agent))?.details ?? null);
			views.push({
				name: row.name,
				agent: row.agent,
				source: definition?.status.source ?? "none",
				reports: definition === null ? [] : reportedStates(definition),
				hook: row.agent === null ? null : found.get(row.agent) ?? null,
			});
		}
		return views;
	}

	/** Write a file whole: to a temporary file beside it with `mode`, then renamed over it. */
	async function replace(path: string, text: string, mode: number): Promise<void> {
		await mkdir(dirname(path), { recursive: true });
		const temporary = join(dirname(path), `.${randomUUID()}.timber-app.tmp`);
		try {
			await writeFile(temporary, text, { mode, flag: "wx" });
			await chmod(temporary, mode);
			await rename(temporary, path);
		} catch (error) {
			await rm(temporary, { force: true }).catch(() => undefined);
			throw error;
		}
	}

	/** The answer to a change: its outcome and message, with the hooks listed again. */
	const answer = async (outcome: StatusHookResult["outcome"], message: string): Promise<StatusHookResult> => ({ outcome, message, hooks: await list() });

	async function change(request: StatusHookRequest, action: "install" | "remove"): Promise<StatusHookResult> {
		const rows = await savedPrograms();
		if (!rows.some(row => row.agent === request.agent)) return answer("refused", "No saved agent in Settings, Agents runs that agent. Nothing was written.");
		const found = await inspect(request.agent);
		if (found === null) return answer("refused", "That agent has no status hook. Nothing was written.");
		return answer(...(await changeFound(found, request, action)));
	}

	/** Turn the hook of an agent that has one on or off, as shown (`request.token`). */
	async function changeFound(found: Inspected, request: StatusHookRequest, action: "install" | "remove"): Promise<Reply> {
		const { details } = found;
		if (details.token !== request.token) return changedSince(details.file);
		// A file the app does not write: Turn on only puts the script in place, in the app's own folder, for the entries added by hand.
		if (details.kind !== "file" && details.byHand !== null && action === "install" && details.state.kind === "off" && hookCommand(scriptPath, request.agent, "x") !== null) return placeScript(details);
		if (details.byHand !== null) return ["refused", `${details.byHand} Nothing was written.`];
		try {
			return action === "install" ? await installHook(found, request) : await removeHook(found, request);
		} catch (error) {
			return ["failed", `Could not write ${details.file}: ${messageOf(error)}.`];
		}
	}

	/** Put only the script in place, for entries added by hand. */
	async function placeScript(details: HookDetails): Promise<Reply> {
		const script = await scriptState();
		const refused = scriptRefusal(script, details.scriptPath);
		if (refused !== null) return ["refused", refused];
		try {
			if (script === "missing") await replace(scriptPath, scriptText, 0o755);
		} catch (error) {
			return ["failed", `Could not write ${details.scriptPath}: ${messageOf(error)}.`];
		}
		return ["done", `The script is in place at ${details.scriptPath}. Add the entries to ${details.file} by hand.`];
	}

	/** Turn the hook on: the script in place for entries, then the file written, if it is still as shown. */
	async function installHook(found: Inspected, request: StatusHookRequest): Promise<Reply> {
		const { details, file } = found;
		if (details.state.kind !== "off" || found.installed === null) return ["refused", `The ${details.agentName} status hook is not off. Nothing was written.`];
		const installed = found.installed;
		if (details.kind !== "file") {
			const script = await scriptState();
			const refused = scriptRefusal(script, details.scriptPath);
			if (refused !== null) return ["refused", refused];
			if (script === "missing") await replace(scriptPath, scriptText, 0o755);
		}
		// Read again just before writing: what is written is what was shown.
		if ((await readAgentFile(file.path)).token !== request.token) return changedSince(details.file);
		await replace(file.path, installed, file.exists ? file.mode : 0o644);
		return ["done", `The ${details.agentName} status hook is on, in ${details.file}.`];
	}

	/** Turn the hook off: the app's entries taken out, or its file deleted, if it is still as shown. */
	async function removeHook(found: Inspected, request: StatusHookRequest): Promise<Reply> {
		const { details, file } = found;
		const own = details.kind === "file";
		if (details.present.length === 0 || found.removed === undefined) return ["refused", own ? `${details.file} is not the app's plugin. Nothing was deleted.` : `The app's entries are not in ${details.file}. Nothing was written.`];
		const removed = found.removed;
		if ((await readAgentFile(file.path)).token !== request.token) return changedSince(details.file);
		// A file of the app's own goes whole; its folder stays, as another tool may use it.
		if (removed === null) await unlink(file.path);
		else await replace(file.path, removed, file.mode);
		return ["done", removedMessage(details.agentName, details.file, own, removed === null)];
	}

	/** The app's retired Gemini CLI entries, with the file as read, or null when there are none it can tell apart. */
	async function inspectRetired(): Promise<{ view: RetiredHookView; file: FileRead; removed: string | null | undefined } | null> {
		if (!retiredHere) return null;
		const path = join(home, ...RETIRED_GEMINI_FILE);
		const file = await readAgentFile(path);
		if (file.unreadable !== null) return null;
		const plan = planRetiredGeminiHook(file.text, scriptPath);
		if (plan.present.length === 0) return null;
		const byHand = planByHand(file.byHand, plan, shown(path));
		return { view: { file: shown(path), present: plan.present, byHand, token: file.token }, file, removed: byHand === null ? plan.removed : undefined };
	}

	async function retired(): Promise<RetiredHookView | null> {
		return (await inspectRetired())?.view ?? null;
	}

	/** Take the retired entries out, if the file is still as shown. */
	async function removeRetiredFound(request: RetiredHookRequest): Promise<Reply> {
		const found = await inspectRetired();
		if (found === null) return ["refused", "The app's Gemini CLI entries are not there. Nothing was written."];
		const { view, file, removed } = found;
		if (view.token !== request.token) return changedSince(view.file);
		if (view.byHand !== null || removed === undefined) return ["refused", `${view.byHand ?? `${view.file} cannot be written.`} Nothing was written.`];
		try {
			return await writeRetired(file, removed, view, request.token);
		} catch (error) {
			return ["failed", `Could not write ${view.file}: ${messageOf(error)}.`];
		}
	}

	/** Write the file without the retired entries, or delete it when nothing is left, if it is still as shown. */
	async function writeRetired(file: FileRead, removed: string | null, view: RetiredHookView, token: string): Promise<Reply> {
		if ((await readAgentFile(file.path)).token !== token) return changedSince(view.file);
		if (removed === null) await unlink(file.path);
		else await replace(file.path, removed, file.mode);
		return ["done", removed === null ? `The app's Gemini CLI entries were taken out, and ${view.file}, left empty, was deleted.` : `The app's Gemini CLI entries were taken out of ${view.file}.`];
	}

	async function removeRetired(request: RetiredHookRequest): Promise<RetiredHookResult> {
		const [outcome, message] = await removeRetiredFound(request);
		return { outcome, message, retired: await retired() };
	}

	return {
		list,
		install: request => change(request, "install"),
		remove: request => change(request, "remove"),
		retired,
		removeRetired,
	};
}
