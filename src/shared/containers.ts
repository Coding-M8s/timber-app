/**
 * Every Docker container of a repository's worktrees, running or not, and the
 * stray ones: the types of `Engine.readContainers`, and the rule that places
 * each container. What Docker is asked is in ./ports.ts, which reads the same
 * answer. Everything here only reads.
 */

import { type DockerContainer, type DockerProblem, type PlacedWorktree, type PortBinding, worktreeHolding } from "./ports";

export interface ContainersRequest {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
}

/** A container as the Containers view shows it. */
export interface ListedContainer {
	/** The container's name, which no other container on the machine has. */
	name: string;
	/** The Compose service, or the container's name when it has none. */
	service: string;
	image: string;
	/** Docker's word, such as `running`, `exited`, `created`, `paused`, or `restarting`. */
	state: string;
	/** When it last started and last stopped, in milliseconds, or null when it never did. */
	startedAt: number | null;
	finishedAt: number | null;
	/** What it publishes while it runs, else what it asks for. */
	ports: PortBinding[];
}

/** A worktree Git lists for the repository, with the containers of the Compose projects in it. */
export interface WorktreeContainers extends PlacedWorktree {
	containers: ListedContainer[];
}

/**
 * A container in no worktree of any repository in the app's list: one of a
 * Compose project whose working directory is no longer in one, or one Compose
 * did not start, whose `folder` is null.
 */
export interface StrayContainer extends ListedContainer {
	folder: { path: string; exists: boolean } | null;
}

export type ContainersResult =
	| {
		outcome: "read";
		/** Every worktree of the repository, in Git's order, those with no containers too. */
		worktrees: WorktreeContainers[];
		/** The machine's stray containers, the same whichever repository was asked for. */
		strays: StrayContainer[];
		/**
		 * The repositories in the list whose worktrees could not be listed, by
		 * path. A container of one of them is among the strays, as nothing
		 * tells it from one, so no stray is sure to be one while this is not empty.
		 */
		unread: string[];
	}
	| { outcome: "unavailable"; problem: DockerProblem; message: string }
	| { outcome: "not-listed"; message: string }
	/** The window is hidden, so nothing was read. */
	| { outcome: "hidden" };

const listed = ({ name, service, image, state, startedAt, finishedAt, published, wanted }: DockerContainer): ListedContainer =>
	({ name, service, image, state, startedAt, finishedAt, ports: state === "running" ? published : wanted });

const byName = (one: { service: string; name: string }, other: { service: string; name: string }) => one.service.localeCompare(other.service) || one.name.localeCompare(other.name);

/**
 * Each container in the deepest worktree its Compose working directory is
 * inside, of this repository (`own`) or any other in the list (`others`), and
 * those in none as strays: Compose's by folder first, then the rest by name.
 */
export function placeContainers(
	containers: readonly DockerContainer[], own: readonly PlacedWorktree[], others: readonly PlacedWorktree[], folderExists: (path: string) => boolean,
): { worktrees: WorktreeContainers[]; strays: StrayContainer[] } {
	const placed = new Map<PlacedWorktree, ListedContainer[]>(own.map(worktree => [worktree, []]));
	const every = [...own, ...others];
	const strays: StrayContainer[] = [];
	for (const container of containers) {
		const folder = container.workingDir;
		const holder = folder === null ? null : worktreeHolding(folder, every);
		if (holder !== null) placed.get(holder)?.push(listed(container));
		else strays.push({ ...listed(container), folder: folder === null ? null : { path: folder, exists: folderExists(folder) } });
	}
	return {
		worktrees: [...placed].map(([{ path, canonicalPath }, found]) => ({ path, canonicalPath, containers: found.sort(byName) })),
		strays: strays.sort((one, other) => Number(one.folder === null) - Number(other.folder === null) || (one.folder?.path ?? "").localeCompare(other.folder?.path ?? "") || byName(one, other)),
	};
}
