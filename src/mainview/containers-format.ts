import type { AppStore } from "./store/store";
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
export const NO_CONTAINERS_TITLE = "No containers in this repository";
export const NO_CONTAINERS_TEXT = "When you start a Compose project in one of its worktrees, it shows here.";
export const UNLINKED_HEADING = "Not linked to a worktree";
/** The button that says a container in no worktree is meant to be there, and the heading over those marked so. */
export const EXPECTED_LABEL = "Expected";
export const EXPECTED_TOOLTIP = "Mark as expected: stop counting it on the Containers button";
export const NOT_EXPECTED_LABEL = "Undo";
export const NOT_EXPECTED_TOOLTIP = "No longer expected: count it again while it runs";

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

/** How many of the containers in no worktree run without being marked Expected. */
export function unexpectedCount(containers: readonly Pick<ListedContainer, "name" | "state">[], expected: readonly string[]): number {
	return containers.filter(container => container.state === "running" && !expected.includes(container.name)).length;
}

/** A host port a running container publishes. */
export interface ContainerPort {
	key: string;
	hostPort: number;
	/** Where it opens. Null for UDP, which no browser opens. */
	address: string | null;
}

/** One container of the view. */
export interface ContainerRow {
	/** The container's name, which no other on the machine has. */
	name: string;
	/** What it is called in the list: the Compose service, or its name. */
	title: string;
	running: boolean;
	state: { word: string; tone: StateTone };
	/** The state's word when the dot alone does not say it: neither running nor stopped. */
	note: string | null;
	/** Everything else about it, a line each. */
	tooltip: string;
	/** None while it does not run, as nothing answers there. */
	ports: ContainerPort[];
}

/** A container in no worktree, with why it is in none. */
export interface UnlinkedRow extends ContainerRow {
	reason: string;
}

export interface WorktreeGroup {
	/** The worktree's path, as Git lists it. */
	path: string;
	label: string;
	/** Said beside the name when not all of them run, such as "stopped" and "2 of 5 running". */
	note: string | null;
	/** Whether it starts folded: none of its containers run. */
	folded: boolean;
	rows: ContainerRow[];
}

export type ContainersPanelModel =
	| { kind: "reading" }
	/** One quiet line: why Docker, or the repository, could not be read. */
	| { kind: "problem"; message: string }
	| {
		kind: "listed";
		/** The worktrees that have containers. */
		groups: WorktreeGroup[];
		unlinked: UnlinkedRow[];
		/** Those of no worktree that the person marked Expected. */
		expected: UnlinkedRow[];
		/** Why some of the containers in no worktree may be in one, or null. */
		note: string | null;
	};

function containerPorts({ state, ports }: ListedContainer, template: string | null): ContainerPort[] {
	if (state !== "running") return [];
	return ports.map(port => ({
		key: `${port.hostPort}/${port.protocol}/${port.containerPort}`,
		hostPort: port.hostPort,
		address: port.protocol === "tcp" ? portAddress(port.hostPort, template) : null,
	}));
}

function containerRow(container: ListedContainer, title: string, template: string | null, now: number): ContainerRow {
	const state = describeState(container.state);
	const since = describeSince(container, now);
	return {
		name: container.name,
		title,
		running: container.state === "running",
		state,
		note: container.state === "running" || container.state === "exited" ? null : state.word,
		tooltip: [container.name, container.image, since === null ? state.word : `${state.word}, ${since}`, ...container.ports.map(describeBinding)].join("\n"),
		ports: containerPorts(container, template),
	};
}

/** Why a container is in no worktree, in a few words. */
export function describeUnlinked({ folder, state }: Pick<StrayContainer, "folder" | "state">): string {
	const stopped = state === "exited" ? ", stopped" : "";
	if (folder === null) return `Started on its own${stopped}`;
	return folder.exists ? `Started from ${lastSegment(folder.path)}${stopped}` : `Its worktree was deleted${stopped}`;
}

function unlinkedRow(stray: StrayContainer, now: number): UnlinkedRow {
	// At the default address: it is of no repository, so no repository's own address is its.
	const row = containerRow(stray, stray.name, DEFAULT_PORT_ADDRESS, now);
	return { ...row, reason: describeUnlinked(stray), tooltip: stray.folder === null ? row.tooltip : `${row.tooltip}\n${stray.folder.path}` };
}

function describeGroup(rows: readonly ContainerRow[]): string | null {
	const running = rows.filter(row => row.running).length;
	if (running === rows.length) return null;
	return running === 0 ? "stopped" : `${running} of ${rows.length} running`;
}

/** An entry of a container's menu: an address to open or copy, or the container's name to copy. */
export type ContainerMenuAction = { kind: "open"; address: string } | { kind: "copy"; text: string };

/** The container menu that is open, and where. */
export interface OpenContainerMenu {
	row: ContainerRow;
	at: { left: number; top: number };
	/** Opened under its button, by a key or a press on it, and not at the pointer. */
	underButton: boolean;
}

/**
 * The menu to show when a row asks for its own: at the pointer, or under its
 * button when `at` is null. A browser may follow Shift+F10 with a contextmenu
 * event on the same row; the menu the key opened stays where it is.
 */
export function openContainerMenu(now: OpenContainerMenu | null, row: ContainerRow, at: OpenContainerMenu["at"] | null, button: OpenContainerMenu["at"]): OpenContainerMenu {
	if (at === null) return { row, at: button, underButton: true };
	return now?.underButton && now.row.name === row.name ? now : { row, at, underButton: false };
}

export interface ContainerMenuEntry {
	label: string;
	action: ContainerMenuAction;
}

/** Do what the entry of this label says. It says whether a copy was made. */
export async function chooseFromContainerMenu(store: Pick<AppStore, "openLink" | "copyText" | "showToast">, entries: readonly ContainerMenuEntry[], label: string): Promise<void> {
	const action = entries.find(entry => entry.label === label)?.action;
	if (action === undefined) return;
	if (action.kind === "open") return void store.openLink(action.address);
	const copied = await store.copyText(action.text);
	store.showToast(copied ? `Copied ${action.text}` : `Could not copy ${action.text}`, !copied);
}

/** What a container's menu offers. Its ports are named when it has several. */
export function containerMenu(row: ContainerRow): ContainerMenuEntry[] {
	const open = row.ports.filter(port => port.address !== null);
	const one = open.length === 1;
	return [
		...open.map(({ hostPort, address }) => ({ label: one ? "Open in browser" : `Open ${hostPort} in browser`, action: { kind: "open" as const, address: address! } })),
		...open.map(({ hostPort, address }) => ({ label: one ? "Copy link" : `Copy link to ${hostPort}`, action: { kind: "copy" as const, text: address! } })),
		{ label: "Copy container name", action: { kind: "copy", text: row.name } },
	];
}

const lastSegment = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** Names the repositories that could not be read, as their containers are among those in no worktree then. Null with none, or with no such containers. */
function describeUnread(unread: readonly string[], unlinked: number): string | null {
	if (unread.length === 0 || unlinked === 0) return null;
	const names = unread.map(lastSegment).join(", ");
	return `The worktrees of ${names} could not be listed, so ${unread.length === 1 ? "its" : "their"} containers may be among these.`;
}

/** What the view shows of a read. `worktrees` are the repository's, in the sidebar's order and with its names; `template` is where its ports open; `expected` names the containers marked so. */
export function containersPanelModel(result: ContainersResult | undefined, { worktrees, template, expected, now }: { worktrees: readonly NamedWorktree[]; template: string | null; expected: readonly string[]; now: number }): ContainersPanelModel {
	if (result === undefined || result.outcome === "hidden") return { kind: "reading" };
	if (result.outcome !== "read") return { kind: "problem", message: result.message };
	const rank = (path: string, canonicalPath: string | null) => worktrees.findIndex(worktree => worktree.path === path || (canonicalPath !== null && worktree.canonicalPath === canonicalPath));
	const groups = result.worktrees
		.filter(worktree => worktree.containers.length > 0)
		.map(({ path, canonicalPath, containers }) => {
			const at = rank(path, canonicalPath);
			const rows = containers.map(container => containerRow(container, container.service, template, now));
			// One the sidebar has not read yet goes last, by its folder's name.
			return { at: at < 0 ? worktrees.length : at, path, label: worktrees[at]?.label ?? lastSegment(path), note: describeGroup(rows), folded: rows.every(row => !row.running), rows };
		})
		.sort((one, other) => one.at - other.at)
		.map(({ at: _at, ...group }) => group);
	const strays = result.strays.map(stray => unlinkedRow(stray, now));
	return {
		kind: "listed", groups, note: describeUnread(result.unread, strays.length),
		unlinked: strays.filter(row => !expected.includes(row.name)),
		expected: strays.filter(row => expected.includes(row.name)),
	};
}
