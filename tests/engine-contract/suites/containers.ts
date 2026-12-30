import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { CONTAINERS_CHANGED, type ContainersResult } from "../../../src/shared/containers";
import { type EngineFactory, onScene } from "../engines";

/** The containers of a repository's worktrees, and the strays: `readContainers` and `actOnContainers`, over the same pretend Docker in both engines. */
export function containersSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: the containers of a repository`, () => {
		const { scene, engine, setContainers, readOnly } = onScene(factory);

		test("readContainers puts each container in its worktree, and those in none among the strays", async () => {
			const { primary, linked, root } = scene();
			const gone = join(root, "sample-worktrees", "gone");
			setContainers([
				{ name: "web", state: "running", workingDir: join(linked, "docker"), port: 8080 },
				{ name: "old", state: "exited", workingDir: gone, port: 8081 },
				{ name: "scratch", state: "running", workingDir: null, port: 8082 },
			]);
			const read = await readOnly(() => engine().readContainers({ repository: primary }));
			const shown = (name: string, state: string, hostPort: number) => expect.objectContaining({ name, service: name, image: "nginx:1.29", state, ports: [{ hostPort, containerPort: 80, protocol: "tcp" }] });
			expect(read).toEqual({
				outcome: "read",
				worktrees: [
					{ path: primary, canonicalPath: primary, containers: [] },
					{ path: linked, canonicalPath: linked, containers: [shown("web", "running", 8080)] },
				],
				strays: [
					expect.objectContaining({ name: "old", state: "exited", folder: { path: gone, exists: false } }),
					expect.objectContaining({ name: "scratch", state: "running", folder: null }),
				],
				unread: [],
			});
		});

		test("readContainers of a repository not in the list is refused", async () => {
			expect(await readOnly(() => engine().readContainers({ repository: scene().unlisted }))).toEqual({
				outcome: "not-listed", message: `${scene().unlisted} is not a repository in this app's list. No containers were read.`,
			});
		});

		/** Every listed container, by its name. */
		const every = (read: ContainersResult) => {
			if (read.outcome !== "read") throw new Error(JSON.stringify(read));
			return new Map([...read.worktrees.flatMap(worktree => worktree.containers), ...read.strays].map(container => [container.name, container]));
		};
		const listed = async () => every(await engine().readContainers({ repository: scene().primary }));

		test("actOnContainers stops, starts, and removes, and the next read shows it at once", async () => {
			const { primary, linked } = scene();
			setContainers([{ name: "web", state: "running", workingDir: linked, port: 8080 }, { name: "old", state: "exited", workingDir: null, port: 8081 }]);
			const ids = new Map([...await listed()].map(([name, { id }]) => [name, id]));
			const act = (action: "start" | "stop" | "restart" | "remove", name: string) => readOnly(() => engine().actOnContainers({ repository: primary, action, ids: [ids.get(name)!] }));
			const done = (name: string) => ({ outcome: "ran" as const, done: [ids.get(name)!], message: null });
			const states = async () => Object.fromEntries([...await listed()].map(([name, { state }]) => [name, state]));
			expect(await act("stop", "web")).toEqual(done("web"));
			expect(await states()).toEqual({ web: "exited", old: "exited" });
			expect(await act("start", "web")).toEqual(done("web"));
			expect(await act("restart", "web")).toEqual(done("web"));
			expect(await act("remove", "old")).toEqual(done("old"));
			expect(await states()).toEqual({ web: "running" });
			// Never forced: a running one stays.
			expect(await act("remove", "web")).toEqual({ outcome: "ran", done: [], message: `Error response from daemon: cannot remove container "${ids.get("web")}": container is running: stop the container before removing or force remove` });
			expect(await states()).toEqual({ web: "running" });
		});

		test("actOnContainers carries on past one that fails, and refuses what the last read did not list", async () => {
			const { primary, linked } = scene();
			setContainers([{ name: "a", state: "running", workingDir: linked, port: 1 }, { name: "b", state: "running", workingDir: linked, port: 2, stuck: "stuck fast" }, { name: "c", state: "running", workingDir: linked, port: 3 }]);
			const containers = await listed();
			const [a, b, c] = ["a", "b", "c"].map(name => containers.get(name)!.id) as [string, string, string];
			expect(await readOnly(() => engine().actOnContainers({ repository: primary, action: "stop", ids: [a, b, c] }))).toEqual({ outcome: "ran", done: [a, c], message: "Error response from daemon: stuck fast" });
			for (const ids of [["f".repeat(64)], ["a"], [a, "--force"], []]) expect(await engine().actOnContainers({ repository: primary, action: "remove", ids })).toEqual({ outcome: "refused", message: CONTAINERS_CHANGED });
		});
	});
}
