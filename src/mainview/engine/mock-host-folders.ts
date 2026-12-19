import type { HostFolderEntry, HostFoldersResult } from "../../shared/host-folders";
import type { Repository } from "../../shared/model";

/** The mock's home folder, where a phone starts browsing. */
export const MOCK_HOME = "/work";

/** A plain folder with folders in it, and no repository. */
const PLAIN_FOLDERS = ["/work/notes", "/work/notes/ideas", "/work/notes/drafts"];

export interface MockHostFolders {
	/** The mock's own `listHostFolders`, over the pretend disk. */
	list(request: { path: string | null }): HostFoldersResult;
	/** What `path` is on the pretend disk: a repository's primary checkout, another folder, or a refusal. */
	locate(path: string): { outcome: "primary" | "folder" } | { outcome: "outside" | "missing"; message: string };
}

/** The folders of the pretend disk: those a repository or one of its worktrees stands in, and a plain `notes` folder. Worktree folders are not repositories. */
export function createMockHostFolders(disk: () => readonly Repository[]): MockHostFolders {
	function folders(): { all: Set<string>; primaries: Set<string> } {
		const all = new Set<string>(PLAIN_FOLDERS);
		const primaries = new Set<string>();
		for (const repository of disk()) {
			if (repository.available) primaries.add(repository.path);
			for (const path of [repository.path, ...repository.worktrees.map(worktree => worktree.path)]) {
				for (let at = path.indexOf("/", 1); at !== -1 && at <= path.length; at = path.indexOf("/", at + 1)) all.add(path.slice(0, at));
				all.add(path);
			}
		}
		for (const path of [...all]) if (path !== MOCK_HOME && !path.startsWith(`${MOCK_HOME}/`)) all.delete(path);
		all.delete(MOCK_HOME);
		return { all, primaries };
	}

	const outside = { outcome: "outside" as const, message: "That folder is not in your home folder, or it is hidden." };

	function locate(path: string): ReturnType<MockHostFolders["locate"]> {
		if (path.includes("\0") || path.includes("\n") || path.split(/[\\/]/).includes("..")) return outside;
		if (path !== MOCK_HOME && !path.startsWith(`${MOCK_HOME}/`)) return outside;
		const { all, primaries } = folders();
		if (path === MOCK_HOME) return { outcome: "folder" };
		if (!all.has(path)) return { outcome: "missing", message: "There is no such folder." };
		return { outcome: primaries.has(path) ? "primary" : "folder" };
	}

	return {
		locate,
		list({ path }) {
			const here = path ?? MOCK_HOME;
			const found = locate(here);
			if ("message" in found) return found;
			const { all, primaries } = folders();
			const entries: HostFolderEntry[] = [...all]
				.filter(candidate => candidate.startsWith(`${here}/`) && !candidate.slice(here.length + 1).includes("/"))
				.map(candidate => ({ name: candidate.slice(here.length + 1), repository: primaries.has(candidate) }))
				.sort((one, other) => one.name.toLowerCase() < other.name.toLowerCase() ? -1 : 1);
			return { outcome: "listed", path: here, parent: here === MOCK_HOME ? null : here.slice(0, here.lastIndexOf("/")) || MOCK_HOME, folders: entries, more: 0 };
		},
	};
}
