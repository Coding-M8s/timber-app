import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSavedBotApprovals } from "../src/bun/bot-approvals";
import { createBotOverviews, createBotSwitch } from "../src/bun/bot-overviews";
import { createSettingsHolder } from "../src/bun/settings";
import { botOverview } from "../src/mainview/bot-overview-format";
import { botSwitchHint, botsPanelModel } from "../src/mainview/bots-format";
import { sampleBots } from "../src/mainview/engine/mock-bots";
import { createBotOverviewShares } from "../src/mainview/store/bot-overviews";
import { type BotsView, emptyBotsView } from "../src/mainview/store/bots-state";
import type { AppState } from "../src/mainview/store/state";
import { type BotOverview, MAX_BOT_TEXT, MAX_OVERVIEW_BOTS, MAX_OVERVIEW_WORKTREES, UNREAD_BOTS, readBotOverview, withoutSecrets } from "../src/shared/bot-overview";
import { type BotList, type BotWorktree, type ListedBot, botCommand, botTakeArguments } from "../src/shared/bots";
import { PHONE_METHODS } from "../src/shared/phone/methods";

/**
 * The bots a phone is shown (issue 917): the window's rows in their finished
 * words, with nothing else of a bot and no secret in them; the main process's
 * copy of them; and a bot's switch from either side.
 */

const TIMBER = "/work/timber";
const sample = sampleBots(TIMBER);
const bots: ListedBot[] = (sample.state === "listed" ? sample.bots : []).map(bot => ({ ...bot, approval: bot.settings === null ? "cannot-approve" as const : "approved" as const, on: bot.name === "bug-fixer" }));
const listOf = (listed: ListedBot[]): BotList => ({ state: "listed", slack: true, bots: listed });
const viewOf = (change: Partial<BotsView> = {}): BotsView => ({ ...emptyBotsView(), list: listOf(bots), ...change });
const link = (worktree: string, change: Partial<BotWorktree> = {}): BotWorktree => ({ worktree, branch: "b", bot: "bug-fixer", key: "88", title: "Fix crash", url: "https://example.com/88", started: true, ...change });
const rows = (overview: BotOverview) => overview.state === "listed" ? overview.bots : [];

/** Every secret shape the overview hides. Made of parts, so no scanner takes this file for a leak. */
const SECRETS = [
	["xoxb", "1111111111", "2222222222", "AbCdEfGhIjKl"].join("-"),
	["xapp", "1", "A0000000", "333", "deadbeefcafe"].join("-"),
	["xoxe.xoxp", "1", "Mi0yLTEyMw"].join("-"),
	["xoxe", "1", "My0xLTEyMw"].join("-"),
	["ghp", "AbCdEfGhIjKlMnOpQrStUvWx"].join("_"),
	["lin_api", "AbCdEfGhIjKlMnOp"].join("_"),
	["sk", "proj", "AbCdEfGhIjKl_MnOp123"].join("-"),
	["sk", "ant", "api03", "AbCdEfGhIjKlMnOp"].join("-"),
	["AKIA", "ABCDEFGH12345678"].join(""),
	["ASIA", "ABCDEFGH12345678"].join(""),
	["github_pat", "11ABCDEFG0aBcDeFgHiJkL", "mNoPqRsTuVwXyZ"].join("_"),
	["ATATT", "3xFfGF0AbCdEfGhIjKl"].join(""),
	["hooks.slack.com/services", "T0", "B0", "AbCdEfGhIjKl"].join("/"),
	["xoxe.xoxp", "1", "Mi0yLTEyMwAbCdEfGh"].join("-"),
	["xoxe", "1", "My0xLTEyMwAbCdEfGh"].join("-"),
];
/** Two of them are too short to be told from a word when something stands right before them. */
const LONG_SECRETS = SECRETS.filter(secret => !secret.endsWith("LTEyMw"));

describe("what a phone is shown of a bot", () => {
	test("is the window's own row: its state, summary, problem, last line, and Slack line", () => {
		const view = viewOf({ log: { "bug-fixer": [{ at: 1, text: "First." }, { at: 2, text: "Started the agent for 88." }] }, slack: { "slack-fixer": { state: "lost", reason: "offline", ownerName: null } } });
		const model = botsPanelModel(view.list, view);
		const windowRows = model.kind === "listed" ? model.rows : [];
		const shown = rows(botOverview(view, []));
		expect(shown.length).toBe(windowRows.length);
		expect(shown.length).toBeGreaterThan(4);
		for (const [index, row] of windowRows.entries()) {
			expect(shown[index]).toMatchObject({ name: row.bot.name, on: row.bot.on, state: row.state, stateWords: row.stateWords, summary: row.summary, problem: row.problem, canSwitch: row.canSwitch, switchHint: row.canSwitch ? botSwitchHint(row) : null });
			expect(shown[index]!.slack?.text).toBe(row.slack?.text);
		}
		expect(shown.find(row => row.name === "bug-fixer")).toMatchObject({ state: "on", last: { at: 2, text: "Started the agent for 88." } });
		expect(shown.find(row => row.name === "slack-fixer")!.slack).toEqual({ text: "Slack: connection lost:", reason: "offline", tone: "lost" });
		expect(shown.find(row => row.name === "broken")!.problem).toContain("Unknown key \"colum\"");
	});

	test("holds only the worktrees whose agent it started", () => {
		const shown = rows(botOverview(viewOf(), [link("/w/1"), link("/w/2", { started: false }), link("/w/3", { bot: "other" })]));
		expect(shown.find(row => row.name === "bug-fixer")!.worktrees).toEqual([{ path: "/w/1", key: "88", title: "Fix crash" }]);
	});

	test("has no file, digest, instruction, event, caller, or Slack app, and no secret in any text", () => {
		const secrets = SECRETS.join(" ");
		const leaky = bots.map((bot): ListedBot => bot.settings === null ? { ...bot, error: `Bad value ${secrets}` } : {
			...bot,
			settings: {
				...bot.settings, instructions: `PLANTED-INSTRUCTIONS ${secrets}`, trigger: bot.settings.trigger && { ...bot.settings.trigger, label: `label ${SECRETS[4]}` },
				events: { ...bot.settings.events, claimed: { status: null, fields: { Field: "PLANTED-FIELD" }, comment: `PLANTED-COMMENT ${secrets}` } },
				slack: { mode: "issue", app: "A0PLANTED01", owner: "U0PLANTED01", channels: ["C0PLANTED01"], direct: true, callers: ["U0PLANTED02"] },
			},
		});
		const view = viewOf({
			list: listOf(leaky),
			log: Object.fromEntries(leaky.map(bot => [bot.name, [{ at: 1, text: `Reply failed: ${secrets} wss://wss-primary.slack.com/link/?ticket=PLANTED-TICKET&app_id=1` }]])),
			slack: Object.fromEntries(leaky.map(bot => [bot.name, { state: "lost" as const, reason: `Lost ${secrets}`, ownerName: null }])),
			needsYou: [{ bot: "bug-fixer", key: "1", kind: "staged", detail: "PLANTED-ITEM", worktree: null, url: "" }],
		});
		const sent = JSON.stringify(botOverview(view, [link("/w/1", { title: `Rotate ${secrets}` })]));
		for (const secret of [...SECRETS, "PLANTED", leaky[1]!.digest, leaky[1]!.workflowDigest, ".timber/bots/"]) expect(sent).not.toContain(secret);
		expect(sent).toContain("[hidden]");
	});

	test("says a bot takes an issue, as the window does, without what it was approved as", () => {
		const { digest, workflowDigest } = bots.find(bot => bot.name === "bug-fixer")!;
		const text = `Taking 88: ${botCommand(botTakeArguments("bug-fixer", "88", { digest: digest!, workflowDigest: workflowDigest! }, true))}`;
		expect(text).toContain(digest!);
		const shown = rows(botOverview(viewOf({ log: { "bug-fixer": [{ at: 1, text }] } }), []));
		expect(shown.find(row => row.name === "bug-fixer")!.last!.text).toBe("Taking 88: timber __app-bot take --digest=[hidden] --workflow-digest=[hidden] --slack -- bug-fixer 88");
	});

	test("says the window's line while there is no list", () => {
		expect(botOverview(undefined, [])).toEqual(UNREAD_BOTS);
		expect(botOverview(viewOf({ list: { state: "failed", message: `No. ${SECRETS[0]}` } }), [])).toEqual({ state: "failed", message: "No. [hidden]" });
		expect(botOverview(viewOf({ list: listOf([]) }), []).state).toBe("empty");
		expect(botOverview(viewOf({ list: { state: "unsupported" } }), []).state).toBe("unsupported");
	});
});

describe("hiding secrets", () => {
	test("each known shape goes, and what is around it stays", () => {
		for (const secret of SECRETS) expect(withoutSecrets(`before ${secret} after`)).toBe("before [hidden] after");
		expect(withoutSecrets("Authorization: Bearer abc.def-123")).toBe("Authorization: Bearer [hidden]");
		expect(withoutSecrets("GET /x?token=abcdefgh12&n=1")).toBe("GET /x?token=[hidden]&n=1");
		expect(withoutSecrets("clone https://me:hunter22@example.com/a.git")).toBe("clone https://[hidden]@example.com/a.git");
	});

	test("a token goes with anything right before it", () => {
		expect(LONG_SECRETS).toHaveLength(SECRETS.length - 2);
		for (const secret of LONG_SECRETS) for (const before of ["token%3D", "https%3A%2F%2Fx%3a", "\uFFFD[31m", "[1;31m", "my_", "7", "line\\n"]) {
			expect(withoutSecrets(`${before}${secret} after`)).toBe(`${before}[hidden] after`);
		}
		expect(withoutSecrets(`my${SECRETS[0]} and my${SECRETS[4]}`)).toBe("my[hidden] and my[hidden]");
	});

	test("a token a cut left only the start of goes too", () => {
		for (const secret of [SECRETS[0]!, SECRETS[4]!, SECRETS[5]!, SECRETS[11]!]) expect(withoutSecrets(`before ${secret.slice(0, 13)}…`)).toBe("before [hidden]…");
	});

	test("a password in an address goes up to the last @, and from its name on when the address was cut before it", () => {
		for (const [text, shown] of [
			["https://me:p@ssw0rd@host/a.git failed for a@b", "https://[hidden]@host/a.git failed for a@b"],
			["https://me:pa/ss:w@host/a.git", "https://[hidden]@host/a.git"],
			["see https://me:hunter2secretpassword…", "see https://[hidden]…"],
			["Not valid: https://me:p@ssw0rdand… Nothing was changed.", "Not valid: https://[hidden]… Nothing was changed."],
			["https://:12345678…", "https://[hidden]…"],
			["https://me:pw@host/a/long/pa…", "https://[hidden]@host/a/long/pa…"],
		] as const) {
			expect(withoutSecrets(text)).toBe(shown);
			expect(withoutSecrets(shown)).toBe(shown);
		}
		for (const text of ["https://host:8080/path", "https://host:8080", "http://localhost:8080/a/long/pa…", "https://host/a:b…", "ssh://host/path and a@b"]) expect(withoutSecrets(text)).toBe(text);
	});

	test("a value named as a secret goes whatever stands before its name, and so does a Slack address that posts", () => {
		const value = "abcd1234efgh5678";
		for (const [text, shown] of [
			[`SLACK_BOT_TOKEN=${value} is wrong`, "SLACK_BOT_TOKEN=[hidden] is wrong"],
			[`client_secret=${value}&x=1`, "client_secret=[hidden]&x=1"],
			[`my_password: ${value}`, "my_password: [hidden]"],
			[`{"app_token":"${value}"}`, '{"app_token":"[hidden]"}'],
			[`Authorization: token ${value}`, "Authorization: token [hidden]"],
			[`POST https://hooks.slack.com/services/T0/B0/${value} failed`, "POST [hidden] failed"],
			[`POST http://hooks.slack.com/services/T0/B0/${value} failed`, "POST [hidden] failed"],
			[`POST hooks.slack-gov.com/services/T0/B0/${value} failed`, "POST [hidden] failed"],
			[`to=https%3A%2F%2Fhooks.slack.com%2Fservices%2FT0%2FB0%2F${value} failed`, "to=[hidden] failed"],
		] as const) expect(withoutSecrets(text)).toBe(shown);
	});

	test("plain words are left as they are, also a key Timber names", () => {
		for (const text of ["Unknown key \"colum\" in the settings. Use level, trigger.", "Started the agent for PROJ-12.", "Checking: timber __app-bot check -- bug-fixer", "Called by Ann", "Took risk-assessment-of-the-parser and sk-short", "ASIA and AKIA regions", "https://github.com/a/b/issues/1", "Took task-the-parser-drops-a-line, Ask-the-team-for-a-decision", "disk-usage-of-the-session-host desk-lamp-and-a-long-name TASK-the-parser-drops-a-line", "laughs_and_something_else_long highlight_0123456789abcdef01", "berlin_api_documentation_page_two", "linuxapp-server-configuration-tool", "EURASIA AND ASIA PACIFIC PARTNERS"]) expect(withoutSecrets(text)).toBe(text);
	});

	test("a long text is cut after its secrets are hidden, so no half of one is left", () => {
		const cut = withoutSecrets(`${"a ".repeat(MAX_BOT_TEXT / 2 - 6)}${SECRETS[0]} ${"b".repeat(400)}`);
		expect(cut).toHaveLength(MAX_BOT_TEXT);
		expect(cut).not.toContain("xoxb");
	});
});

describe("reading an overview", () => {
	const row = rows(botOverview(viewOf(), []))[0]!;

	test("keeps only the fields it knows, and drops what is malformed", () => {
		const read = readBotOverview({ state: "listed", token: SECRETS[0], bots: [{ ...row, instructions: "x", path: "/p", slack: { text: "Slack", reason: null, tone: "connected", token: "t" }, worktrees: [{ path: "/w", key: "1", title: "T", url: "u" }, { path: "" }, 3] }, { ...row, name: "" }, { ...row, state: "odd" }, null] });
		expect(read).toEqual({ state: "listed", bots: [{ ...row, slack: { text: "Slack", reason: null, tone: "connected" }, worktrees: [{ path: "/w", key: "1", title: "T" }] }] });
		for (const value of [null, 3, [], {}, { state: "listed" }, { state: "odd", message: "x" }, { state: "failed" }]) expect(readBotOverview(value)).toBeNull();
	});

	test("is capped in bots and worktrees", () => {
		const worktrees = Array.from({ length: 30 }, (_, index) => ({ path: `/w/${index}`, key: "1", title: "" }));
		const read = rows(readBotOverview({ state: "listed", bots: Array.from({ length: 150 }, () => ({ ...row, worktrees })) })!);
		expect(read).toHaveLength(MAX_OVERVIEW_BOTS);
		expect(read[0]!.worktrees).toHaveLength(MAX_OVERVIEW_WORKTREES);
		expect(read[0]!.worktrees.at(-1)!.path).toBe("/w/29");
	});
});

describe("what the window shares", () => {
	const stateOf = (view: BotsView | undefined, listed = true) => ({ repositories: listed ? [{ path: TIMBER, worktrees: [] }] : [], bots: view === undefined ? {} : { [TIMBER]: view } }) as unknown as Pick<AppState, "repositories" | "bots">;

	test("is each change of what a phone would show, once, and nothing before the first read", () => {
		const shared: string[] = [];
		const update = createBotOverviewShares(async (_repository, overview) => void shared.push(overview.state));
		update(stateOf(undefined));
		update(stateOf(emptyBotsView()));
		expect(shared).toEqual([]);
		update(stateOf(viewOf()));
		// New objects with the same words.
		update(stateOf(viewOf()));
		expect(shared).toEqual(["listed"]);
		update(stateOf(viewOf({ list: listOf([]) })));
		expect(shared).toEqual(["listed", "empty"]);
		// A repository that left the list and came back is shared again.
		update(stateOf(viewOf({ list: listOf([]) }), false));
		update(stateOf(viewOf({ list: listOf([]) })));
		expect(shared).toEqual(["listed", "empty", "empty"]);
	});

	test("is shared again with the next change after it failed", async () => {
		let tries = 0;
		const update = createBotOverviewShares(() => (tries += 1, Promise.reject(new Error("No answer."))));
		update(stateOf(viewOf()));
		await Promise.resolve();
		await Promise.resolve();
		update(stateOf(viewOf()));
		expect(tries).toBe(2);
	});
});

describe("the main process's copy", () => {
	function setup() {
		const phones: string[] = [];
		const asked: string[] = [];
		let time = 0;
		const listed = new Set([TIMBER]);
		const overviews = createBotOverviews({ includes: async path => listed.has(path), tellPhones: path => phones.push(path), tellWindow: path => asked.push(path), now: () => time });
		return { overviews, phones, asked, listed, at: (next: number) => { time = next; } };
	}

	test("answers what the window shared last, and tells the phones of each share", async () => {
		const { overviews, phones } = setup();
		expect(await overviews.read(TIMBER)).toEqual(UNREAD_BOTS);
		const overview = botOverview(viewOf(), []);
		await overviews.share(TIMBER, overview);
		expect(phones).toEqual([TIMBER]);
		expect(await overviews.read(TIMBER)).toEqual(overview);
		overviews.forget(TIMBER);
		expect(await overviews.read(TIMBER)).toEqual(UNREAD_BOTS);
	});

	test("a share it cannot read, or of a repository not in the list, changes nothing, and such a repository has no bots to read", async () => {
		const { overviews, phones, asked } = setup();
		await overviews.share(TIMBER, { state: "odd" });
		await overviews.share("/home/someone", { state: "listed", bots: [] });
		expect(phones).toEqual([]);
		expect(await overviews.read("/home/someone")).toMatchObject({ state: "failed" });
		expect(asked).toEqual([]);
	});

	test("of two shares at once the later one is kept, also when its look in the list ends first", async () => {
		const looks: (() => void)[] = [];
		const told: string[] = [];
		const overviews = createBotOverviews({ includes: () => new Promise(resolve => looks.push(() => resolve(true))), tellPhones: path => told.push(path), tellWindow: () => {} });
		const older = overviews.share(TIMBER, { state: "empty", message: "Older." });
		const newer = overviews.share(TIMBER, { state: "empty", message: "Newer." });
		looks[1]!();
		await newer;
		looks[0]!();
		await older;
		expect(told).toEqual([TIMBER]);
		const read = overviews.read(TIMBER);
		looks[2]!();
		expect(await read).toEqual({ state: "empty", message: "Newer." });
	});

	test("a read has the window read again, at most once in ten seconds", async () => {
		const { overviews, asked, at } = setup();
		await overviews.read(TIMBER);
		at(9_999);
		await overviews.read(TIMBER);
		expect(asked).toEqual([TIMBER]);
		at(10_000);
		await overviews.read(TIMBER);
		expect(asked).toEqual([TIMBER, TIMBER]);
	});
});

describe("a bot's switch", () => {
	/** The phone that asked is still there. */
	const here = () => null;
	function setup(list: BotList) {
		const calls: string[] = [];
		const bot = createBotSwitch({
			includes: async path => path === TIMBER,
			listBots: async () => (calls.push("list"), list),
			setEnabled: async (_repository, name, on) => (calls.push(`${name} ${on}`), { ok: true }),
			dropSlack: (_repository, name) => calls.push(`drop ${name}`),
			tellWindow: () => calls.push("window"),
		});
		return { bot, calls };
	}

	test("from a phone, a repository that is not in the list switches nothing, reads nothing, and tells the window nothing (issue 1036)", async () => {
		const { bot, calls } = setup(listOf(bots));
		for (const on of [true, false]) expect(await bot.byPhone("/home/someone/secret", "bug-fixer", on, here)).toEqual({ ok: false, message: "/home/someone/secret is not a repository in this app's list." });
		expect(calls).toEqual([]);
	});

	test("from a phone, turns on a bot approved as it is now, and the window reads again", async () => {
		const { bot, calls } = setup(listOf(bots));
		expect(await bot.byPhone(TIMBER, "bug-fixer", true, here)).toEqual({ ok: true });
		expect(calls).toEqual(["list", "bug-fixer true", "window"]);
	});

	test("from a phone, never turns on a bot that waits for approval, is invalid, or is not listed", async () => {
		const { bot, calls } = setup(listOf(bots.map(each => each.name === "bug-fixer" ? { ...each, approval: "needs-approval" } : each)));
		expect(await bot.byPhone(TIMBER, "bug-fixer", true, here)).toEqual({ ok: false, message: "bug-fixer needs approval before it runs. Approve it on the desktop. Nothing was changed." });
		expect(await bot.byPhone(TIMBER, "broken", true, here)).toEqual({ ok: false, message: `broken's file is not valid: ${bots.find(each => each.name === "broken")!.error} Nothing was changed.` });
		expect(await bot.byPhone(TIMBER, "made-up", true, here)).toMatchObject({ ok: false, message: expect.stringContaining("No bot called made-up") });
		expect(calls.filter(call => call.endsWith("true"))).toEqual([]);
		const failed = setup({ state: "failed", message: "Timber is not ready." });
		expect(await failed.bot.byPhone(TIMBER, "bug-fixer", true, here)).toEqual({ ok: false, message: "Timber is not ready." });
	});

	test("from a phone, a bot approved earlier whose settings are not valid now is refused on, and still turns off", async () => {
		const { bot, calls } = setup(listOf(bots.map(each => each.name === "bug-fixer" ? { ...each, settings: null, error: "Its agent has no read-only mode.", approval: "approved" } : each)));
		expect(await bot.byPhone(TIMBER, "bug-fixer", true, here)).toEqual({ ok: false, message: "bug-fixer's file is not valid: Its agent has no read-only mode. Nothing was changed." });
		expect(calls).toEqual(["list", "window"]);
		expect(await bot.byPhone(TIMBER, "bug-fixer", false, here)).toEqual({ ok: true });
	});

	test("a bot whose workflow is gone is not said to wait for approval", async () => {
		const { bot } = setup(listOf(bots.map(each => each.name === "bug-fixer" ? { ...each, approval: "cannot-approve" } : each)));
		expect(await bot.byPhone(TIMBER, "bug-fixer", true, here)).toEqual({ ok: false, message: expect.stringContaining("bug-fixer cannot run as it is") });
	});

	test("why it did not change reaches a phone with no secret in it", async () => {
		const secrets = SECRETS.join(" ");
		const listed = setup({ state: "failed", message: `No ${secrets}` });
		const broken = setup(listOf(bots.map(each => each.settings === null ? { ...each, error: `Bad value ${secrets}` } : each)));
		const unsaved = createBotSwitch({ includes: async () => true, listBots: async () => listOf(bots), setEnabled: async () => ({ ok: false, message: `Not saved: ${secrets}` }), dropSlack: () => {}, tellWindow: () => {} });
		for (const answer of [await listed.bot.byPhone(TIMBER, "bug-fixer", true, here), await broken.bot.byPhone(TIMBER, "broken", true, here), await unsaved.byPhone(TIMBER, "bug-fixer", false, here)]) {
			expect(answer).toMatchObject({ ok: false, message: expect.stringContaining("[hidden]") });
			for (const secret of SECRETS) expect(JSON.stringify(answer)).not.toContain(secret);
		}
	});

	test("turning off closes the bot's Slack socket, lists nothing, and from a phone tells the window", async () => {
		const { bot, calls } = setup(listOf(bots));
		expect(await bot.byPhone(TIMBER, "bug-fixer", false, here)).toEqual({ ok: true });
		expect(calls.splice(0)).toEqual(["bug-fixer false", "drop bug-fixer", "window"]);
		expect(await bot.byWindow(TIMBER, "bug-fixer", false)).toEqual({ ok: true });
		expect(calls).toEqual(["bug-fixer false", "drop bug-fixer"]);
	});

	test("a phone that went while the list was read or the save waited turns nothing on, and may still turn one off", async () => {
		const GONE = "This phone is not connected. Connect again.";
		const root = mkdtempSync(join(tmpdir(), "timber-bot-switch-"));
		try {
			const settings = createSettingsHolder(join(root, "settings.json"), () => {});
			const saved = createSavedBotApprovals(settings);
			const isOn = async () => (await saved.load())[TIMBER]?.find(each => each.bot === "bug-fixer")?.on ?? false;
			let gone: string | null = null;
			const listing = Promise.withResolvers<void>();
			const asked = Promise.withResolvers<void>();
			const bot = createBotSwitch({
				includes: async () => true,
				listBots: async () => (asked.resolve(), await listing.promise, listOf(bots)),
				setEnabled: async (repository, name, on, whyNot) => {
					const refused = await saved.setEnabled(repository, name, on, whyNot);
					return refused === null ? { ok: true } : { ok: false, message: refused };
				},
				dropSlack: () => {},
				tellWindow: () => {},
			});
			const listed = bot.byPhone(TIMBER, "bug-fixer", true, () => gone);
			await asked.promise;
			gone = GONE;
			listing.resolve();
			expect(await listed).toEqual({ ok: false, message: GONE });
			expect(await isOn()).toBe(false);
			// Gone while its save waits behind another change of the settings.
			gone = null;
			const other = Promise.withResolvers<void>();
			const turn = Promise.withResolvers<void>();
			const before = settings.inTurn(async () => (turn.resolve(), await other.promise));
			await turn.promise;
			const waiting = bot.byPhone(TIMBER, "bug-fixer", true, () => gone);
			gone = GONE;
			other.resolve();
			await before;
			expect(await waiting).toEqual({ ok: false, message: GONE });
			expect(await isOn()).toBe(false);
			gone = null;
			expect(await bot.byPhone(TIMBER, "bug-fixer", true, () => gone)).toEqual({ ok: true });
			expect(await isOn()).toBe(true);
			gone = GONE;
			expect(await bot.byPhone(TIMBER, "bug-fixer", false, () => gone)).toEqual({ ok: true });
			expect(await isOn()).toBe(false);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("the phone's calls", () => {
	test("a switch takes exactly a repository, a name, and on or off", () => {
		const { params } = PHONE_METHODS.setBotEnabled;
		const good = { repository: TIMBER, name: "bug-fixer", on: true };
		expect(params(good)).toEqual({ ok: true, value: good });
		for (const bad of [undefined, null, "x", [], {}, { ...good, repository: "" }, { ...good, repository: 3 }, { ...good, repository: "a".repeat(5000) }, { ...good, name: "" }, { ...good, name: "a\0b" }, { ...good, name: 1 }, { ...good, name: "a".repeat(1001) }, { ...good, on: "true" }, { ...good, on: undefined }, { ...good, digest: "x" }]) {
			expect(params(bad)).toMatchObject({ ok: false, reason: expect.any(String) });
		}
	});

	test("a read takes a repository's path alone", () => {
		const { params } = PHONE_METHODS.readBotOverview;
		expect(params(TIMBER)).toEqual({ ok: true, value: TIMBER });
		for (const bad of [undefined, null, "", 3, {}, [TIMBER], "a".repeat(5000)]) expect(params(bad)).toMatchObject({ ok: false });
	});

	test("only the switch writes, and no other call about bots or Slack is on the allowlist", () => {
		expect(PHONE_METHODS.setBotEnabled.writes).toBe(true);
		expect(PHONE_METHODS.readBotOverview.writes).toBe(false);
		expect(Object.keys(PHONE_METHODS).filter(name => /bot|slack/i.test(name)).sort()).toEqual(["readBotOverview", "setBotEnabled"]);
	});
});
