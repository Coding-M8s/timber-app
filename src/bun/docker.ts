import { realpathSync } from "node:fs";
import type { ContainersActionResult } from "../shared/containers";
import { messageOf } from "../shared/error-message";
import {
	DOCKER_MILLISECONDS, DOCKER_PS_ARGUMENTS, type DockerContainer, type DockerProblem,
	describeDockerProblem, dockerInspectArguments, dockerProblemOf, parseContainerIds, parseContainers,
} from "../shared/ports";

/** Docker's output is read up to this many bytes. Thousands of containers fit. */
const DOCKER_OUTPUT_BYTES = 4 * 1024 * 1024;

export interface DockerOptions {
	/** The Docker executable, or null when there is none. Found on the PATH by default. */
	docker?: () => string | null;
	timeoutMilliseconds?: number;
}

export type DockerAnswer = { state: "read"; containers: DockerContainer[] } | { state: "unavailable"; problem: DockerProblem; message: string };

type Run = { ok: true; stdout: string } | { ok: false; started: boolean; stdout: string; stderr: string; message: string };

async function runDocker(docker: string, args: readonly string[], timeoutMs: number): Promise<Run> {
	let child: ReturnType<typeof Bun.spawn>;
	try {
		// An executable plus arguments, never a shell. Nothing typed by anyone reaches the arguments but container ids Docker printed.
		child = Bun.spawn([docker, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: timeoutMs, killSignal: "SIGKILL" });
	} catch (error) {
		return { ok: false, started: false, stdout: "", stderr: "", message: messageOf(error) };
	}
	const [stdout, stderr, exitCode] = await Promise.all([
		new Response(child.stdout as ReadableStream).text(),
		new Response(child.stderr as ReadableStream).text(),
		child.exited,
	]);
	if (child.signalCode !== null && child.signalCode !== undefined) return { ok: false, started: true, stdout: "", stderr: "", message: `Docker did not answer within ${timeoutMs / 1000} seconds.` };
	if (stdout.length > DOCKER_OUTPUT_BYTES) return { ok: false, started: true, stdout: "", stderr: "", message: "Docker listed more than can be read." };
	if (exitCode !== 0) return { ok: false, started: true, stdout, stderr, message: stderr.trim() || `Docker ended with exit code ${exitCode}.` };
	return { ok: true, stdout };
}

/**
 * Docker is stopped after this long when it acts on containers. `docker stop`
 * gives each one 10 seconds to end, or as long as it was made with, and then
 * kills it; `start` takes them one after another.
 */
const DOCKER_ACTION_MILLISECONDS = 5 * 60_000;

/**
 * Runs one action on containers by their ids. Docker takes each by itself:
 * it prints the ids it was done with, and says why another failed and goes on.
 */
export function createDockerActor({ docker = () => Bun.which("docker"), timeoutMilliseconds = DOCKER_ACTION_MILLISECONDS }: DockerOptions = {}) {
	return async (args: readonly string[]): Promise<ContainersActionResult> => {
		const executable = docker();
		if (executable === null) return { outcome: "refused", message: describeDockerProblem("no-docker", "") };
		const run = await runDocker(executable, args, timeoutMilliseconds);
		return { outcome: "ran", done: parseContainerIds(run.stdout), message: run.ok ? null : run.message };
	};
}

/** A folder with its links resolved, as Git reports a worktree's, or as it is when it is not there. */
function resolved(folder: string): string {
	try {
		return realpathSync(folder);
	} catch {
		return folder;
	}
}

/**
 * The one reader of Docker's containers, for the ports of a worktree
 * (./ports.ts) and the Containers view (./containers.ts): `docker ps --all`,
 * then `docker inspect` with a format that leaves out each container's
 * environment. Read-only. It keeps nothing, so each caller spaces its own reads.
 */
export function createDockerReader({ docker = () => Bun.which("docker"), timeoutMilliseconds = DOCKER_MILLISECONDS }: DockerOptions = {}) {
	const unavailable = (problem: DockerProblem, said: string): DockerAnswer => ({ state: "unavailable", problem, message: describeDockerProblem(problem, said) });
	const failed = (run: Extract<Run, { ok: false }>) => unavailable(run.started ? dockerProblemOf(run.stderr) : "no-docker", run.message);
	return async (): Promise<DockerAnswer> => {
		const executable = docker();
		if (executable === null) return unavailable("no-docker", "");
		const listed = await runDocker(executable, DOCKER_PS_ARGUMENTS, timeoutMilliseconds);
		if (!listed.ok) return failed(listed);
		const ids = parseContainerIds(listed.stdout);
		if (ids.length === 0) return { state: "read", containers: [] };
		const inspected = await runDocker(executable, dockerInspectArguments(ids), timeoutMilliseconds);
		// A container removed between the two calls fails inspect for that one only, and the others are still printed.
		if (!inspected.ok && inspected.stdout.trim() === "") return failed(inspected);
		const containers = parseContainers(inspected.stdout);
		return { state: "read", containers: containers.map(container => container.workingDir === null ? container : { ...container, workingDir: resolved(container.workingDir) }) };
	};
}
