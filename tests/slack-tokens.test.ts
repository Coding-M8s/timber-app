import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type SlackBotTokens, type SlackWorkspace, createSlackTokens, slackTokensFilePath } from "../src/bun/slack-tokens";

let folder: string;
let file: string;
beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "timber-app-slack-tokens-"));
	file = slackTokensFilePath(join(folder, "settings.json"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const workspace: SlackWorkspace = {
	team: "T0123ABCDE", user: "U0123ABCDE", configToken: "config-access-1", refreshToken: "config-refresh-1", expiresAt: 1_000_000, savedAt: 10,
};
const bot: SlackBotTokens = { app: "A0123ABCDE", team: "T0123ABCDE", user: "U0123ABCDE", owner: "U0123ABCDE", botToken: "bot-token-1", appToken: "app-token-1" };

describe("the Slack tokens file", () => {
	test("starts empty and writes nothing", () => {
		const tokens = createSlackTokens(file);
		expect(tokens.problem()).toBeNull();
		expect(tokens.latestWorkspace()).toBeNull();
		expect(tokens.bot("/work/app", "security-bot")).toBeNull();
		expect(readdirSync(folder)).toEqual([]);
	});

	test("is kept beside the settings, for this user only, and read again after a restart", () => {
		const tokens = createSlackTokens(file);
		expect(tokens.setWorkspace(workspace.team, workspace)).toBeNull();
		expect(tokens.setBot("/work/app", "security-bot", bot)).toBeNull();
		expect(readdirSync(folder)).toEqual(["slack-tokens.json"]);
		if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
		const again = createSlackTokens(file);
		expect(again.workspace(workspace.team)).toEqual(workspace);
		expect(again.latestWorkspace()).toEqual(workspace);
		expect(again.bot("/work/app", "security-bot")).toEqual(bot);
		expect(again.held("/work/app", "security-bot")).toEqual({ app: bot.app, owner: bot.owner, connected: true, posts: true });
		expect(again.isMe("U0123ABCDE")).toBe(true);
		expect(again.isMe("U9999ABCDE")).toBe(false);
	});

	test("the latest saved workspace is used when none is named", () => {
		const tokens = createSlackTokens(file);
		tokens.setWorkspace(workspace.team, workspace);
		const other = { ...workspace, team: "T9999ABCDE", savedAt: 20 };
		tokens.setWorkspace(other.team, other);
		expect(tokens.latestWorkspace()?.team).toBe("T9999ABCDE");
		tokens.setWorkspace(other.team, null);
		expect(tokens.latestWorkspace()?.team).toBe(workspace.team);
	});

	test("a bot without its tokens is held but not connected", () => {
		const tokens = createSlackTokens(file);
		tokens.setBot("/work/app", "security-bot", { ...bot, botToken: null, appToken: null });
		expect(tokens.held("/work/app", "security-bot")).toEqual({ app: bot.app, owner: bot.owner, connected: false, posts: false });
		expect(readFileSync(file, "utf8")).not.toContain("bot-token-1");
	});

	test("a leftover temporary file is ignored", () => {
		createSlackTokens(file).setBot("/work/app", "security-bot", bot);
		writeFileSync(`${file}.abcdef123456.tmp`, "{ half written");
		const again = createSlackTokens(file);
		expect(again.problem()).toBeNull();
		expect(again.bot("/work/app", "security-bot")).toEqual(bot);
	});

	test("a corrupt file reports a problem and reads nothing; a save replaces it", () => {
		for (const text of ["{ not json", JSON.stringify({ v: 2, workspaces: {}, bots: {} }), JSON.stringify({ v: 1, workspaces: { T0123ABCDE: { user: "nobody" } }, bots: {} })]) {
			writeFileSync(file, text);
			const tokens = createSlackTokens(file);
			expect(tokens.problem()).toContain("slack-tokens.json");
			expect(tokens.latestWorkspace()).toBeNull();
			expect(tokens.bot("/work/app", "security-bot")).toBeNull();
		}
		writeFileSync(file, JSON.stringify({ v: 1, workspaces: {}, bots: { "/work/app": { "security-bot": bot } }, extra: "{" }).replace("A0123ABCDE", "bad"));
		const tokens = createSlackTokens(file);
		expect(tokens.problem()).not.toBeNull();
		expect(tokens.bot("/work/app", "security-bot")).toBeNull();
		expect(tokens.setBot("/work/app", "other-bot", bot)).toBeNull();
		expect(tokens.problem()).toBeNull();
		expect(createSlackTokens(file).bot("/work/app", "other-bot")).toEqual(bot);
	});

	test.skipIf(process.platform === "win32")("a file readable by others is made private when read", () => {
		createSlackTokens(file).setBot("/work/app", "security-bot", bot);
		chmodSync(file, 0o644);
		expect(createSlackTokens(file).bot("/work/app", "security-bot")).toEqual(bot);
		expect(statSync(file).mode & 0o777).toBe(0o600);
	});

	test("something that is not a Slack ID is never kept", () => {
		const tokens = createSlackTokens(file);
		expect(tokens.setBot("/work/app", "security-bot", { ...bot, app: "not-an-app" })).not.toBeNull();
		expect(tokens.setWorkspace("nope", workspace)).not.toBeNull();
		expect(readdirSync(folder)).toEqual([]);
	});
});
