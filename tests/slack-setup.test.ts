import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSlackApi } from "../src/bun/slack-api";
import { SLACK_ROTATE_BEFORE_MS, createSlackSetup } from "../src/bun/slack-setup";
import { createSecretKeeper } from "../src/bun/secret-store";
import { type SlackTokens, createSlackTokens } from "../src/bun/slack-tokens";
import { fakeKeyring } from "./support/keyring";
import { createRepositoryTurns } from "../src/bun/repository-turns";
import { type BotApprovals, type BotList, type BotSettings, botApproval, withBotApproval } from "../src/shared/bots";
import { SLACK_APP_TOKEN_WRONG, SLACK_BOT_TOKEN_WRONG, SLACK_CONFIG_REFUSED, type SlackMode } from "../src/shared/slack";

const BOT = "security-bot";
const TEAM = "T0123ABCDE";
const ME = "U0123ABCDE";
const APP = "A0456KLMNP";
const WORKFLOW = "b".repeat(64);
// Tokens shaped as Slack's, put together here so no file holds one that a secret scanner would take for real.
// No message or log line may hold any of them.
const token = (kind: string, rest: string) => `${kind}-${rest}`;
const BOT_TOKEN = token("xoxb", "1111-2222-secretbot");
const APP_TOKEN = token("xapp", `1-${APP}-3333-secretapp`);
const USER_TOKEN = token("xoxp", "4444-5555-secretuser");
const CONFIG = { configToken: token("xoxe.xoxp", "1-secretaccess"), refreshToken: token("xoxe", "1-secretrefresh") };
const RENEWED = token("xoxe.xoxp", "1-secretrenewed");

const FILE = [
	"---",
	"level: start            # how far it goes",
	"trigger:",
	"  label: bot:security   # the label it watches",
	"slack:                  # how the bot behaves in Slack",
	"  mode: issue           # issue | answer",
	"  callers:              # who may call the bot",
	"    - U012ABCDE",
	"---",
	"You fix security findings. Start with a failing test.",
	"",
].join("\n");

let folder: string;
let repository: string;
let botFile: string;
let tokens: SlackTokens;
let approvals: BotApprovals;
let now: number;
let asked: string[];
let sent: string[];
/** The bot's `slack.mode` as Timber lists it. */
let mode: SlackMode;
let answers: Record<string, unknown>;
let timberReads: (text: string) => boolean;
let logged: string[];
let spies: { mockRestore(): void }[];

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** Timber's list as it would read the bot file now: valid unless `timberReads` says otherwise. */
async function listBots(): Promise<BotList> {
	const bytes = readFileSync(botFile);
	const text = bytes.toString("utf8");
	const digest = createHash("sha256").update(bytes).digest("hex");
	const base = { name: BOT, path: botFile, digest, workflowDigest: WORKFLOW, on: true, approval: botApproval(approvals, repository, BOT, digest, WORKFLOW) };
	return timberReads(text)
		? { state: "listed", slack: true, bots: [{ ...base, settings: { name: BOT, slack: { mode } } as BotSettings, error: null }] }
		: { state: "listed", slack: true, bots: [{ ...base, settings: null, error: "slack.app is not an app ID." }] };
}

function setup() {
	return createSlackSetup({
		tokens, isListed: async path => path === repository, listBots, turns: createRepositoryTurns(), now: () => now,
		approvals: async () => approvals,
		approve: async (path, bot, digests) => { approvals = withBotApproval(approvals, path, bot, digests); },
		api: createSlackApi({
			fetch: async (url, init) => {
				const method = new URL(url).pathname.replace("/api/", "");
				asked.push(method);
				sent.push(String(init?.body ?? ""));
				return new Response(JSON.stringify(answers[method] ?? { ok: false, error: "unknown_method" }));
			},
		}),
	});
}

/** Every message the user or the log could see must hold no token. */
function expectNoToken(...texts: string[]) {
	for (const text of [...texts, ...logged]) expect(text).not.toMatch(/xox|xapp|secret/u);
}

beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "timber-app-slack-setup-"));
	repository = join(folder, "repository");
	mkdirSync(join(repository, ".timber", "bots"), { recursive: true });
	botFile = join(repository, ".timber", "bots", `${BOT}.md`);
	writeFileSync(botFile, FILE);
	tokens = createSlackTokens(join(folder, "settings", "slack-tokens.json"));
	approvals = {};
	now = 1_000_000_000;
	asked = [];
	sent = [];
	mode = "issue";
	timberReads = () => true;
	answers = {
		"tooling.tokens.rotate": { ok: true, token: RENEWED, refresh_token: token("xoxe", "1-secretrenewedrefresh"), team_id: TEAM, user_id: ME, iat: 1, exp: (now + 12 * 3_600_000) / 1000 },
		"apps.manifest.create": { ok: true, app_id: APP },
		"auth.test": { ok: true, team_id: TEAM, team: "Example", user_id: "U0BOTUSER1", bot_id: "B0123ABCDE" },
		"bots.info": { ok: true, bot: { id: "B0123ABCDE", app_id: APP } },
		"apps.connections.open": { ok: true, url: "wss://wss.example.slack.com/link" },
		"users.info": { ok: true, user: { id: ME, name: "sam", profile: { display_name: "Sam" } } },
	};
	logged = [];
	spies = (["log", "warn", "error", "info", "debug"] as const).map(level => spyOn(console, level).mockImplementation((...parts: unknown[]) => { logged.push(parts.map(String).join(" ")); }));
});
afterEach(() => {
	for (const spy of spies) spy.mockRestore();
	rmSync(folder, { recursive: true, force: true });
});

/** Save a workspace's configuration token that expires in `inMs`. */
function saveWorkspace(inMs: number) {
	tokens.setWorkspace(TEAM, { team: TEAM, user: ME, configToken: token("xoxe.xoxp", "1-secretsaved"), refreshToken: token("xoxe", "1-secretsavedrefresh"), expiresAt: now + inMs, savedAt: now });
}

describe("Connect Slack, start", () => {
	test("with no configuration token saved, asks for one", async () => {
		expect(await setup().start(repository, BOT)).toEqual({ outcome: "needs-config" });
		expect(asked).toEqual([]);
	});

	test("with pasted tokens, renews them at once, saves them, and makes the app", async () => {
		expect(await setup().start(repository, BOT, CONFIG)).toEqual({ outcome: "created", app: APP, settingsUrl: `https://api.slack.com/apps/${APP}` });
		expect(asked).toEqual(["tooling.tokens.rotate", "apps.manifest.create"]);
		expect(tokens.workspace(TEAM)?.configToken).toBe(RENEWED);
		expect(tokens.held(repository, BOT)).toEqual({ app: APP, owner: null, connected: false, posts: false });
		expect((await setup().state(repository, BOT, null, null)).state).toBe("connecting");
	});

	test("renews a saved token that expires within 10 minutes, and not one that expires later", async () => {
		saveWorkspace(SLACK_ROTATE_BEFORE_MS - 60_000);
		await setup().start(repository, BOT);
		expect(asked).toEqual(["tooling.tokens.rotate", "apps.manifest.create"]);
		tokens.setBot(repository, BOT, null);
		asked = [];
		saveWorkspace(SLACK_ROTATE_BEFORE_MS + 60_000);
		await setup().start(repository, BOT);
		expect(asked).toEqual(["apps.manifest.create"]);
	});

	test("a configuration token Slack refuses is forgotten, so the next start asks for a new one", async () => {
		saveWorkspace(3_600_000);
		answers["apps.manifest.create"] = { ok: false, error: "invalid_auth" };
		const result = await setup().start(repository, BOT);
		expect(result).toEqual({ outcome: "failed", message: "The configuration token was refused. Make a new one." });
		expect(SLACK_CONFIG_REFUSED).toBe("The configuration token was refused. Make a new one.");
		expect(tokens.workspace(TEAM)).toBeNull();
		expect(await setup().start(repository, BOT)).toEqual({ outcome: "needs-config" });
		expectNoToken(JSON.stringify(result));
	});

	test("a bot Timber cannot read, or whose file has no slack block, gets no app", async () => {
		saveWorkspace(3_600_000);
		timberReads = () => false;
		expect(await setup().start(repository, BOT)).toEqual({ outcome: "failed", message: `${BOT} cannot be used: slack.app is not an app ID.` });
		timberReads = () => true;
		writeFileSync(botFile, "---\nlevel: start\n---\nhi\n");
		expect(await setup().start(repository, BOT)).toMatchObject({ outcome: "failed", message: expect.stringContaining("no slack block") });
		expect(asked).toEqual([]);
	});

	test("a file naming another person's app is refused", async () => {
		saveWorkspace(3_600_000);
		writeFileSync(botFile, FILE.replace("  callers:", "  app: A0999ZZZZZ\n  owner: U0999ZZZZZ\n  callers:"));
		expect(await setup().start(repository, BOT)).toMatchObject({ outcome: "failed", message: expect.stringContaining("owner's machine") });
		expect((await setup().state(repository, BOT, "A0999ZZZZZ", "U0999ZZZZZ")).state).toBe("owned-elsewhere");
		expect(asked).toEqual([]);
	});
});

describe("Connect Slack, finish", () => {
	async function started() {
		saveWorkspace(3_600_000);
		await setup().start(repository, BOT);
		asked = [];
	}

	test("a token of the wrong kind fails naming which field, without the token", async () => {
		await started();
		const asBot = await setup().finish(repository, BOT, USER_TOKEN, APP_TOKEN);
		expect(asBot).toEqual({ outcome: "failed", message: SLACK_BOT_TOKEN_WRONG });
		expect(SLACK_BOT_TOKEN_WRONG).toContain("Bot User OAuth Token");
		const asApp = await setup().finish(repository, BOT, BOT_TOKEN, USER_TOKEN);
		expect(asApp).toEqual({ outcome: "failed", message: SLACK_APP_TOKEN_WRONG });
		expect(SLACK_APP_TOKEN_WRONG).toContain("app-level token");
		expect(asked).toEqual([]);
		expect(readFileSync(botFile, "utf8")).toBe(FILE);
		expectNoToken(JSON.stringify(asBot), JSON.stringify(asApp));
	});

	test("writes app and owner into the bot file, keeps its comments, approves the new digest, and keeps the tokens", async () => {
		await started();
		approvals = withBotApproval(approvals, repository, BOT, { digest: sha256(FILE), workflowDigest: WORKFLOW });
		const result = await setup().finish(repository, BOT, ` ${BOT_TOKEN} `, APP_TOKEN);
		expect(result).toEqual({ outcome: "connected", state: { state: "connected", reason: null, ownerName: "Sam" } });
		const written = readFileSync(botFile, "utf8");
		expect(written).toBe(FILE.replace("  mode: issue           # issue | answer\n", `  mode: issue           # issue | answer\n  app: ${APP}\n  owner: ${ME}\n`));
		expect(written).toContain("# how the bot behaves in Slack");
		expect(written).toContain("# who may call the bot");
		expect(botApproval(approvals, repository, BOT, sha256(written), WORKFLOW)).toBe("approved");
		expect(tokens.bot(repository, BOT)).toEqual({ app: APP, team: TEAM, user: ME, owner: ME, botToken: BOT_TOKEN, appToken: APP_TOKEN });
		expect(asked).toEqual(["auth.test", "bots.info", "apps.connections.open", "users.info"]);
		expect(readdirSync(join(repository, ".timber", "bots"))).toEqual([`${BOT}.md`]);
		expectNoToken(JSON.stringify(result));
	});

	test("a bot that was not approved stays unapproved", async () => {
		await started();
		await setup().finish(repository, BOT, BOT_TOKEN, APP_TOKEN);
		expect(botApproval(approvals, repository, BOT, sha256(readFileSync(botFile, "utf8")), WORKFLOW)).toBe("needs-approval");
	});

	test("a bot token of another app writes nothing", async () => {
		await started();
		answers["bots.info"] = { ok: true, bot: { id: "B0123ABCDE", app_id: "A0999ZZZZZ" } };
		const result = await setup().finish(repository, BOT, BOT_TOKEN, APP_TOKEN);
		expect(result).toMatchObject({ outcome: "failed", message: expect.stringContaining("another Slack app") });
		expect(readFileSync(botFile, "utf8")).toBe(FILE);
		expect(tokens.held(repository, BOT)?.connected).toBe(false);
	});

	test("a file Timber cannot read once written is put back", async () => {
		await started();
		timberReads = text => !text.includes(`app: ${APP}`);
		const result = await setup().finish(repository, BOT, BOT_TOKEN, APP_TOKEN);
		expect(result).toMatchObject({ outcome: "failed", message: expect.stringContaining("put back") });
		expect(readFileSync(botFile, "utf8")).toBe(FILE);
		expect(tokens.held(repository, BOT)?.connected).toBe(false);
	});

	test("Slack's refusal of a token is its reason, without the token", async () => {
		await started();
		answers["apps.connections.open"] = { ok: false, error: "invalid_auth" };
		const result = await setup().finish(repository, BOT, BOT_TOKEN, APP_TOKEN);
		expect(result).toEqual({ outcome: "failed", message: "Slack refused apps.connections.open: invalid_auth." });
		expectNoToken(JSON.stringify(result));
	});
});

describe("Connect Slack for a watch bot (issue 1553)", () => {
	const manifestSent = () => decodeURIComponent(sent[asked.indexOf("apps.manifest.create")]!.replaceAll("+", " "));
	const connected = async (watch: boolean) => (await setup().state(repository, BOT, APP, ME, watch)).state;

	test("makes an app that only posts, and connects with the bot token alone", async () => {
		mode = "watch";
		await setup().start(repository, BOT, CONFIG);
		expect(manifestSent()).toContain("\"socket_mode_enabled\":false");
		expect(manifestSent()).not.toContain("connections:write");
		expect(manifestSent()).not.toContain("app_mention");
		asked = [];
		expect(await setup().finish(repository, BOT, BOT_TOKEN, "")).toMatchObject({ outcome: "connected", state: { state: "connected" } });
		expect(asked).not.toContain("apps.connections.open");
		expect(tokens.bot(repository, BOT)).toMatchObject({ botToken: BOT_TOKEN, appToken: null });
		expect(await connected(true)).toBe("connected");
		// Changed to an issue bot, it lacks the token that hears Slack.
		expect(await connected(false)).toBe("not-connected");
	});

	test("an issue bot still needs its app-level token, however empty the field", async () => {
		await setup().start(repository, BOT, CONFIG);
		expect(manifestSent()).toContain("\"socket_mode_enabled\":true");
		expect(await setup().finish(repository, BOT, BOT_TOKEN, "")).toEqual({ outcome: "failed", message: SLACK_APP_TOKEN_WRONG });
		expect(tokens.bot(repository, BOT)?.botToken).toBeNull();
	});
});

describe("Connect Slack, one step at a time", () => {
	test("two starts at once make one app", async () => {
		saveWorkspace(3_600_000);
		const both = setup();
		const [first, second] = await Promise.all([both.start(repository, BOT), both.start(repository, BOT)]);
		expect(first).toEqual(second);
		expect(asked.filter(method => method === "apps.manifest.create")).toEqual(["apps.manifest.create"]);
	});

	test("a teammate's app pulled in between start and finish is never overwritten", async () => {
		saveWorkspace(3_600_000);
		await setup().start(repository, BOT);
		const pulled = FILE.replace("  callers:", "  app: A0999ZZZZZ\n  owner: U0999ZZZZZ\n  callers:");
		writeFileSync(botFile, pulled);
		expect(await setup().finish(repository, BOT, BOT_TOKEN, APP_TOKEN)).toMatchObject({ outcome: "failed", message: expect.stringContaining("names another Slack app") });
		expect(readFileSync(botFile, "utf8")).toBe(pulled);
	});

	test("a file that is not UTF-8 is never written", async () => {
		saveWorkspace(3_600_000);
		await setup().start(repository, BOT);
		const bytes = Buffer.concat([Buffer.from(FILE), Buffer.from([0xff, 0xfe])]);
		writeFileSync(botFile, bytes);
		expect(await setup().finish(repository, BOT, BOT_TOKEN, APP_TOKEN)).toMatchObject({ outcome: "failed", message: expect.stringContaining("not UTF-8") });
		expect(readFileSync(botFile).equals(bytes)).toBe(true);
	});

	test("an unreadable tokens file is named, and pasting configuration tokens starts over", async () => {
		const path = join(folder, "settings", "slack-tokens.json");
		mkdirSync(join(folder, "settings"), { recursive: true });
		writeFileSync(path, "{ not json");
		tokens = createSlackTokens(path);
		expect(await setup().start(repository, BOT)).toMatchObject({ outcome: "failed", message: expect.stringContaining("Paste the configuration tokens to start over.") });
		expect(await setup().start(repository, BOT, CONFIG)).toMatchObject({ outcome: "created", app: APP });
		expect(tokens.problem()).toBeNull();
	});
});

describe("tokens in a keyring that does not give them (issue 1154)", () => {
	test("Connect asks Slack for nothing, and neither finishing nor Disconnect says it did anything", async () => {
		const path = join(folder, "settings", "slack-tokens.json");
		const ring = fakeKeyring();
		tokens = createSlackTokens(path, createSecretKeeper(ring));
		saveWorkspace(3_600_000);
		await setup().start(repository, BOT);
		await setup().finish(repository, BOT, BOT_TOKEN, APP_TOKEN);
		await tokens.secrets.settled();
		ring.mode = "locked";
		tokens = createSlackTokens(path, createSecretKeeper(ring));
		await tokens.secrets.load();
		asked = [];
		const refused = { outcome: "failed", message: expect.stringContaining("did not give them") };
		expect(await setup().start(repository, BOT)).toMatchObject(refused);
		expect(await setup().start(repository, BOT, CONFIG)).toMatchObject(refused);
		expect(await setup().finish(repository, BOT, BOT_TOKEN, APP_TOKEN)).toMatchObject(refused);
		expect(await setup().disconnect(repository, BOT)).toMatchObject(refused);
		expect(asked).toEqual([]);
		expect(ring.entries.size).toBe(4);
	});
});

describe("Disconnect", () => {
	test("twice forgets the app, so the next Connect makes a new one", async () => {
		saveWorkspace(3_600_000);
		await setup().start(repository, BOT);
		await setup().disconnect(repository, BOT);
		expect(tokens.bot(repository, BOT)).toBeNull();
		asked = [];
		await setup().start(repository, BOT);
		expect(asked).toEqual(["apps.manifest.create"]);
	});


	test("forgets the tokens and keeps the app, which the next Connect uses again", async () => {
		saveWorkspace(3_600_000);
		await setup().start(repository, BOT);
		await setup().finish(repository, BOT, BOT_TOKEN, APP_TOKEN);
		expect(await setup().disconnect(repository, BOT)).toEqual({ outcome: "disconnected" });
		expect(tokens.bot(repository, BOT)).toEqual({ app: APP, team: TEAM, user: ME, owner: ME, botToken: null, appToken: null });
		expect((await setup().state(repository, BOT, APP, ME)).state).toBe("not-connected");
		asked = [];
		expect(await setup().start(repository, BOT)).toMatchObject({ outcome: "created", app: APP });
		expect(asked).toEqual([]);
		expect(readFileSync(join(folder, "settings", "slack-tokens.json"), "utf8")).not.toContain("secretbot");
	});
});

describe("the Callers picker", () => {
	async function connected() {
		saveWorkspace(3_600_000);
		await setup().start(repository, BOT);
		await setup().finish(repository, BOT, BOT_TOKEN, APP_TOKEN);
		asked = [];
	}
	const person = (id: string, name: string, more: Record<string, unknown> = {}) => ({ id, name, profile: { display_name: "" }, ...more });

	test("lists the workspace's people by name with the bot's token, leaving out deleted members, bots, and Slackbot", async () => {
		await connected();
		answers["users.list"] = { ok: true, members: [
			person("U0222BBBBB", "zed", { real_name: "Zed Doe" }), person("U0111AAAAA", "amy", { profile: { display_name: "Amy" }, real_name: "Amy Pond" }),
			person("U0333CCCCC", "gone", { deleted: true }), person("U0444DDDDD", "helper", { is_bot: true }), person("USLACKBOT", "slackbot"),
		] };
		const result = await setup().members(repository, BOT);
		expect(result).toEqual({ outcome: "listed", cut: false, people: [{ id: "U0111AAAAA", name: "Amy", realName: "Amy Pond" }, { id: "U0222BBBBB", name: "Zed Doe", realName: null }] });
		expect(asked).toEqual(["users.list"]);
		expectNoToken(JSON.stringify(result));
	});

	test("reads at most ten pages and says there were more; Slack's refusal is the failure", async () => {
		await connected();
		answers["users.list"] = { ok: true, members: [person("U0111AAAAA", "amy")], response_metadata: { next_cursor: "more" } };
		expect(await setup().members(repository, BOT)).toMatchObject({ outcome: "listed", cut: true });
		expect(asked).toEqual(Array(10).fill("users.list"));
		answers["users.list"] = { ok: false, error: "ratelimited" };
		expect(await setup().members(repository, BOT)).toEqual({ outcome: "failed", message: "Slack asked to wait before users.list again. Try again in a minute." });
	});

	test("only for a bot connected on this machine", async () => {
		const result = await setup().members(repository, BOT);
		expect(result).toMatchObject({ outcome: "failed", message: expect.stringContaining("not connected to Slack on this machine") });
		expect(await setup().addCallers(repository, BOT, ["U0111AAAAA"])).toMatchObject({ outcome: "failed" });
		expect(asked).toEqual([]);
		expect(readFileSync(botFile, "utf8")).toBe(FILE);
	});

	test("adds callers to the bot file, keeping its comments, and approves the new digest when the old one was approved", async () => {
		await connected();
		const before = readFileSync(botFile, "utf8");
		approvals = withBotApproval(approvals, repository, BOT, { digest: sha256(before), workflowDigest: WORKFLOW });
		expect(await setup().addCallers(repository, BOT, ["U0111AAAAA", "U012ABCDE"])).toEqual({ outcome: "added" });
		const written = readFileSync(botFile, "utf8");
		expect(written).toBe(before.replace("    - U012ABCDE\n", "    - U012ABCDE\n    - U0111AAAAA\n"));
		expect(botApproval(approvals, repository, BOT, sha256(written), WORKFLOW)).toBe("approved");
	});

	test("a file that was not approved stays so, and one Timber cannot read is put back", async () => {
		await connected();
		const before = readFileSync(botFile, "utf8");
		expect(await setup().addCallers(repository, BOT, ["U0111AAAAA"])).toEqual({ outcome: "added" });
		expect(botApproval(approvals, repository, BOT, sha256(readFileSync(botFile, "utf8")), WORKFLOW)).not.toBe("approved");
		writeFileSync(botFile, before);
		timberReads = text => !text.includes("U0222BBBBB");
		const result = await setup().addCallers(repository, BOT, ["U0222BBBBB"]);
		expect(result).toMatchObject({ outcome: "failed", message: expect.stringContaining("so the file was put back") });
		expect(readFileSync(botFile, "utf8")).toBe(before);
	});

	test("refuses callers written another way, naming how to write them", async () => {
		await connected();
		const flow = readFileSync(botFile, "utf8").replace("  callers:              # who may call the bot\n    - U012ABCDE", "  callers: [U012ABCDE]");
		writeFileSync(botFile, flow);
		expect(await setup().addCallers(repository, BOT, ["U0111AAAAA"])).toMatchObject({ outcome: "failed", message: expect.stringContaining("one per line") });
		expect(readFileSync(botFile, "utf8")).toBe(flow);
	});
});

describe("the mock engine", () => {
	test("goes from needs-config to created to connected, and fails with Slack's reason", async () => {
		const { createMockSlack } = await import("../src/mainview/engine/mock-slack");
		const slack = createMockSlack();
		expect(await slack.slackConnectStart("/work/app", BOT)).toEqual({ outcome: "needs-config" });
		const created = await slack.slackConnectStart("/work/app", BOT, CONFIG);
		expect(created).toMatchObject({ outcome: "created", settingsUrl: expect.stringContaining("https://api.slack.com/apps/") });
		expect((await slack.slackState("/work/app", BOT, null, null)).state).toBe("connecting");
		expect(await slack.slackConnectFinish("/work/app", BOT, USER_TOKEN, APP_TOKEN)).toEqual({ outcome: "failed", message: SLACK_BOT_TOKEN_WRONG });
		slack.failSlackStep("finish", "Slack refused apps.connections.open: invalid_auth.");
		expect(await slack.slackConnectFinish("/work/app", BOT, BOT_TOKEN, APP_TOKEN)).toEqual({ outcome: "failed", message: "Slack refused apps.connections.open: invalid_auth." });
		slack.failSlackStep("finish", null);
		expect(await slack.slackConnectFinish("/work/app", BOT, BOT_TOKEN, APP_TOKEN)).toMatchObject({ outcome: "connected", state: { state: "connected" } });
		await slack.slackDisconnect("/work/app", BOT);
		expect((await slack.slackState("/work/app", BOT, null, null)).state).toBe("not-connected");
		expect(JSON.stringify(slack.slackCalls())).not.toMatch(/xox|xapp|secret/u);
	});
});
