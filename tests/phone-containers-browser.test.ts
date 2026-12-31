import { describe, expect, test } from "bun:test";
import type { PhoneHandlers } from "../src/bun/phone-bridge";
import type { ContainersActionRequest, ContainersActionResult, ContainersResult } from "../src/shared/containers";
import type { Repository } from "../src/shared/model";
import { CONTAINERS_READ_EVERY } from "../src/phone/use-containers";
import { browserPath, openPhonePage } from "./support/browser";
import { otherReads } from "./support/phone";
import { onScreen, phone, setUpPhonePage, startBridge, usePhone } from "./support/phone-page";

/*
 * Containers on the phone (issue 1621): the page as it ships in headless
 * Chrome at a phone's size, in the demo, and over the real bridge with a
 * desktop that holds an action and refuses Remove.
 */

setUpPhonePage();

const tap = (selector: string) => phone!.tap(selector);
const text = (selector: string) => phone!.evaluate<string | null>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
const exists = (selector: string) => phone!.until(`document.querySelector(${JSON.stringify(selector)})`, `${selector} showed`);
const gone = (selector: string) => phone!.until(`document.querySelector(${JSON.stringify(selector)}) === null`, `${selector} went`);

async function openContainers(): Promise<void> {
	await tap("[data-action=views]");
	await exists("[data-sheet=views]");
	await tap("[data-action-row=containers]");
	await exists("[data-panel=containers] [data-container]");
	await gone("[data-sheet]");
}

/** Every control that shows and is smaller than 44px either way, and whether the page is wider or taller than the window. */
const TOO_SMALL = `(() => {
	const small = [...document.querySelectorAll("[data-panel=containers] button")].filter(each => { const box = each.getBoundingClientRect(); return box.height < 44 || box.width < 44; }).map(each => each.outerHTML);
	const page = document.scrollingElement;
	return page.scrollWidth > innerWidth || page.scrollHeight > innerHeight ? [...small, "the page scrolls"] : small;
})()`;

const SAMPLE = "/work/sample";
const repository: Repository = {
	path: SAMPLE, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
	worktrees: [{ id: "w1", path: SAMPLE, canonicalPath: SAMPLE, branch: "main", head: "abc", primary: true, detached: false, locked: false, prunable: false, pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null }],
};
const container = (id: string, service: string, state: string) => ({ id, name: `sample-${service}-1`, service, image: `${service}:1`, state, startedAt: null, finishedAt: null, ports: [] });
const answer: ContainersResult = { outcome: "read", worktrees: [{ path: SAMPLE, canonicalPath: SAMPLE, containers: [container("0123456789ab", "web", "running"), container("ba9876543210", "db", "exited")] }], strays: [], unread: [], desktop: { expected: [], windows: false } };

/** Pair a phone with the bridge and open the sample worktree's containers. */
async function openBridged(desktop: ReturnType<typeof startBridge>): Promise<void> {
	desktop.pairing.setEnabled(true);
	usePhone(await openPhonePage(desktop.link()));
	await onScreen("confirm");
	await tap(".button-main");
	await exists(`[data-worktree-path='${SAMPLE}'] button[data-worktree]`);
	await tap(`[data-worktree-path="${SAMPLE}"] button[data-worktree]`);
	await onScreen("worktree");
	await openContainers();
}

describe.skipIf(browserPath === null)("containers on the phone", () => {
	test.each([390, 320])("in the demo at %i, the list shows, Stop and Remove show their command first, and the rows change", async width => {
		usePhone(await openPhonePage(`${startBridge().origin}/`));
		await onScreen("welcome");
		await tap(".button-second");
		await onScreen("workspace");
		await exists("button[data-path='/work/timber']");
		await tap("button[data-path='/work/timber']");
		await onScreen("worktree");
		if (width !== 390) await phone!.resize(width);
		await openContainers();
		expect(await text("[data-action=views]")).toBe("Containers");
		expect(await phone!.evaluate(TOO_SMALL)).toEqual([]);

		// Taller than a short window, the list scrolls in its panel and the page does not.
		const height = await phone!.evaluate<number>("innerHeight");
		await phone!.resize(width, 420);
		expect(await phone!.evaluate(`(() => { const panel = document.querySelector("[data-panel=containers]"); return [panel.scrollHeight > panel.clientHeight, getComputedStyle(panel).position]; })()`)).toEqual([true, "relative"]);
		expect(await phone!.evaluate(TOO_SMALL)).toEqual([]);
		await phone!.resize(width, height);

		// A running one's button stops it, after the command.
		const name = await phone!.evaluate<string>(`document.querySelector("[data-panel=containers] .containers-row .containers-quick[data-action=stop]").closest("[data-container]").dataset.container`);
		const row = `[data-container="${name}"]`;
		await tap(`${row} .containers-quick`);
		await exists("[data-sheet=containers] [data-commands]");
		expect(await text("[data-sheet=containers] [data-commands]")).toMatch(/^docker stop [0-9a-f]{12,64}$/);
		await phone!.until(`document.querySelector("[data-sheet=containers] [data-action=run]").disabled === false`, "Run is on");
		await Bun.sleep(400);
		await tap("[data-sheet=containers] [data-action=run]");
		await gone("[data-sheet]");
		await exists(`${row} .containers-quick[data-action=start]`);

		// Now stopped, it can be removed from its menu, which keeps volumes.
		await tap(`${row} .containers-more`);
		await exists("[data-sheet=container-menu]");
		await tap("[data-sheet=container-menu] [data-action-row='Remove…']");
		await phone!.until(`document.querySelector("[data-sheet=containers] [data-commands]")?.textContent.startsWith("docker rm ")`, "the command showed");
		expect(await text("[data-sheet=containers]")).toContain("Volumes are kept");
		await Bun.sleep(400);
		await tap("[data-sheet=containers] [data-action=run]");
		await gone(row);
	});

	test("over the bridge, the list is read again on its timer, and not while the page is hidden", async () => {
		let reads = 0;
		const handlers: PhoneHandlers = { ...otherReads, listRepositories: async () => [repository], listTerminals: async () => [], readContainers: async () => (reads++, answer) };
		await openBridged(startBridge({ handlers }));
		const first = reads;
		await Bun.sleep(CONTAINERS_READ_EVERY + 500);
		expect(reads).toBeGreaterThan(first);
		await phone!.evaluate(`Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" })`);
		await Bun.sleep(500);
		const hidden = reads;
		await Bun.sleep(CONTAINERS_READ_EVERY + 500);
		expect(reads).toBe(hidden);
	});

	test("over the bridge, a lost connection says an action may still have run, and Remove is off with the permission", async () => {
		const asked: ContainersActionRequest[] = [];
		const handlers: PhoneHandlers = {
			...otherReads, listRepositories: async () => [repository], listTerminals: async () => [],
			readContainers: async () => answer,
			actOnContainers: request => (asked.push(request), new Promise<ContainersActionResult>(() => {})),
		};
		const desktop = startBridge({ handlers });
		desktop.pairing.setPermission("removal", false);
		await openBridged(desktop);

		await tap(`[data-container="sample-db-1"] .containers-more`);
		await exists("[data-sheet=container-menu]");
		await phone!.until(`document.querySelector("[data-sheet=container-menu] [data-action-row='Remove…']").disabled`, "Remove is off");
		expect(await text("[data-sheet=container-menu] [data-action-row='Remove…']")).toContain("is off");
		await tap("[data-sheet=container-menu] [data-action=cancel]");
		await gone("[data-sheet]");

		await tap(`[data-container="sample-web-1"] .containers-quick`);
		await phone!.until(`document.querySelector("[data-sheet=containers] [data-action=run]")?.disabled === false`, "Run is on");
		await Bun.sleep(400);
		await tap("[data-sheet=containers] [data-action=run]");
		await phone!.until(`document.querySelector('[data-container="sample-web-1"]').textContent.includes("Stopping")`, "the row says it stops");
		expect(asked).toEqual([{ repository: SAMPLE, action: "stop", ids: ["0123456789ab"] }]);
		desktop.bridge.stop();
		await exists("[data-panel=containers] .containers-problem");
		expect(await text("[data-panel=containers] .containers-problem p")).toContain("may");
		expect(await text(`[data-container="sample-web-1"]`)).not.toContain("Stopping");
	});
});
