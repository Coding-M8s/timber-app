import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { keptWhileAway } from "../src/mainview/away-keys";
import { createMockEngine } from "../src/mainview/engine/mock";
import { onScreen, sessionShown } from "../src/mainview/on-screen";
import { paletteEntries, paletteView } from "../src/mainview/palette";
import { runPaletteEntry } from "../src/mainview/palette-run";
import { createAppStore } from "../src/mainview/store/store";
import type { Attention } from "../src/shared/attention";
import { b64 } from "../src/shared/phone/secure-channel";
import { hostedPlatform, takeHosted } from "../src/phone/hosted";
import type { PhonePlatform } from "../src/phone/platform";

/** Switching the window to one of my computers (issue 1649): the store, the title bar, and the palette, over the mock engine. */

const settle = () => Bun.sleep(0);

async function started({ computers = ["laptop"] }: { computers?: string[] } = {}) {
	const engine = createMockEngine();
	const attended: Attention[] = [];
	const attend = engine.attend.bind(engine);
	engine.attend = attention => {
		attended.push(attention);
		return attend(attention);
	};
	const store = createAppStore(engine);
	store.start();
	await settle();
	for (const name of computers) await store.addComputer({ link: engine.makeMockComputerLink(name), name: "" });
	await settle();
	const ids = store.getState().computers.map(computer => computer.id);
	return { store, engine, ids, attended: () => attended.at(-1)! };
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const entriesOf = (store: ReturnType<typeof createAppStore>) => paletteEntries(store.getState()).filter(entry => entry.action.kind === "computer");

describe("with no paired computer", () => {
	test("there is no switcher and no palette entry", async () => {
		const { store } = await started({ computers: [] });
		expect(render(store)).not.toContain("computer-switch");
		expect(entriesOf(store)).toEqual([]);
	});
});

describe("this computer's shortcuts while another shows", () => {
	const key = (name: string, held: Partial<KeyboardEvent> = {}) => ({ type: "keydown", key: name, code: `Key${name.toUpperCase()}`, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...held }) as KeyboardEvent;

	test("are kept from the window, but the palette's, zoom's, and the keys that move among buttons are not", async () => {
		const { store, ids } = await started();
		expect(keptWhileAway(key("p", { ctrlKey: true }), store.getState(), false)).toBe(false);
		store.showComputer(ids[0]!);
		const kept = (event: KeyboardEvent) => keptWhileAway(event, store.getState(), false);
		expect([key("p", { ctrlKey: true }), key("a"), key("Tab", { ctrlKey: true }), key("Enter", { altKey: true })].map(kept)).toEqual([true, true, true, true]);
		expect([key("P", { ctrlKey: true, shiftKey: true }), key("=", { ctrlKey: true, code: "Equal" }), key("Tab", { shiftKey: true }), key("Enter"), key(" "), key("Escape"), key("ArrowLeft")].map(kept)).toEqual([false, false, false, false, false, false, false]);
		store.openDialog({ kind: "palette" });
		expect(kept(key("a"))).toBe(false);
	});
});

describe("the title bar", () => {
	test("offers this computer and each of mine", async () => {
		const { store } = await started({ computers: ["laptop", "tower"] });
		const markup = render(store);
		expect(markup).toMatch(/aria-pressed="true" title="This computer">This computer</);
		expect(markup).toMatch(/aria-pressed="false" title="laptop">laptop</);
		expect(markup).toContain('class="titlebar-branch"');
	});

	test("away, it says which computer shows and drops this one's names, and the workspace is out of reach", async () => {
		const { store, ids } = await started();
		store.showComputer(ids[0]!);
		const markup = render(store);
		expect(markup).toContain('class="titlebar titlebar-away"');
		expect(markup).toContain("You are on laptop");
		expect(markup).not.toContain('class="titlebar-branch"');
		expect(markup).toMatch(/class="computer-own" inert=""/);
		// This computer's work stays in the window underneath.
		expect(markup).toContain('class="window-body');
		expect(markup).toContain("Connecting to laptop");
	});
});

describe("switching", () => {
	test("goes to a listed computer and back, and to no other", async () => {
		const { store, ids } = await started();
		store.showComputer("nobody");
		expect(store.getState().computer).toBeNull();
		store.showComputer(ids[0]!);
		expect(store.getState().computer).toBe(ids[0]!);
		store.showComputer(null);
		expect(store.getState().computer).toBeNull();
	});

	test("removing the computer that shows goes back to this one, and renaming it does not", async () => {
		const { store, ids } = await started();
		store.showComputer(ids[0]!);
		await store.renameComputer({ id: ids[0]!, name: "Old laptop" });
		expect(store.getState().computer).toBe(ids[0]!);
		await store.removeComputer({ id: ids[0]! });
		expect(store.getState()).toMatchObject({ computer: null, computers: [] });
	});

	test("away, the engine hears that nothing here is looked at", async () => {
		const { store, ids, attended } = await started();
		expect(attended().focused).toBe(true);
		store.showComputer(ids[0]!);
		await settle();
		expect(attended().focused).toBe(false);
		store.showComputer(null);
		await settle();
		expect(attended().focused).toBe(true);
	});

	test("away, the session left on screen is not seen as it writes, and is once back", async () => {
		const { store, engine, ids } = await started();
		const worktree = store.getState().selection!.worktree;
		await store.openTerminal({ repository: store.getState().selection!.repository, worktree: store.getState().repositories[0]!.worktrees.find(each => each.id === worktree)!.path, cols: 80, rows: 24 });
		await settle();
		const session = sessionShown(onScreen(store.getState()))!.id;
		store.showComputer(ids[0]!);
		await engine.writeTerminal(session, "echo here\r");
		await Bun.sleep(30);
		expect(store.getState().unseenSessions).toContain(session);
		store.showComputer(null);
		expect(store.getState().unseenSessions).not.toContain(session);
	});

	test("a clicked notification shows this computer again", async () => {
		const { store, engine, ids } = await started();
		store.showComputer(ids[0]!);
		engine.clickNotice("no-such-session");
		await settle();
		expect(store.getState().computer).toBeNull();
	});
});

describe("the palette", () => {
	const size = () => ({ cols: 80, rows: 24 });

	test("names each computer to switch to, and this one while away", async () => {
		const { store, ids } = await started({ computers: ["laptop", "tower"] });
		expect(entriesOf(store).map(entry => entry.label)).toEqual(["Switch to laptop", "Switch to tower"]);
		runPaletteEntry(store, entriesOf(store)[0]!, size);
		expect(store.getState().computer).toBe(ids[0]!);
		expect(entriesOf(store).map(entry => entry.label)).toEqual(["Switch to this computer", "Switch to tower"]);
		runPaletteEntry(store, entriesOf(store)[0]!, size);
		expect(store.getState().computer).toBeNull();
	});

	test("lists them under their own heading", async () => {
		const { store } = await started();
		const headings = paletteView(paletteEntries(store.getState()), "", null, false).groups.map(group => group.heading);
		expect(headings).toContain("Computers");
	});

	test("anything else it does is done here, so this computer shows first", async () => {
		const { store, ids } = await started();
		store.showComputer(ids[0]!);
		runPaletteEntry(store, paletteEntries(store.getState()).find(entry => entry.label === "Settings")!, size);
		expect(store.getState()).toMatchObject({ computer: null, dialog: { kind: "settings" } });
	});
});

describe("the page another computer's window shows", () => {
	const record = { origin: "http://192.168.1.30:7420", desktopKey: b64(new Uint8Array(32).fill(1)), desktopName: "tower", deviceId: "device", deviceToken: "token", phoneSecretKey: b64(new Uint8Array(32).fill(2)) };
	const platform = { secret: { get: () => null, set: () => { throw new Error("The page stored the pairing."); }, clear: () => {}, readable: () => true } } as unknown as PhonePlatform;

	test("holds the pairing it is given in memory, and is marked as shown there", () => {
		const hosted = hostedPlatform(platform, record)!;
		expect(hosted.hosted).toBe(true);
		expect(JSON.parse(hosted.secret.get()!)).toMatchObject({ deviceToken: "token" });
		hosted.secret.clear();
		expect(hosted.secret.get()).toBeNull();
	});

	test("takes one record, once, and nothing that is not one", () => {
		const page: { timberHost?: (record: unknown) => void } = {};
		const shown: PhonePlatform[] = [];
		takeHosted(page, platform, hosted => shown.push(hosted));
		for (const wrong of [null, undefined, "record", { origin: record.origin }]) page.timberHost!(wrong);
		expect(shown).toEqual([]);
		page.timberHost!(record);
		page.timberHost!(record);
		expect(shown).toHaveLength(1);
	});
});
