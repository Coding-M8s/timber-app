import { describe, expect, test } from "bun:test";
import { createQuitGuard } from "../src/bun/quit-guard";
import { type QuitEvent, type ShutdownDependencies, createShutdown } from "../src/bun/shutdown";

// Every step, in the order the app quits. The folders close where `folders` stands.
const ORDER = [
	"save",
	"killAll",
	"stopTextGeneration",
	"stopSpeech",
	"stopSignIns",
	"stopUsage",
	"stopLandings",
	"stopAlerts",
	"stopTypedWatch",
	"stopNotices",
	"stopSounds",
	"stopRefreshPolicy",
	"stopPace",
	"stopWatcher",
	"stopChopsWatcher",
	"closeWorktreeFolders",
	"closeShownFiles",
	"closeWorktreeEdits",
	"folders",
	"stopFetcher",
	"flushWindowMemory",
	"stopPhoneBridge",
	"stopSlack",
] as const;

type Step = Exclude<(typeof ORDER)[number], "folders">;

function setup(mayQuit: () => boolean = () => true, overrides: Partial<ShutdownDependencies> = {}) {
	const events: string[] = [];
	const steps = Object.fromEntries(
		ORDER.filter((name): name is Step => name !== "folders").map(name => [name, () => void events.push(name)]),
	) as Record<Step, () => void>;
	const dependencies: ShutdownDependencies = { mayQuit, ...steps, ...overrides };
	const shutdown = createShutdown(dependencies);
	const folder = (name: string) => ({ close: () => void events.push(`close:${name}`) });
	return { shutdown, events, folder };
}

const expectedOrder = (...folders: string[]) =>
	ORDER.flatMap(name => name === "folders" ? folders.map(folder => `close:${folder}`) : [name]);

describe("quitting", () => {
	test("while a session runs and the person does not agree, the quit is vetoed and nothing stops", async () => {
		let live = 1;
		let asked = 0;
		let mayQuitCalls = 0;
		const guard = createQuitGuard({
			liveCount: () => live,
			// The window shows the question, and the person does not answer it, or keeps running.
			ask: async () => {
				asked += 1;
				return true;
			},
			endAll: async () => {
				live = 0;
			},
			quit: () => true,
		});
		const { shutdown, events, folder } = setup(() => {
			mayQuitCalls += 1;
			return guard.mayQuit();
		});
		shutdown.adopt(folder("handoff"));
		const event: QuitEvent = {};
		shutdown.beforeQuit(event);
		await Bun.sleep(0);
		expect(event.response).toEqual({ allow: false });
		expect(mayQuitCalls).toBe(1);
		expect(asked).toBe(1);
		expect(events).toEqual([]);

		// Keep running: the person never agreed, so asking again vetoes again and still nothing stops.
		const again: QuitEvent = {};
		shutdown.beforeQuit(again);
		expect(again.response).toEqual({ allow: false });
		expect(mayQuitCalls).toBe(2);
		expect(events).toEqual([]);
	});

	test("once the person agrees, the next quit request goes ahead and runs every step", async () => {
		let live = 1;
		const quitEvents: QuitEvent[] = [];
		let shutdown: ReturnType<typeof setup>["shutdown"] | null = null;
		const guard = createQuitGuard({
			liveCount: () => live,
			ask: async () => true,
			endAll: async () => {
				live = 0;
			},
			// Electrobun asks `before-quit` again as it starts quitting.
			quit: () => {
				const event: QuitEvent = {};
				quitEvents.push(event);
				shutdown?.beforeQuit(event);
				return event.response?.allow !== false;
			},
		});
		const made = setup(() => guard.mayQuit());
		shutdown = made.shutdown;
		const vetoed: QuitEvent = {};
		shutdown.beforeQuit(vetoed);
		expect(vetoed.response).toEqual({ allow: false });
		expect(await guard.confirm()).toBe(true);
		expect(quitEvents).toEqual([{}]);
		expect(made.events).toEqual(expectedOrder());
	});

	test("every step runs in the quit order, the sessions saved before any terminal is killed", () => {
		const { shutdown, events, folder } = setup();
		shutdown.adopt(folder("handoff"));
		shutdown.adopt(folder("status"));
		const event: QuitEvent = {};
		shutdown.beforeQuit(event);
		expect(event.response).toBeUndefined();
		expect(events).toEqual(expectedOrder("handoff", "status"));
		expect(events.indexOf("save")).toBeLessThan(events.indexOf("killAll"));
	});

	test("a folder ready only after quitting began is closed at once", () => {
		const { shutdown, events, folder } = setup();
		shutdown.beforeQuit({});
		events.length = 0;
		const late = folder("late");
		expect(shutdown.adopt(late)).toBe(late);
		expect(events).toEqual(["close:late"]);

		// A second allowed quit closes it again with the others, as before the move; closing twice does nothing.
		events.length = 0;
		shutdown.beforeQuit({});
		expect(events).toEqual(expectedOrder("late"));
	});

	test("a folder ready before quitting is not closed until the app quits", () => {
		const { shutdown, events, folder } = setup();
		shutdown.adopt(folder("handoff"));
		expect(events).toEqual([]);
	});

	test("a second quit request is harmless: it runs every step again, so a quit that failed saves and ends what runs now", () => {
		const { shutdown, events, folder } = setup();
		shutdown.adopt(folder("handoff"));
		shutdown.beforeQuit({});
		const second: QuitEvent = {};
		expect(() => shutdown.beforeQuit(second)).not.toThrow();
		expect(second.response).toBeUndefined();
		expect(events).toEqual([...expectedOrder("handoff"), ...expectedOrder("handoff")]);
	});

	test("a step that throws stops the steps after it, as before the move", () => {
		const { shutdown, events } = setup(() => true, {
			stopAlerts: () => {
				events.push("stopAlerts");
				throw new Error("alerts");
			},
		});
		expect(() => shutdown.beforeQuit({})).toThrow("alerts");
		const order = expectedOrder();
		expect(events).toEqual(order.slice(0, order.indexOf("stopAlerts") + 1));
	});

	test("steps that answer a promise are started and not waited for", () => {
		const never = new Promise<void>(() => {});
		const { shutdown, events } = setup(() => true, {
			stopNotices: () => {
				events.push("stopNotices");
				return never;
			},
			flushWindowMemory: () => {
				events.push("flushWindowMemory");
				return never;
			},
		});
		shutdown.beforeQuit({});
		expect(events).toEqual(expectedOrder());
	});
});
