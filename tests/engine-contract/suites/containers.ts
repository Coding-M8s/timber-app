import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { type EngineFactory, onScene } from "../engines";

/** The containers of a repository's worktrees, and the strays: `readContainers`, over the same pretend Docker in both engines. */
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
	});
}
