import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createContainers } from "../src/bun/containers";
import { listWorktreePaths } from "../src/bun/worktree-paths";
import type { ContainersResult } from "../src/shared/containers";
import { DOCKER_INSPECT_FORMAT, PORTS_GAP_MILLISECONDS } from "../src/shared/ports";
import { windows } from "./support/runtime";
import { bunStandIn, fingerprint, git, makeRepository } from "./support/timber";

/*
 * Reading the containers of a repository's worktrees (issue 1619), over real
 * temporary repositories and a stand-in `docker` that prints records of the
 * shape `DOCKER_INSPECT_FORMAT` asks for.
 */

let root: string;
let shop: string;
let linked: string;
let nested: string;
let blog: string;

const DOCKER_SCRIPT = `
const fs = require("node:fs");
const path = require("node:path");
fs.appendFileSync(path.join(folder, "calls.log"), process.argv.slice(2).join(" ") + "\\n");
const fail = path.join(folder, "fail.txt");
if (fs.existsSync(fail)) { process.stderr.write(fs.readFileSync(fail, "utf8")); process.exit(1); }
if (process.argv[2] === "ps") { process.stdout.write("0123456789ab\\n"); process.exit(0); }
process.stdout.write(fs.readFileSync(path.join(folder, "inspect.txt"), "utf8"));
`;

const record = (name: string, workingDir: string | null, more: object = {}) => ({
	name: `/${name}`, image: "nginx:1.29", state: "running", startedAt: "2026-12-30T10:00:00.5Z", finishedAt: "0001-01-01T00:00:00Z",
	workingDir, service: workingDir === null ? null : name, ports: {}, bindings: {}, ...more,
});

function standInDocker(name: string, records: object[]) {
	const folder = join(root, name);
	mkdirSync(folder);
	const path = bunStandIn(folder, DOCKER_SCRIPT);
	writeFileSync(join(folder, "inspect.txt"), records.map(each => JSON.stringify(each)).join("\n"));
	const log = join(folder, "calls.log");
	return { path, folder, calls: () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [] };
}

const reader = (docker: string | null, options: { repositories?: string[]; visible?: () => boolean; now?: () => number } = {}) => createContainers({
	repositories: () => options.repositories ?? [shop, blog],
	listWorktrees: path => listWorktreePaths(path),
	attention: () => ({ visible: options.visible?.() ?? true, focused: true, selected: null, session: null }),
	docker: () => docker,
	...(options.now ? { now: options.now } : {}),
});

function asRead(result: ContainersResult) {
	if (result.outcome !== "read") throw new Error(`Not read: ${JSON.stringify(result)}`);
	return result;
}

/** Where each container went: the worktree's path, or the stray's folder. */
const places = (result: ContainersResult) => {
	const { worktrees, strays } = asRead(result);
	return {
		worktrees: Object.fromEntries(worktrees.map(({ path, containers }) => [path, containers.map(container => container.name)])),
		strays: strays.map(({ name, folder }) => [name, folder]),
	};
};

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-containers-")));
	shop = makeRepository(root, "shop");
	blog = makeRepository(root, "blog");
	linked = join(root, "shop-worktrees", "GH-16");
	nested = join(shop, ".worktrees", "inner");
	git(shop, "worktree", "add", "-b", "gh-16", linked);
	git(shop, "worktree", "add", "-b", "inner", nested);
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("where each container goes", () => {
	test("in the deepest worktree, another repository's in neither, and the rest are strays", async () => {
		const present = join(root, "elsewhere");
		mkdirSync(present);
		const gone = join(root, "shop-worktrees", "GH-169");
		const docker = standInDocker("docker-places", [
			record("scratch", null, { state: "exited" }),
			record("inner", join(nested, "docker")),
			record("main", join(shop, "docker")),
			record("web", linked, { state: "exited", finishedAt: "2026-12-30T11:00:00Z" }),
			record("api", linked),
			record("blog", blog),
			// Not GH-16's, whose path starts the same.
			record("old", gone),
			record("other", present),
		]);
		const read = await reader(docker.path).read({ repository: shop });
		expect(places(read)).toEqual({
			worktrees: { [shop]: ["main"], [linked]: ["api", "web"], [nested]: ["inner"] },
			strays: [["other", { path: present, exists: true }], ["old", { path: gone, exists: false }], ["scratch", null]],
		});
		expect(asRead(read).unread).toEqual([]);
		// The strays are the machine's, so the other repository's are the same.
		const other = await reader(docker.path).read({ repository: blog });
		expect(places(other)).toEqual({ worktrees: { [blog]: ["blog"] }, strays: places(read).strays });
	});

	test("each with its image, state, times, and ports: what it publishes, or asks for while it does not run", async () => {
		const binding = { "80/tcp": [{ HostIp: "", HostPort: "8080" }] };
		const docker = standInDocker("docker-fields", [
			record("run", linked, { ports: { "80/tcp": [{ HostIp: "0.0.0.0", HostPort: "8090" }] }, bindings: binding }),
			record("stop", linked, { state: "exited", finishedAt: "2026-12-30T11:00:00Z", bindings: binding }),
		]);
		const { worktrees } = asRead(await reader(docker.path).read({ repository: shop }));
		const startedAt = Date.UTC(2026, 11, 30, 10, 0, 0, 500);
		expect(worktrees.find(worktree => worktree.path === linked)!.containers).toEqual([
			{ name: "run", service: "run", image: "nginx:1.29", state: "running", startedAt, finishedAt: null, ports: [{ hostPort: 8090, containerPort: 80, protocol: "tcp" }] },
			{ name: "stop", service: "stop", image: "nginx:1.29", state: "exited", startedAt, finishedAt: Date.UTC(2026, 11, 30, 11), ports: [{ hostPort: 8080, containerPort: 80, protocol: "tcp" }] },
		]);
		expect(docker.calls()).toEqual(["ps --all --no-trunc --format {{.ID}}", `inspect --type container --format ${DOCKER_INSPECT_FORMAT} 0123456789ab`]);
	});

	test.skipIf(windows)("a project started through a link to a worktree is the worktree's, not a stray", async () => {
		const link = join(root, "link-to-GH-16");
		symlinkSync(linked, link);
		const docker = standInDocker("docker-link", [record("web", link)]);
		expect(places(await reader(docker.path).read({ repository: shop }))).toMatchObject({ worktrees: { [linked]: ["web"] }, strays: [] });
	});

	test("a repository whose worktrees cannot be listed is named, as its containers may be among the strays", async () => {
		const missing = join(root, "unmounted");
		const docker = standInDocker("docker-unread", [record("web", missing)]);
		const read = asRead(await reader(docker.path, { repositories: [shop, missing] }).read({ repository: shop }));
		expect(read.unread).toEqual([missing]);
		expect(read.strays.map(stray => stray.name)).toEqual(["web"]);
	});
});

describe("what a read does", () => {
	test("leaves every repository's files and refs as they were", async () => {
		const docker = standInDocker("docker-intact", [record("web", linked)]);
		const before = [shop, blog].map(fingerprint);
		asRead(await reader(docker.path).read({ repository: shop }));
		expect([shop, blog].map(fingerprint)).toEqual(before);
	});

	test("Docker that is missing or stopped is a reason, and a repository not in the list is refused without asking it", async () => {
		expect(await reader(null).read({ repository: shop })).toEqual({ outcome: "unavailable", problem: "no-docker", message: "Docker is not installed here, or not on the PATH." });
		const docker = standInDocker("docker-stopped", []);
		expect(await reader(docker.path).read({ repository: linked })).toEqual({ outcome: "not-listed", message: `${linked} is not a repository in this app's list. No containers were read.` });
		expect(docker.calls()).toEqual([]);
		writeFileSync(join(docker.folder, "fail.txt"), "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?\n");
		expect(await reader(docker.path).read({ repository: shop })).toMatchObject({ outcome: "unavailable", problem: "stopped" });
	});

	test("nothing while the window is hidden, and at most once in the gap", async () => {
		const docker = standInDocker("docker-gap", [record("web", linked)]);
		let visible = false;
		let now = 1000;
		const containers = reader(docker.path, { visible: () => visible, now: () => now });
		expect(await containers.read({ repository: shop })).toEqual({ outcome: "hidden" });
		expect(docker.calls()).toEqual([]);
		visible = true;
		const first = await containers.read({ repository: shop });
		now += PORTS_GAP_MILLISECONDS - 1;
		expect(await containers.read({ repository: shop })).toBe(first);
		expect(docker.calls().length).toBe(2);
		now += 1;
		expect(await containers.read({ repository: shop })).not.toBe(first);
		expect(docker.calls().length).toBe(4);
	});
});
