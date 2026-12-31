import type { Attention } from "../shared/attention";
import {
	PORTS_GAP_MILLISECONDS,
	type DockerRead, type PortClaim, type PortsRequest, type PortsResult, type SessionPortsRead,
	dockerClaims, dockerPortsOf, findClashes,
} from "../shared/ports";
import { type DockerOptions, createDockerReader } from "./docker";
import { sessionListeningPorts, windowsSessionListeningPorts } from "./session-ports";
import { createSpacedReads } from "./spaced-reads";
import type { SessionLeader } from "./terminals";
import { type ListenerSystem, windowsListeners } from "./windows-listeners";
import { type ProcessSystem, windowsProcesses } from "./windows-processes";
import type { ListedWorktrees } from "./worktree-paths";

export interface PortsDependencies extends DockerOptions {
	/** The worktree and its repository's others, checked without Timber (see ./worktree-paths.ts). */
	listWorktrees: (repository: string, worktree: string) => Promise<ListedWorktrees>;
	/** The running sessions, with the process that leads each one's processes. */
	leaders: () => SessionLeader[];
	/** How the window is: nothing is read while it is hidden. */
	attention: () => Attention;
	/** Where the process table is. Tests point it elsewhere. */
	proc?: string;
	/** On Windows, what lists the processes and the listening sockets. Tests give stand-ins. */
	windows?: { processes: ProcessSystem | null; sockets: ListenerSystem | null };
	platform?: NodeJS.Platform;
	now?: () => number;
}

export interface Ports {
	read(request: PortsRequest): Promise<PortsResult>;
	/** Have the next read ask Docker again, as the app just changed a container. */
	forget(): void;
}

/**
 * The ports of a worktree: what its Compose project's running containers
 * publish, and what its sessions' processes listen on, with every host port
 * that more than one folder claims.
 *
 * - Only a worktree Git lists for a repository in the app's list, with its
 *   folder there. Timber is not asked: a read comes with every reload of the
 *   repository, and `timber ls` would read every worktree's status.
 * - Read-only: Docker's containers (./docker.ts), and the Linux process
 *   table or, on Windows, the processes and their listening sockets.
 * - Nothing is read while the window is hidden, and the same worktree at
 *   most once in `PORTS_GAP_MILLISECONDS`: a request sooner gets the last
 *   answer, and requests while a read runs share it. There is no timer here.
 * - A container belongs to the deepest worktree of the repository its
 *   Compose working directory is inside, so a worktree inside another keeps
 *   its own.
 * - Docker that is missing, stopped, or not permitted is a quiet reason,
 *   with the other half still read.
 */
export function createPorts(dependencies: PortsDependencies): Ports {
	const { listWorktrees, leaders, attention, proc = "/proc", windows, platform = process.platform, now = Date.now, ...dockerOptions } = dependencies;
	const readDocker = createDockerReader(dockerOptions);
	const spaced = createSpacedReads<PortsResult>({ gap: PORTS_GAP_MILLISECONDS, now });

	async function readNow(request: PortsRequest): Promise<PortsResult> {
		const listed = await listWorktrees(request.repository, request.worktree);
		if (!listed.ok) return { outcome: "not-listed", message: listed.message };
		const { worktrees } = listed;

		const [answer, sessions] = await Promise.all([readDocker(), Promise.resolve(readSessions())]);
		const containers = answer.state === "read" ? answer.containers : [];
		const docker: DockerRead = answer.state === "read" ? { state: "read", ports: dockerPortsOf(containers, listed.worktree, worktrees) } : answer;

		const claims: PortClaim[] = [...dockerClaims(containers), ...sessions.claims];
		const own: SessionPortsRead = sessions.read.state === "read"
			? { state: "read", ports: sessions.read.ports.filter(port => sessions.paths.get(port.session) === listed.worktree.path) }
			: sessions.read;
		return { outcome: "read", docker, sessions: own, clashes: findClashes(claims) };
	}

	function readSessions(): { read: SessionPortsRead; claims: PortClaim[]; paths: Map<string, string> } {
		const all = leaders();
		const paths = new Map(all.map(leader => [leader.id, leader.path]));
		if (platform !== "linux" && platform !== "win32") return { read: { state: "unknown", message: "Ports of sessions are read on Linux and Windows only." }, claims: [], paths };
		const found = platform === "linux" ? sessionListeningPorts(all, proc) : readWindows(all);
		if (found === null) return { read: { state: "unknown", message: platform === "linux" ? "The process table could not be read." : "The processes and their ports could not be read." }, claims: [], paths };
		const ports = all.flatMap(leader => (found.get(leader.id) ?? []).map(hostPort => ({ session: leader.id, name: leader.name, hostPort, protocol: "tcp" as const })));
		const claims = all.flatMap(leader => (found.get(leader.id) ?? []).map(hostPort => ({ hostPort, protocol: "tcp" as const, folder: leader.path })));
		return { read: { state: "read", ports }, claims, paths };
	}

	function readWindows(all: SessionLeader[]): Map<string, number[]> | null {
		const system = windows ?? { processes: windowsProcesses(platform), sockets: windowsListeners(platform) };
		return windowsSessionListeningPorts(all, system.processes, system.sockets);
	}

	return {
		read(request) {
			if (!attention().visible) return Promise.resolve({ outcome: "hidden" });
			return spaced.read(`${request.repository}\u0000${request.worktree}`, () => readNow(request));
		},
		forget: spaced.forget,
	};
}
