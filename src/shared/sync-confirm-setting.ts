import { isRepositoryPath, tidyPaths } from "./repository-paths";

/**
 * Whether Pull, or Push, shows its dialog, with the commands, before it runs.
 * Pure. Each has a setting of its own, of this one shape, kept in the app's
 * preferences (`pull` and `push`) by the primary checkout of each repository,
 * never in the repository itself, so changing one never changes the other.
 *
 * The dialog shows when `ask` is on and the repository is not in `skip`. With
 * `ask` off, no repository asks. Push still shows its Timber command before
 * it runs without the dialog: on the control, the menu entry, or the palette's
 * line. Publishing a branch that was never published always asks, whatever
 * this says, and so does Align.
 *
 * A saved value that cannot be read, any part of it, takes the default and
 * asks everywhere: nothing here ever turns asking off by accident.
 */
export interface SyncConfirmSetting {
	/** "Ask before pulling" or "Ask before pushing". Off: it runs at once in every repository. */
	ask: boolean;
	/** The primary checkouts whose own switch skips the dialog, sorted, each once. */
	skip: readonly string[];
}

/** The sync actions whose dialog can be skipped, each also the name of its preference. */
export type SkippableSync = "pull" | "push";

export const isSkippableSync = (action: string): action is SkippableSync => action === "pull" || action === "push";

/**
 * The most repositories that can skip the dialog. An entry goes when its
 * repository is removed from the app, so this only stops a hand-edited file
 * from growing without end.
 */
export const SKIP_LIMIT = 500;

export function defaultSyncConfirmSetting(): SyncConfirmSetting {
	return { ask: true, skip: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}


/** The setting from a value that came from outside, or undefined when any of it cannot be read. */
export function readSyncConfirmSetting(value: unknown): SyncConfirmSetting | undefined {
	if (!isRecord(value)) return undefined;
	const { ask, skip } = value;
	if (typeof ask !== "boolean" || !Array.isArray(skip) || !skip.every(isRepositoryPath)) return undefined;
	const paths = tidyPaths(skip);
	if (paths.length > SKIP_LIMIT) return undefined;
	return { ask, skip: paths };
}

export function sameSyncConfirmSetting(one: SyncConfirmSetting, other: SyncConfirmSetting): boolean {
	return one.ask === other.ask && one.skip.length === other.skip.length && one.skip.every((path, index) => path === other.skip[index]);
}

export function writeSyncConfirmSetting(setting: SyncConfirmSetting): unknown {
	return { ask: setting.ask, skip: [...setting.skip] };
}

/** Whether a repository's own switch skips the dialog, whatever `ask` says. */
export function skipsConfirmation(setting: SyncConfirmSetting, repository: string): boolean {
	return setting.skip.includes(repository);
}

/** Whether the action this setting is for shows its dialog before it runs in this repository, known by its primary checkout. */
export function confirmsSync(setting: SyncConfirmSetting, repository: string): boolean {
	return setting.ask && !skipsConfirmation(setting, repository);
}

/** The setting with one repository's switch turned on or off. */
export function withSkipped(setting: SyncConfirmSetting, repository: string, skip: boolean): SyncConfirmSetting {
	const others = setting.skip.filter(path => path !== repository);
	return { ask: setting.ask, skip: skip ? tidyPaths([...others, repository]) : others };
}

/** The setting without a repository that left the app. */
export function forgetSkippedRepository(setting: SyncConfirmSetting, repository: string): SyncConfirmSetting {
	return withSkipped(setting, repository, false);
}
