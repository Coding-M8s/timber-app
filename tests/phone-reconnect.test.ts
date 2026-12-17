import { describe, expect, test } from "bun:test";
import { type ReconnectInput, reconnectWish, retryDelay } from "../src/phone/app-parts";
import { type Timers, createReconnector } from "../src/phone/reconnect";
import type { Connection } from "../src/phone/socket-engine";

const input = (connection: Connection, over: Partial<ReconnectInput> = {}): ReconnectInput => ({ hasSaved: true, connection, visible: true, screenName: "workspace", demo: false, ...over });

describe("when the page connects again by itself", () => {
	test("the delays are 1, 2, 4, 8 seconds, then every 15", () => {
		expect([0, 1, 2, 3, 4, 5, 40].map(retryDelay)).toEqual([1000, 2000, 4000, 8000, 15_000, 15_000, 15_000]);
	});

	test("a lost (not replaced), unreachable, or busy connection wants a try", () => {
		expect(reconnectWish(input({ state: "lost", replaced: false }))).toBe("wants");
		expect(reconnectWish(input({ state: "unreachable", cause: "unopened" }))).toBe("wants");
		expect(reconnectWish(input({ state: "busy" }))).toBe("wants");
	});

	test("never after refused, revoked, stale, or replaced", () => {
		expect(reconnectWish(input({ state: "lost", replaced: true }))).toBe("off");
		expect(reconnectWish(input({ state: "refused", revoked: false }))).toBe("off");
		expect(reconnectWish(input({ state: "refused", revoked: true }))).toBe("off");
		expect(reconnectWish(input({ state: "revoked" }))).toBe("off");
		expect(reconnectWish(input({ state: "stale", build: "x" }))).toBe("off");
	});

	test("only with a saved desktop, in front, off Confirm and Welcome, and with no demo", () => {
		const lost: Connection = { state: "lost", replaced: false };
		expect(reconnectWish(input(lost, { hasSaved: false }))).toBe("off");
		expect(reconnectWish(input(lost, { visible: false }))).toBe("off");
		expect(reconnectWish(input(lost, { screenName: "confirm" }))).toBe("off");
		expect(reconnectWish(input(lost, { screenName: "welcome" }))).toBe("off");
		expect(reconnectWish(input(lost, { demo: true }))).toBe("off");
		expect(reconnectWish(input(lost, { screenName: "worktree" }))).toBe("wants");
	});

	test("a connection being made is waited for, and one that works is connected", () => {
		expect(reconnectWish(input({ state: "connecting" }))).toBe("waiting");
		expect(reconnectWish(input({ state: "connected" }))).toBe("connected");
	});
});

/** A clock the test moves, and the connection the page would have. */
function page(initial: ReconnectInput["connection"] = { state: "lost", replaced: false }) {
	let now = 0;
	const due: { at: number; run: () => void; handle: number }[] = [];
	let handles = 0;
	const timers: Timers = {
		set: (run, milliseconds) => {
			handles += 1;
			due.push({ at: now + milliseconds, run, handle: handles });
			return handles;
		},
		clear: handle => void due.splice(0, due.length, ...due.filter(each => each.handle !== handle)),
	};
	const state = { connection: initial, visible: true, screenName: "workspace" };
	const tries: { ended: () => void; at: number }[] = [];
	const reconnector = createReconnector({
		wish: () => reconnectWish({ hasSaved: true, connection: state.connection, visible: state.visible, screenName: state.screenName, demo: false }),
		connect: () => new Promise<void>(done => {
			state.connection = { state: "connecting" };
			tries.push({ ended: done, at: now });
		}),
		timers,
	});
	const advance = async (milliseconds: number) => {
		const to = now + milliseconds;
		for (;;) {
			const next = due.filter(each => each.at <= to).sort((one, other) => one.at - other.at)[0];
			if (next === undefined) break;
			due.splice(due.indexOf(next), 1);
			now = next.at;
			next.run();
			await Promise.resolve();
		}
		now = to;
	};
	/** The last try ended without a connection. */
	const failTry = async (result: ReconnectInput["connection"] = { state: "unreachable", cause: "unopened" }) => {
		state.connection = result;
		tries.at(-1)!.ended();
		await new Promise(resolve => setTimeout(resolve, 0));
	};
	return { reconnector, state, tries, advance, failTry, pending: () => due.length };
}

describe("the reconnector", () => {
	test("tries after 1, 2, 4, 8, then every 15 seconds, and never two at once", async () => {
		const p = page();
		p.reconnector.changed();
		await p.advance(999);
		expect(p.tries).toHaveLength(0);
		await p.advance(1);
		expect(p.tries.map(each => each.at)).toEqual([1000]);
		// A try is running: nothing else starts, however long it takes, and a stray change or online event starts nothing.
		await p.advance(60_000);
		p.reconnector.changed();
		p.reconnector.online();
		expect(p.tries).toHaveLength(1);
		await p.failTry();
		for (const delay of [2000, 4000, 8000, 15_000, 15_000]) {
			const before = p.tries.length;
			await p.advance(delay - 1);
			expect(p.tries).toHaveLength(before);
			await p.advance(1);
			expect(p.tries).toHaveLength(before + 1);
			await p.failTry();
		}
	});

	test("a connection that worked starts the delays again", async () => {
		const p = page();
		p.reconnector.changed();
		await p.advance(1000);
		await p.failTry();
		await p.advance(2000);
		expect(p.tries).toHaveLength(2);
		await p.failTry({ state: "connected" });
		p.state.connection = { state: "lost", replaced: false };
		p.reconnector.changed();
		const before = p.tries.length;
		await p.advance(1000);
		expect(p.tries).toHaveLength(before + 1);
	});

	test("online tries at once, and does not when no try is wanted", async () => {
		const p = page({ state: "unreachable", cause: "unopened" });
		p.reconnector.changed();
		p.reconnector.online();
		expect(p.tries).toHaveLength(1);
		expect(p.pending()).toBe(0);
		await p.failTry();
		expect(p.pending()).toBe(1);
		p.state.connection = { state: "refused", revoked: false };
		p.reconnector.changed();
		p.reconnector.online();
		expect(p.tries).toHaveLength(1);
		expect(p.pending()).toBe(0);
	});

	test("going to the back stops it, and coming back starts the delays again", async () => {
		const p = page();
		p.reconnector.changed();
		await p.advance(1000);
		await p.failTry();
		await p.advance(1000);
		p.state.visible = false;
		p.reconnector.changed();
		expect(p.pending()).toBe(0);
		await p.advance(60_000);
		expect(p.tries).toHaveLength(1);
		p.state.visible = true;
		p.reconnector.changed();
		const before = p.tries.length;
		await p.advance(1000);
		expect(p.tries).toHaveLength(before + 1);
	});

	test("never tries after a refusal, and stop cancels the one planned", async () => {
		const p = page({ state: "refused", revoked: true });
		p.reconnector.changed();
		expect(p.pending()).toBe(0);
		p.state.connection = { state: "busy" };
		p.reconnector.changed();
		expect(p.pending()).toBe(1);
		p.reconnector.stop();
		expect(p.pending()).toBe(0);
	});
});
