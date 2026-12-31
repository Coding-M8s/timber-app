import { describe, expect, test } from "bun:test";
import { SLACK_CALLERS_SHAPE, readSlackIds, slackBlockProblem, slackManifest, slackStateOf, withSlackCallers, withSlackIds } from "../src/shared/slack";

describe("slackManifest", () => {
	test("names the app after the bot, on Socket Mode, with exactly its events and scopes", () => {
		expect(slackManifest("security-bot")).toEqual({
			display_information: { name: "security-bot" },
			features: {
				app_home: { home_tab_enabled: false, messages_tab_enabled: true, messages_tab_read_only_enabled: false },
				bot_user: { display_name: "security-bot", always_online: false },
			},
			oauth_config: { scopes: { bot: ["app_mentions:read", "im:history", "channels:history", "groups:history", "chat:write", "reactions:write", "users:read"] } },
			settings: {
				event_subscriptions: { bot_events: ["app_mention", "message.im"] },
				interactivity: { is_enabled: false },
				org_deploy_enabled: false,
				socket_mode_enabled: true,
				token_rotation_enabled: false,
			},
		});
	});

	test("a watch bot's app only posts: two scopes, no events, and no Socket Mode", () => {
		expect(slackManifest("vulnerability-watch", "watch")).toEqual({
			display_information: { name: "vulnerability-watch" },
			features: {
				app_home: { home_tab_enabled: false, messages_tab_enabled: true, messages_tab_read_only_enabled: true },
				bot_user: { display_name: "vulnerability-watch", always_online: false },
			},
			oauth_config: { scopes: { bot: ["chat:write", "users:read"] } },
			settings: { interactivity: { is_enabled: false }, org_deploy_enabled: false, socket_mode_enabled: false, token_rotation_enabled: false },
		});
		expect(slackManifest("helper", "answer")).toEqual(slackManifest("helper"));
	});

	test("a name longer than Slack takes is cut to 35 characters", () => {
		expect(slackManifest("a".repeat(40)).display_information.name).toBe("a".repeat(35));
	});
});

const file = [
	"---",
	"level: start # how far it goes",
	"trigger: { label: bot:bug }",
	"slack:                  # how the bot behaves in Slack",
	"  mode: issue           # issue | answer",
	"  callers:              # who may call the bot",
	"    - U012ABCDE",
	"---",
	"You fix small bugs.",
	"",
].join("\n");

describe("withSlackIds", () => {
	const ids = { app: "A0456KLMNP", owner: "U0789QRSTU" };

	test("adds app and owner after mode, keeping every other byte", () => {
		const edited = withSlackIds(file, ids);
		expect(edited).toEqual({ text: file.replace("  mode: issue           # issue | answer\n", "  mode: issue           # issue | answer\n  app: A0456KLMNP\n  owner: U0789QRSTU\n") });
		expect(readSlackIds((edited as { text: string }).text)).toEqual(ids);
	});

	test("replaces values already there and keeps their comments", () => {
		const before = file.replace("  callers:", "  app: A0000AAAAA      # written by Connect Slack\n  owner: U0000AAAAA\n  callers:");
		const edited = withSlackIds(before, ids) as { text: string };
		expect(edited.text).toBe(before.replace("app: A0000AAAAA      #", "app: A0456KLMNP      #").replace("owner: U0000AAAAA", "owner: U0789QRSTU"));
	});

	test("a comment at the start of a line inside the block does not end it", () => {
		const before = file.replace("  callers:", "# the app is written by Connect Slack\n  app: A0000AAAAA\n  callers:");
		const edited = withSlackIds(before, ids) as { text: string };
		expect(edited.text).toBe(before.replace("app: A0000AAAAA", "app: A0456KLMNP").replace("  mode: issue           # issue | answer\n", "  mode: issue           # issue | answer\n  owner: U0789QRSTU\n"));
	});

	test("keeps Windows line endings", () => {
		const edited = withSlackIds(file.replaceAll("\n", "\r\n"), ids) as { text: string };
		expect(edited.text).toContain("  app: A0456KLMNP\r\n  owner: U0789QRSTU\r\n");
		expect(edited.text.replaceAll("\r\n", "").includes("\n")).toBe(false);
	});

	test("refuses a file without front matter, without a slack block, or with one on one line", () => {
		expect(withSlackIds("no settings", ids)).toEqual({ problem: "The bot file has no settings between --- lines." });
		expect(slackBlockProblem("---\nlevel: start\n---\n")).toContain("no slack block");
		expect(slackBlockProblem("---\nslack: { mode: issue }\n---\n")).toContain("on one line");
		expect(withSlackIds(file, { app: "nope", owner: ids.owner })).toHaveProperty("problem");
	});
});

describe("withSlackCallers", () => {
	test("adds member IDs after those listed, at their indent, keeping every other byte and the key's comment", () => {
		const edited = withSlackCallers(file, ["U0789QRSTU", "U012ABCDE", "U0789QRSTU"]);
		expect(edited).toEqual({ text: file.replace("    - U012ABCDE\n", "    - U012ABCDE\n    - U0789QRSTU\n") });
	});

	test("a block without callers gets the key at its end; callers: [] becomes a list", () => {
		const without = file.replace("  callers:              # who may call the bot\n    - U012ABCDE\n", "  direct: true\n");
		expect(withSlackCallers(without, ["U0789QRSTU"])).toEqual({ text: without.replace("  direct: true\n", "  direct: true\n  callers:\n    - U0789QRSTU\n") });
		const empty = file.replace("  callers:              # who may call the bot\n    - U012ABCDE\n", "  callers: [] # nobody yet\n  direct: true\n");
		expect(withSlackCallers(empty, ["U0789QRSTU"])).toEqual({ text: empty.replace("  callers: [] # nobody yet\n", "  callers: # nobody yet\n    - U0789QRSTU\n") });
	});

	test("an empty list under the key, a list at the key's own indent, and Windows line endings", () => {
		const bare = file.replace("    - U012ABCDE\n", "");
		expect(withSlackCallers(bare, ["U0789QRSTU"])).toEqual({ text: bare.replace("# who may call the bot\n", "# who may call the bot\n    - U0789QRSTU\n") });
		const flush = file.replace("    - U012ABCDE", "  - U012ABCDE");
		expect(withSlackCallers(flush, ["U0789QRSTU"])).toEqual({ text: flush.replace("  - U012ABCDE\n", "  - U012ABCDE\n  - U0789QRSTU\n") });
		const crlf = withSlackCallers(file.replaceAll("\n", "\r\n"), ["U0789QRSTU"]) as { text: string };
		expect(crlf.text).toContain("    - U012ABCDE\r\n    - U0789QRSTU\r\n---");
	});

	test("refuses callers written another way, and anything but member IDs", () => {
		expect(withSlackCallers(file.replace("  callers:              # who may call the bot\n    - U012ABCDE", "  callers: [U012ABCDE]"), ["U0789QRSTU"])).toEqual({ problem: SLACK_CALLERS_SHAPE });
		expect(withSlackCallers(file.replace("    - U012ABCDE", "    - { id: U012ABCDE }"), ["U0789QRSTU"])).toEqual({ problem: SLACK_CALLERS_SHAPE });
		expect(withSlackCallers(file, ["B0123ABCDE"])).toHaveProperty("problem");
		expect(withSlackCallers(file, [])).toHaveProperty("problem");
		expect(withSlackCallers("no settings", ["U0789QRSTU"])).toEqual({ problem: "The bot file has no settings between --- lines." });
	});
});

describe("slackStateOf", () => {
	const held = { app: "A0456KLMNP", owner: "U0789QRSTU", connected: true, posts: true };
	test("each state", () => {
		expect(slackStateOf(null, null).state).toBe("not-connected");
		expect(slackStateOf(null, "A0456KLMNP").state).toBe("owned-elsewhere");
		expect(slackStateOf(null, "A0456KLMNP", { mine: true }).state).toBe("not-connected");
		expect(slackStateOf({ ...held, owner: null, connected: false }, null).state).toBe("connecting");
		expect(slackStateOf({ ...held, connected: false }, "A0456KLMNP").state).toBe("not-connected");
		expect(slackStateOf(held, "A0456KLMNP", { ownerName: "Sam" })).toEqual({ state: "connected", reason: null, ownerName: "Sam" });
		expect(slackStateOf(held, "A9999ZZZZZ").state).toBe("owned-elsewhere");
		// A watch bot only posts: its bot token is all it needs.
		expect(slackStateOf({ ...held, connected: false }, "A0456KLMNP", { watch: true }).state).toBe("connected");
		expect(slackStateOf({ ...held, connected: false, posts: false }, "A0456KLMNP", { watch: true }).state).toBe("not-connected");
	});

	test("lost, with the socket's reason, only for a bot connected here", () => {
		expect(slackStateOf(held, "A0456KLMNP", { ownerName: "Sam", lost: "network down" })).toEqual({ state: "lost", reason: "network down", ownerName: "Sam" });
		expect(slackStateOf({ ...held, connected: false }, "A0456KLMNP", { lost: "network down" }).state).toBe("not-connected");
		expect(slackStateOf(held, "A0456KLMNP", { lost: null }).state).toBe("connected");
	});
});
