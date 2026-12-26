import { describe, expect, test } from "bun:test";
import { OLD_TIMBER_SLACK_ERROR, sampleBots } from "../src/mainview/engine/mock-bots";
import {
	SLACK_NEEDS_MAIN, describeSlackActivity, filterSlackPeople, slackBasicInfoUrl, slackInstallUrl, slackLine, slackLineText, slackStartShown, slackTokensProblem,
} from "../src/mainview/slack-format";
import { emptyBotsView, withSlackStates } from "../src/mainview/store/bots-state";
import type { ListedBot } from "../src/shared/bots";
import type { BotSlack, SlackState, SlackStateName } from "../src/shared/slack";

/**
 * A bot's Slack line in the Bots view (issue 672): its words, what it
 * offers in each state, and the words of a Slack bot's log, the Callers
 * filter, and Connect Slack's links. Pure, without a window.
 */

const TIMBER = "/work/timber";
const sample = sampleBots(TIMBER);
const listed = sample.state === "listed" ? sample.bots : [];
const triage = listed.find(bot => bot.name === "slack-triage")! as unknown as ListedBot;
const plain = listed.find(bot => bot.name === "bug-fixer")! as unknown as ListedBot;
const withSlack = (change: Partial<BotSlack>): ListedBot => ({ ...triage, settings: { ...triage.settings!, slack: { ...triage.settings!.slack!, ...change } } }) as ListedBot;
const state = (name: SlackStateName, more: Partial<SlackState> = {}): SlackState => ({ state: name, reason: null, ownerName: null, ...more });

describe("a bot row's Slack line", () => {
	test("each state has its line, and offers only what that state allows", () => {
		const rows = {
			"not-connected": slackLine(triage, true, state("not-connected")),
			connecting: slackLine(triage, true, state("connecting")),
			connected: slackLine(triage, true, state("connected", { ownerName: "Sam Example" })),
			"owned-elsewhere": slackLine(withSlack({ app: "A0MOCKTEAM", owner: "U0MOCK0009" }), true, state("owned-elsewhere")),
			lost: slackLine(triage, true, state("lost", { reason: "Slack could not be reached." })),
		};
		expect(Object.fromEntries(Object.entries(rows).map(([name, line]) => [name, slackLineText(line!)]))).toEqual({
			"not-connected": "Slack: not connected",
			connecting: "Slack: connecting…",
			connected: "Slack: connected",
			"owned-elsewhere": "Slack: owned by U0MOCK0009",
			lost: "Slack: connection lost: Slack could not be reached.",
		});
		expect(Object.fromEntries(Object.entries(rows).map(([name, line]) => [name, [line!.action, line!.canDisconnect, line!.canPickCallers]]))).toEqual({
			"not-connected": ["connect", false, false],
			connecting: ["connect", true, false],
			connected: [null, true, true],
			// A teammate's machine is offered nothing: Connect would make a second app for one bot.
			"owned-elsewhere": [null, false, false],
			lost: ["reconnect", true, true],
		});
		expect(rows.lost!.reason).toBe("Slack could not be reached.");
		expect(rows.connected!.tone).toBe("connected");
	});

	test("an answer bot offers no Callers: it answers its owner alone", () => {
		const answer = withSlack({ mode: "answer" });
		expect(slackLine(answer, true, state("connected"))).toMatchObject({ canDisconnect: true, canPickCallers: false });
		expect(slackLine(answer, true, state("lost", { reason: "gone" }))).toMatchObject({ canPickCallers: false });
	});

	test("an owner's name shows when it is known, and a file naming an app held here without tokens offers Disconnect to forget it", () => {
		expect(slackLine(withSlack({ owner: "U0MOCK0009" }), true, state("owned-elsewhere", { ownerName: "Pat" }))!.text).toBe("Slack: owned by Pat");
		expect(slackLine(withSlack({ owner: null }), true, state("owned-elsewhere"))!.text).toBe("Slack: owned by another person");
		expect(slackLine(withSlack({ app: "A0MOCKFIX1" }), true, state("not-connected"))).toMatchObject({ action: "connect", canDisconnect: true });
	});

	test("no line for a bot without a slack block; a state not read yet offers nothing", () => {
		expect(slackLine(plain, true, state("connected"))).toBeNull();
		expect(slackLine(triage, true, null)).toMatchObject({ text: "Slack: reading", action: null, canDisconnect: false, canPickCallers: false });
	});

	test("with a Timber that reads no slack blocks, a file it refused for its slack key says so, and nothing is offered", () => {
		const refused = { ...triage, settings: null, error: OLD_TIMBER_SLACK_ERROR } as unknown as ListedBot;
		expect(slackLine(refused, false, null)).toEqual({ text: SLACK_NEEDS_MAIN, reason: null, tone: "unsupported", action: null, canDisconnect: false, canPickCallers: false });
		expect(slackLine({ ...refused, error: "Unknown key \"colum\" in the settings." } as ListedBot, false, null)).toBeNull();
		expect(slackLine(plain, false, null)).toBeNull();
		// Even a state read before is not offered once the Timber reads no slack blocks.
		expect(slackLine(triage, false, state("connected"))).toBeNull();
	});

	test("a read of the Slack states keeps a bot's old state when its read failed, and drops a bot no longer listed", () => {
		const first = withSlackStates(emptyBotsView(), ["a", "b"], { a: state("connected"), b: state("not-connected") });
		const second = withSlackStates(first, ["a", "c"], { c: state("owned-elsewhere") });
		expect(second.slack).toEqual({ a: state("connected"), c: state("owned-elsewhere") });
	});
});

describe("a Slack bot's log, the Callers filter, and Connect Slack's words", () => {
	test("the log names who called or was refused, and whether a reply went; never the message", () => {
		const of = { repository: TIMBER, bot: "slack-fixer" };
		expect([
			describeSlackActivity({ ...of, kind: "called", who: "Ada" }),
			describeSlackActivity({ ...of, kind: "refused", who: "U0MOCK0007" }),
			describeSlackActivity({ ...of, kind: "replied" }),
			describeSlackActivity({ ...of, kind: "reply-failed", reason: "Slack refused chat.postMessage: not_in_channel." }),
		]).toEqual(["Called by Ada", "Refused U0MOCK0007", "Replied", "Reply failed: Slack refused chat.postMessage: not_in_channel."]);
	});

	test("the filter finds people by name, real name, or member ID, case ignored", () => {
		const people = [{ id: "U0MOCK0002", name: "Ada", realName: "Ada Lovelace" }, { id: "U0MOCK0003", name: "Grace", realName: "Grace Hopper" }];
		expect(filterSlackPeople(people, "").map(person => person.name)).toEqual(["Ada", "Grace"]);
		expect(filterSlackPeople(people, "hopper").map(person => person.name)).toEqual(["Grace"]);
		expect(filterSlackPeople(people, "u0mock0002").map(person => person.name)).toEqual(["Ada"]);
	});

	test("Connect Slack links to the app's Install App and Basic Information pages, and asks for both tokens", () => {
		expect(slackInstallUrl("https://api.slack.com/apps/A0MOCK0001")).toBe("https://api.slack.com/apps/A0MOCK0001/install-on-team");
		expect(slackBasicInfoUrl("https://api.slack.com/apps/A0MOCK0001")).toBe("https://api.slack.com/apps/A0MOCK0001/general");
		expect(slackTokensProblem("a", " ")).toBe("Paste both tokens.");
		expect(slackTokensProblem("a", "b")).toBeNull();
	});

	test("after a start: the app's page opens only when asked, the configuration step comes when needed, and a first start that fails offers it", () => {
		const created = { outcome: "created", app: "A0MOCK0001", settingsUrl: "https://api.slack.com/apps/A0MOCK0001" } as const;
		expect(slackStartShown(created, true, true)).toEqual({ step: { step: "created", ...{ app: created.app, settingsUrl: created.settingsUrl }, opened: true }, failure: null, open: created.settingsUrl });
		expect(slackStartShown(created, false, true)).toEqual({ step: { step: "created", app: created.app, settingsUrl: created.settingsUrl, opened: false }, failure: null, open: null });
		expect(slackStartShown({ outcome: "needs-config" }, true, true)).toEqual({ step: { step: "needs-config" }, failure: null, open: null });
		expect(slackStartShown({ outcome: "failed", message: "Refused." }, true, true)).toEqual({ step: { step: "needs-config" }, failure: "Refused.", open: null });
		expect(slackStartShown({ outcome: "failed", message: "Refused." }, true, false)).toEqual({ step: null, failure: "Refused.", open: null });
	});
});
