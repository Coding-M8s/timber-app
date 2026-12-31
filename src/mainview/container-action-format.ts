import { type ContainerAction, type ContainersResult, containerActionsFor, describeContainerCommand } from "../shared/containers";
import type { PlacedWorktree } from "../shared/ports";
import type { ContainerMenuEntry } from "./containers-format";

/**
 * What the Containers view and the palette do to containers (issue 1620): the
 * words of each action, which containers one takes, and what a group's menu
 * offers. Pure.
 */

/** Which containers an action is about: one, those of a worktree by its registered path or its canonical one, as Git and Timber may write the first differently, or those in no worktree that are not marked Expected. */
export type ContainerActionTarget = { kind: "container"; id: string } | { kind: "worktree"; path: string; canonicalPath: string | null } | { kind: "unlinked" };

/** A container an action names, with the worktree it is listed under, or null for none. */
export interface ActedContainer {
	id: string;
	name: string;
	group: string | null;
}

export const CONTAINER_ACTION_LABELS: Readonly<Record<ContainerAction, string>> = { start: "Start", stop: "Stop", restart: "Restart", remove: "Remove" };

const ACTING: Readonly<Record<ContainerAction, string>> = { start: "Starting…", stop: "Stopping…", restart: "Restarting…", remove: "Removing…" };
const ACTED: Readonly<Record<ContainerAction, string>> = { start: "Started", stop: "Stopped", restart: "Restarted", remove: "Removed" };

/** What a container's row says while an action runs on it. */
export const actingWord = (action: ContainerAction) => ACTING[action];

const counted = (count: number) => (count === 1 ? "1 container" : `${count} containers`);

/** What an action did, in a toast, for a person who does not see the view. */
export const describeActed = (action: ContainerAction, count: number) => `${ACTED[action]} ${counted(count)}`;

/** Under Remove's list. */
export const VOLUMES_KEPT = "Volumes are kept: no action here removes one. What a container wrote outside a volume is lost.";
export const NOTHING_TO_ACT_ON: Readonly<Record<ContainerAction, string>> = {
	start: "No stopped container is left to start.",
	stop: "No container runs.",
	restart: "No container runs.",
	remove: "No stopped container is left to remove. A running one is stopped first.",
};

type ActionRow = Pick<ActedContainer, "id" | "name"> & { actions: readonly ContainerAction[] };

/** An entry that acts at once. Its command is its tooltip, and that of the button on the row that does the same. */
export function actEntry(label: string, action: ContainerAction, containers: readonly ActedContainer[]): ContainerMenuEntry {
	return { label, action: { kind: "act", action, containers }, tooltip: `Runs ${describeContainerCommand(action, containers.map(container => container.id))}` };
}

/** The entry a row or a worktree's name has a button for: the first that acts at once, Stop while something runs and Start otherwise. Null for none. */
export function quickEntry(entries: readonly ContainerMenuEntry[]): { entry: ContainerMenuEntry; action: ContainerAction } | null {
	for (const entry of entries) if (entry.action.kind === "act") return { entry, action: entry.action.action };
	return null;
}

/** The menu entries of a worktree's containers, which act at once. One that none of them can take is left out. */
export function worktreeMenu(group: string, rows: readonly ActionRow[]): ContainerMenuEntry[] {
	const offered: readonly [ContainerAction, string][] = [["stop", "Stop all"], ["start", "Start all"]];
	return offered.flatMap(([action, label]) => {
		const taken = rows.filter(row => row.actions.includes(action)).map(({ id, name }) => ({ id, name, group }));
		return taken.length === 0 ? [] : [actEntry(label, action, taken)];
	});
}

/** The menu entries of the containers in no worktree, which ask first. One that none of them can take is left out, and `blocked` turns them all off with why. */
export function unlinkedMenu(rows: readonly Pick<ActionRow, "actions">[], blocked: string | null): ContainerMenuEntry[] {
	const offered: readonly [ContainerAction, string][] = [["stop", "Stop all…"], ["remove", "Remove stopped…"]];
	return offered.filter(([action]) => rows.some(row => row.actions.includes(action))).map(([action, label]) => ({
		label, action: { kind: "ask", action, target: { kind: "unlinked" } },
		...(action === "remove" ? { danger: true as const } : {}),
		...(blocked === null ? {} : { note: blocked, disabled: true as const }),
	}));
}

/**
 * Why nothing is done to all containers in no worktree at once, or null when
 * it can be. One of them may belong to a worktree after all: of a repository
 * that could not be listed, or, on Windows, one whose path is written another
 * way (issue 1641).
 */
export function whyNotUnlinked(unread: readonly string[], windows: boolean): string | null {
	if (windows) return "Not on Windows yet: a container here may belong to a worktree whose path is written another way.";
	return unread.length === 0 ? null : `The worktrees of ${unread.join(", ")} could not be listed, so a container here may belong to one of them.`;
}

/** Whether two are the same worktree, by either path. */
export function sameWorktree(one: PlacedWorktree, other: PlacedWorktree): boolean {
	return one.path === other.path || (one.canonicalPath !== null && one.canonicalPath === other.canonicalPath);
}

/** The containers an action would take now, or why it can take none. */
export type ContainerChoice = { ok: true; containers: ActedContainer[] } | { ok: false; message: string };

/**
 * The containers of the last read an action on `target` takes: those in a
 * state for it. None of those in no worktree while `whyNotUnlinked` says why.
 */
export function chooseContainers(result: ContainersResult | undefined, action: ContainerAction, target: ContainerActionTarget, { expected, windows }: { expected: readonly string[]; windows: boolean }): ContainerChoice {
	if (result === undefined || result.outcome === "hidden") return { ok: false, message: "The containers could not be read." };
	if (result.outcome !== "read") return { ok: false, message: result.message };
	const blocked = target.kind === "unlinked" ? whyNotUnlinked(result.unread, windows) : null;
	if (blocked !== null) return { ok: false, message: blocked };
	const listed = [
		...result.worktrees.flatMap(worktree => worktree.containers.map(container => ({ container, worktree: worktree as PlacedWorktree | null }))),
		...result.strays.map(container => ({ container, worktree: null })),
	];
	const containers = listed
		.filter(({ container, worktree }) => isTarget(target, container, worktree, expected) && containerActionsFor(container.state).includes(action))
		.map(({ container: { id, name }, worktree }) => ({ id, name, group: worktree?.path ?? null }));
	return containers.length > 0 ? { ok: true, containers } : { ok: false, message: NOTHING_TO_ACT_ON[action] };
}

function isTarget(target: ContainerActionTarget, { id, name }: { id: string; name: string }, worktree: PlacedWorktree | null, expected: readonly string[]): boolean {
	if (target.kind === "container") return id === target.id;
	if (target.kind === "worktree") return worktree !== null && sameWorktree(worktree, target);
	return worktree === null && !expected.includes(name);
}

/** The dialog's title, such as "Stop the containers of feat/x" and "Remove shop-web-1". */
export function describeActionTitle(action: ContainerAction, target: ContainerActionTarget, worktree: string | null, containers: readonly ActedContainer[]): string {
	const verb = CONTAINER_ACTION_LABELS[action];
	if (target.kind === "container") return containers[0] === undefined ? `${verb} container` : `${verb} ${containers[0].name}`;
	if (target.kind === "worktree") return `${verb} the containers of ${worktree ?? target.path}`;
	return `${verb} ${action === "remove" ? "stopped " : ""}containers not linked to a worktree`;
}

/** The dialog's button. */
export const describeActionSubmit = (action: ContainerAction, count: number) => (count === 0 ? CONTAINER_ACTION_LABELS[action] : `${CONTAINER_ACTION_LABELS[action]} ${counted(count)}`);

/** What is being done to containers, by id, and what went wrong in each group, by its worktree's path or empty for none. */
export interface ContainerWork {
	containerActions: Readonly<Record<string, ContainerAction>>;
	containerProblems: Readonly<Record<string, string>>;
}

const without = <Value>(record: Readonly<Record<string, Value>>, keys: Iterable<string>): Record<string, Value> => {
	const gone = new Set(keys);
	return Object.fromEntries(Object.entries(record).filter(([key]) => !gone.has(key)));
};

const groupsOf = (containers: readonly ActedContainer[]) => new Set(containers.map(container => container.group ?? ""));

/**
 * An action starts on the containers no action runs on yet: what to ask for,
 * and the work with them named and their groups' old problems put away.
 */
export function startContainerWork(work: ContainerWork, action: ContainerAction, asked: readonly ActedContainer[]) {
	const containers = asked.filter(container => work.containerActions[container.id] === undefined);
	return {
		containers,
		work: {
			containerActions: { ...work.containerActions, ...Object.fromEntries(containers.map(container => [container.id, action])) },
			containerProblems: without(work.containerProblems, groupsOf(containers)),
		},
	};
}

/** An action ended: its containers are free again, and `problem` shows under each of their groups. */
export function endContainerWork(work: ContainerWork, containers: readonly ActedContainer[], problem: string | null) {
	return {
		containerActions: without(work.containerActions, containers.map(container => container.id)),
		containerProblems: problem === null ? { ...work.containerProblems } : { ...work.containerProblems, ...Object.fromEntries([...groupsOf(containers)].map(group => [group, problem])) },
	};
}

/** Docker's words with each whole id as its container's name, which the person knows it by. */
export function namedInWords(message: string, containers: readonly Pick<ActedContainer, "id" | "name">[]): string {
	return containers.reduce((text, { id, name }) => text.replaceAll(id, name), message);
}
