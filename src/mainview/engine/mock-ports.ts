import {
	CONTAINERS_CHANGED, type ContainerAction, type ContainersActionRequest, type ContainersActionResult, type ContainersResult,
	containerActionArguments, containerActionsFor, placeContainers,
} from "../../shared/containers";
import type { Repository } from "../../shared/model";
import {
	type DockerContainer, type DockerProblem, type DockerRead, type PlacedWorktree, type PortClaim, type PortsResult,
	describeDockerProblem, dockerClaims, dockerPortsOf, findClashes,
} from "../../shared/ports";
import { mockHash } from "./mock-history";

const lookup = "/work/timber-worktrees/feat-github-issue-lookup";
const spike = "/work/timber-worktrees/spike-new-idea";

/** A worktree Timber removed, whose Compose project was left behind. */
const removed = "/work/timber-worktrees/fix-old-login";

const HOUR = 3_600_000;
const samplesAt = Date.now();

interface Sample {
	state?: string;
	image?: string;
	name?: string;
	/** How long ago it started, and stopped, in hours. */
	started?: number;
	stopped?: number;
}

/** One pretend container: of a Compose project in `workingDir`, or for null one Compose did not start. */
export function mockContainer(workingDir: string | null, service: string, ports: [host: number, inside: number][], { state = "running", image = `${service}:latest`, name, started, stopped }: Sample = {}): DockerContainer {
	const bindings = ports.map(([hostPort, containerPort]) => ({ hostPort, containerPort, protocol: "tcp" as const }));
	const at = (hours: number | undefined) => hours === undefined ? null : samplesAt - hours * HOUR;
	const called = name ?? (workingDir === null ? service : `${workingDir.split("/").pop()}-${service}-1`);
	return {
		id: mockHash(called), name: called, image, state,
		startedAt: at(started), finishedAt: at(stopped), workingDir, service, published: state === "running" ? bindings : [], wanted: bindings,
	};
}

/**
 * The pretend containers of the browser build. One worktree runs six
 * published ports, and another made a database that could not start because
 * the first one holds its port, so both are marked. The primary checkout's
 * stack is stopped. Two are strays: one of a worktree that was removed, and one
 * Compose did not start. Their ports are nobody else's.
 */
export const sampleContainers: readonly DockerContainer[] = [
	mockContainer(lookup, "web", [[8080, 80], [8443, 443]], { image: "nginx:1.29", started: 3 }),
	mockContainer(lookup, "api", [[3000, 3000]], { image: "timber-api:dev", started: 3 }),
	mockContainer(lookup, "database", [[5432, 5432]], { image: "postgres:18", started: 3 }),
	mockContainer(lookup, "redis", [[6379, 6379]], { image: "redis:8", started: 3 }),
	mockContainer(lookup, "mailpit", [[8025, 8025]], { image: "axllent/mailpit", started: 3 }),
	mockContainer(spike, "database", [[5432, 5432]], { state: "created", image: "postgres:18" }),
	mockContainer("/work/timber", "web", [[8180, 80]], { state: "exited", image: "nginx:1.29", started: 60, stopped: 48 }),
	mockContainer("/work/timber", "database", [[5532, 5432]], { state: "exited", image: "postgres:18", started: 60, stopped: 48 }),
	mockContainer(removed, "database", [[5632, 5432]], { image: "postgres:17", started: 220 }),
	mockContainer(null, "scratch-redis", [[6479, 6379]], { state: "exited", image: "redis:7", started: 400, stopped: 390 }),
];

/** Ports the pretend sessions listen on, by worktree path. */
export const sampleSessionPorts: Readonly<Record<string, readonly { name: string; hostPort: number }[]>> = {
	[lookup]: [{ name: "Terminal", hostPort: 5173 }],
};

export interface PortControls {
	/** Decide what Docker answers from now on: its containers, or a problem. */
	setDocker(answer: readonly DockerContainer[] | DockerProblem): void;
	/** Decide the ports one worktree's sessions listen on, by its path. */
	setSessionPorts(worktree: string, ports: readonly { name: string; hostPort: number }[]): void;
	/** Say which folders of stray containers are still there. */
	setStrayFolders(folders: readonly string[]): void;
	/** How many times ports were read. A hidden window reads nothing, so it does not count. */
	portReads(): number;
	/** How many times containers were read, the same way. */
	containerReads(): number;
	/** Have Docker refuse to act on a container, by its name, saying this, or do it again (null). */
	failContainer(name: string, says: string | null): void;
	/** Keep every action on containers from ending until the answer is called. */
	holdContainerActions(): () => void;
}

/** The container after an action that worked, or null when it was removed. */
function acted(container: DockerContainer, action: ContainerAction): DockerContainer | null {
	if (action === "remove") return null;
	if (action === "stop") return { ...container, state: "exited", finishedAt: Date.now(), published: [] };
	return { ...container, state: "running", startedAt: Date.now(), published: container.wanted };
}

/** The mock's answer for a listed worktree, worked out by the same rules as the desktop app. */
export function createMockPorts() {
	let docker: readonly DockerContainer[] | DockerProblem = sampleContainers;
	const sessions = new Map<string, readonly { name: string; hostPort: number }[]>(Object.entries(sampleSessionPorts));
	let reads = 0;
	let containerReads = 0;
	// None at first, as the pretend worktree was removed with its folder.
	let folders: readonly string[] = [];
	const listedIds = new Map<string, ReadonlySet<string>>();
	const refusals = new Map<string, string>();
	let held: Promise<void> = Promise.resolve();

	/** Why Docker does not do this to the container, in the words of Docker 29, or null when it does. Only a remove minds the state. */
	function refusal(container: DockerContainer, action: ContainerAction): string | null {
		const says = refusals.get(container.name);
		if (says !== undefined) return says;
		return action === "remove" && !containerActionsFor(container.state).includes("remove")
			? `Error response from daemon: cannot remove container "${container.id}": container is running: stop the container before removing or force remove` : null;
	}

	/** Do an action to one container, and say what Docker says when it does not. */
	function actOn(id: string, action: ContainerAction): string | null {
		if (typeof docker === "string") return describeDockerProblem(docker, "");
		const container = docker.find(candidate => candidate.id === id);
		if (!container) return `Error response from daemon: No such container: ${id}`;
		const refused = refusal(container, action);
		if (refused === null) docker = docker.flatMap(other => other === container ? acted(container, action) ?? [] : other);
		return refused;
	}

	return {
		read(worktree: PlacedWorktree, worktrees: readonly PlacedWorktree[]): PortsResult {
			reads += 1;
			const containers = typeof docker === "string" ? [] : docker;
			const dockerRead: DockerRead = typeof docker === "string"
				? { state: "unavailable", problem: docker, message: describeDockerProblem(docker, "") }
				: { state: "read", ports: dockerPortsOf(containers, worktree, worktrees) };
			const own = sessions.get(worktree.path) ?? [];
			const claims: PortClaim[] = [
				...dockerClaims(containers),
				...[...sessions].flatMap(([folder, ports]) => ports.map(port => ({ hostPort: port.hostPort, protocol: "tcp" as const, folder }))),
			];
			return {
				outcome: "read",
				docker: dockerRead,
				sessions: { state: "read", ports: own.map((port, index) => ({ session: `mock-${index}`, name: port.name, hostPort: port.hostPort, protocol: "tcp" })) },
				clashes: findClashes(claims),
			};
		},
		/** The containers of a listed repository, by path, among every repository in the list. Git lists no worktree of one whose folder is missing. */
		readContainers(path: string, repositories: readonly Pick<Repository, "path" | "available" | "worktrees">[]): ContainersResult {
			containerReads += 1;
			if (typeof docker === "string") return { outcome: "unavailable", problem: docker, message: describeDockerProblem(docker, "") };
			const own = repositories.find(repository => repository.path === path)?.worktrees ?? [];
			const others = repositories.filter(repository => repository.path !== path);
			const placed = placeContainers(docker, own, others.flatMap(repository => repository.worktrees), folder => folders.includes(folder));
			listedIds.set(path, new Set([...placed.worktrees.flatMap(worktree => worktree.containers), ...placed.strays].map(container => container.id)));
			return {
				outcome: "read",
				...placed,
				unread: others.filter(repository => !repository.available).map(repository => repository.path),
			};
		},
		/** The same checks as the main process, then each container by itself, as Docker does. */
		async actOnContainers({ repository, action, ids }: ContainersActionRequest): Promise<ContainersActionResult> {
			if (containerActionArguments(action, ids) === null || !ids.every(id => listedIds.get(repository)?.has(id))) return { outcome: "refused", message: CONTAINERS_CHANGED };
			await held;
			const answers = ids.map(id => ({ id, says: actOn(id, action) }));
			const said = answers.flatMap(({ says }) => says ?? []);
			return { outcome: "ran", done: answers.filter(({ says }) => says === null).map(({ id }) => id), message: said.length === 0 ? null : said.join("\n") };
		},
		controls: {
			setDocker(answer) {
				docker = typeof answer === "string" ? answer : structuredClone(answer);
			},
			setSessionPorts(worktree, ports) {
				sessions.set(worktree, structuredClone(ports));
			},
			setStrayFolders(present) {
				folders = [...present];
			},
			portReads: () => reads,
			containerReads: () => containerReads,
			failContainer(name, says) {
				if (says === null) refusals.delete(name);
				else refusals.set(name, says);
			},
			holdContainerActions() {
				let release = () => {};
				held = new Promise(resolve => {
					release = resolve;
				});
				return () => release();
			},
		} satisfies PortControls,
	};
}
