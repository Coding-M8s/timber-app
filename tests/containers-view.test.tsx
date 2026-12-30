import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { type ContainerRow, type ContainersPanelModel, chooseFromContainerMenu, containerMenu, containersPanelModel, describeSince, describeState, openContainerMenu, unexpectedCount } from "../src/mainview/containers-format";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { mockContainer } from "../src/mainview/engine/mock-ports";
import { paletteEntries } from "../src/mainview/palette";
import { describeRailCount, railButtonName, railCount } from "../src/mainview/side-panel-format";
import { createAppStore } from "../src/mainview/store/store";
import type { ListedContainer } from "../src/shared/containers";
import { readLayout } from "../src/shared/layout";

/* The Containers view of the side panel (issue 1619), without a window. The browser's half is containers-browser.test.ts. */

const TIMBER = "/work/timber";
const [MAIN, ...REST] = sampleRepositories[0]!.worktrees;
const MINUTE = 60_000;
const NOW = Date.UTC(2026, 11, 30, 12);

const listed = (more: Partial<ListedContainer> = {}): ListedContainer => ({ name: "shop-web-1", service: "web", image: "nginx", state: "running", startedAt: NOW - 3 * 60 * MINUTE, finishedAt: null, ports: [], ...more });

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
	const settings = { template: "http://app.test:{port}", expected: [] as string[], now: NOW };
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

	test("a container's menu opens and copies each port, named when there are several, and copies its name", () => {
		const menu = (hosts: number[], state = "running") => {
			const row = asListed(containersPanelModel({ outcome: "read", unread: [], strays: [], worktrees: [{ path: "/w/a", canonicalPath: null, containers: [listed({ state, ports: hosts.map(hostPort => ({ hostPort, containerPort: 80, protocol: "tcp" })) })] }] }, { ...settings, worktrees })).groups[0]!.rows[0]!;
			return containerMenu(row);
		};
		expect(menu([8080])).toEqual([
			{ label: "Open in browser", action: { kind: "open", address: "http://app.test:8080" } },
			{ label: "Copy link", action: { kind: "copy", text: "http://app.test:8080" } },
			{ label: "Copy container name", action: { kind: "copy", text: "shop-web-1" } },
		]);
		expect(menu([8080, 8443]).map(entry => entry.label)).toEqual(["Open 8080 in browser", "Open 8443 in browser", "Copy link to 8080", "Copy link to 8443", "Copy container name"]);
		expect(menu([8080], "exited").map(entry => entry.label)).toEqual(["Copy container name"]);
	});
});

test("a menu opens at the pointer or under its button, and a contextmenu event after the key moves nothing", () => {
	const row = (name: string) => ({ name }) as ContainerRow;
	const [pointer, button] = [{ left: 5, top: 6 }, { left: 1, top: 2 }];
	expect(openContainerMenu(null, row("a"), pointer, button)).toEqual({ row: row("a"), at: pointer, underButton: false });
	const byKey = openContainerMenu(null, row("a"), null, button);
	expect(byKey).toEqual({ row: row("a"), at: button, underButton: true });
	expect(openContainerMenu(byKey, row("a"), pointer, button)).toBe(byKey);
	expect(openContainerMenu(byKey, row("b"), pointer, button).row.name).toBe("b");
});

test("choosing from the menu opens the address, or copies and says whether it was copied", async () => {
	const did: string[] = [];
	const store = (copies: boolean) => ({
		openLink: async (address: string) => void did.push(`open ${address}`),
		copyText: async (text: string) => (did.push(`copy ${text}`), copies),
		showToast: (text: string) => void did.push(text),
	}) as unknown as Parameters<typeof chooseFromContainerMenu>[0];
	const entries = [{ label: "Open", action: { kind: "open" as const, address: "http://a" } }, { label: "Copy", action: { kind: "copy" as const, text: "b" } }];
	await chooseFromContainerMenu(store(true), entries, "Open");
	await chooseFromContainerMenu(store(true), entries, "Copy");
	await chooseFromContainerMenu(store(false), entries, "Copy");
	await chooseFromContainerMenu(store(true), entries, "Gone");
	expect(did).toEqual(["open http://a", "copy b", "Copied b", "copy b", "Could not copy b"]);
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
