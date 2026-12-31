import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import {
	BOT_TEMPLATE_WORDS, BOTS_EMPTY, botFileInCheckout, botRow, botRowState, botsPanelModel, describeBotInterval, describeBotItem, describeBotTrigger,
	BOTS_FILTER_FROM, botMenuEntries, filterBotRows, NEEDS_YOU_SHOWN, newBotBlockedReason, newBotCommand,
} from "../src/mainview/bots-format";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { sampleBots } from "../src/mainview/engine/mock-bots";
import { paletteEntries } from "../src/mainview/palette";
import { BOT_LOG_LIMIT, type BotItem, emptyBotsView, withBotItem, withBotList, withBotLog, withSkippedKey, withoutBotItem, withoutSkippedKey } from "../src/mainview/store/bots-state";
import { botsPanelShown, offeredSidePanelViews } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { SlackConnectView, type SlackConnectViewProps } from "../src/mainview/components/SlackConnectDialog";
import { BOT_TEMPLATES, type BotEntry, type ListedBot, UNSUPPORTED_BOTS_MESSAGE } from "../src/shared/bots";
import { SIDE_PANEL_VIEWS, readLayout } from "../src/shared/layout";
import { fileShows, fileTabOf } from "./support/doc-tabs";

/**
 * The side panel's Bots view over the mock engine, drawn without a window:
 * its rows and their states, turning a bot on through its approval, a
 * changed file, New bot, the log, the skip list, the items that need the
 * person, and the count on the switch. The same in a real browser is in
 * bots-browser.test.ts.
 */

const settle = async () => {
	for (let round = 0; round < 8; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const PRIMARY = sampleRepositories[0]!.worktrees[0]!;
const FEATURE = sampleRepositories[0]!.worktrees[1]!;

async function startedStore() {
	const engine = createMockEngine();
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	return { engine, store };
}

/** The store with the Bots view shown and the bots of /work/timber read. */
async function botsShown() {
	const started = await startedStore();
	started.store.toggleSidePanel("bots");
	await started.store.readBots(TIMBER);
	return started;
}

/** Have the mock take issue 88 for bug-fixer, approved and on, as the runner would, and list its worktree: the staged item's worktree. */
async function takenWorktree(engine: ReturnType<typeof createMockEngine>, store: ReturnType<typeof createAppStore>): Promise<string> {
	const bot = botNamed(store, "bug-fixer");
	await engine.approveBot(TIMBER, bot.name, bot.digest, bot.workflowDigest);
	await engine.setBotEnabled(TIMBER, bot.name, true);
	engine.setBotIssues(TIMBER, "bug-fixer", [{ key: "88", title: "Fix crash on resize", url: "https://github.com/example/timber/issues/88" }]);
	await engine.checkBot(TIMBER, "bug-fixer", []);
	const take = await engine.takeBot(TIMBER, "bug-fixer", "88");
	if (take.outcome !== "taken") throw new Error(`The take ended ${take.outcome}.`);
	await store.reloadRepository(TIMBER);
	await store.readBots(TIMBER);
	return take.worktree.path;
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const rowStates = (markup: string) => [...markup.matchAll(/data-bot="([^"]+)" data-bot-state="([a-z-]+)"/g)].map(match => `${match[1]}:${match[2]}`);
const listedOf = (store: ReturnType<typeof createAppStore>) => {
	const list = store.getState().bots[TIMBER]?.list;
	return list?.state === "listed" ? list.bots : [];
};
const botNamed = (store: ReturnType<typeof createAppStore>, name: string) => listedOf(store).find(bot => bot.name === name)!;

const entry = (name: string, change: Partial<ListedBot> = {}): ListedBot => {
	const sample = sampleBots(TIMBER);
	const base = (sample.state === "listed" ? sample.bots : []).find(bot => bot.name === "bug-fixer")!;
	return { ...base, name, approval: "needs-approval", on: false, ...change } as ListedBot;
};

describe("the Bots view's words", () => {
	test("a row says invalid, cannot run, off, needs approval, or on, in that order", () => {
		expect(botRowState(entry("a", { settings: null, error: "Bad key." } as Partial<ListedBot>))).toBe("invalid");
		expect(botRowState(entry("a", { approval: "cannot-approve", on: true }))).toBe("cannot-approve");
		expect(botRowState(entry("a", { approval: "needs-approval", on: false }))).toBe("off");
		expect(botRowState(entry("a", { approval: "approved", on: false }))).toBe("off");
		expect(botRowState(entry("a", { approval: "needs-approval", on: true }))).toBe("needs-approval");
		expect(botRowState(entry("a", { approval: "approved", on: true }))).toBe("on");
	});

	test("an invalid row shows Timber's error and no switch; a workflow .timber.toml lacks says so", () => {
		const invalid = botRow(entry("a", { settings: null, error: "Unknown key \"colum\"." } as Partial<ListedBot>));
		expect(invalid).toMatchObject({ stateWords: "Invalid", problem: "Unknown key \"colum\".", summary: null, canSwitch: false });
		const settings = entry("a").settings!;
		const missing = botRow(entry("a", { approval: "cannot-approve", settings: { ...settings, workflow: "review" } }));
		expect(missing.problem).toBe("Its workflow review is not in .timber.toml, so there is nothing to approve. Add the workflow or change the bot.");
		expect(missing.canSwitch).toBe(false);
	});

	test("the summary gives the level, the trigger, the cap, and the interval", () => {
		expect(botRow(entry("a")).summary).toBe("Start · label bot:bug · cap 2 · every 5m");
		const settings = entry("a").settings!;
		const answer = { ...settings, level: null, trigger: null, slack: { mode: "answer" as const, app: null, owner: null, channels: null, direct: true, callers: ["U012ABCDE"] } };
		expect(botRow(entry("a", { settings: answer })).summary).toBe("Answers in Slack");
		expect(describeBotTrigger({ label: "bot:x", status: "In Review", personField: { name: "Initial Reviewer" } })).toBe("label bot:x and status In Review, Initial Reviewer: me");
		expect([describeBotInterval(60_000), describeBotInterval(7_200_000), describeBotInterval(90_000)]).toEqual(["every 1m", "every 2h", "every 90s"]);
	});

	test("the list, or why there is none", () => {
		expect(botsPanelModel({ state: "unsupported" }, undefined)).toEqual({ kind: "message", text: UNSUPPORTED_BOTS_MESSAGE, state: "unsupported" });
		expect(botsPanelModel({ state: "failed", message: "Timber is not ready." }, undefined)).toEqual({ kind: "message", text: "Timber is not ready.", state: "failed" });
		expect(botsPanelModel({ state: "listed", slack: true, bots: [] }, undefined)).toEqual({ kind: "message", text: BOTS_EMPTY, state: "empty" });
		expect(newBotBlockedReason({ state: "unsupported" })).toBe(UNSUPPORTED_BOTS_MESSAGE);
		expect(newBotBlockedReason({ state: "listed", slack: true, bots: [] })).toBeNull();
	});

	test("a bot file is read and opened only right in .timber/bots of the primary checkout", () => {
		expect(botFileInCheckout(TIMBER, `${TIMBER}/.timber/bots/scout.md`)).toBe(".timber/bots/scout.md");
		expect(botFileInCheckout("C:\\work\\timber", "C:\\work\\timber\\.timber\\bots\\scout.md")).toBe(".timber/bots/scout.md");
		expect(botFileInCheckout(TIMBER, `${TIMBER}/.timber/bots/deep/scout.md`)).toBeNull();
		expect(botFileInCheckout(TIMBER, "/elsewhere/.timber/bots/scout.md")).toBeNull();
		expect(botFileInCheckout(TIMBER, `${TIMBER}-other/.timber/bots/scout.md`)).toBeNull();
		expect(botFileInCheckout(TIMBER, `${TIMBER}/.timber/bots/..`)).toBeNull();
	});

	test("New bot shows the Timber command it runs, with every operand after --", () => {
		expect(newBotCommand("planner", "scout")).toBe("timber __app-bot new -- planner scout");
		expect(newBotCommand("planner", "")).toBe("timber __app-bot new -- planner <name>");
	});

	test("an item says what it is, and only a staged one offers Start agent", () => {
		expect(describeBotItem({ bot: "scout", key: "88", kind: "staged" })).toEqual({ title: "scout staged #88", startAgent: true });
		expect(describeBotItem({ bot: "sentry", key: "ABU-9", kind: "notify" })).toEqual({ title: "ABU-9 matches sentry", startAgent: false });
	});
});

describe("what the window keeps about bots", () => {
	const item = (key: string, kind: BotItem["kind"] = "staged"): BotItem => ({ bot: "scout", key, kind, detail: "", worktree: null, url: `https://example.com/${key}` });

	test("a log keeps its latest 50 entries", () => {
		let view = emptyBotsView();
		for (let index = 0; index < 60; index += 1) view = withBotLog(view, "scout", { at: index, text: `checked ${index}` });
		expect(view.log.scout).toHaveLength(BOT_LOG_LIMIT);
		expect(view.log.scout![0]!.text).toBe("checked 10");
		expect(view.log.scout!.at(-1)!.text).toBe("checked 59");
	});

	test("a key goes on a skip list once, and Retry takes it off", () => {
		let view = withSkippedKey(withSkippedKey(withSkippedKey(undefined, "scout", "88"), "scout", "88"), "scout", "90");
		expect(view.skip.scout).toEqual(["88", "90"]);
		view = withoutSkippedKey(view, "scout", "88");
		expect(view.skip.scout).toEqual(["90"]);
		expect(withoutSkippedKey(view, "scout", "90").skip).toEqual({});
	});

	test("one item per bot and issue, and reading the list again keeps the log, skip list, and items", () => {
		let view = withBotItem(withBotItem(undefined, item("88", "take-failed")), item("90"));
		view = withBotItem(view, item("88", "staged"));
		expect(view.needsYou.map(each => `${each.key}:${each.kind}`)).toEqual(["90:staged", "88:staged"]);
		view = withBotLog(withSkippedKey(view, "scout", "91"), "scout", { at: 1, text: "took #88" });
		const read = withBotList(view, { state: "listed", slack: true, bots: [] });
		expect(read).toMatchObject({ list: { state: "listed" }, skip: view.skip, log: view.log, needsYou: view.needsYou });
		expect(withoutBotItem(read, "scout", "90").needsYou.map(each => each.key)).toEqual(["88"]);
	});
});

describe("the Bots view as drawn", () => {
	test("is offered on the switch and in the palette, and a saved layout keeps it", async () => {
		const { store } = await startedStore();
		expect(offeredSidePanelViews(store.getState())).toContain("bots");
		expect(SIDE_PANEL_VIEWS).toContain("bots");
		expect(readLayout({ sidePanel: "bots" }).sidePanel).toBe("bots");
		expect(paletteEntries(store.getState()).find(each => each.id === "action:bots")).toMatchObject({ label: "Show bots", action: { kind: "side-panel", view: "bots" } });
		store.toggleSidePanel("bots");
		expect(botsPanelShown(store.getState())).toBe(true);
		expect(paletteEntries(store.getState()).find(each => each.id === "action:bots")!.label).toBe("Hide bots");
		expect(render(store)).toContain('aria-label="Hide the bots panel"');
	});

	test("draws one row per bot: invalid with Timber's error, and off", async () => {
		const { store } = await botsShown();
		const markup = render(store);
		expect(rowStates(markup)).toEqual(["broken:invalid", "bug-fixer:off", "review-watcher:off", "slack-fixer:off", "slack-helper:off", "slack-teammate:off", "slack-triage:off", "vulnerability-watch:off"]);
		expect(markup).toContain("Unknown key &quot;colum&quot; in the settings.");
		expect(markup).toContain("Start · label bot:bug · cap 2 · every 5m");
		// An invalid bot has no switch; the others do, off.
		expect([...markup.matchAll(/role="switch" class="bots-switch" aria-checked="(true|false)"/g)].map(match => match[1])).toEqual(Array(7).fill("false"));
		// An answer bot watches no tracker: its row says only that it answers in Slack.
		expect(markup).toContain(">Answers in Slack<");
	});

	test("turning a bot on shows its file first, and approving it turns it on with the pair the file was read under", async () => {
		const { engine, store } = await botsShown();
		await store.turnBotOn(TIMBER, "bug-fixer");
		const dialog = store.getState().dialog;
		expect(dialog?.kind).toBe("approve-bot");
		if (dialog?.kind !== "approve-bot") throw new Error("no approval");
		expect(dialog.text).toContain("level: start");
		expect(dialog.text).toContain("You fix small bugs.");
		expect(dialog.problem).toBeNull();
		const markup = render(store);
		expect(markup).toContain("Approve bug-fixer?");
		expect(markup).toContain(`${TIMBER}/.timber/bots/bug-fixer.md`);
		// Nothing is saved until Approve.
		expect(engine.botApprovals()[TIMBER] ?? []).toEqual([]);
		const result = await store.approveAndTurnOnBot(TIMBER, dialog.bot);
		expect(result).toEqual({ ok: true, changed: false });
		expect(store.getState().dialog).toBeNull();
		expect(engine.botApprovals()[TIMBER]).toEqual([{ bot: "bug-fixer", on: true, approved: { digest: dialog.bot.digest, workflowDigest: dialog.bot.workflowDigest } }]);
		expect(rowStates(render(store))).toContain("bug-fixer:on");
	});

	test("a watch bot's row lists its jobs, and its approval shows each command and each file it covers", async () => {
		const { engine, store } = await botsShown();
		const row = () => /data-bot="vulnerability-watch"[\s\S]*?<\/div><\/li>/.exec(render(store))?.[0] ?? render(store).slice(render(store).indexOf('data-bot="vulnerability-watch"'));
		expect(row()).toContain("Runs on a schedule · 2 jobs");
		expect(row()).toContain('data-bot-job="daily"');
		expect(row()).toContain("Not scheduled");
		expect(row()).toContain("Not run yet");
		// Run now is offered only once the bot is on.
		expect(row()).not.toContain("Run now");

		await store.turnBotOn(TIMBER, "vulnerability-watch");
		const dialog = store.getState().dialog;
		if (dialog?.kind !== "approve-bot") throw new Error("no approval");
		expect(dialog.watchFiles.map(file => file.path)).toEqual(["scripts/vulnerabilities.ts"]);
		const asked = render(store);
		expect(asked).toContain("posts what they find to Slack");
		expect(asked).toContain("bun scripts/vulnerabilities.ts --urgent");
		expect(asked).toContain('data-approve-file="scripts/vulnerabilities.ts"');
		await store.approveAndTurnOnBot(TIMBER, dialog.bot);
		expect(row()).toContain('aria-label="Run now: daily of vulnerability-watch"');
		expect(row()).toContain("Next run ");

		store.openDialog({ kind: "run-watch-job", repository: TIMBER, bot: "vulnerability-watch", job: "daily", run: ["bun", "scripts/vulnerabilities.ts"] });
		expect(render(store)).toContain("Run daily now?");
		expect(await store.runWatchJob(TIMBER, "vulnerability-watch", "daily")).toEqual({ ok: true });
		expect(store.getState().dialog).toBeNull();
		expect(engine.watchRuns()).toEqual([{ repository: TIMBER, bot: "vulnerability-watch", job: "daily" }]);

		engine.setWatchJob(TIMBER, "vulnerability-watch", "daily", { running: false, failure: "The command exited with code 1.", failedSources: ["NVD"] });
		await store.readBots(TIMBER);
		expect(row()).toContain("Last run failed. The command exited with code 1.");
		expect(row()).toContain("Could not read: NVD");
	});

	test("a watch bot with a file that cannot be read cannot be approved", async () => {
		const { engine, store } = await botsShown();
		await engine.writeWorktreeFile({ repository: TIMBER, worktree: TIMBER, path: "scripts/vulnerabilities.ts", text: "a\u0000b", expected: null });
		await store.turnBotOn(TIMBER, "vulnerability-watch");
		const dialog = store.getState().dialog;
		if (dialog?.kind !== "approve-bot") throw new Error("no approval");
		expect(dialog.text).toBeNull();
		expect(dialog.problem).toContain("scripts/vulnerabilities.ts could not be shown, so it cannot be approved");
	});

	test("an approved bot that is off turns on and off without asking again", async () => {
		const { engine, store } = await botsShown();
		const bot = botNamed(store, "bug-fixer");
		await engine.approveBot(TIMBER, bot.name, bot.digest, bot.workflowDigest);
		await store.readBots(TIMBER);
		await store.turnBotOn(TIMBER, "bug-fixer");
		expect(store.getState().dialog).toBeNull();
		expect(botNamed(store, "bug-fixer").on).toBe(true);
		await store.turnBotOff(TIMBER, "bug-fixer");
		expect(botNamed(store, "bug-fixer")).toMatchObject({ on: false, approval: "approved" });
	});

	test("a changed digest shows needs approval after the repository is read again, with Approve", async () => {
		const { engine, store } = await botsShown();
		const bot = botNamed(store, "bug-fixer");
		await engine.approveBot(TIMBER, bot.name, bot.digest, bot.workflowDigest);
		await engine.setBotEnabled(TIMBER, bot.name, true);
		await store.readBots(TIMBER);
		expect(rowStates(render(store))).toContain("bug-fixer:on");
		// A teammate's commit changed the file, and a pull brought it here.
		const { approval: _approval, on: _on, ...changed } = { ...bot, digest: "e".repeat(64) };
		engine.setBots(TIMBER, { state: "listed", slack: true, bots: [changed as BotEntry] });
		await store.reloadRepository(TIMBER);
		await settle();
		const markup = render(store);
		expect(rowStates(markup)).toEqual(["bug-fixer:needs-approval"]);
		expect(markup).toContain(">Needs approval<");
		expect(markup).toContain(">Approve…</button>");
		await store.askBotApproval(TIMBER, "bug-fixer");
		const dialog = store.getState().dialog;
		expect(dialog?.kind === "approve-bot" && dialog.bot.digest).toBe("e".repeat(64));
	});

	test("a file that changed while the dialog was open is approved as shown, and says it needs approval again", async () => {
		const { engine, store } = await botsShown();
		await store.turnBotOn(TIMBER, "bug-fixer");
		const dialog = store.getState().dialog;
		if (dialog?.kind !== "approve-bot") throw new Error("no approval");
		const { approval: _approval, on: _on, ...changed } = { ...dialog.bot, digest: "e".repeat(64) };
		engine.setBots(TIMBER, { state: "listed", slack: true, bots: [changed as BotEntry] });
		expect(await store.approveAndTurnOnBot(TIMBER, dialog.bot)).toEqual({ ok: true, changed: true });
		expect(rowStates(render(store))).toEqual(["bug-fixer:needs-approval"]);
	});

	test("a bot left on after its file turned invalid can still be turned off", async () => {
		const row = botRow(entry("a", { settings: null, error: "Bad key.", on: true } as Partial<ListedBot>));
		expect(row).toMatchObject({ state: "invalid", canSwitch: true });
		expect(botRow(entry("a", { approval: "cannot-approve", on: true })).canSwitch).toBe(true);
		expect(botRow(entry("a", { approval: "cannot-approve", on: false })).canSwitch).toBe(false);
	});

	test("Start agent for a worktree that is not listed starts nothing and keeps the item", async () => {
		const { store } = await botsShown();
		const staged: BotItem = { bot: "bug-fixer", key: "88", kind: "staged", detail: "", worktree: "/work/gone", url: "https://github.com/example/timber/issues/88" };
		store.addBotItem(TIMBER, staged);
		await store.startBotItem(TIMBER, staged, { cols: 80, rows: 24 });
		expect(store.getState().bots[TIMBER]!.needsYou).toHaveLength(1);
		expect(store.getState().toasts.at(-1)?.text).toBe("The worktree of 88 is not listed now, so no agent started.");
	});

	test("a bot file that cannot be read cannot be approved", async () => {
		const { engine, store } = await botsShown();
		const bot = botNamed(store, "bug-fixer");
		const { approval: _approval, on: _on, ...outside } = { ...bot, path: "/elsewhere/bug-fixer.md" };
		engine.setBots(TIMBER, { state: "listed", slack: true, bots: [outside as BotEntry] });
		await store.turnBotOn(TIMBER, "bug-fixer");
		const dialog = store.getState().dialog;
		expect(dialog).toMatchObject({ kind: "approve-bot", text: null, problem: "/elsewhere/bug-fixer.md could not be shown, so it cannot be approved: it is not a file in .timber/bots of the primary checkout." });
		expect(render(store)).toMatch(/type="submit"[^>]*aria-disabled="true"|aria-disabled="true"[^>]*type="submit"|disabled=""[^>]*>Approve and turn on/);
	});

	test("New bot lists the seven templates, writes the file, and opens it in the primary checkout's File tab", async () => {
		const { store } = await botsShown();
		store.openDialog({ kind: "new-bot", repository: TIMBER });
		const markup = render(store);
		const offered = [...markup.matchAll(/name="bot-template"(?: checked="")? value="([a-z-]+)"/g)].map(match => match[1]);
		expect(offered).toEqual([...BOT_TEMPLATES]);
		for (const template of BOT_TEMPLATES) expect(markup).toContain(BOT_TEMPLATE_WORDS[template].label);
		expect(markup).toContain("timber __app-bot new -- bug-fixer &lt;name&gt;");
		const result = await store.createBot(TIMBER, "planner", "scout");
		expect(result).toEqual({ ok: true, path: `${TIMBER}/.timber/bots/scout.md` });
		await settle();
		const state = store.getState();
		expect(state.dialog).toBeNull();
		expect(listedOf(store).map(bot => bot.name)).toContain("scout");
		expect(state.selection?.worktree).toBe(PRIMARY.id);
		expect(fileShows(state, state.selection!.worktree)).toBe(true);
		expect(fileTabOf(state, PRIMARY.id)?.path).toBe(".timber/bots/scout.md");
	});

	test("Edit opens a bot's file, an invalid one too, in the primary checkout's File tab", async () => {
		const { store } = await botsShown();
		store.openBotFile(TIMBER, "broken");
		await settle();
		expect(fileTabOf(store.getState(), PRIMARY.id)?.path).toBe(".timber/bots/broken.md");
		expect(store.getState().selection?.worktree).toBe(PRIMARY.id);
	});

	test("the log shows at most 50 entries, newest first, and the last one on the row", async () => {
		const { store } = await botsShown();
		for (let index = 1; index <= 60; index += 1) store.noteBotLog(TIMBER, "bug-fixer", `checked ${index}`);
		const markup = render(store);
		const log = /data-bot-log="bug-fixer">(.*?)<\/ol>/.exec(markup)![1]!;
		expect([...log.matchAll(/<li>/g)]).toHaveLength(50);
		expect(log.indexOf("checked 60")).toBeLessThan(log.indexOf("checked 11"));
		expect(log).not.toContain("checked 10<");
		expect(markup).toContain("Last: checked 60");
	});

	test("Retry takes a key off the skip list", async () => {
		const { store } = await botsShown();
		store.skipBotKey(TIMBER, "bug-fixer", "88");
		store.skipBotKey(TIMBER, "bug-fixer", "ABU-9");
		expect(render(store)).toContain('aria-label="Retry #88 for bug-fixer"');
		store.retryBotKey(TIMBER, "bug-fixer", "88");
		expect(store.getState().bots[TIMBER]!.skip["bug-fixer"]).toEqual(["ABU-9"]);
		expect(render(store)).not.toContain("Retry #88");
	});

	test("Needs you lists the items, with Start agent for staged and Open issue, and the rail counts them", async () => {
		const { engine, store } = await botsShown();
		expect(render(store)).not.toContain(">Needs you<");
		const worktree = await takenWorktree(engine, store);
		const staged: BotItem = { bot: "bug-fixer", key: "88", kind: "staged", detail: "Fix crash on resize", worktree, url: "https://github.com/example/timber/issues/88" };
		const notify: BotItem = { bot: "review-watcher", key: "91", kind: "notify", detail: "Review the docs", worktree: null, url: "https://github.com/example/timber/issues/91" };
		store.addBotItem(TIMBER, staged);
		store.addBotItem(TIMBER, notify);
		const markup = render(store);
		expect(markup).toContain(">Needs you<");
		const items = [...markup.matchAll(/data-bot-item="([^"]+)">(.*?)<\/li>/g)].map(match => ({ id: match[1], startAgent: match[2]!.includes(">Start agent<"), openIssue: match[2]!.includes(">Open issue<") }));
		expect(items).toEqual([{ id: "bug-fixer:88", startAgent: true, openIssue: true }, { id: "review-watcher:91", startAgent: false, openIssue: true }]);
		expect(markup).toMatch(/id="side-panel-rail-bots"[^>]* aria-label="Bots, 2 need you"[^>]*>.*?<span class="side-panel-rail-badge needs-you" aria-hidden="true">2<\/span><\/button>/);
		await store.openLink(notify.url);
		expect(engine.openedLinks()).toEqual([notify.url]);
		await store.startBotItem(TIMBER, staged, { cols: 80, rows: 24 });
		await settle();
		expect(store.getState().bots[TIMBER]!.needsYou.map(each => each.key)).toEqual(["91"]);
		const id = store.getState().repositories[0]!.worktrees.find(each => each.path === worktree)!.id;
		expect(store.getState().terminals.some(session => session.worktree === id && session.name === "Claude Code")).toBe(true);
		expect(render(store)).toMatch(/id="side-panel-rail-bots"[^>]* aria-label="Bots, 1 needs you"/);
		store.dismissBotItem(TIMBER, "review-watcher", "91");
		expect(render(store)).toMatch(/id="side-panel-rail-bots"[^>]* aria-label="Bots"/);
		expect(render(store)).not.toContain("side-panel-rail-badge needs-you");
	});

	test("Start agent for a bot that names an agent not in Settings starts nothing", async () => {
		const { engine, store } = await botsShown();
		const bot = botNamed(store, "bug-fixer");
		const { approval: _approval, on: _on, ...named } = { ...bot, settings: { ...bot.settings!, agent: "Nobody" } };
		engine.setBots(TIMBER, { state: "listed", slack: true, bots: [named as BotEntry] });
		await store.readBots(TIMBER);
		const worktree = await takenWorktree(engine, store);
		const staged: BotItem = { bot: "bug-fixer", key: "88", kind: "staged", detail: "", worktree, url: "https://github.com/example/timber/issues/88" };
		store.addBotItem(TIMBER, staged);
		const before = store.getState().terminals.length;
		await store.startBotItem(TIMBER, staged, { cols: 80, rows: 24 });
		expect(store.getState().terminals.length).toBe(before);
		expect(store.getState().bots[TIMBER]!.needsYou).toHaveLength(1);
		expect(store.getState().toasts.at(-1)?.text).toBe("bug-fixer names the agent Nobody, which is not in Settings, Agents. No agent started.");
	});
});

describe("Slack in the Bots view (issue 672)", () => {
	const token = (kind: string, rest: string) => `${kind}-${rest}`;
	const BOT_TOKEN = token("xoxb", "1-2-secretbot");
	const APP_TOKEN = token("xapp", "1-A0MOCK0001-3-secretapp");
	const CONFIG = { configToken: token("xoxe.xoxp", "1-secretaccess"), refreshToken: token("xoxe", "1-secretrefresh") };
	const slackLineOf = (markup: string, bot: string) => {
		const row = new RegExp(`data-bot="${bot}"[\\s\\S]*?</li>`).exec(markup)?.[0] ?? "";
		return /data-bot-slack="([a-z-]+)"><span class="bots-slack-text"[^>]*>([^<]*)/.exec(row)?.slice(1) ?? null;
	};
	const rowOf = (markup: string, bot: string) => new RegExp(`data-bot="${bot}"[\\s\\S]*?</li>`).exec(markup)?.[0] ?? "";
	const view = (props: Partial<SlackConnectViewProps>) => renderToStaticMarkup(
		<SlackConnectView bot="slack-triage" watch={false} step={{ step: "starting" }} config={{ first: "", second: "" }} tokens={{ first: "", second: "" }} running={false} failure={null}
			onConfig={() => {}} onTokens={() => {}} onSubmit={() => {}} onOpen={() => {}} onClose={() => {}} {...props} />,
	);
	/** The Bots view's list of rows, without the rest of the window. */
	const botsListOf = (markup: string) => markup.slice(markup.indexOf('class="chops-panel-list bots-list"'), markup.indexOf("</aside>", markup.indexOf('class="chops-panel-list bots-list"')));
	/** Every button and field is reached by Tab (none out of the tab order) and has a name a screen reader says. */
	const expectKeyboardReachable = (markup: string) => {
		expect(markup).not.toContain('tabindex="-1"');
		for (const [button, inner] of markup.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
			const named = /aria-label="[^"]+"/.test(button!) || inner!.replace(/<[^>]+>/g, "").trim() !== "";
			expect(named).toBe(true);
		}
		for (const input of markup.matchAll(/<input\b[^>]*>/g)) expect(input[0]).not.toMatch(/\bdisabled=""/);
	};

	test("each Slack bot's row says its state, and a teammate's bot offers no Connect", async () => {
		const { store } = await botsShown();
		const markup = render(store);
		expect(slackLineOf(markup, "slack-fixer")).toEqual(["connected", "Slack: connected"]);
		expect(slackLineOf(markup, "slack-triage")).toEqual(["not-connected", "Slack: not connected"]);
		expect(slackLineOf(markup, "slack-teammate")).toEqual(["owned-elsewhere", "Slack: owned by U0MOCK0009"]);
		expect(slackLineOf(markup, "bug-fixer")).toBeNull();
		expect(rowOf(markup, "slack-triage")).toContain('aria-label="Connect Slack for slack-triage"');
		expect(rowOf(markup, "slack-teammate")).not.toContain("Connect Slack");
		expect(rowOf(markup, "slack-teammate")).toContain('aria-label="Actions for slack-teammate"');
		expect(rowOf(markup, "slack-fixer")).toContain('aria-label="Actions for slack-fixer" title="Actions for slack-fixer" aria-haspopup="menu" aria-expanded="false"');
		expectKeyboardReachable(botsListOf(markup));
	});

	test("Connect Slack goes from asking for the configuration tokens to the app made to connected, keeping no token in the window", async () => {
		const { engine, store } = await botsShown();
		store.openDialog({ kind: "slack-connect", repository: TIMBER, bot: "slack-triage" });
		expect(render(store)).toContain("Connect slack-triage to Slack");
		expect(await store.startSlackConnect(TIMBER, "slack-triage")).toEqual({ outcome: "needs-config" });
		const asking = view({ step: { step: "needs-config" } });
		expect(asking).toContain("Access token");
		expect(asking).toContain("Refresh token");
		expect(asking).toContain("Open Slack&#x27;s apps page");
		expect(asking).toContain('type="password"');
		expectKeyboardReachable(asking);
		const made = await store.startSlackConnect(TIMBER, "slack-triage", CONFIG);
		expect(made).toEqual({ outcome: "created", app: "A0MOCK0001", settingsUrl: "https://api.slack.com/apps/A0MOCK0001" });
		expect(slackLineOf(render(store), "slack-triage")).toEqual(["connecting", "Slack: connecting…"]);
		// A bot that waits for its tokens goes on with Connect Slack, never a second app.
		expect(rowOf(render(store), "slack-triage")).toContain("Connect Slack");
		const pasting = view({ step: { step: "created", app: "A0MOCK0001", settingsUrl: "https://api.slack.com/apps/A0MOCK0001", opened: true } });
		for (const words of ["Bot User OAuth Token", "Starts with xoxb-", "App-level token", "connections:write", "Open Install App", "Open Basic Information", "The app A0MOCK0001 is made, and its settings page opened"]) expect(pasting).toContain(words);
		expectKeyboardReachable(pasting);
		const done = await store.finishSlackConnect(TIMBER, "slack-triage", BOT_TOKEN, APP_TOKEN);
		expect(done).toMatchObject({ outcome: "connected" });
		expect(slackLineOf(render(store), "slack-triage")).toEqual(["connected", "Slack: connected"]);
		// The file names the app and its owner now, for the owner to commit.
		expect(botNamed(store, "slack-triage").settings!.slack).toMatchObject({ app: "A0MOCK0001", owner: "U0MOCK0001" });
		expect(JSON.stringify(store.getState())).not.toMatch(/xox|xapp|secret/u);
		expect(engine.slackCalls().map(call => call.method)).toContain("slackConnectFinish");
	});

	test("Slack's reason shows when a step fails, and the step stays", async () => {
		const { engine, store } = await botsShown();
		engine.setSlackConfigSaved(true);
		await store.startSlackConnect(TIMBER, "slack-triage");
		engine.failSlackStep("finish", "Slack refused auth.test: invalid_auth.");
		const failed = await store.finishSlackConnect(TIMBER, "slack-triage", BOT_TOKEN, APP_TOKEN);
		expect(failed).toEqual({ outcome: "failed", message: "Slack refused auth.test: invalid_auth." });
		const shown = view({ step: { step: "created", app: "A0MOCK0001", settingsUrl: "https://api.slack.com/apps/A0MOCK0001", opened: false }, failure: failed.outcome === "failed" ? failed.message : null });
		expect(shown).toContain('role="alert">Slack refused auth.test: invalid_auth.</p>');
		expect(shown).toContain('data-slack-step="created"');
		expect(slackLineOf(render(store), "slack-triage")).toEqual(["connecting", "Slack: connecting…"]);
		engine.failSlackStep("start", "Slack refused apps.manifest.create: invalid_manifest.");
		expect(await store.startSlackConnect(TIMBER, "slack-helper")).toEqual({ outcome: "failed", message: "Slack refused apps.manifest.create: invalid_manifest." });
		expect(JSON.stringify(store.getState())).not.toMatch(/xox|xapp|secret/u);
	});

	test("a lost connection says why and offers Reconnect; Disconnect forgets the tokens", async () => {
		const { engine, store } = await botsShown();
		// The event alone brings the state, without a read from the view.
		engine.setSlackLost(TIMBER, "slack-fixer", "Slack could not be reached.");
		await settle();
		expect(slackLineOf(render(store), "slack-fixer")?.[0]).toBe("lost");
		const markup = render(store);
		expect(rowOf(markup, "slack-fixer")).toContain('<span class="bots-slack-text" title="Slack: connection lost: Slack could not be reached.">Slack: connection lost: <span class="bots-slack-reason">Slack could not be reached.</span></span>');
		expect(rowOf(markup, "slack-fixer")).toContain('aria-label="Reconnect for slack-fixer"');
		engine.setSlackLost(TIMBER, "slack-fixer", null);
		await settle();
		expect(slackLineOf(render(store), "slack-fixer")?.[0]).toBe("connected");
		await store.disconnectSlack(TIMBER, "slack-fixer");
		expect(slackLineOf(render(store), "slack-fixer")).toEqual(["not-connected", "Slack: not connected"]);
		expect(store.getState().toasts.at(-1)?.text).toContain("slack-fixer is disconnected from Slack on this machine.");
	});

	test("the Callers picker lists the workspace's people, and Add callers writes their IDs into the file", async () => {
		const { engine, store } = await botsShown();
		const people = await store.readSlackMembers(TIMBER, "slack-fixer");
		expect(people).toMatchObject({ outcome: "listed", cut: false });
		expect(people.outcome === "listed" ? people.people.map(person => person.id) : []).toContain("U0MOCK0003");
		expect(await store.addSlackCallers(TIMBER, "slack-fixer", ["U0MOCK0003"])).toEqual({ outcome: "added" });
		expect(botNamed(store, "slack-fixer").settings!.slack!.callers).toEqual(["U0MOCK0001", "U0MOCK0002", "U0MOCK0003"]);
		// Only the machine holding the bot's tokens reads its workspace.
		expect(await store.readSlackMembers(TIMBER, "slack-teammate")).toMatchObject({ outcome: "failed" });
		store.openDialog({ kind: "slack-callers", repository: TIMBER, bot: "slack-fixer" });
		const markup = render(store);
		expect(markup).toContain("Callers of slack-fixer");
		expect(markup).toContain("Reading the workspace&#x27;s people.");
		expect(engine.slackCalls().map(call => call.method)).toEqual(expect.arrayContaining(["slackMembers", "slackAddCallers"]));
	});

	test("a Slack bot's log says who called it or was refused and whether it replied", async () => {
		const { engine, store } = await botsShown();
		const of = { repository: TIMBER, bot: "slack-fixer" };
		engine.emitSlackActivity({ ...of, kind: "called", who: "Ada" });
		engine.emitSlackActivity({ ...of, kind: "refused", who: "U0MOCK0007" });
		engine.emitSlackActivity({ ...of, kind: "replied" });
		engine.emitSlackActivity({ ...of, kind: "reply-failed", reason: "Slack refused chat.postMessage: not_in_channel." });
		expect(store.getState().bots[TIMBER]!.log["slack-fixer"]!.map(entry => entry.text)).toEqual(["Called by Ada", "Refused U0MOCK0007", "Replied", "Reply failed: Slack refused chat.postMessage: not_in_channel."]);
	});

	test("with a Timber without Slack support, no Slack controls, and a bot with a slack block says Slack needs Timber's main branch", async () => {
		const { engine, store } = await botsShown();
		engine.setSlackSupport(false);
		await store.readBots(TIMBER);
		const markup = render(store);
		expect(slackLineOf(markup, "slack-triage")).toEqual(["unsupported", "Slack needs a Timber built from its main branch"]);
		expect(slackLineOf(markup, "bug-fixer")).toBeNull();
		expect(markup).not.toContain("Connect Slack");
		expect(markup).not.toContain("Reconnect");
	});
});

describe("the Bots view's filter (issue 757)", () => {
	test("keeps the bots whose name holds the text, case ignored, and shows only past six bots", () => {
		const rows = ["Bug fixer", "Triage", "Docs"].map(name => ({ bot: { name } }));
		expect(filterBotRows(rows, " bug ").map(row => row.bot.name)).toEqual(["Bug fixer"]);
		expect(filterBotRows(rows, "").length).toBe(3);
		expect(BOTS_FILTER_FROM).toBe(6);
		expect(NEEDS_YOU_SHOWN).toBe(3);
	});
});

describe("a bot's ⋯ menu (issue 757)", () => {
	test("has Edit, then Callers… and Disconnect Slack only when its Slack line allows them", () => {
		expect(botMenuEntries(null).map(entry => entry.label)).toEqual(["Edit"]);
		expect(botMenuEntries({ canPickCallers: false, canDisconnect: false }).map(entry => entry.label)).toEqual(["Edit"]);
		expect(botMenuEntries({ canPickCallers: true, canDisconnect: true }).map(entry => entry.label)).toEqual(["Edit", "Callers…", "Disconnect Slack"]);
		expect(botMenuEntries({ canPickCallers: false, canDisconnect: true }).map(entry => entry.id)).toEqual(["edit", "disconnect"]);
	});
});
