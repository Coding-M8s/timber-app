import type { AppStore } from "./store/store";
import { type ContainerAction, type ContainersResult, type ListedContainer, type StrayContainer, containerActionsFor } from "../shared/containers";
import { DEFAULT_PORT_ADDRESS } from "../shared/port-addresses";
import { type NamedWorktree, portAddress } from "../shared/ports";
import { type ActedContainer, type ContainerActionTarget, CONTAINER_ACTION_LABELS, actEntry, actingWord, unlinkedMenu, whyNotUnlinked, worktreeMenu } from "./container-action-format";
import { describeAgo } from "./fetch-format";
import { describeBinding } from "./ports-format";

/**
 * What the Containers view shows (issue 1619): the words of a container's
 * state, how long it has been so, the groups, and the menus. What is done to
 * containers, in words, is in ./container-action-format.ts. Pure, so the view and, later,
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
	/** The id Docker gave it, which an action names it by. */
	id: string;
	/** The container's name, which no other on the machine has. */
	name: string;
	/** What it is called in the list: the Compose service, or its name. */
	title: string;
	running: boolean;
	state: { word: string; tone: StateTone };
	/** What can be done to it now. Nothing while an action runs on it. */
	actions: readonly ContainerAction[];
	/** What is being done to it, such as "Stopping…", or else the state's word when the dot alone does not say it: neither running nor stopped. */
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
	/** What its menu offers, and first what the button beside its name does. */
	menu: ContainerMenuEntry[];
	/** Why the last action on its containers did not do all of it, in Docker's words, or null. */
	problem: string | null;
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
		/** What the menu of those in no worktree offers. */
		menu: ContainerMenuEntry[];
		/** Why the last action on them did not do all of it, or null. */
		problem: string | null;
	};

function containerPorts({ state, ports }: ListedContainer, template: string | null): ContainerPort[] {
	if (state !== "running") return [];
	return ports.map(port => ({
		key: `${port.hostPort}/${port.protocol}/${port.containerPort}`,
		hostPort: port.hostPort,
		address: port.protocol === "tcp" ? portAddress(port.hostPort, template) : null,
	}));
}

function containerRow(container: ListedContainer, title: string, template: string | null, { now, acting }: Pick<ModelParts, "now" | "acting">): ContainerRow {
	const doing = acting[container.id];
	const state = describeState(container.state);
	const since = describeSince(container, now);
	return {
		id: container.id,
		name: container.name,
		title,
		running: container.state === "running",
		state,
		actions: doing === undefined ? containerActionsFor(container.state) : [],
		note: doing !== undefined ? actingWord(doing) : container.state === "running" || container.state === "exited" ? null : state.word,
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

function unlinkedRow(stray: StrayContainer, parts: Pick<ModelParts, "now" | "acting">): UnlinkedRow {
	// At the default address: it is of no repository, so no repository's own address is its.
	const row = containerRow(stray, stray.name, DEFAULT_PORT_ADDRESS, parts);
	return { ...row, reason: describeUnlinked(stray), tooltip: stray.folder === null ? row.tooltip : `${row.tooltip}\n${stray.folder.path}` };
}

function describeGroup(rows: readonly ContainerRow[]): string | null {
	const running = rows.filter(row => row.running).length;
	if (running === rows.length) return null;
	return running === 0 ? "stopped" : `${running} of ${rows.length} running`;
}

/**
 * What an entry of a menu does: open or copy an address, copy the container's
 * name, act on containers at once, as the entry's tooltip shows the command, or open
 * the dialog that lists the containers and the command first.
 */
export type ContainerMenuAction =
	| { kind: "open"; address: string }
	| { kind: "copy"; text: string }
	| { kind: "act"; action: ContainerAction; containers: readonly ActedContainer[] }
	| { kind: "ask"; action: ContainerAction; target: ContainerActionTarget };

/** What a menu is of: a container, or a group of them, whose `name` is its worktree's path, or empty for those in no worktree. */
export interface ContainerMenuSubject {
	name: string;
	/** Said in the menu's name, after "Actions for". */
	label: string;
	entries: ContainerMenuEntry[];
}

/** The menu that is open, and where. */
export interface OpenContainerMenu<Of extends { name: string } = ContainerMenuSubject> {
	row: Of;
	at: { left: number; top: number };
	/** Opened under its button, by a key or a press on it, and not at the pointer. */
	underButton: boolean;
}

/**
 * The menu to show when a row asks for its own: at the pointer, or under its
 * button when `at` is null. A browser may follow Shift+F10 with a contextmenu
 * event on the same row; the menu the key opened stays where it is.
 */
export function openContainerMenu<Of extends { name: string }>(now: OpenContainerMenu<Of> | null, row: Of, at: OpenContainerMenu["at"] | null, button: OpenContainerMenu["at"]): OpenContainerMenu<Of> {
	if (at === null) return { row, at: button, underButton: true };
	return now?.underButton && now.row.name === row.name ? now : { row, at, underButton: false };
}

export interface ContainerMenuEntry {
	label: string;
	action: ContainerMenuAction;
	/** Said under it: why it is off. */
	note?: string;
	/** Shown when the pointer rests on it: the command it runs at once, or, in few words, why it is off. */
	tooltip?: string;
	disabled?: true;
	danger?: true;
	separatorAfter?: true;
}

/** Do what the entry of this label says, for a container or group of `repository`. It says whether a copy was made. */
export async function chooseFromContainerMenu(store: Pick<AppStore, "openLink" | "copyText" | "showToast" | "openDialog" | "actOnContainers">, repository: string, { entries }: Pick<ContainerMenuSubject, "entries">, label: string): Promise<void> {
	const action = entries.find(entry => entry.label === label)?.action;
	if (action === undefined) return;
	if (action.kind === "open") return void store.openLink(action.address);
	if (action.kind === "ask") return store.openDialog({ kind: "container-action", repository, action: action.action, target: action.target });
	if (action.kind === "act") return store.actOnContainers({ repository, action: action.action, containers: action.containers });
	const copied = await store.copyText(action.text);
	store.showToast(copied ? `Copied ${action.text}` : `Could not copy ${action.text}`, !copied);
}

const removeEntry = ({ id }: ContainerRow, off: boolean): ContainerMenuEntry => ({
	label: off ? "Remove" : "Remove…",
	action: { kind: "ask", action: "remove", target: { kind: "container", id } },
	...(off ? { disabled: true as const, tooltip: "Stop it first" } : { danger: true as const }),
});

/**
 * What a container's menu offers: what can be done to it, then its ports,
 * named when it has several, and its name, then Remove, which is off while it
 * can be stopped. `group` is the worktree it is in, or null for none.
 */
export function containerMenu(row: ContainerRow, group: string | null): ContainerMenuEntry[] {
	const open = row.ports.filter(port => port.address !== null);
	const one = open.length === 1;
	const acts = row.actions.filter(action => action !== "remove");
	return [
		...acts.map(action => actEntry(CONTAINER_ACTION_LABELS[action], action, [{ id: row.id, name: row.name, group }])),
		...open.map(({ hostPort, address }) => ({ label: one ? "Open in browser" : `Open ${hostPort} in browser`, action: { kind: "open" as const, address: address! } })),
		...open.map(({ hostPort, address }) => ({ label: one ? "Copy link" : `Copy link to ${hostPort}`, action: { kind: "copy" as const, text: address! } })),
		{ label: "Copy container name", action: { kind: "copy", text: row.name } },
		...(row.actions.length > 0 ? [removeEntry(row, !row.actions.includes("remove"))] : []),
	];
}

const lastSegment = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** Names the repositories that could not be read, as their containers are among those in no worktree then. Null with none, or with no such containers. */
function describeUnread(unread: readonly string[], unlinked: number): string | null {
	if (unread.length === 0 || unlinked === 0) return null;
	const names = unread.map(lastSegment).join(", ");
	return `The worktrees of ${names} could not be listed, so ${unread.length === 1 ? "its" : "their"} containers may be among these.`;
}

export interface ModelParts {
	/** The repository's worktrees, in the sidebar's order and with its names. */
	worktrees: readonly NamedWorktree[];
	/** Where the repository's ports open. */
	template: string | null;
	/** The names of the containers marked Expected. */
	expected: readonly string[];
	now: number;
	/** Whether this is Windows (see `whyNotUnlinked`). */
	windows: boolean;
	/** The action running on each container, by its id. */
	acting: Readonly<Record<string, ContainerAction>>;
	/** What went wrong in each group, by its worktree's path, or empty for those in no worktree. */
	problems: Readonly<Record<string, string>>;
}

/** What the view shows of a read. */
export function containersPanelModel(result: ContainersResult | undefined, parts: ModelParts): ContainersPanelModel {
	const { worktrees, template, expected, problems } = parts;
	if (result === undefined || result.outcome === "hidden") return { kind: "reading" };
	if (result.outcome !== "read") return { kind: "problem", message: result.message };
	const rank = (path: string, canonicalPath: string | null) => worktrees.findIndex(worktree => worktree.path === path || (canonicalPath !== null && worktree.canonicalPath === canonicalPath));
	const groups = result.worktrees
		.filter(worktree => worktree.containers.length > 0)
		.map(({ path, canonicalPath, containers }) => {
			const at = rank(path, canonicalPath);
			const rows = containers.map(container => containerRow(container, container.service, template, parts));
			// One the sidebar has not read yet goes last, by its folder's name.
			return { at: at < 0 ? worktrees.length : at, path, label: worktrees[at]?.label ?? lastSegment(path), note: describeGroup(rows), folded: rows.every(row => !row.running), rows, menu: worktreeMenu(path, rows), problem: problems[path] ?? null };
		})
		.sort((one, other) => one.at - other.at)
		.map(({ at: _at, ...group }) => group);
	const strays = result.strays.map(stray => unlinkedRow(stray, parts));
	const unlinked = strays.filter(row => !expected.includes(row.name));
	return {
		kind: "listed", groups, note: describeUnread(result.unread, strays.length), unlinked,
		menu: unlinkedMenu(unlinked, whyNotUnlinked(result.unread, parts.windows)), problem: problems[""] ?? null,
		expected: strays.filter(row => expected.includes(row.name)),
	};
}
