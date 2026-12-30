import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { type ContainersPanelModel, containersPanelModel, describeSince, describeState } from "../src/mainview/containers-format";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { mockContainer } from "../src/mainview/engine/mock-ports";
import { paletteEntries } from "../src/mainview/palette";
import { describeRailCount, railButtonName, railCount } from "../src/mainview/side-panel-format";
import { createAppStore } from "../src/mainview/store/store";
import type { ListedContainer } from "../src/shared/containers";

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
	const worktrees = [{ path: "/w/b", canonicalPath: "/real/b", label: "feat/b" }, { path: "/w/a", canonicalPath: null, label: "main" }];

	test("one per worktree in the sidebar's order, matched by either path, and one it does not know last", () => {
		const model = asListed(containersPanelModel({
			outcome: "read", strays: [], unread: ["/w/unmounted"],
			worktrees: [{ path: "/w/new", canonicalPath: null, containers: [] }, { path: "/w/a", canonicalPath: "/w/a", containers: [listed()] }, { path: "/other/b", canonicalPath: "/real/b", containers: [] }],
		}, { worktrees, template: "http://{port}.test", now: NOW }));
		expect(model.groups.map(group => [group.label, group.rows.length])).toEqual([["feat/b", 0], ["main", 1], ["new", 0]]);
		// With no strays there is nothing an unread repository could be among.
		expect(model.note).toBeNull();
	});

	test("ports open at the repository's address, a stray's at localhost, and a stopped container's nowhere", () => {
		const ports = [{ hostPort: 8080, containerPort: 80, protocol: "tcp" as const }];
		const model = asListed(containersPanelModel({
			outcome: "read", unread: ["/w/unmounted"],
			worktrees: [{ path: "/w/a", canonicalPath: null, containers: [listed({ ports }), listed({ name: "shop-db-1", state: "exited", ports })] }],
			strays: [
				{ ...listed({ name: "old-web-1", ports }), folder: { path: "/w/old", exists: false } },
				{ ...listed({ name: "old-db-1" }), folder: { path: "/w/old", exists: false } },
				{ ...listed({ name: "scratch", service: "scratch", image: "redis:7" }), folder: null },
			],
		}, { worktrees, template: "http://app.test:{port}", now: NOW }));
		expect(model.groups[0]!.rows.map(row => row.ports)).toEqual([
			[{ key: "8080/tcp/80", text: "8080 -> 80", address: "http://app.test:8080" }],
			[{ key: "8080/tcp/80", text: "8080 -> 80", address: null }],
		]);
		expect(model.strays.map(group => [group.folder?.path ?? null, group.rows.map(row => [row.title, row.detail])])).toEqual([
			["/w/old", [["web", "old-web-1"], ["web", "old-db-1"]]], [null, [["scratch", "redis:7"]]],
		]);
		expect(model.strays[0]!.rows[0]!.ports[0]!.address).toBe("http://localhost:8080");
		expect(model.note).toBe("The worktrees of unmounted could not be listed, so its containers may be among these.");
	});
});

describe("the view", () => {
	test("lists every worktree, a quiet line for one with none, and the strays last", async () => {
		const { markup } = await shown();
		const html = markup();
		const headings = [...html.matchAll(/class="containers-heading"[^>]*>([^<]*)</g)].map(match => match[1]);
		expect(headings.length).toBe(REST.length + 2);
		expect(headings.at(-1)).toBe("Stray");
		expect(html).toContain("No containers");
		expect(html).toContain("Not in any worktree, on this machine");
		expect(html).toContain("<s>/work/timber-worktrees/fix-old-login</s>");
		expect(html).toContain("Not started by Compose");
		expect(html).toContain("up 3 hours");
		expect(html).toContain("stopped 2 days ago");
	});

	test("a stray's folder that is still there is not struck through", async () => {
		const engine = createMockEngine();
		engine.setStrayFolders(["/work/timber-worktrees/fix-old-login"]);
		expect((await shown(engine)).markup()).not.toContain("<s>");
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
	test("the button counts the strays that run, in amber, up to 99+", async () => {
		const engine = createMockEngine();
		const { store, markup } = await shown(engine);
		expect(markup()).toContain('<span class="side-panel-rail-badge needs-you" aria-hidden="true">1</span>');
		engine.setDocker(Array.from({ length: 120 }, (_, index) => mockContainer(null, `scratch-${index}`, [])));
		await store.readContainers(TIMBER);
		expect(markup()).toContain('<span class="side-panel-rail-badge needs-you" aria-hidden="true">99+</span>');
		expect(railButtonName("containers", 120)).toBe("Containers, 120 strays running");
		expect(describeRailCount("containers", 1)).toBe("1 stray running");
	});

	test("the palette shows and hides it", async () => {
		const { store } = await shown();
		const entry = () => paletteEntries(store.getState()).find(candidate => candidate.id === "action:containers")!;
		expect(entry()).toMatchObject({ label: "Hide containers", shortcut: "Ctrl+Shift+H" });
		store.toggleSidePanel("containers");
		expect(entry().label).toBe("Show containers");
	});
});
