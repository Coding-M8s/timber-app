import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { type ContainerRow, type ContainersPanelModel, chooseFromContainerMenu, containerMenu, containersPanelModel, describeSince, describeState } from "../src/mainview/containers-format";
import { unexpectedCount } from "../src/mainview/containers-count";
import { openRowMenu } from "../src/mainview/worktree-menu-format";
import { chooseContainers, describeActionTitle, namedInWords, quickEntry, unlinkedMenu, worktreeMenu } from "../src/mainview/container-action-format";
import { ContainerActionView, targetWorktree } from "../src/mainview/components/ContainerActionDialog";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { mockContainer } from "../src/mainview/engine/mock-ports";
import { paletteEntries } from "../src/mainview/palette";
import { describeRailCount, railButtonName, railCount } from "../src/mainview/side-panel-format";
import { createAppStore } from "../src/mainview/store/store";
import type { ListedContainer } from "../src/shared/containers";
import { readLayout } from "../src/shared/layout";

/* The Containers view of the side panel (issue 1619) and what it does to containers (issue 1620), without a window. The browser's half is containers-browser.test.ts. */

const TIMBER = "/work/timber";
const [MAIN, ...REST] = sampleRepositories[0]!.worktrees;
const MINUTE = 60_000;
const NOW = Date.UTC(2026, 11, 30, 12);
const ID = "a1".repeat(32);

const listed = (more: Partial<ListedContainer> = {}): ListedContainer => ({ id: ID, name: "shop-web-1", service: "web", image: "nginx", state: "running", startedAt: NOW - 3 * 60 * MINUTE, finishedAt: null, ports: [], ...more });

function asListed(model: ContainersPanelModel) {
	if (model.kind !== "listed") throw new Error(`Not listed: ${JSON.stringify(model)}`);
	return model;
}

async function shown(engine = createMockEngine()) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await Bun.sleep(0);
	store.select(MAIN!.id);
	store.toggleSidePanel("containers");
	await store.readContainers(TIMBER);
	return { store, engine, markup: () => renderToStaticMarkup(<App store={store} />) };
}

describe("a container in words", () => {
	test("each state of Docker's has its word, and one it adds later is shown as it is", () => {
		expect(["running", "exited", "created", "paused", "restarting", "dead", "hibernating"].map(state => describeState(state).word)).toEqual(["Running", "Exited", "Created", "Paused", "Restarting", "Dead", "Hibernating"]);
		expect(describeState("running").tone).toBe("running");
	});

	test("how long it has been up, or since it stopped", () => {
		const since = (state: string, startedAt: number | null, finishedAt: number | null = null) => describeSince({ state, startedAt, finishedAt }, NOW);
		expect(since("running", NOW - 3 * 60 * MINUTE)).toBe("up 3 hours");
		expect(since("running", NOW - 1000)).toBe("up less than a minute");
		// A container started again keeps the time it last stopped.
		expect(since("running", NOW - MINUTE, NOW - 9 * MINUTE)).toBe("up 1 minute");
		expect(since("exited", NOW - 99 * MINUTE, NOW - 48 * 60 * MINUTE)).toBe("stopped 2 days ago");
		expect(since("created", null)).toBeNull();
		expect(since("restarting", NOW, NOW)).toBeNull();
	});
});

describe("the groups", () => {
	const settings = { template: "http://app.test:{port}", expected: [] as string[], now: NOW, windows: false, acting: {}, problems: {} };
	const worktrees = [{ path: "/w/b", canonicalPath: "/real/b", label: "feat/b" }, { path: "/w/a", canonicalPath: null, label: "main" }];

	test("one per worktree that has containers, in the sidebar's order, matched by either path, and one it does not know last", () => {
		const model = asListed(containersPanelModel({
			outcome: "read", strays: [], unread: ["/w/unmounted"],
			worktrees: [
				{ path: "/w/new", canonicalPath: null, containers: [listed({ state: "exited" })] }, { path: "/w/empty", canonicalPath: null, containers: [] },
				{ path: "/w/a", canonicalPath: "/w/a", containers: [listed()] }, { path: "/other/b", canonicalPath: "/real/b", containers: [listed(), listed({ name: "shop-db-1", state: "exited" })] },
			],
		}, { ...settings, worktrees }));
		expect(model.groups.map(({ label, note, folded, rows }) => [label, note, folded, rows.length])).toEqual([["feat/b", "1 of 2 running", false, 2], ["main", null, false, 1], ["new", "stopped", true, 1]]);
		// With none in no worktree there is nothing an unread repository's could be among.
		expect(model.note).toBeNull();
	});

	test("ports open at the repository's address, or at localhost for a container in no worktree; a stopped one shows none, and UDP does not open", () => {
		const ports = [{ hostPort: 8080, containerPort: 80, protocol: "tcp" as const }];
		const model = asListed(containersPanelModel({
			outcome: "read", unread: ["/w/unmounted"],
			worktrees: [{ path: "/w/a", canonicalPath: null, containers: [listed({ ports: [...ports, { hostPort: 53, containerPort: 53, protocol: "udp" }] }), listed({ name: "shop-db-1", state: "exited", ports })] }],
			strays: [{ ...listed({ name: "old-web-1", ports }), folder: { path: "/w/old", exists: false } }],
		}, { ...settings, worktrees }));
		expect(model.groups[0]!.rows.map(row => row.ports.map(({ hostPort, address }) => [hostPort, address]))).toEqual([[[8080, "http://app.test:8080"], [53, null]], []]);
		expect(model.unlinked[0]!.ports[0]!.address).toBe("http://localhost:8080");
		// Everything the line leaves out is in its tooltip, what a stopped one asks for too.
		expect(model.groups[0]!.rows[1]!.tooltip).toBe("shop-db-1\nnginx\nExited\n8080 -> 80");
		expect(model.note).toBe("The worktrees of unmounted could not be listed, so its containers may be among these.");
	});

	test("a container in no worktree says why, and those marked Expected are apart", () => {
		const strays = [
			{ ...listed({ name: "old-web-1" }), folder: { path: "/w/old", exists: false } },
			{ ...listed({ name: "tool-web-1" }), folder: { path: "/home/tool", exists: true } },
			{ ...listed({ name: "redisinsight" }), folder: null },
			{ ...listed({ name: "scratch", state: "exited" }), folder: null },
		];
		const model = asListed(containersPanelModel({ outcome: "read", unread: [], worktrees: [], strays }, { ...settings, worktrees, expected: ["redisinsight", "long-gone"] }));
		expect(model.unlinked.map(row => [row.title, row.reason])).toEqual([["old-web-1", "Its worktree was deleted"], ["tool-web-1", "Started from tool"], ["scratch", "Started on its own, stopped"]]);
		expect(model.expected.map(row => row.title)).toEqual(["redisinsight"]);
		expect(unexpectedCount(strays, [])).toBe(3);
		expect(unexpectedCount(strays, ["redisinsight", "long-gone"])).toBe(2);
	});

	test("a container's menu acts on it, opens and copies each port, named when there are several, and copies its name", () => {
		const menu = (hosts: number[], state = "running") => {
			const row = asListed(containersPanelModel({ outcome: "read", unread: [], strays: [], worktrees: [{ path: "/w/a", canonicalPath: null, containers: [listed({ state, ports: hosts.map(hostPort => ({ hostPort, containerPort: 80, protocol: "tcp" })) })] }] }, { ...settings, worktrees })).groups[0]!.rows[0]!;
			return containerMenu(row, "/w/a");
		};
		const act = (action: "stop" | "restart") => ({ action: { kind: "act" as const, action, containers: [{ id: ID, name: "shop-web-1", group: "/w/a" }] }, tooltip: `Runs docker ${action} ${ID}` });
		expect(menu([8080])).toEqual([
			{ label: "Stop", ...act("stop") },
			{ label: "Restart", ...act("restart") },
			{ label: "Open in browser", action: { kind: "open", address: "http://app.test:8080" } },
			{ label: "Copy link", action: { kind: "copy", text: "http://app.test:8080" } },
			{ label: "Copy container name", action: { kind: "copy", text: "shop-web-1" } },
			{ label: "Remove", action: { kind: "ask", action: "remove", target: { kind: "container", id: ID } }, disabled: true, tooltip: "Stop it first" },
		]);
		expect(menu([8080, 8443]).map(entry => entry.label)).toEqual(["Stop", "Restart", "Open 8080 in browser", "Open 8443 in browser", "Copy link to 8080", "Copy link to 8443", "Copy container name", "Remove"]);
		expect(menu([8080], "exited").map(entry => entry.label)).toEqual(["Start", "Copy container name", "Remove…"]);
		expect(menu([8080], "exited").at(-1)).toMatchObject({ danger: true, action: { kind: "ask", action: "remove", target: { kind: "container", id: ID } } });
		expect(menu([], "removing").map(entry => entry.label)).toEqual(["Copy container name"]);
	});
});

test("a menu opens at the pointer or under its button, and a contextmenu event after the key moves nothing", () => {
	const row = (name: string) => ({ name }) as ContainerRow;
	const [pointer, button] = [{ left: 5, top: 6 }, { left: 1, top: 2 }];
	expect(openRowMenu(null, row("a"), pointer, button)).toEqual({ row: row("a"), at: pointer, underButton: false });
	const byKey = openRowMenu(null, row("a"), null, button);
	expect(byKey).toEqual({ row: row("a"), at: button, underButton: true });
	expect(openRowMenu(byKey, row("a"), pointer, button)).toBe(byKey);
	expect(openRowMenu(byKey, row("b"), pointer, button).row.name).toBe("b");
});

test("choosing from the menu opens the address, or copies and says whether it was copied", async () => {
	const did: string[] = [];
	const store = (copies: boolean) => ({
		openLink: async (address: string) => void did.push(`open ${address}`),
		copyText: async (text: string) => (did.push(`copy ${text}`), copies),
		showToast: (text: string) => void did.push(text),
		openDialog: (request: { kind: string }) => void did.push(`dialog ${request.kind}`),
		actOnContainers: async (request: object) => void did.push(JSON.stringify(request)),
	}) as unknown as Parameters<typeof chooseFromContainerMenu>[0];
	const entries = [{ label: "Open", action: { kind: "open" as const, address: "http://a" } }, { label: "Copy", action: { kind: "copy" as const, text: "b" } },
		{ label: "Stop", action: { kind: "act" as const, action: "stop" as const, containers: [{ id: ID, name: "web", group: "/w/a" }] } }, { label: "Remove…", action: { kind: "ask" as const, action: "remove" as const, target: { kind: "unlinked" as const } } }];
	const subject = { entries };
	await chooseFromContainerMenu(store(true), TIMBER, subject, "Open");
	await chooseFromContainerMenu(store(true), TIMBER, subject, "Copy");
	await chooseFromContainerMenu(store(false), TIMBER, subject, "Copy");
	await chooseFromContainerMenu(store(true), TIMBER, subject, "Gone");
	await chooseFromContainerMenu(store(true), TIMBER, subject, "Stop");
	await chooseFromContainerMenu(store(true), TIMBER, subject, "Remove…");
	expect(did).toEqual(["open http://a", "copy b", "Copied b", "copy b", "Could not copy b", JSON.stringify({ repository: TIMBER, action: "stop", containers: [{ id: ID, name: "web", group: "/w/a" }] }), "dialog container-action"]);
});

describe("the view", () => {
	test("lists the worktrees that have containers, one all stopped folded, then those in no worktree", async () => {
		const { markup } = await shown();
		const html = markup();
		const groups = [...html.matchAll(/data-worktree="([^"]+)"/g)].map(match => match[1]);
		expect(groups.length).toBeGreaterThan(1);
		expect(groups.length).toBeLessThan(REST.length + 1);
		expect(html).toContain(">stopped</span>");
		expect(html).not.toContain('data-container="timber-database-1"');
		expect(html).toContain("Not linked to a worktree");
		expect(html).toContain("Its worktree was deleted");
		expect(html).toContain("Started on its own, stopped");
		expect(html).not.toMatch(/stray</i);
		expect(html).not.toContain("No containers in this repository");
	});

	test("a repository with none says so once, and still lists those in no worktree", async () => {
		const engine = createMockEngine();
		engine.setDocker([mockContainer(null, "redisinsight", [[5540, 5540]])]);
		const html = (await shown(engine)).markup();
		expect(html.match(/No containers/g)).toHaveLength(1);
		expect(html).not.toContain("data-worktree=");
		expect(html).toContain('data-container="redisinsight"');
	});

	test("Expected takes a container off the rail's count, is saved for the next start, and Undo counts it again", async () => {
		const engine = createMockEngine();
		const { store, markup } = await shown(engine);
		expect(railCount(store.getState(), "containers")).toBe(1);
		store.setContainerExpected("fix-old-login-database-1", true);
		expect(railCount(store.getState(), "containers")).toBe(0);
		expect(markup()).toContain("<h4>Expected</h4>");
		expect(readLayout(JSON.parse(JSON.stringify(store.getState().layout))).expectedContainers).toEqual(["fix-old-login-database-1"]);
		store.setContainerExpected("fix-old-login-database-1", false);
		expect(railCount(store.getState(), "containers")).toBe(1);
	});

	test("a mark and its Undo are saved as they are made, as a phone reads them from the saved layout (issue 1621)", async () => {
		const engine = createMockEngine();
		const saved: string[][] = [];
		const saveLayout = engine.saveLayout;
		engine.saveLayout = async layout => {
			saved.push([...layout.expectedContainers]);
			return saveLayout(layout);
		};
		const { store } = await shown(engine);
		store.setContainerExpected("fix-old-login-database-1", true);
		store.setContainerExpected("fix-old-login-database-1", false);
		await Bun.sleep(0);
		expect(saved.slice(-2)).toEqual([["fix-old-login-database-1"], []]);
	});

	test("Docker that cannot be read is one quiet line, never a dialog or an alert, and counts no strays", async () => {
		const engine = createMockEngine();
		const { store, markup } = await shown(engine);
		expect(railCount(store.getState(), "containers")).toBe(1);
		engine.setDocker("stopped");
		await store.readContainers(TIMBER);
		expect(markup()).toContain('<p class="containers-none" role="status">Docker is not running.</p>');
		expect(markup()).not.toContain("side-panel-error");
		expect(store.getState().dialog).toBeNull();
		expect(railCount(store.getState(), "containers")).toBe(0);
	});

	test("a hidden window reads nothing and keeps the last answer", async () => {
		const { store, engine } = await shown();
		const before = store.getState().containers[TIMBER];
		const reads = engine.containerReads();
		engine.attend({ visible: false, focused: false, selected: null, session: null });
		engine.setDocker("stopped");
		await store.readContainers(TIMBER);
		expect(engine.containerReads()).toBe(reads);
		expect(store.getState().containers[TIMBER]).toBe(before);
	});
});

describe("the rail and the palette", () => {
	test("the button counts what runs in no worktree, in amber, up to 99+", async () => {
		const engine = createMockEngine();
		const { store, markup } = await shown(engine);
		expect(markup()).toContain('<span class="side-panel-rail-badge needs-you" aria-hidden="true">1</span>');
		engine.setDocker(Array.from({ length: 120 }, (_, index) => mockContainer(null, `scratch-${index}`, [])));
		await store.readContainers(TIMBER);
		expect(markup()).toContain('<span class="side-panel-rail-badge needs-you" aria-hidden="true">99+</span>');
		expect(railButtonName("containers", 120)).toBe("Containers, 120 running without a worktree");
		expect(describeRailCount("containers", 1)).toBe("1 running without a worktree");
	});

	test("the palette shows and hides it", async () => {
		const { store } = await shown();
		const entry = () => paletteEntries(store.getState()).find(candidate => candidate.id === "action:containers")!;
		expect(entry()).toMatchObject({ label: "Hide containers", shortcut: "Ctrl+Shift+H" });
		store.toggleSidePanel("containers");
		expect(entry().label).toBe("Show containers");
	});
});

describe("acting on containers", () => {
	const LOOKUP = "/work/timber-worktrees/feat-github-issue-lookup";
	const listing = { ...listed({ id: "1", name: "web" }) };
	const read = (more: object = {}) => ({
		outcome: "read" as const, unread: [] as string[],
		worktrees: [{ path: "/w/a", canonicalPath: null, containers: [listing, listed({ id: "2", name: "db", state: "exited" })] }, { path: "/w/b", canonicalPath: null, containers: [listed({ id: "3", name: "other" })] }],
		strays: [{ ...listed({ id: "4", name: "old" }), folder: null }, { ...listed({ id: "5", name: "gone", state: "exited" }), folder: null }, { ...listed({ id: "6", name: "redisinsight" }), folder: null }, { ...listed({ id: "7", name: "kept", state: "exited" }), folder: null }],
		...more,
	});
	const on = (expected: string[], windows = false) => ({ expected, windows });
	const chosen = (...asked: Parameters<typeof chooseContainers>) => {
		const choice = chooseContainers(...asked);
		return choice.ok ? choice.containers.map(container => container.name) : choice.message;
	};

	test("a group's action takes only its own containers in a state for it, and never one marked Expected", () => {
		const worktree = { kind: "worktree", path: "/w/a", canonicalPath: null } as const;
		expect(chosen(read(), "stop", worktree, on([]))).toEqual(["web"]);
		expect(chosen(read(), "start", worktree, on([]))).toEqual(["db"]);
		expect(chosen(read(), "stop", { kind: "unlinked" }, on(["redisinsight", "kept"]))).toEqual(["old"]);
		expect(chosen(read(), "remove", { kind: "unlinked" }, on(["redisinsight", "kept"]))).toEqual(["gone"]);
		// Git may list it by another path than Timber does.
		const linked = read({ worktrees: [{ path: "/link/a", canonicalPath: "/w/a", containers: [listing] }] });
		expect(chosen(linked, "stop", { ...worktree, canonicalPath: "/w/a" }, on([]))).toEqual(["web"]);
		// Its own menu still acts on one marked Expected.
		expect(chosen(read(), "stop", { kind: "container", id: "6" }, on(["redisinsight"]))).toEqual(["redisinsight"]);
		expect(chosen(read(), "remove", { kind: "container", id: "1" }, on([]))).toBe("No stopped container is left to remove. A running one is stopped first.");
		expect(chosen({ outcome: "unavailable", problem: "stopped", message: "Docker is not running." }, "stop", worktree, on([]))).toBe("Docker is not running.");
	});

	test("while a repository could not be listed, no group of those in no worktree is acted on, as one may be its", () => {
		expect(chosen(read({ unread: ["/w/unmounted"] }), "remove", { kind: "unlinked" }, on([]))).toBe("The worktrees of /w/unmounted could not be listed, so a container here may belong to one of them.");
		// Nor on Windows, where a worktree's own may be listed there. One by itself still is.
		expect(chosen(read(), "stop", { kind: "unlinked" }, on([], true))).toStartWith("Not on Windows yet");
		expect(chosen(read(), "stop", { kind: "container", id: "4" }, on([], true))).toEqual(["old"]);
		expect(unlinkedMenu([{ actions: ["stop", "restart"] }, { actions: ["start", "remove"] }], "why").map(({ label, note, disabled }) => [label, note, disabled])).toEqual([["Stop all…", "why", true], ["Remove stopped…", "why", true]]);
	});

	test("a worktree's button stops all while something runs and starts all otherwise, and a row's does so for itself", () => {
		const [web, db] = [{ id: "1", name: "web", actions: ["stop", "restart"] as const }, { id: "2", name: "db", actions: ["start", "remove"] as const }];
		const both = worktreeMenu("/w/a", [web, db]);
		expect(both.map(({ label, tooltip }) => [label, tooltip])).toEqual([["Stop all", "Runs docker stop 1"], ["Start all", "Runs docker start 2"]]);
		expect(quickEntry(both)?.entry.label).toBe("Stop all");
		expect(quickEntry(worktreeMenu("/w/a", [db]))?.action).toBe("start");
		// Nothing while an action runs on all of them, nor for those in no worktree, which ask first.
		expect(worktreeMenu("/w/a", [{ ...web, actions: [] }])).toEqual([]);
		expect(quickEntry(unlinkedMenu([web], null))).toBeNull();
	});

	test("a row in a worktree has Stop or Start and ⋯, with the command as the tooltip; one in none has only ⋯", async () => {
		const { store, markup } = await shown();
		const read = store.getState().containers[TIMBER];
		if (read?.outcome !== "read") throw new Error("Not read");
		const web = read.worktrees.find(worktree => worktree.path === LOOKUP)!.containers.find(container => container.service === "web")!;
		expect(markup()).toContain(`data-action="stop" title="Stop\nRuns docker stop ${web.id}" aria-label="Stop: ${web.name}"`);
		expect(markup()).toContain('aria-label="Start all: main"');
		expect(markup()).toContain('aria-label="Stop all: feat/github-issue-lookup"');
		expect(markup()).not.toContain('aria-label="Start: scratch-redis"');
		expect(markup()).toContain('aria-label="Actions for scratch-redis"');
	});

	test("the words name containers, not ids", () => {
		expect(namedInWords(`cannot remove container "${ID}": it runs`, [{ id: ID, name: "web" }])).toBe('cannot remove container "web": it runs');
		expect(describeActionTitle("remove", { kind: "unlinked" }, null, [])).toBe("Remove stopped containers not linked to a worktree");
		expect(describeActionTitle("stop", { kind: "worktree", path: "/w/a", canonicalPath: null }, "feat/a", [])).toBe("Stop the containers of feat/a");
	});

	test("the dialog lists the containers and the exact command, and says volumes are kept only for Remove", () => {
		const view = (action: "stop" | "remove", choice: ReturnType<typeof chooseContainers> | null) => renderToStaticMarkup(
			<ContainerActionView action={action} target={{ kind: "worktree", path: "/w/a", canonicalPath: null }} worktree="feat/a" choice={choice} onRun={() => {}} onClose={() => {}} />);
		const choice = { ok: true as const, containers: [{ id: ID, name: "web", group: "/w/a" }] };
		const stop = view("stop", choice);
		for (const text of ["Stop the containers of feat/a", "<li>web</li>", `>docker stop ${ID}</pre>`, "Stop 1 container"]) expect(stop).toContain(text);
		expect(stop).not.toContain("Volumes are kept");
		expect(view("remove", choice)).toContain("Volumes are kept");
		// Nothing can run while it reads, or with nothing to act on.
		for (const [html, text] of [[view("stop", null), "Reading the containers"], [view("stop", { ok: false, message: "No container runs." }), "No container runs."]] as const) {
			expect(html).toContain(text);
			expect(html).not.toContain("dialog-command");
			expect(html).toMatch(/type="submit"[^>]*disabled/);
		}
	});

	test("the dialog names a worktree as the sidebar does, by either of its paths", () => {
		const name = (target: Parameters<typeof targetWorktree>[1]["target"]) => targetWorktree(sampleRepositories, { repository: TIMBER, target });
		expect(name({ kind: "worktree", path: MAIN!.path, canonicalPath: null })).toBe("main");
		expect(name({ kind: "worktree", path: "/elsewhere", canonicalPath: null })).toBeNull();
		expect(name({ kind: "unlinked" })).toBeNull();
	});

	test("the row says what runs on it until the read after it, and what failed shows under its group until it is dismissed", async () => {
		const engine = createMockEngine();
		const { store, markup } = await shown(engine);
		const choice = chooseContainers(store.getState().containers[TIMBER], "stop", { kind: "worktree", path: LOOKUP, canonicalPath: null }, on([]));
		if (!choice.ok) throw new Error(choice.message);
		const redis = choice.containers.find(container => container.name.includes("redis"))!;
		engine.failContainer(redis.name, `Error response from daemon: cannot stop container: ${redis.id}: permission denied`);
		const release = engine.holdContainerActions();
		const running = store.actOnContainers({ repository: TIMBER, action: "stop", containers: choice.containers });
		expect(markup().match(/Stopping…/g)).toHaveLength(choice.containers.length);
		// Asked again meanwhile, nothing more is sent.
		await store.actOnContainers({ repository: TIMBER, action: "restart", containers: [redis] });
		release();
		await running;
		expect(markup()).not.toContain("Stopping…");
		expect(markup()).toContain(`<div class="containers-problem" role="alert"><p>Error response from daemon: cannot stop container: ${redis.name}: permission denied</p>`);
		expect(markup()).toContain("1 of 5 running");
		expect(store.getState().toasts).toEqual([]);
		store.dismissContainerProblem(LOOKUP);
		expect(markup()).not.toContain("containers-problem");
	});

	test("with the view hidden a toast says what was done, or what failed", async () => {
		const engine = createMockEngine();
		const { store } = await shown(engine);
		store.toggleSidePanel("containers");
		const choice = chooseContainers(store.getState().containers[TIMBER], "remove", { kind: "unlinked" }, on([]));
		if (!choice.ok) throw new Error(choice.message);
		await store.actOnContainers({ repository: TIMBER, action: "remove", containers: choice.containers });
		engine.actOnContainers = async () => Promise.reject(new Error("timed out"));
		await store.actOnContainers({ repository: TIMBER, action: "stop", containers: [{ id: ID, name: "x", group: null }] });
		expect(store.getState().toasts.map(toast => toast.text)).toEqual(["Removed 1 container", "The app did not hear back about the containers: timed out"]);
		expect(store.getState().containerActions).toEqual({});
	});

	test("removing a stray takes its port clash away", async () => {
		const engine = createMockEngine();
		engine.setDocker([mockContainer(LOOKUP, "web", [[8080, 80]]), mockContainer("/work/timber-worktrees/gone", "web", [[8080, 80]], { state: "exited" })]);
		const { store } = await shown(engine);
		await store.readPorts(TIMBER, MAIN!.id);
		expect(store.getState().portClashes.map(clash => clash.hostPort)).toEqual([8080]);
		const choice = chooseContainers(store.getState().containers[TIMBER], "remove", { kind: "unlinked" }, on([]));
		if (!choice.ok) throw new Error(choice.message);
		await store.actOnContainers({ repository: TIMBER, action: "remove", containers: choice.containers });
		expect(store.getState().portClashes).toEqual([]);
	});

	test("the palette opens the dialog for the selected worktree, and says why not with none selected", async () => {
		const { store } = await shown();
		const entries = () => paletteEntries(store.getState()).filter(entry => ["Stop containers", "Start containers", "Remove stopped strays"].includes(entry.label));
		expect(entries().map(entry => entry.action)).toEqual([
			{ kind: "dialog", request: { kind: "container-action", repository: TIMBER, action: "stop", target: { kind: "worktree", path: MAIN!.path, canonicalPath: MAIN!.canonicalPath } } },
			{ kind: "dialog", request: { kind: "container-action", repository: TIMBER, action: "start", target: { kind: "worktree", path: MAIN!.path, canonicalPath: MAIN!.canonicalPath } } },
			{ kind: "dialog", request: { kind: "container-action", repository: TIMBER, action: "remove", target: { kind: "unlinked" } } },
		]);
		const idle = createAppStore(createMockEngine([]), () => () => {});
		expect(paletteEntries(idle.getState()).filter(entry => entry.label.endsWith("containers") && entry.section === "worktree").every(entry => entry.disabledReason !== null)).toBe(true);
	});
});
