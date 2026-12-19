import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { BOTS_EMPTY_ON_PHONE, approvalNote, botSessions, botTime, botsMessage, canTurn, isTurned, switchWaits } from "../src/phone/bots-view";
import { BotsPanel } from "../src/phone/screens/BotsPanel";
import type { BotsState } from "../src/phone/use-bots";
import type { BotOverview, BotOverviewRow } from "../src/shared/bot-overview";
import type { TerminalSession } from "../src/shared/terminal";

/** The phone's Bots view (issue 917): what it offers beside the window's words, and the panel as it first draws. */

const row = (change: Partial<BotOverviewRow> = {}): BotOverviewRow => ({
	name: "bug-fixer", on: true, state: "on", stateWords: "On", summary: "Start · label bot:bug · cap 2 · every 5m", problem: null, last: null, slack: null, canSwitch: true, switchHint: "Turn bug-fixer off. Its approval stays.", approved: true, worktrees: [], ...change,
});
const ignore = () => {};
const state = (result: BotOverview | null, change: Partial<BotsState> = {}): BotsState => ({ read: { result, problem: null, reading: result === null }, load: ignore, connected: true, turning: null, problem: null, turn: ignore, scrollTop: { current: 0 }, ...change });
const draw = (bots: BotsState, sessions: readonly TerminalSession[] = []) => renderToStaticMarkup(<BotsPanel bots={bots} sessions={sessions} onOpenSession={ignore} />);

const repository = sampleRepositories[0]!;
const engine = createMockEngine(sampleRepositories);
async function open(agent?: string): Promise<TerminalSession> {
	const opened = await engine.openTerminal({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 80, rows: 24, ...(agent === undefined ? {} : { agent }) });
	if (opened.outcome !== "opened") throw new Error("No sample session.");
	return opened.session;
}
const agent = await open("Claude Code");
const shell = await open();

describe("what the phone offers", () => {
	test("a switch where the window has one, but never to turn on a bot that waits for approval", () => {
		expect(canTurn(row())).toBe(true);
		expect(canTurn(row({ on: false }))).toBe(true);
		expect(canTurn(row({ approved: false }))).toBe(true);
		expect(canTurn(row({ on: false, approved: false }))).toBe(false);
		expect(canTurn(row({ canSwitch: false }))).toBe(false);
	});

	test("what waits for the desktop is said", () => {
		expect(approvalNote(row())).toBeNull();
		expect(approvalNote(row({ canSwitch: false, approved: false, on: false }))).toBeNull();
		expect(approvalNote(row({ on: false, approved: false }))).toBe("Approve bug-fixer on the desktop to turn it on.");
		expect(approvalNote(row({ approved: false }))).toBe("Approve bug-fixer on the desktop before it runs again.");
	});

	test("a press lasts past the desktop's yes, until the new state shows or the bots are read again", () => {
		const listed = (on: boolean): BotOverview => ({ state: "listed", bots: [row({ on })] });
		const press = { name: "bug-fixer", on: false };
		const before = listed(true);
		expect(isTurned(press, before)).toBe(false);
		expect(isTurned({ ...press, seen: before }, before)).toBe(false);
		expect(isTurned({ ...press, seen: before }, listed(false))).toBe(true);
		// The change was read before the answer came, or a later read shows something else: neither leaves the switch waiting.
		const after = listed(false);
		expect(isTurned({ ...press, seen: after }, after)).toBe(true);
		expect(isTurned({ ...press, seen: before }, { state: "failed", message: "Timber is not ready." })).toBe(true);
	});

	test("every switch waits for the answer, and then only the pressed one", () => {
		expect(switchWaits(null, "a")).toBe(false);
		expect([switchWaits({ name: "a", on: true }, "a"), switchWaits({ name: "a", on: true }, "b")]).toEqual([true, true]);
		expect([switchWaits({ name: "a", on: true, seen: null }, "a"), switchWaits({ name: "a", on: true, seen: null }, "b")]).toEqual([true, false]);
	});

	test("the agent sessions in the worktrees it took, not a shell there or an agent elsewhere", () => {
		const works = row({ worktrees: [{ path: "/gone", key: "1", title: "Old" }, { path: agent.path, key: "88", title: "Fix crash" }] });
		expect(botSessions(works, [shell, agent, { ...agent, id: "other", path: "/elsewhere" }])).toEqual([{ session: agent, issue: "88", title: "Fix crash" }]);
		expect(botSessions(row(), [agent])).toEqual([]);
	});

	test("the day stands before the time only when it was not today", () => {
		const now = new Date(2026, 11, 16, 15, 0).getTime();
		const today = botTime(new Date(2026, 11, 16, 9, 5).getTime(), now);
		expect(botTime(new Date(2026, 11, 14, 9, 5).getTime(), now)).toEndWith(`, ${today}`);
	});

	test("an empty list does not name the window's New bot button", () => {
		expect(botsMessage({ state: "empty", message: "New bot writes one." })).toBe(BOTS_EMPTY_ON_PHONE);
		expect(botsMessage({ state: "failed", message: "Timber is not ready." })).toBe("Timber is not ready.");
	});
});

describe("the Bots panel as it first draws", () => {
	test("a bot's state, switch, summary, problem, Slack line, last line, and session", () => {
		const markup = draw(state({ state: "listed", bots: [
			row({ last: { at: 1, text: "Started the agent for 88." }, slack: { text: "Slack: connection lost:", reason: "offline", tone: "lost" }, worktrees: [{ path: agent.path, key: "88", title: "Fix crash" }] }),
			row({ name: "broken", on: false, state: "invalid", stateWords: "Invalid", summary: null, problem: "Unknown key.", canSwitch: false, approved: false }),
		] }), [agent]);
		expect(markup).toContain('data-bot="bug-fixer" data-bot-state="on"');
		expect(markup).toContain('role="switch" class="bot-switch" aria-checked="true" aria-label="Run bug-fixer on the desktop"');
		expect(markup).toContain("Turn bug-fixer off. Its approval stays.");
		expect(markup).toContain("Start · label bot:bug · cap 2 · every 5m");
		expect(markup).toContain("Started the agent for 88.");
		expect(markup).toContain("Slack: connection lost: offline");
		expect(markup).toContain(`data-session="${agent.id}"`);
		expect(markup).toContain("#88 Fix crash");
		expect(markup).toContain("Unknown key.");
		expect(markup.match(/role="switch"/g)).toHaveLength(1);
	});

	test("the switch waits while not connected and while one is answered", () => {
		const listed: BotOverview = { state: "listed", bots: [row()] };
		expect(draw(state(listed))).not.toContain("disabled");
		expect(draw(state(listed, { connected: false }))).toContain('disabled=""');
		expect(draw(state(listed, { turning: { name: "bug-fixer", on: false } }))).toContain('aria-busy="true"');
	});

	test("reading, a failed read that keeps the list, and a switch that did not change", () => {
		expect(draw(state(null))).toContain("Reading bots…");
		const kept = draw(state({ state: "listed", bots: [row()] }, { read: { result: { state: "listed", bots: [row()] }, problem: "No answer.", reading: false } }));
		expect(kept).toContain("No answer.");
		expect(kept).toContain('data-bot="bug-fixer"');
		expect(draw(state({ state: "listed", bots: [] }, { problem: "bug-fixer needs approval." }))).toContain("bug-fixer needs approval.");
		expect(draw(state({ state: "failed", message: "Timber is not ready." }))).toContain("Timber is not ready.");
	});
});
