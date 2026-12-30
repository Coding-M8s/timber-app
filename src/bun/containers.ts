import { existsSync } from "node:fs";
import type { Attention } from "../shared/attention";
import { type ContainersRequest, type ContainersResult, placeContainers } from "../shared/containers";
import { PORTS_GAP_MILLISECONDS, type PlacedWorktree } from "../shared/ports";
import { type DockerOptions, createDockerReader } from "./docker";
import { createSpacedReads } from "./spaced-reads";

export interface ContainersDependencies extends DockerOptions {
	/** The primary checkouts of every repository in the app's list. */
	repositories: () => readonly string[];
	/** The worktrees Git lists for one of them, or null when it could not (see ./worktree-paths.ts). */
	listWorktrees: (repository: string) => Promise<PlacedWorktree[] | null>;
	/** How the window is: nothing is read while it is hidden. */
	attention: () => Attention;
	now?: () => number;
}

export interface Containers {
	read(request: ContainersRequest): Promise<ContainersResult>;
}

/**
 * Every container of a repository's worktrees, and the machine's stray ones.
 *
 * - A container is a stray only when it is in no worktree of any repository in
 *   the app's list, so each read asks Git for the worktrees of all of them.
 *   One that Git cannot list is named in `unread`.
 * - Read-only: see ./docker.ts, and `git worktree list`.
 * - Nothing is read while the window is hidden, and the same repository at
 *   most once in `PORTS_GAP_MILLISECONDS`, as the ports of a worktree are.
 */
export function createContainers({ repositories, listWorktrees, attention, now = Date.now, ...dockerOptions }: ContainersDependencies): Containers {
	const readDocker = createDockerReader(dockerOptions);
	const spaced = createSpacedReads<ContainersResult>({ gap: PORTS_GAP_MILLISECONDS, now });

	async function readNow(repository: string): Promise<ContainersResult> {
		const paths = repositories();
		if (!paths.includes(repository)) return { outcome: "not-listed", message: `${repository} is not a repository in this app's list. No containers were read.` };
		const [docker, listings] = await Promise.all([readDocker(), Promise.all(paths.map(async path => ({ path, worktrees: await listWorktrees(path) })))]);
		const own = listings.find(listing => listing.path === repository)?.worktrees;
		if (!own) return { outcome: "not-listed", message: `Git could not list the worktrees of ${repository}. No containers were read.` };
		if (docker.state === "unavailable") return { outcome: "unavailable", problem: docker.problem, message: docker.message };
		const others = listings.filter(listing => listing.path !== repository);
		return {
			outcome: "read",
			...placeContainers(docker.containers, own, others.flatMap(listing => listing.worktrees ?? []), existsSync),
			unread: others.filter(listing => listing.worktrees === null).map(listing => listing.path),
		};
	}

	return {
		read({ repository }) {
			if (!attention().visible) return Promise.resolve({ outcome: "hidden" });
			return spaced(repository, () => readNow(repository));
		},
	};
}
