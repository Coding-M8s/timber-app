/**
 * Every Docker container of a repository's worktrees, running or not, and the
 * stray ones: the types of `Engine.readContainers`, and the rule that places
 * each container. What Docker is asked is in ./ports.ts, which reads the same
 * answer. Then what `Engine.actOnContainers` does to them (issue 1620): its
 * types, and the one place its Docker command is built.
 */

import { describeCommandLine } from "./command-line";
import { type DockerContainer, type DockerProblem, type PlacedWorktree, type PortBinding, isContainerId, worktreeHolding } from "./ports";

export interface ContainersRequest {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
}

/** A container as the Containers view shows it. */
export interface ListedContainer {
	/** The id Docker gave it, which is what an action names it by. */
	id: string;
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

/** What only the desktop knows about the containers a phone lists (issue 1621). */
export interface ContainersDesktop {
	/** The names of the containers marked Expected in the window, which no action on all of them takes. */
	expected: string[];
	/** Whether the desktop runs Windows (see `whyNotUnlinked` in src/mainview/container-action-format.ts). */
	windows: boolean;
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
		/** What a phone is told besides (issue 1621), which the window knows of itself. Absent for the window. */
		desktop?: ContainersDesktop;
	}
	| { outcome: "unavailable"; problem: DockerProblem; message: string }
	| { outcome: "not-listed"; message: string }
	/** The window is hidden, so nothing was read. */
	| { outcome: "hidden" };

const listed = ({ id, name, service, image, state, startedAt, finishedAt, published, wanted }: DockerContainer): ListedContainer =>
	({ id, name, service, image, state, startedAt, finishedAt, ports: state === "running" ? published : wanted });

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

export type ContainerAction = "start" | "stop" | "restart" | "remove";

export interface ContainersActionRequest {
	/** The path of the repository's primary checkout, whose last read listed the containers. */
	repository: string;
	action: ContainerAction;
	/** The ids of the containers, as that read gave them. */
	ids: readonly string[];
}

export type ContainersActionResult =
	/**
	 * Docker ran. `done` are the ids it says it acted on, and `message` is what
	 * it said about the others, in its own words, or null when none failed.
	 */
	| { outcome: "ran"; done: string[]; message: string | null }
	/** Nothing ran, with why. */
	| { outcome: "refused"; message: string };

/** Said when an action names a container the last read did not list. */
export const CONTAINERS_CHANGED = "The containers changed since they were listed, so nothing was done. Try again.";

const DOCKER_COMMANDS: Readonly<Record<ContainerAction, string>> = { start: "start", stop: "stop", restart: "restart", remove: "rm" };

/**
 * Docker's arguments for an action: the command and whole ids, with no option.
 * So nothing is forced, and `rm` leaves the volumes. Null when there is
 * nothing to act on, or a text is no id.
 */
export function containerActionArguments(action: ContainerAction, ids: readonly string[]): string[] | null {
	return ids.length > 0 && ids.every(isContainerId) ? [DOCKER_COMMANDS[action], ...ids] : null;
}

/** The command an action runs, as the interface shows it first. */
export const describeContainerCommand = (action: ContainerAction, ids: readonly string[]) => describeCommandLine(["docker", DOCKER_COMMANDS[action], ...ids]);

/** What can be done to a container in a state of Docker's. A running one is stopped before it can be removed, so nothing is forced. */
export function containerActionsFor(state: string): readonly ContainerAction[] {
	return STATE_ACTIONS.get(state) ?? [];
}

const RUNS: readonly ContainerAction[] = ["stop", "restart"];
const STOPPED: readonly ContainerAction[] = ["start", "remove"];
const STATE_ACTIONS: ReadonlyMap<string, readonly ContainerAction[]> = new Map([["running", RUNS], ["paused", RUNS], ["restarting", RUNS], ["created", STOPPED], ["exited", STOPPED], ["dead", ["remove"]]]);
