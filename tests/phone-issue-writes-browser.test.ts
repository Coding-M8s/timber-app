import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { createPhoneAttempts } from "../src/bun/phone-attempts";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { RUN_GUARD_MS } from "../src/phone/run-guard";
import type { IssueCreateRequest } from "../src/shared/issue-create";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { otherReads } from "./support/phone";

/*
 * Making, commenting on, and assigning issues from the phone (issue 1166), in headless Chrome: the phone page as it
 * ships over the real bridge, with the mock engine's sample issues behind it.
 */

setDefaultTimeout(90_000);

const projectRoot = resolve(import.meta.dirname, "..");
const timber = sampleRepositories[0]!;
let root: string;
let pageFolder: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;
let stores = 0;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-issue-writes-")));
	pageFolder = join(root, "page");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
});

const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const tap = (selector: string) => phone!.tap(selector);
const text = (selector: string) => phone!.evaluate<string>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ""`);
const value = (selector: string) => phone!.evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).value`);
const sheet = (name: string) => phone!.until(`document.querySelector("[data-sheet=${name}]")`, `the ${name} sheet opened`);
const noSheet = () => phone!.until(`!document.querySelector("[data-sheet]")`, "the sheet closed");

/** Run in a sheet takes no press right after the sheet drew. */
async function run(): Promise<void> {
	await Bun.sleep(RUN_GUARD_MS + 50);
	await tap("[data-sheet] .button-main");
}

async function write(selector: string, words: string): Promise<void> {
	await tap(selector);
	await phone!.type(words);
	expect(await value(selector)).toBe(words);
}

/** Controls of what is on top that a finger would miss, and whether the page itself moves. */
const PROBLEMS = `(() => {
	const top = document.querySelector("[data-sheet]") ?? document.querySelector("[data-screen=issue]") ?? document.querySelector("[data-screen]");
	const small = [...top.querySelectorAll("button:not(.settings-gear):not(.limits-open), select, textarea, input:not([type=checkbox]), a[href]")]
		.filter(each => each.checkVisibility())
		.map(each => ({ name: each.className + " " + each.textContent.trim().slice(0, 20), box: each.getBoundingClientRect() }))
		.filter(({ box }) => box.height < 43.5 || box.width < 43.5)
		.map(({ name }) => name);
	const page = document.scrollingElement;
	return page.scrollHeight > innerHeight || page.scrollWidth > innerWidth ? [...small, "the page scrolls"] : small;
})()`;
const fits = async () => expect(await phone!.evaluate<string[]>(PROBLEMS)).toEqual([]);

/** The desktop, which the test can stop and start again at the same address with the attempts it knows. */
function desktop(over: Partial<PhoneHandlers> = {}) {
	const engine = createMockEngine();
	engine.setTimberConfig(timber.path, { default_tracker: "jira" });
	const folder = join(root, `store-${stores += 1}`);
	mkdirSync(folder);
	const pairing = createPhonePairing({ file: join(folder, "phone.json"), desktopName: "Test desktop" });
	const attempts = createPhoneAttempts();
	const created: IssueCreateRequest[] = [];
	const handlers: PhoneHandlers = {
		listTerminals: async () => [], ...otherReads,
		listRepositories: async () => structuredClone(sampleRepositories),
		readIssueTrackers: path => engine.readIssueTrackers(path),
		listIssues: request => engine.listIssues(request),
		listIssuePeople: request => engine.listIssuePeople(request),
		readIssueDetails: request => engine.readIssueDetails(request),
		readIssueStatuses: request => engine.readIssueStatuses(request),
		readMoveSupport: ({ repository, tracker }) => engine.readMoveSupport(repository, tracker),
		updateIssue: ({ repository, key, update }) => engine.updateIssue(repository, key, update),
		createIssue: ({ repository, request, attempt }) => attempts.run(attempt, () => {
			created.push(request);
			return engine.createIssue(repository, request);
		}),
		...over,
	};
	const start = (port = 0) => bridge = startPhoneBridge({ host: "127.0.0.1", port, pageFolder, handlers, log: () => {}, pairing, attempts });
	return { engine, pairing, attempts, created, start };
}

/** The page, paired, on the Jira issues of timber. */
async function openIssues(made: ReturnType<typeof desktop>): Promise<void> {
	phone = await openPhonePage(made.start().newOffer().link);
	await screen("confirm");
	await tap(".button-main");
	await screen("workspace");
	await phone.until(`document.querySelector("[data-issues]")`, "the repository's Issues row showed");
	await tap(`[data-issues=${JSON.stringify(timber.path)}]`);
	await screen("issues");
	await phone.until(`document.querySelector("[data-issue]")`, "the issues showed");
}

describe.skipIf(browserPath === null)("making and changing issues from the phone", () => {
	test("nothing of it shows until the desktop allows it, and turning it on there shows it at once", async () => {
		const made = desktop();
		made.pairing.setPermission("issues", false);
		await openIssues(made);
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-action=new-issue]") === null`)).toBe(true);
		await tap("[data-issue='TIM-91']");
		await phone!.until(`document.querySelector("[aria-label=Description]")`, "the issue was read");
		expect(await phone!.evaluate<number>(`document.querySelectorAll("[data-action=assign], #issue-comment").length`)).toBe(0);
		made.pairing.setPermission("issues", true);
		bridge!.send("permissionsChanged", made.pairing.permissions());
		await phone!.until(`document.querySelector("[data-action=assign]") && document.querySelector("#issue-comment")`, "Assign to and the comment box showed");
		// Turned off with a sheet of it open, that sheet goes too, and does not come back by itself.
		await tap("[data-action=assign]");
		await sheet("issue-people");
		made.pairing.setPermission("issues", false);
		bridge!.send("permissionsChanged", made.pairing.permissions());
		await noSheet();
		expect(await phone!.evaluate<number>(`document.querySelectorAll("[data-action=assign], #issue-comment").length`)).toBe(0);
		made.pairing.setPermission("issues", true);
		bridge!.send("permissionsChanged", made.pairing.permissions());
		await phone!.until(`document.querySelector("[data-action=assign]")`, "Assign to showed again");
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-sheet]") === null`)).toBe(true);
	});

	test("a new issue shows its command, is made once, and shows on the board", async () => {
		const made = desktop();
		made.pairing.setPermission("issues", true);
		await openIssues(made);
		await fits();
		await tap("[data-action=new-issue]");
		await sheet("new-issue");
		await write("#new-issue-title", "Found on a walk");
		await write("#new-issue-body", "Steps");
		expect(await text("[data-sheet] .commands")).toContain("timber __app-issue-create");
		await fits();
		// What was typed stays when the sheet closes.
		await tap("[data-action=cancel]");
		await noSheet();
		await tap("[data-action=new-issue]");
		await sheet("new-issue");
		expect([await value("#new-issue-title"), await value("#new-issue-body")]).toEqual(["Found on a walk", "Steps"]);
		await run();
		await noSheet();
		await phone!.until(`[...document.querySelectorAll("[data-issue]")].some(each => each.textContent.includes("Found on a walk"))`, "the new issue showed on the board");
		expect(await text("[data-said=new-issue]")).toStartWith("Created ");
		expect(made.created).toHaveLength(1);
		expect(made.created[0]).toMatchObject({ tracker: "jira", title: "Found on a walk", body: "Steps" });
	});

	test("a connection that drops while the issue is made keeps what was typed, and says once it is back that it was made", async () => {
		const made = desktop();
		made.pairing.setPermission("issues", true);
		// Held until the phone is gone, so its answer is lost.
		const slow = Promise.withResolvers<void>();
		const create = made.engine.createIssue;
		made.engine.createIssue = async (...given) => {
			await slow.promise;
			return create(...given);
		};
		await openIssues(made);
		await tap("[data-action=new-issue]");
		await sheet("new-issue");
		await write("#new-issue-title", "Found in a tunnel");
		await run();
		await phone!.until(`document.querySelector("[data-sheet=new-issue]").textContent.includes("Creating the issue")`, "the issue was being made");
		const port = bridge!.port;
		bridge!.stop();
		await phone!.until(`document.querySelector("[data-sheet=new-issue]").textContent.includes("Nothing is sent twice.")`, "the sheet said that it waits");
		expect(await value("#new-issue-title")).toBe("Found in a tunnel");
		// Closed and opened again while it waits, it still closes once the issue is known to be made.
		await tap("[data-action=cancel]");
		await noSheet();
		await tap("[data-action=new-issue]");
		await sheet("new-issue");
		expect(await value("#new-issue-title")).toBe("Found in a tunnel");
		slow.resolve();
		made.start(port);
		await phone!.until(`document.querySelector("[data-said=new-issue]")`, "the board said how it went", true);
		await noSheet();
		expect(await text("[data-said=new-issue]")).toStartWith("Created ");
		expect(made.created).toHaveLength(1);
	});

	test("a comment is written and seen there, and an issue is assigned and its assignment taken off", async () => {
		const made = desktop();
		made.pairing.setPermission("issues", true);
		await openIssues(made);
		await tap("[data-issue='TIM-91']");
		await phone!.until(`document.querySelector("#issue-comment")`, "the comment box showed");
		await write("#issue-comment", "Seen on the phone");
		expect(await text("[data-commands=comment]")).toContain("timber __app-issue-update");
		await fits();
		await tap("[data-action=comment]");
		await phone!.until(`[...document.querySelectorAll(".issue-comment")].some(each => each.textContent.includes("Seen on the phone"))`, "the comment showed");
		expect(await value("#issue-comment")).toBe("");
		const assign = async (name: string) => {
			await tap("[data-action=assign]");
			await sheet("issue-people");
			await phone!.until(`[...document.querySelectorAll("[data-sheet=issue-people] button")].some(each => each.textContent.includes(${JSON.stringify(name)}))`, `${name} was offered`);
			await fits();
			await phone!.evaluate(`[...document.querySelectorAll("[data-sheet=issue-people] button")].find(each => each.textContent.includes(${JSON.stringify(name)})).click()`);
			await sheet("issue-assign");
			expect(await text("[data-sheet] .commands")).toContain("--assignee=");
			await fits();
			await run();
			await noSheet();
		};
		await assign("Sam Okafor");
		await phone!.until(`document.querySelector(".issue-fields").textContent.includes("Sam Okafor")`, "the assignee showed");
		await assign("Unassigned");
		await phone!.until(`!document.querySelector(".issue-fields").textContent.includes("Sam Okafor")`, "the assignee was gone");
	});

	test.each([["844 by 390", false], ["568 by 320", true]] as const)("sideways at %s every control is big enough and the page stays still, with the comment box focused too", async (_size, small) => {
		const made = desktop();
		made.pairing.setPermission("issues", true);
		await openIssues(made);
		await phone!.turn("sideways", small);
		await fits();
		await tap("[data-action=new-issue]");
		await sheet("new-issue");
		await write("#new-issue-title", "Sideways");
		await fits();
		await tap("[data-action=cancel]");
		await noSheet();
		await tap("[data-issue='TIM-91']");
		await phone!.until(`document.querySelector("#issue-comment")`, "the comment box showed");
		await phone!.evaluate(`document.querySelector("#issue-comment").scrollIntoView({ block: "center" })`);
		await write("#issue-comment", "Sideways");
		await fits();
		await tap("[data-action=assign]");
		await sheet("issue-people");
		await fits();
	});
});
