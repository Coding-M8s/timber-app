import type { RepositoryRemote } from "./engine";
import { withoutCredentials } from "./review-link";

/** `git remote -v` for a repository's folder, as an argument array. Read-only: it lists the remotes from the config. */
export function remoteListArguments(folder: string): string[] {
	return ["-C", folder, "remote", "-v"];
}

/**
 * The remotes `git remote -v` printed, one per name with its fetch URL,
 * in Git's order, each URL without credentials. Push URLs, lines that do
 * not read, and a name seen again are left out.
 */
export function parseRemoteList(output: string): RepositoryRemote[] {
	const remotes: RepositoryRemote[] = [];
	for (const line of output.split("\n")) {
		const match = /^([^\t]+)\t(.+) \(fetch\)$/.exec(line.replace(/\r$/, ""));
		if (match === null) continue;
		const [, name, url] = match as unknown as [string, string, string];
		if (remotes.some(remote => remote.name === name)) continue;
		remotes.push({ name, url: withoutCredentials(url) });
	}
	return remotes;
}
