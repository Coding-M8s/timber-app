/** What a folder holds, as far as the walk cares. */
export interface FolderContents {
	/** The folder is a repository of its own (it holds a `.git`): Git's status shows only its name, so the walk stops there. */
	nested: boolean;
	/** The names of its subfolders: not symlinks, and never `.git`. */
	subfolders: string[];
}

export interface WalkDependencies {
	/** A folder's contents, or null when it cannot be read (it may be gone). */
	read: (folder: string) => Promise<FolderContents | null>;
	/** Which of these folders Git does not ignore, or null when Git could not say. */
	notIgnored: (folders: string[]) => Promise<string[] | null>;
}

/** The subfolders of each folder of `level`, by path. A nested repository, or a folder that cannot be read, gives none. */
async function subfoldersOf(level: readonly string[], read: WalkDependencies["read"]): Promise<string[]> {
	const subfolders: string[] = [];
	for (const folder of level) {
		const contents = await read(folder);
		if (contents === null || contents.nested) continue;
		for (const name of contents.subfolders) subfolders.push(`${folder}/${name}`);
	}
	return subfolders;
}

/**
 * Add to `found` the folders below `roots` that Git does not ignore, one level
 * at a time, so the shallowest come first, and no deeper once `found` holds
 * more than `limit`. A nested repository is added and not entered. Answers
 * false when Git could not say which folders it ignores.
 */
export async function walkFolders(roots: readonly string[], found: Set<string>, limit: number, dependencies: WalkDependencies): Promise<boolean> {
	let level = roots;
	while (level.length > 0 && found.size <= limit) {
		const kept = await dependencies.notIgnored(await subfoldersOf(level, dependencies.read));
		if (kept === null) return false;
		for (const folder of kept) found.add(folder);
		level = kept;
	}
	return true;
}
