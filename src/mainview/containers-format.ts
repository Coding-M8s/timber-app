import type { ContainersResult, ListedContainer, StrayContainer } from "../shared/containers";
import { DEFAULT_PORT_ADDRESS } from "../shared/port-addresses";
import { type NamedWorktree, portAddress } from "../shared/ports";
import { describeAgo } from "./fetch-format";
import { describeBinding } from "./ports-format";

/**
 * What the Containers view shows (issue 1619): the words of a container's
 * state, how long it has been so, and the groups. Pure, so the view and, later,
 * the phone draw the same.
 */

export const CONTAINERS_CLOSE_LABEL = "Hide containers";
export const CONTAINERS_NO_WORKTREE = "Pick a worktree in the sidebar to see the containers of its repository.";
export const NO_CONTAINERS = "No containers";
export const STRAYS_HEADING = "Stray";
/** What the stray group is, under its heading. */
export const STRAYS_SCOPE = "Not in any worktree, on this machine";

/** How a state is colored: running, wanting a look, or neither. The word is always beside the color. */
export type StateTone = "running" | "trouble" | "quiet";

const STATE_WORDS: Readonly<Record<string, { word: string; tone: StateTone }>> = {
	running: { word: "Running", tone: "running" },
	paused: { word: "Paused", tone: "quiet" },
	restarting: { word: "Restarting", tone: "trouble" },
	created: { word: "Created", tone: "quiet" },
	exited: { word: "Exited", tone: "quiet" },
	removing: { word: "Removing", tone: "quiet" },
	dead: { word: "Dead", tone: "trouble" },
};

/** Docker's word for a state as the view says it. One the app does not know is shown as Docker has it. */
export function describeState(state: string): { word: string; tone: StateTone } {
	return STATE_WORDS[state] ?? { word: `${state.charAt(0).toUpperCase()}${state.slice(1)}`, tone: "quiet" };
}

/** How long a container has been up, or since it stopped, such as "up 3 hours" and "stopped 2 days ago". Null for one that never ran, or is between the two. */
export function describeSince({ state, startedAt, finishedAt }: Pick<ListedContainer, "state" | "startedAt" | "finishedAt">, now: number): string | null {
	if (state === "running" || state === "paused") return startedAt === null ? null : describeUptime(startedAt, now);
	if (state === "exited" || state === "dead") return finishedAt === null ? null : `stopped ${describeAgo(finishedAt, now)}`;
	return null;
}

function describeUptime(startedAt: number, now: number): string {
	const ago = describeAgo(startedAt, now);
	return ago === "just now" ? "up less than a minute" : `up ${ago.replace(/ ago$/, "")}`;
}

/** How many of these containers run. */
export function runningCount(containers: readonly Pick<ListedContainer, "state">[]): number {
	return containers.filter(container => container.state === "running").length;
}

export interface ContainerPortLine {
	key: string;
	/** `8080 -> 80`. */
	text: string;
	/** Where it opens, or null while the container does not run, as nothing answers there. */
	address: string | null;
}

/** One container of the view. */
export interface ContainerRow {
	/** The container's name, which no other on the machine has. */
	name: string;
	/** What it is called first: the Compose service, or its name. */
	title: string;
	/** Its name when the title is not it already, and for a container Compose did not start its image. */
	detail: string | null;
	image: string;
	state: { word: string; tone: StateTone };
	since: string | null;
	ports: ContainerPortLine[];
}

/** The strays of one removed or unlisted folder, or those Compose did not start, whose `folder` is null. */
export interface StrayGroup {
	folder: { path: string; exists: boolean } | null;
	rows: ContainerRow[];
}

export interface WorktreeGroup {
	/** The worktree's path, as Git lists it. */
	path: string;
	label: string;
	rows: ContainerRow[];
}

export type ContainersPanelModel =
	| { kind: "reading" }
	/** One quiet line: why Docker, or the repository, could not be read. */
	| { kind: "problem"; message: string }
	| {
		kind: "listed";
		groups: WorktreeGroup[];
		strays: StrayGroup[];
		/** Why some of the strays may not be strays, or null. */
		note: string | null;
	};

function containerRow(container: ListedContainer, detail: string | null, template: string | null, now: number): ContainerRow {
	return {
		name: container.name,
		title: container.service,
		detail,
		image: container.image,
		state: describeState(container.state),
		since: describeSince(container, now),
		ports: container.ports.map(port => ({
			key: `${port.hostPort}/${port.protocol}/${port.containerPort}`,
			text: describeBinding(port),
			address: container.state === "running" ? portAddress(port.hostPort, template) : null,
		})),
	};
}

/** The strays by their folder, in the order given, which has each folder's together and those with none last. */
function strayGroups(strays: readonly StrayContainer[], now: number): StrayGroup[] {
	const groups: StrayGroup[] = [];
	for (const stray of strays) {
		const last = groups.at(-1);
		const group = last !== undefined && last.folder?.path === stray.folder?.path ? last : { folder: stray.folder, rows: [] };
		if (group !== last) groups.push(group);
		// At the default address: a stray is of no repository, so no repository's own address is its.
		group.rows.push(containerRow(stray, stray.folder === null ? stray.image : stray.name, DEFAULT_PORT_ADDRESS, now));
	}
	return groups;
}

const lastSegment = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** Names the repositories that could not be read, as their containers are among the strays then. Null with none, or with no strays. */
function describeUnread(unread: readonly string[], strays: number): string | null {
	if (unread.length === 0 || strays === 0) return null;
	const names = unread.map(lastSegment).join(", ");
	return `The worktrees of ${names} could not be listed, so ${unread.length === 1 ? "its" : "their"} containers may be among these.`;
}

/** What the view shows of a read. `worktrees` are the repository's, in the sidebar's order and with its names; `template` is where its ports open. */
export function containersPanelModel(result: ContainersResult | undefined, { worktrees, template, now }: { worktrees: readonly NamedWorktree[]; template: string | null; now: number }): ContainersPanelModel {
	if (result === undefined || result.outcome === "hidden") return { kind: "reading" };
	if (result.outcome !== "read") return { kind: "problem", message: result.message };
	const rank = (path: string, canonicalPath: string | null) => worktrees.findIndex(worktree => worktree.path === path || (canonicalPath !== null && worktree.canonicalPath === canonicalPath));
	const groups = result.worktrees
		.map(({ path, canonicalPath, containers }) => {
			const at = rank(path, canonicalPath);
			// One the sidebar has not read yet goes last, by its folder's name.
			return { at: at < 0 ? worktrees.length : at, path, label: worktrees[at]?.label ?? lastSegment(path), rows: containers.map(container => containerRow(container, container.name, template, now)) };
		})
		.sort((one, other) => one.at - other.at)
		.map(({ at: _at, ...group }) => group);
	return { kind: "listed", groups, strays: strayGroups(result.strays, now), note: describeUnread(result.unread, result.strays.length) };
}
