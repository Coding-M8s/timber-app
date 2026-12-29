import { type CollapsedPlans, readCollapsedPlans } from "../shared/collapsed-plans";
import { type RepositoryGroups, groupChainOf } from "../shared/repository-groups";
import { groupFoldKey } from "./moves";

/**
 * What the phone's Workspace list has folded (issue 861): the paths of the folded repositories and, since issue 913,
 * the folded groups as `groupFoldKey(id)`, kept on this phone only. Nothing not in the list is folded, so a
 * repository or group new to the phone starts open. A group's key cannot be a repository's path. Pure, so it is
 * tested without a page.
 *
 * The collapsed approved plans (issue 1513) are read and kept here too, by the same rules for the desktop's and the
 * demo's.
 */

/** The collapsed plans a saved value holds; a missing or unreadable one is none. */
export function readPlanFolds(text: string | null): CollapsedPlans {
	try {
		return readCollapsedPlans(JSON.parse(text ?? "null"));
	} catch {
		return {};
	}
}

/** The folded paths a saved value holds. A missing, unreadable, or wrongly shaped value is none folded; a repeated path counts once. */
export function readFolded(text: string | null): readonly string[] {
	if (text === null) return [];
	try {
		const value: unknown = JSON.parse(text);
		if (!Array.isArray(value) || !value.every(each => typeof each === "string")) return [];
		return [...new Set<string>(value)];
	} catch {
		return [];
	}
}

/** The folded paths after a tap on this repository or, by its `groupFoldKey`, group: folded when it was open, open when it was folded. */
export const toggleFolded = (paths: readonly string[], path: string): readonly string[] =>
	paths.includes(path) ? paths.filter(each => each !== path) : [...paths, path];

/** The folded paths with this repository open. The same array when it already was, so nothing needs saving. */
export const openFolded = (paths: readonly string[], path: string): readonly string[] =>
	paths.includes(path) ? paths.filter(each => each !== path) : paths;

/** The folded paths with this repository open and every group around it, so a row new in it is drawn. The same array when none was folded. */
export function openAround(paths: readonly string[], path: string, groups: RepositoryGroups): readonly string[] {
	const keys = [path, ...groupChainOf(groups, path).map(groupFoldKey)];
	return keys.reduce(openFolded, paths);
}

/**
 * What is folded: the desktop's, saved on this phone, and the demo's, in memory only. The folded paths, or the collapsed
 * plans (issue 1513).
 */
export interface Folds<T = readonly string[]> {
	saved: T;
	demo: T;
}

/**
 * What a fold or an open changes: the list to keep, the demo's or the saved one, and the text to save on this phone,
 * which is null in the demo. Null when the change leaves the list as it was, so nothing is kept or saved.
 */
export function changedKept<T>(folds: Folds<T>, inDemo: boolean, change: (kept: T) => T): { folds: Partial<Folds<T>>; save: string | null } | null {
	const before = inDemo ? folds.demo : folds.saved;
	const next = change(before);
	if (next === before) return null;
	return inDemo ? { folds: { demo: next }, save: null } : { folds: { saved: next }, save: JSON.stringify(next) };
}

/** `changedKept` for the folded paths. */
export const changedFolds = changedKept<readonly string[]>;
