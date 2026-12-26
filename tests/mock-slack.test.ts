import { describe, expect, test } from "bun:test";
import { createMockSlack } from "../src/mainview/engine/mock-slack";
import { createEngineEventHub } from "../src/shared/engine-events";
import type { SlackCall } from "../src/shared/slack-events";

const token = (kind: string, rest: string) => `${kind}-${rest}`;
const CALL: SlackCall = { repository: "/work/project", bot: "ticket-bot", mode: "issue", caller: "U0CALLER01", channel: "C0SECURITY", ts: "1.1", threadTs: "1.1", text: "the login page is broken", permalink: "https://example.slack.com/archives/C0SECURITY/p11", teammate: false };

describe("the mock's Slack sockets", () => {
	test("hands a call to every listener until it stops listening", () => {
		const { emit, subscriptions } = createEngineEventHub();
		const slack = createMockSlack({ emit });
		const heard: SlackCall[] = [];
		const stop = subscriptions.onSlackCall(call => heard.push(call));
		slack.callSlackBot(CALL);
		stop();
		slack.callSlackBot(CALL);
		expect(heard).toEqual([CALL]);
	});

	test("a lost socket shows on a connected bot, with its reason, until it is cleared", async () => {
		const slack = createMockSlack();
		slack.setSlackConfigSaved(true);
		const made = await slack.slackConnectStart("/work/project", "ticket-bot");
		const app = made.outcome === "created" ? made.app : "";
		await slack.slackConnectFinish("/work/project", "ticket-bot", token("xoxb", "1-2-mock"), token("xapp", `1-${app}-3-mock`));
		slack.setSlackLost("/work/project", "ticket-bot", "network down");
		expect(await slack.slackState("/work/project", "ticket-bot", app, null)).toMatchObject({ state: "lost", reason: "network down" });
		slack.setSlackLost("/work/project", "ticket-bot", null);
		expect((await slack.slackState("/work/project", "ticket-bot", app, null)).state).toBe("connected");
	});

	test("a change of the lost answer is heard as an event, and the same answer again is not", () => {
		const { emit, subscriptions } = createEngineEventHub();
		const slack = createMockSlack({ emit });
		const heard: string[] = [];
		const stop = subscriptions.onSlackStateChanged(repository => heard.push(repository));
		slack.setSlackLost("/work/project", "ticket-bot", "network down");
		slack.setSlackLost("/work/project", "ticket-bot", "network down");
		expect(heard).toEqual(["/work/project"]);
		slack.setSlackLost("/work/project", "ticket-bot", null);
		slack.setSlackLost("/work/project", "ticket-bot", null);
		expect(heard).toEqual(["/work/project", "/work/project"]);
		stop();
		slack.setSlackLost("/work/project", "ticket-bot", "again");
		expect(heard).toHaveLength(2);
	});
});
