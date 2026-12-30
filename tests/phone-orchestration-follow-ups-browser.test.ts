import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { ANSWER_NEW_MILLISECONDS } from "../src/shared/answer-question";
import type { FollowUpChange, FollowUpList, FollowUpView } from "../src/shared/follow-up";
import type { Repository, Worktree } from "../src/shared/model";
import { defaultPreferences } from "../src/shared/preferences";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { quietTable } from "./support/phone-page";
import { phonePageFolder } from "./support/phone-page-build";

/*
 * The messages that wait for a worker, on its card of the phone's Orchestration board (issue 1529), in headless Chrome
 * at 390 by 844 and turned to 844 by 390: the phone page as it ships, over the real bridge and handler set, with a
 * stand-in for the runner that keeps the list. When a message is typed is tests/follow-up-runner.test.ts's.
 */

setDefaultTimeout(90_000);

let root: string;
let pageFolder: string;
let repository: Repository;
let linked: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;
let runs = 0;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-card-follow-ups-")));
	pageFolder = await phonePageFolder();
	const path = join(root, "sample");
	linked = join(root, "sample-issue-61");
	for (const folder of [path, linked]) mkdirSync(folder);
	const primary: Worktree = {
		id: `id:${path}`, path, canonicalPath: path, branch: "main", head: "abc", primary: true, detached: false, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	};
	const worker: Worktree = { ...primary, id: `id:${linked}`, path: linked, canonicalPath: linked, branch: "issue-61", primary: false, issue: { kind: "linked", tracker: "github", key: "61", url: "https://github.com/example/sample/issues/61" } };
	repository = { path, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [primary, worker] };
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
});

const LONG = "Run the check again and fix what it finds. ".repeat(12).trim();
const WHY = "This worker is not in the approved plan.";

/** The desktop, with two messages of the orchestrator's waiting for the worker on issue 61. */
function desktop() {
	const changes: FollowUpChange[] = [];
	const message = (id: string, text: string): FollowUpView => ({ id, worktree: linked, from: "orchestrator", text, reason: WHY, send: "send", held: false, sending: false });
	let followUps = [message("f1", LONG), message("f2", "Then push.")];
	const list = (): FollowUpList => ({ repository: repository.path, followUps, checks: [] });
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, log: () => {},
		handlers: quietTable({
			shown: { list: async () => [repository], reload: async () => repository },
			repositories: { includes: async path => path === repository.path },
			preferences: { load: async () => ({ ...defaultPreferences(), showOrchestration: true }), save: async () => ({ outcome: "failed", message: "not used" }) },
			dispatches: { read: async () => ({ repository: repository.path, starting: [], failures: [], workers: [{ tracker: "github", key: "61", workflow: null, agent: "Codex", worktree: linked }], queue: [], limit: 3, taken: 0, notOffered: [] }) },
			followUps: {
				read: async () => list(),
				async change(asked) {
					const { change } = asked as { change: Extract<FollowUpChange, { kind: "send" | "remove" }> };
					changes.push(change);
					followUps = followUps.filter(each => each.id !== change.id);
					bridge!.send("followUpsChanged", list());
					return { outcome: "done" };
				},
			},
		}),
		pairing: createPhonePairing({ file: join(root, `phone-${runs += 1}.json`), desktopName: "Test desktop" }),
	});
	return { changes };
}

const shown = (selector: string, what: string) => phone!.until(`document.querySelector(${JSON.stringify(selector)}) !== null`, what);
const screen = (name: string) => shown(`[data-screen=${name}]`, `the ${name} screen showed`);

/** The page, paired, with this phone's switch on, on the repository's board. */
async function openBoard(): Promise<void> {
	phone = await openPhonePage(bridge!.newOffer().link);
	await screen("confirm");
	await phone.tap(".button-main");
	await screen("workspace");
	await phone.tap("[data-open=settings]");
	await screen("settings");
	await phone.tap("[data-orchestration-switch] [role=switch]");
	await shown("[data-orchestration-switch=on]", "the switch turned on");
	await phone.tap("button[aria-label=Back]");
	const row = "[data-repository-row=orchestration]";
	await shown(row, "the Orchestration row showed");
	await phone.tap(row);
	await screen("orchestration");
	await shown(".follow-up", "the messages showed");
}

/** What is wrong with the card's layout: it is not square, the page moves, a message scrolls by itself, or a button is too small for a finger or cut off to the side. */
const PROBLEMS = `(() => {
	const page = document.scrollingElement, card = document.querySelector("[data-card]"), box = card.getBoundingClientRect();
	const small = [...card.querySelectorAll(".follow-up button")].filter(each => {
		each.scrollIntoView({ block: "nearest", inline: "nearest" });
		const at = each.getBoundingClientRect();
		return at.height < 43.5 || at.width < 43.5 || at.left < box.left || at.right > box.right;
	}).map(each => each.outerHTML.slice(0, 80));
	return [
		...small,
		...[...card.querySelectorAll(".follow-up-text")].filter(each => each.scrollHeight > each.clientHeight).map(() => "a message scrolls inside the card's scroller"),
		...(Math.abs(box.width - box.height) > 1 ? ["the card is " + box.width + " by " + box.height] : []),
		...(page.scrollHeight > innerHeight || page.scrollWidth > innerWidth ? ["the page scrolls"] : []),
	];
})()`;

/** Tap a message's button, once it has held still under the finger. */
async function press(message: number, words: string): Promise<void> {
	const found = `[...document.querySelectorAll(".follow-up")][${message}].querySelectorAll("button")`;
	await phone!.evaluate(`(() => { const button = [...${found}].find(each => each.textContent === ${JSON.stringify(words)}); button.dataset.press = "true"; button.scrollIntoView({ block: "nearest" }); })()`);
	await Bun.sleep(ANSWER_NEW_MILLISECONDS + 200);
	await phone!.tap("[data-press]");
}

const texts = () => phone!.evaluate<string[]>(`[...document.querySelectorAll(".follow-up-text")].map(each => each.textContent)`);

describe.skipIf(browserPath === null)("a waiting message on a card of the phone's board", () => {
	test("shows with why it waits, upright and sideways, and is sent or removed from the phone", async () => {
		const { changes } = desktop();
		await openBoard();
		expect(await texts()).toEqual([LONG, "Then push."]);
		expect(await phone!.evaluate<string>(`document.querySelector(".follow-up [role=status]").textContent`)).toBe(`From the orchestrator. ${WHY}`);
		// Edit and Hold stay on the desktop.
		expect(await phone!.evaluate<string[]>(`[...document.querySelector(".follow-up").querySelectorAll("button")].map(each => each.textContent)`)).toEqual(["Remove", "Send now"]);
		for (const way of ["sideways", "upright"] as const) {
			await phone!.turn(way);
			expect(await phone!.evaluate<string[]>(PROBLEMS)).toEqual([]);
		}
		await press(0, "Send now");
		await phone!.until(`document.querySelectorAll(".follow-up").length === 1`, "the sent message left");
		await press(0, "Remove");
		await phone!.until(`document.querySelector(".follow-up") === null`, "the removed message left");
		expect(changes).toEqual([{ kind: "send", id: "f1", paste: false }, { kind: "remove", id: "f2" }]);
		expect(await phone!.evaluate<string | null>(`document.querySelector("[data-worker-notice]")?.textContent ?? null`)).toBeNull();
	});
});
