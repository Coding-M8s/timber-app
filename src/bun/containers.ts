import { existsSync } from "node:fs";
import type { Attention } from "../shared/attention";
import { CONTAINERS_CHANGED, type ContainersActionRequest, type ContainersActionResult, type ContainersRequest, type ContainersResult, containerActionArguments, placeContainers } from "../shared/containers";
import { PORTS_GAP_MILLISECONDS, type PlacedWorktree } from "../shared/ports";
import { type DockerOptions, createDockerActor, createDockerReader } from "./docker";
import { createSpacedReads } from "./spaced-reads";

export interface ContainersDependencies extends DockerOptions {
	/** The primary checkouts of every repository in the app's list. */
	repositories: () => readonly string[];
	/** The worktrees Git lists for one of them, or null when it could not (see ./worktree-paths.ts). */
	listWorktrees: (repository: string) => Promise<PlacedWorktree[] | null>;
	/** How the window is: nothing is read while it is hidden. */
	attention: () => Attention;
	/** An action ended, so what else was read from Docker is out of date. */
	changed?: () => void;
	now?: () => number;
}

export interface Containers {
	/** `by` is who asks: a phone (issue 1621) is answered while the window is hidden too. */
	read(request: ContainersRequest, by?: "window" | "phone"): Promise<ContainersResult>;
	act(request: ContainersActionRequest): Promise<ContainersActionResult>;
}

/**
 * Every container of a repository's worktrees, and the machine's stray ones,
 * and what is done to them.
 *
 * - A container is a stray only when it is in no worktree of any repository in
 *   the app's list, so each read asks Git for the worktrees of all of them.
 *   One that Git cannot list is named in `unread`.
 * - A read changes nothing: see ./docker.ts, and `git worktree list`.
 * - Nothing is read for the window while it is hidden (a phone's read is, as
 *   the person is away from the desktop then), and the same repository at
 *   most once in `PORTS_GAP_MILLISECONDS`, as the ports of a worktree are.
 * - An action (issue 1620) takes only ids the repository's last read listed,
 *   so nothing else on the machine can be named, and the read after it is new.
 *   It runs also while the window is hidden, as the person asked for it.
 */
export function createContainers({ repositories, listWorktrees, attention, changed = () => {}, now = Date.now, ...dockerOptions }: ContainersDependencies): Containers {
	const readDocker = createDockerReader(dockerOptions);
	const runAction = createDockerActor(dockerOptions.docker ? { docker: dockerOptions.docker } : {});
	/** The ids of the containers each repository's last read listed. */
	const listedIds = new Map<string, ReadonlySet<string>>();
	const spaced = createSpacedReads<ContainersResult>({ gap: PORTS_GAP_MILLISECONDS, now });

	async function readNow(repository: string): Promise<ContainersResult> {
		const paths = repositories();
		if (!paths.includes(repository)) return { outcome: "not-listed", message: `${repository} is not a repository in this app's list. No containers were read.` };
		const [docker, listings] = await Promise.all([readDocker(), Promise.all(paths.map(async path => ({ path, worktrees: await listWorktrees(path) })))]);
		const own = listings.find(listing => listing.path === repository)?.worktrees;
		if (!own) return { outcome: "not-listed", message: `Git could not list the worktrees of ${repository}. No containers were read.` };
		if (docker.state === "unavailable") return { outcome: "unavailable", problem: docker.problem, message: docker.message };
		const others = listings.filter(listing => listing.path !== repository);
		const placed = placeContainers(docker.containers, own, others.flatMap(listing => listing.worktrees ?? []), existsSync);
		listedIds.set(repository, new Set([...placed.worktrees.flatMap(worktree => worktree.containers), ...placed.strays].map(container => container.id)));
		return {
			outcome: "read",
			...placed,
			unread: others.filter(listing => listing.worktrees === null).map(listing => listing.path),
		};
	}

	return {
		read({ repository }, by = "window") {
			if (by === "window" && !attention().visible) return Promise.resolve({ outcome: "hidden" });
			return spaced.read(repository, () => readNow(repository));
		},
		async act({ repository, action, ids }) {
			const args = containerActionArguments(action, ids);
			const listed = listedIds.get(repository);
			if (args === null || !ids.every(id => listed?.has(id))) return { outcome: "refused", message: CONTAINERS_CHANGED };
			const result = await runAction(args);
			spaced.forget();
			changed();
			return result;
		},
	};
}
