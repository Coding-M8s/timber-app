import { randomUUID } from "node:crypto";
import { copyFile, mkdir, open, readFile, readdir, rename, rm, rmdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, posix, win32 } from "node:path";
import { type Settings, emptySettings, parseSettings, serializeSettings } from "../shared/settings";
import { messageOf } from "../shared/error-message";
import { STATUS_HOOK_NAME, STATUS_HOOK_POWERSHELL_NAME } from "../shared/status-hooks";

type Environment = Record<string, string | undefined>;

/** The folder inside the per-user configuration directory, and the file in it. */
const SETTINGS_FOLDER = "timber-app";
const SETTINGS_FILE = "settings.json";

/**
 * Where the settings file lives: the per-user configuration directory of the
 * platform. That is %APPDATA% on Windows, ~/Library/Application Support on
 * macOS, and $XDG_CONFIG_HOME or ~/.config elsewhere.
 */
export function settingsFilePath(
	environment: Environment = process.env,
	platform: string = process.platform,
	home: string = homedir(),
): string {
	if (platform === "win32") {
		const roaming = environment.APPDATA || win32.join(home, "AppData", "Roaming");
		return win32.join(roaming, SETTINGS_FOLDER, SETTINGS_FILE);
	}
	if (platform === "darwin") {
		return posix.join(home, "Library", "Application Support", SETTINGS_FOLDER, SETTINGS_FILE);
	}
	// The XDG specification says to ignore a relative value.
	const configured = environment.XDG_CONFIG_HOME;
	const base = configured && posix.isAbsolute(configured) ? configured : posix.join(home, ".config");
	return posix.join(base, SETTINGS_FOLDER, SETTINGS_FILE);
}

/**
 * Read the settings file. This never fails, so a missing, unreadable, or
 * damaged file cannot stop the app from starting: the app then begins with
 * empty settings. A damaged file is first copied to `<file>.damaged`, so the
 * next save does not destroy what a person may want to repair.
 */
export async function readSettings(file: string, warn: (message: string) => void = console.warn): Promise<Settings> {
	let text: string;
	try {
		text = await readFile(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") warn(`Could not read settings at ${file}: ${messageOf(error)}`);
		return emptySettings();
	}
	const settings = parseSettings(text);
	if (settings) return settings;

	const kept = `${file}.damaged`;
	try {
		await copyFile(file, kept);
		warn(`The settings file at ${file} is damaged. Starting with empty settings. A copy was kept at ${kept}.`);
	} catch (error) {
		warn(`The settings file at ${file} is damaged, and it could not be copied to ${kept}: ${messageOf(error)}. Starting with empty settings.`);
	}
	return emptySettings();
}

/**
 * Write the settings file atomically: the text goes to a temporary file in the
 * same folder, is flushed to disk, and is then renamed over the real one. A
 * crash at any point leaves either the old file or the new one, never a part.
 */
export async function writeSettings(file: string, settings: Settings): Promise<void> {
	await mkdir(dirname(file), { recursive: true });
	const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
	try {
		const handle = await open(temporary, "wx");
		try {
			await handle.writeFile(serializeSettings(settings), "utf8");
			await handle.sync();
		} finally {
			await handle.close();
		}
		await rename(temporary, file);
	} catch (error) {
		await rm(temporary, { force: true });
		throw error;
	}
}

/**
 * Delete the settings: the file, a copy kept of a damaged one, any
 * temporary file a save left behind, and the status hook script (see
 * ../shared/status-hooks.ts). Entries left in an agent's file then name a
 * missing command, which the agent takes as a hook that failed and goes on.
 * The folder goes too when nothing else is in it. Anything else in the
 * folder is not the app's and stays.
 */
export async function removeSettings(file: string): Promise<void> {
	const folder = dirname(file);
	const name = basename(file);
	let entries: string[];
	try {
		entries = await readdir(folder);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
		throw error;
	}
	for (const entry of entries) {
		const ours = entry === name || entry === `${name}.damaged` || entry === STATUS_HOOK_NAME || entry === STATUS_HOOK_POWERSHELL_NAME || (entry.startsWith(`${name}.`) && entry.endsWith(".tmp"));
		if (ours) await rm(join(folder, entry), { force: true });
	}
	try {
		await rmdir(folder);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code !== "ENOTEMPTY" && code !== "EEXIST" && code !== "ENOENT") throw error;
	}
}

/**
 * The one holder of the settings file in the main process. Everything that
 * saves a part of the settings goes through it, so the repository list and
 * the layout cannot save over each other.
 */
export interface SettingsHolder {
	/** The settings file. */
	readonly file: string;
	/** The settings as last read or saved. The file is read once, on first use. */
	current(): Promise<Settings>;
	/** Write the settings. Memory changes only after the save worked. */
	save(next: Settings): Promise<void>;
	/**
	 * Hear every save that worked, with the settings from before it and the ones saved. A listener that throws never
	 * fails the save. Returns a function that stops listening.
	 */
	onSaved(listener: (before: Settings, after: Settings) => void): () => void;
	/** Run a change after every change asked for before it, so that each one builds on what the last one saved. */
	inTurn<Result>(task: () => Promise<Result>): Promise<Result>;
	/**
	 * Delete the settings, after every change asked for before, and refuse
	 * every save from then on. For uninstalling: nothing may write the file
	 * back before the app quits.
	 */
	discard(): Promise<void>;
}

export function createSettingsHolder(file: string, warn: (message: string) => void = console.warn): SettingsHolder {
	let saved: Promise<Settings> | null = null;
	let last: Promise<unknown> = Promise.resolve();
	let discarded = false;
	const listeners = new Set<(before: Settings, after: Settings) => void>();
	function inTurn<Result>(task: () => Promise<Result>): Promise<Result> {
		const run = last.then(task);
		last = run.catch(() => {});
		return run;
	}
	return {
		file,
		current: () => saved ??= readSettings(file, warn),
		async save(next) {
			if (discarded) throw new Error("The settings were deleted with the app, so nothing is saved any more.");
			const before = await (saved ??= readSettings(file, warn));
			await writeSettings(file, next);
			saved = Promise.resolve(next);
			for (const listener of [...listeners]) {
				try {
					listener(before, next);
				} catch (error) {
					warn(`A listener of the saved settings failed: ${messageOf(error)}`);
				}
			}
		},
		onSaved(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		inTurn,
		discard: () => inTurn(async () => {
			discarded = true;
			await removeSettings(file);
		}),
	};
}
