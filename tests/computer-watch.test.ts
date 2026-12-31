import { describe, expect, test } from "bun:test";
import { CHECK_EVERY_MS, type ComputerPhase, HOSTED_LIMIT_MS, type PageEvents, watchComputer } from "../src/mainview/computer-watch";
import type { ComputerReach } from "../src/shared/computers";

/** Showing one of my computers (issue 1649), with a pretend computer, page, and clock. */

const LAN = "http://192.168.1.30:7420";
const AWAY = "http://100.64.0.3:7420";

const at = (address: string): ComputerReach => ({ state: "reachable", address });
const unreachable: ComputerReach = { state: "unreachable" };
const refused: ComputerReach = { state: "refused" };

function make(first: ComputerReach = at(LAN)) {
	let answer = first;
	let asked = 0;
	const askedAt: (string | null)[] = [];
	let visible = true;
	const told: ComputerPhase[] = [];
	const pages: { origin: string; events: PageEvents; hidden: boolean; gone: boolean }[] = [];
	const timers: { run: () => void; ms: number }[] = [];
	const watch = watchComputer({
		check: async at => {
			asked += 1;
			askedAt.push(at);
			return answer;
		},
		open(origin, events) {
			const page = { origin, events, hidden: true, gone: false };
			pages.push(page);
			return { setHidden: hidden => void (page.hidden = hidden), dispose: () => void (page.gone = true) };
		},
		visible: () => visible,
		schedule(run, ms) {
			const timer = { run, ms };
			timers.push(timer);
			return () => {
				const index = timers.indexOf(timer);
				if (index >= 0) timers.splice(index, 1);
			};
		},
		tell: phase => told.push(phase),
	});
	const settle = () => new Promise(resolve => setTimeout(resolve, 0));
	/** Let the timer of this length run, and what it starts. */
	async function fire(ms: number) {
		const index = timers.findIndex(timer => timer.ms === ms);
		expect(index).toBeGreaterThanOrEqual(0);
		timers.splice(index, 1)[0]!.run();
		await settle();
	}
	return {
		watch,
		pages,
		timers,
		settle,
		phase: () => told.at(-1)!,
		asked: () => asked,
		askedAt,
		page: () => pages.at(-1)!,
		checkAgain: async (next: ComputerReach) => {
			answer = next;
			await fire(CHECK_EVERY_MS);
		},
		hostedLimit: () => fire(HOSTED_LIMIT_MS),
		visible: (next: boolean) => void (visible = next),
	};
}

/** Switched to, and its page has the pairing. */
async function shown() {
	const made = make();
	await made.settle();
	made.page().events.hosted();
	return made;
}

describe("switching to a computer", () => {
	test("its page is opened where it answered, and shown only once it has the pairing", async () => {
		const made = make();
		expect(made.phase()).toEqual({ phase: "connecting" });
		await made.settle();
		expect(made.page()).toMatchObject({ origin: LAN, hidden: true });
		made.page().events.hosted();
		expect(made.phase()).toEqual({ phase: "shown", lost: false });
		expect(made.page().hidden).toBe(false);
	});

	test("something over the window hides the page, and it comes back after", async () => {
		const made = await shown();
		made.watch.cover(true);
		expect(made.page().hidden).toBe(true);
		made.watch.cover(false);
		expect(made.page().hidden).toBe(false);
	});

	test("a page covered while it loaded stays hidden once it has the pairing", async () => {
		const made = make();
		await made.settle();
		made.watch.cover(true);
		made.page().events.hosted();
		expect(made.page().hidden).toBe(true);
	});

	test("switching away closes the page and asks nothing more", async () => {
		const made = await shown();
		made.watch.stop();
		expect(made.page().gone).toBe(true);
		expect(made.timers).toEqual([]);
		made.page().events.hosted();
		expect(made.pages).toHaveLength(1);
	});

	test("switching away before it answered opens no page", async () => {
		const made = make();
		made.watch.stop();
		await made.settle();
		expect(made.pages).toEqual([]);
	});

	test("a page that never gets the pairing is closed and tried again", async () => {
		const made = make();
		await made.settle();
		await made.hostedLimit();
		expect(made.pages[0]!.gone).toBe(true);
		expect(made.pages).toHaveLength(2);
		made.pages[0]!.events.hosted();
		expect(made.phase()).toEqual({ phase: "connecting" });
		made.page().events.hosted();
		expect(made.phase()).toEqual({ phase: "shown", lost: false });
	});

	test("a page that loads again is hidden until it has the pairing again", async () => {
		const made = await shown();
		made.page().events.loading();
		expect(made.phase()).toEqual({ phase: "connecting" });
		expect(made.page().hidden).toBe(true);
		made.page().events.hosted();
		expect(made.page().hidden).toBe(false);
		expect(made.pages).toHaveLength(1);
	});

	test("a page still loading is not closed while the window is not shown", async () => {
		const made = make();
		await made.settle();
		made.visible(false);
		await made.hostedLimit();
		expect(made.pages).toHaveLength(1);
		expect(made.page().gone).toBe(false);
		made.visible(true);
		await made.hostedLimit();
		expect(made.pages).toHaveLength(2);
	});

	test("nothing is asked while the window is not shown", async () => {
		const made = await shown();
		made.visible(false);
		await made.checkAgain(unreachable);
		expect(made.asked()).toBe(1);
		made.visible(true);
		await made.checkAgain(unreachable);
		expect(made.asked()).toBe(2);
	});
});

describe("a lost connection", () => {
	test("is said over the page, which stays, and goes by itself once the computer answers", async () => {
		const made = await shown();
		await made.checkAgain(unreachable);
		expect(made.phase()).toEqual({ phase: "shown", lost: true });
		expect(made.page()).toMatchObject({ gone: false, hidden: false });
		await made.checkAgain(at(LAN));
		expect(made.phase()).toEqual({ phase: "shown", lost: false });
		expect(made.pages).toHaveLength(1);
	});

	test("one that comes back at another address opens the page there", async () => {
		const made = await shown();
		await made.checkAgain(unreachable);
		await made.checkAgain(at(AWAY));
		expect(made.pages[0]!.gone).toBe(true);
		expect(made.page().origin).toBe(AWAY);
	});

	test("each check names the address the page is at, so that one is answered while it answers", async () => {
		const made = await shown();
		await made.checkAgain(at(LAN));
		expect(made.askedAt).toEqual([null, LAN]);
	});

	test("the page's address failing once keeps the page, and twice in a row moves it", async () => {
		const made = await shown();
		await made.checkAgain(at(AWAY));
		await made.checkAgain(at(LAN));
		await made.checkAgain(at(AWAY));
		expect(made.pages).toHaveLength(1);
		await made.checkAgain(at(AWAY));
		expect(made.page().origin).toBe(AWAY);
	});

	test("a computer that does not answer at first is asked until it does", async () => {
		const made = make(unreachable);
		await made.settle();
		expect(made.phase()).toEqual({ phase: "unreachable" });
		expect(made.pages).toEqual([]);
		await made.checkAgain(at(LAN));
		expect(made.page().origin).toBe(LAN);
	});

	test("a computer that no longer takes this one has its page closed", async () => {
		const made = await shown();
		await made.checkAgain(refused);
		expect(made.phase()).toEqual({ phase: "refused" });
		expect(made.page().gone).toBe(true);
	});
});
