import type { AddRepositoryResult } from "./model";

/**
 * Folders of the machine the app runs on, for a phone that adds a repository
 * (issue 914). Each entry is a name alone, and only folders inside the home folder are listed.
 */

/** One folder in a listing. `repository` is true when its `.git` is a folder of its own. */
export interface HostFolderEntry {
	name: string;
	repository: boolean;
}

/** The most folders one listing names. The rest are counted in `more`. */
export const MAX_HOST_FOLDERS = 500;

/**
 * What came of listing a folder. `listed` answers the real path of the folder,
 * the one above it (null at the home folder), and its folders in order of name.
 * `outside` is a path that is not in the home folder or leads out of it, and
 * `missing` a folder that is not there.
 */
export type HostFoldersResult =
	| { outcome: "listed"; path: string; parent: string | null; folders: HostFolderEntry[]; more: number }
	| { outcome: "outside" | "missing" | "failed"; message: string };

/** What came of adding a folder a phone found. Every answer of the picker's add, and the refusals of a confined add. */
export type AddHostRepositoryResult = AddRepositoryResult | { outcome: "outside" | "missing"; message: string };
