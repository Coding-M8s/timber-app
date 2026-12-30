/**
 * The ports a worktree has open: what its Compose project's containers
 * publish, and what the processes of its sessions listen on. The types of
 * `Engine.readPorts`, and the pure parsers and rules behind it. What Docker
 * is asked and how its answer is read is here for `Engine.readContainers`
 * too (./containers.ts).
 *
 * Everything here only reads. Docker is asked with `docker ps` and `docker
 * inspect`, and sessions are looked up in the Linux process table.
 */

import { DEFAULT_PORT_ADDRESS, fillPortAddress } from "./port-addresses";

export interface PortsRequest {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
}

export type PortProtocol = "tcp" | "udp";

/** A port a running container of the worktree's Compose project publishes. */
export interface DockerPort {
	/** The Compose service, such as `web`. */
	service: string;
	/** The container's name, without Docker's leading slash. */
	container: string;
	hostPort: number;
	containerPort: number;
	protocol: PortProtocol;
}

/** A port a process in one of the worktree's sessions listens on. */
export interface SessionPort {
	/** The session's id (`TerminalSession.id`). */
	session: string;
	/** The session's name as its chip shows it. */
	name: string;
	hostPort: number;
	protocol: PortProtocol;
}

export type DockerProblem = "no-docker" | "stopped" | "denied" | "failed";

export type DockerRead =
	| { state: "read"; ports: DockerPort[] }
	| { state: "unavailable"; problem: DockerProblem; message: string };

export type SessionPortsRead =
	| { state: "read"; ports: SessionPort[] }
	/** The process table cannot be read here, such as on macOS and Windows. */
	| { state: "unknown"; message: string };

/**
 * One host port claimed by more than one folder. A folder is a worktree's
 * registered path for a session, or a Compose project's working directory
 * for a container, so two folders can still be one worktree. The interface
 * decides that (`portClashMarks`).
 */
export interface PortClash {
	hostPort: number;
	protocol: PortProtocol;
	folders: string[];
	/** The containers among those that claim it, so a claim of a stray one can be said to be one. Left out when only sessions claim it. */
	containers?: ClaimingContainer[];
}

/** A container that claims a host port: its name, and its Compose project's working directory, or null when Compose did not start it. */
export interface ClaimingContainer {
	name: string;
	folder: string | null;
}

export type PortsResult =
	| { outcome: "read"; docker: DockerRead; sessions: SessionPortsRead; clashes: PortClash[] }
	| { outcome: "not-listed"; message: string }
	/** The window is hidden, so nothing was read. */
	| { outcome: "hidden" };

/** The same worktree is read at most once in this long; a request sooner gets the last answer. */
export const PORTS_GAP_MILLISECONDS = 5000;

/** Docker is stopped after this long, so a stuck daemon cannot hold the read. */
export const DOCKER_MILLISECONDS = 5000;

export const COMPOSE_WORKING_DIR = "com.docker.compose.project.working_dir";
export const COMPOSE_SERVICE = "com.docker.compose.service";

/** `docker ps`: the ids of every container on the machine, running or not, started by Compose or not. */
export const DOCKER_PS_ARGUMENTS: readonly string[] = ["ps", "--all", "--no-trunc", "--format", "{{.ID}}"];

/** One label as JSON, or null for a container with no labels at all, which `index` cannot look in. */
const labelField = (label: string) => `{{with .Config.Labels}}{{json (index . "${label}")}}{{else}}null{{end}}`;

/**
 * `docker inspect` writes one JSON object per container with only what is
 * needed here. Never the whole record: it holds the container's environment,
 * which often has secrets.
 */
export const DOCKER_INSPECT_FORMAT = `{"id":{{json .Id}},"name":{{json .Name}},"image":{{json .Config.Image}},"state":{{json .State.Status}},"startedAt":{{json .State.StartedAt}},"finishedAt":{{json .State.FinishedAt}},"workingDir":${labelField(COMPOSE_WORKING_DIR)},"service":${labelField(COMPOSE_SERVICE)},"ports":{{json .NetworkSettings.Ports}},"bindings":{{json .HostConfig.PortBindings}}}`;

export function dockerInspectArguments(ids: readonly string[]): string[] {
	return ["inspect", "--type", "container", "--format", DOCKER_INSPECT_FORMAT, ...ids];
}

/** The container ids `docker ps` printed, one a line. */
export function parseContainerIds(output: string): string[] {
	return output.split(/\r?\n/).map(line => line.trim()).filter(isContainerId);
}

/** Whether a text is an id as Docker gives them, and so neither a name nor an option. */
export const isContainerId = (text: string) => /^[0-9a-f]{12,64}$/.test(text);

/** A published or wanted host port of a container. */
export interface PortBinding {
	hostPort: number;
	containerPort: number;
	protocol: PortProtocol;
}

export interface DockerContainer {
	/** The id Docker gave it, whole. */
	id: string;
	name: string;
	image: string;
	/** Docker's word, such as `running`, `created`, or `exited`. */
	state: string;
	/** When it last started and last stopped, in milliseconds, or null when it never did. */
	startedAt: number | null;
	finishedAt: number | null;
	/** The working directory of its Compose project, or null when Compose did not start it. */
	workingDir: string | null;
	/** The Compose service, or the container's name when it has none. */
	service: string;
	/** What the running container publishes now. Empty unless it runs. */
	published: PortBinding[];
	/** What the container asks for, running or not. A port Docker picks (`HostPort` empty) is left out. */
	wanted: PortBinding[];
}

function bindingsOf(value: unknown): PortBinding[] {
	if (value === null || typeof value !== "object") return [];
	const found = new Map<string, PortBinding>();
	for (const [key, hosts] of Object.entries(value as Record<string, unknown>)) addBindings(found, key, hosts);
	return [...found.values()].sort((a, b) => a.hostPort - b.hostPort || a.containerPort - b.containerPort);
}

/** Add the host ports one container port such as `8080/tcp` is bound to, by host port, protocol, and container port. */
function addBindings(found: Map<string, PortBinding>, key: string, hosts: unknown): void {
	const match = /^(\d+)\/(tcp|udp)$/.exec(key);
	// "9000/tcp": null is a port the container exposes without publishing it.
	if (!match || !Array.isArray(hosts)) return;
	const containerPort = Number(match[1]);
	const protocol = match[2] as PortProtocol;
	for (const host of hosts) {
		const hostPort = hostPortOf(host);
		if (!validPort(hostPort)) continue;
		// IPv4 and IPv6 bindings of one port are one port.
		found.set(`${hostPort}/${protocol}/${containerPort}`, { hostPort, containerPort, protocol });
	}
}

/** The `HostPort` of one binding as a number, or NaN when it is not digits. */
function hostPortOf(host: unknown): number {
	const text = host !== null && typeof host === "object" ? (host as { HostPort?: unknown }).HostPort : undefined;
	return typeof text === "string" && /^\d+$/.test(text) ? Number(text) : NaN;
}

const validPort = (port: number) => Number.isInteger(port) && port > 0 && port < 65536;

/**
 * The containers in `docker inspect` output written with
 * `DOCKER_INSPECT_FORMAT`. A line that is not such an object, or that names
 * no container or has no id, is skipped.
 */
export function parseContainers(output: string): DockerContainer[] {
	const containers: DockerContainer[] = [];
	for (const line of output.split(/\r?\n/)) {
		const record = recordOf(line);
		const container = record === null ? null : containerOf(record);
		if (container !== null) containers.push(container);
	}
	return containers;
}

/** The JSON object on one line of `docker inspect` output, or null when the line is not one. */
function recordOf(line: string): Record<string, unknown> | null {
	if (line.trim() === "") return null;
	let record: unknown;
	try {
		record = JSON.parse(line);
	} catch {
		return null;
	}
	return record !== null && typeof record === "object" ? record as Record<string, unknown> : null;
}

/** The container one `docker inspect` object describes, or null when it has no id or no name. */
function containerOf(record: Record<string, unknown>): DockerContainer | null {
	const { state, workingDir, service, ports, bindings } = record;
	const name = textOf(record.name)?.replace(/^\//, "");
	const id = textOf(record.id);
	if (name === undefined || name === "" || id === null || !isContainerId(id)) return null;
	return {
		id,
		name,
		image: textOf(record.image) ?? "",
		state: textOf(state) ?? "unknown",
		startedAt: momentOf(record.startedAt),
		finishedAt: momentOf(record.finishedAt),
		workingDir: textOf(workingDir),
		service: textOf(service) ?? name,
		published: state === "running" ? bindingsOf(ports) : [],
		wanted: bindingsOf(bindings),
	};
}

/** A text that says something, or null. */
function textOf(value: unknown): string | null {
	return typeof value === "string" && value !== "" ? value : null;
}

/** A time Docker wrote, in milliseconds, or null for none: Docker writes the year 1 for what never happened. */
function momentOf(value: unknown): number | null {
	const at = typeof value === "string" ? Date.parse(value) : NaN;
	return at > 0 ? at : null;
}

/** Why Docker could not be asked, from what the `docker` command wrote on standard error. Wording follows Docker 29. */
export function dockerProblemOf(stderr: string): DockerProblem {
	const text = stderr.toLowerCase();
	if (text.includes("permission denied")) return "denied";
	if (text.includes("cannot connect to the docker daemon") || text.includes("is the daemon running") || text.includes("connection refused") || text.includes("no such file or directory")) return "stopped";
	return "failed";
}

const PROBLEM_WORDS: Record<DockerProblem, string> = {
	"no-docker": "Docker is not installed here, or not on the PATH.",
	stopped: "Docker is not running.",
	denied: "No permission to use Docker. Its socket is usually open only to the docker group.",
	failed: "Docker could not list its containers.",
};

/** The sentence for a Docker that could not be read, with what Docker said after it when it said anything. */
export function describeDockerProblem(problem: DockerProblem, said: string): string {
	const detail = said.trim().split(/\r?\n/)[0]?.trim() ?? "";
	return detail === "" ? PROBLEM_WORDS[problem] : `${PROBLEM_WORDS[problem]} Docker said: ${detail}`;
}

/** A path without separators at its end. Both kinds count, since Windows paths may use either. */
function trimEnd(path: string): string {
	return path.length > 1 ? path.replace(/[\\/]+$/, "") : path;
}

/** Whether `path` is `folder` or inside it, on a whole path segment, so `/w/GH-16` does not hold `/w/GH-169`. */
export function isInside(path: string, folder: string): boolean {
	const inner = trimEnd(path);
	const outer = trimEnd(folder);
	if (inner === outer) return true;
	if (!inner.startsWith(outer)) return false;
	const next = inner.charAt(outer.length);
	return next === "/" || next === "\\" || outer.endsWith("/") || outer.endsWith("\\");
}

export interface PlacedWorktree {
	path: string;
	canonicalPath: string | null;
}

/**
 * The worktree that holds `folder`: the deepest of `worktrees` it is inside,
 * by registered or canonical path, so a worktree inside another one keeps
 * its own containers. Null when none holds it.
 */
export function worktreeHolding<T extends PlacedWorktree>(folder: string, worktrees: readonly T[]): T | null {
	let best: T | null = null;
	let depth = -1;
	for (const worktree of worktrees) {
		for (const path of [worktree.path, worktree.canonicalPath]) {
			if (path === null || !isInside(folder, path)) continue;
			const length = trimEnd(path).length;
			if (length > depth) {
				best = worktree;
				depth = length;
			}
		}
	}
	return best;
}

/** The ports this worktree's running containers publish, by service and port. */
export function dockerPortsOf(containers: readonly DockerContainer[], worktree: PlacedWorktree, worktrees: readonly PlacedWorktree[]): DockerPort[] {
	const ports: DockerPort[] = [];
	for (const container of containers) {
		if (container.workingDir === null || worktreeHolding(container.workingDir, worktrees)?.path !== worktree.path) continue;
		for (const binding of container.published) ports.push({ service: container.service, container: container.name, ...binding });
	}
	return ports.sort((a, b) => a.hostPort - b.hostPort || a.service.localeCompare(b.service));
}

/** A host port someone holds or wants, and the folder it belongs to: null for a container Compose did not start, which its name stands for. */
export type PortClaim = { hostPort: number; protocol: PortProtocol } & ({ folder: string; container?: string } | { folder: null; container: string });

/**
 * Every container's claims: what a running one publishes, and what any one
 * asks for, so a project that could not start because another one holds its
 * port still counts.
 */
export function dockerClaims(containers: readonly DockerContainer[]): PortClaim[] {
	return containers.flatMap(container => [...container.published, ...container.wanted].map(({ hostPort, protocol }) => ({ hostPort, protocol, folder: container.workingDir, container: container.name })));
}

/** Host ports claimed from more than one place, in port order. A folder, or a container with none, that claims a port twice is one claim. */
export function findClashes(claims: readonly PortClaim[]): PortClash[] {
	const byPort = new Map<string, { hostPort: number; protocol: PortProtocol; folders: Set<string>; containers: Map<string, ClaimingContainer> }>();
	for (const claim of claims) {
		const key = `${claim.hostPort}/${claim.protocol}`;
		const entry = byPort.get(key) ?? { hostPort: claim.hostPort, protocol: claim.protocol, folders: new Set<string>(), containers: new Map<string, ClaimingContainer>() };
		const folder = claim.folder === null ? null : trimEnd(claim.folder);
		if (folder !== null) entry.folders.add(folder);
		if (claim.container !== undefined) entry.containers.set(claim.container, { name: claim.container, folder });
		byPort.set(key, entry);
	}
	return [...byPort.values()]
		.map(({ containers, folders, ...port }) => ({ ...port, folders: [...folders].sort(), containers: [...containers.values()].sort((a, b) => a.name.localeCompare(b.name)) }))
		.filter(({ folders, containers }) => folders.length + containers.filter(container => container.folder === null).length > 1)
		.map(({ containers, ...clash }) => containers.length === 0 ? clash : { ...clash, containers })
		.sort((a, b) => a.hostPort - b.hostPort || a.protocol.localeCompare(b.protocol));
}

/** A listening socket from the Linux socket table. */
export interface ListeningSocket {
	inode: number;
	port: number;
}

const LISTEN = "0A";

/**
 * The listening sockets in the text of `/proc/net/tcp` or `/proc/net/tcp6`:
 * the local port, from the hex `address:port`, and the socket's inode.
 */
export function parseSocketTable(text: string): ListeningSocket[] {
	const sockets: ListeningSocket[] = [];
	for (const line of text.split("\n").slice(1)) {
		const fields = line.trim().split(/\s+/);
		// sl local rem st tx:rx tr:when retrnsmt uid timeout inode
		if (fields.length < 10 || fields[3] !== LISTEN) continue;
		const port = parseInt(fields[1]!.split(":")[1] ?? "", 16);
		const inode = Number(fields[9]);
		if (validPort(port) && Number.isInteger(inode) && inode > 0) sockets.push({ inode, port });
	}
	return sockets;
}

/** The socket inode a `/proc/<pid>/fd/<n>` link names, such as `socket:[12345]`, or null for anything else. */
export function socketInodeOf(link: string): number | null {
	const match = /^socket:\[(\d+)\]$/.exec(link);
	return match ? Number(match[1]) : null;
}

/** A worktree as the interface knows it, for naming the other side of a clash. */
export interface NamedWorktree extends PlacedWorktree {
	label: string;
}

/** A clash as one of its worktrees sees it: the port, and who else claims it. */
export interface PortClashMark {
	hostPort: number;
	protocol: PortProtocol;
	others: string[];
}

/** How a clash names a stray container: by the last segment of its Compose folder, or by its own name when it has none, and that it is in no worktree. */
const strayLabel = (folderOrName: string) => `${lastSegment(folderOrName)} (no worktree)`;

/**
 * For each worktree in a clash, the ports it shares and the names of the
 * others that claim them. A container in no known worktree is a stray one,
 * and said to be; a session's folder in none is named by its last segment.
 * A clash whose claims all fall in one worktree is no clash.
 */
export function portClashMarks(clashes: readonly PortClash[], worktrees: readonly NamedWorktree[]): Map<string, PortClashMark[]> {
	const marks = new Map<string, PortClashMark[]>();
	for (const clash of clashes) {
		const owners = clashOwners(clash, worktrees);
		if (owners.length < 2) continue;
		for (const { worktree } of owners) {
			if (worktree === null) continue;
			const others = owners.filter(owner => owner.worktree !== worktree).map(owner => owner.label);
			marks.set(worktree, [...(marks.get(worktree) ?? []), { hostPort: clash.hostPort, protocol: clash.protocol, others }]);
		}
	}
	return marks;
}

/** Who claims a clash's port: each worktree once, then what is in none. */
function clashOwners({ folders, containers = [] }: PortClash, worktrees: readonly NamedWorktree[]): { worktree: string | null; label: string }[] {
	const owners = new Map<string, { worktree: string | null; label: string }>();
	for (const folder of folders) {
		const holder = worktreeHolding(folder, worktrees);
		const stray = containers.some(container => container.folder === folder);
		owners.set(holder?.path ?? folder, holder ? { worktree: holder.path, label: holder.label } : { worktree: null, label: stray ? strayLabel(folder) : lastSegment(folder) });
	}
	const named = containers.filter(container => container.folder === null).map(container => ({ worktree: null, label: strayLabel(container.name) }));
	return [...owners.values(), ...named];
}

function lastSegment(path: string): string {
	const parts = trimEnd(path).split(/[\\/]/);
	return parts[parts.length - 1] || path;
}

/** How many different host ports a read lists for the worktree. */
export function countPorts(docker: DockerRead, sessions: SessionPortsRead): number {
	const ports = new Set<string>();
	if (docker.state === "read") for (const port of docker.ports) ports.add(`${port.hostPort}/${port.protocol}`);
	if (sessions.state === "read") for (const port of sessions.ports) ports.add(`${port.hostPort}/${port.protocol}`);
	return ports.size;
}

/**
 * The address "Open in browser" opens and "Copy" copies: the repository's
 * template with the port filled in, or `http://localhost:<port>` when it
 * saved none (see ./port-addresses.ts).
 */
export function portAddress(hostPort: number, template: string | null = null): string {
	return fillPortAddress(template ?? DEFAULT_PORT_ADDRESS, hostPort);
}
