import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSlackAnswers, withAnswerModes } from "../src/bun/slack-answer";
import type { AgentSetting } from "../src/shared/agent";
import { agentById } from "../src/shared/agent-registry";
import {
	SLACK_ANSWER_CUT, SLACK_ANSWER_FAILED, SLACK_ANSWER_LATE, SLACK_ANSWER_LIMIT, type ThreadLine, answerEnvironment, answerPrompt, cutAnswer, holdsSlackToken, noAnswerMode, noWatchAgentMode,
} from "../src/shared/slack-answer";
import type { BotList, BotSettings, ListedBot } from "../src/shared/bots";
import type { SlackCall } from "../src/shared/slack-events";
import { windows } from "./support/runtime";

// Built so this file never holds a token kind literally, as src/shared/slack.ts does.
const BOT_TOKEN = `${["xo", "xb-"].join("")}1-2-secret`;
const APP_TOKEN = `${["xa", "pp-"].join("")}1-A0123456789-3-secret`;

describe("the prompt and the reply", () => {
	test("the bot's body, then the thread oldest first, one name and text per line, then the question", () => {
		const prompt = answerPrompt("Answer about the build.\n", [{ who: "Ada", text: "Is CI red?" }, { who: "helper", text: "It was yesterday." }], "Why?");
		// The body exactly as Timber gave it, as an issue's prompt sends it.
		expect(prompt).toBe("Answer about the build.\n\n\nAda: Is CI red?\nhelper: It was yesterday.\n\nWhy?");
		expect(answerPrompt("  ", [], "Why?")).toBe("Why?");
	});

	test("an answer up to 3,900 characters is posted whole, with its mentions", () => {
		const whole = `<@U0123456789> ${"a".repeat(SLACK_ANSWER_LIMIT - 15)}`;
		expect(whole.length).toBe(SLACK_ANSWER_LIMIT);
		expect(cutAnswer(whole)).toBe(whole);
	});

	test("a longer one is cut to 3,900 with the note, never in the middle of a character", () => {
		const cut = cutAnswer(`<@U0123456789> ${"b".repeat(5000)}`);
		expect(cut.length).toBeLessThanOrEqual(SLACK_ANSWER_LIMIT);
		expect(cut.startsWith("<@U0123456789> bbb")).toBe(true);
		expect(cut.endsWith(`\n\n${SLACK_ANSWER_CUT}`)).toBe(true);
		const emoji = cutAnswer("😀".repeat(3000));
		expect(emoji.length).toBeLessThanOrEqual(SLACK_ANSWER_LIMIT);
		expect(emoji).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u);
	});

	test("a cut never ends inside a mention, and an answer never notifies a whole channel", () => {
		const limit = SLACK_ANSWER_LIMIT - SLACK_ANSWER_CUT.length - 2;
		const cut = cutAnswer(`${"d".repeat(limit - 5)}<@U0123456789> and more ${"e".repeat(200)}`);
		expect(cut).toBe(`${"d".repeat(limit - 5)}\n\n${SLACK_ANSWER_CUT}`);
		expect(cutAnswer("Ask <!channel>, <!here|here>, <!everyone>, <!subteam^S0123456789|@devs>, or <!subteam^S0123456789>; <@U0123456789> knows."))
			.toBe("Ask @channel, @here, @everyone, @devs, or @group; <@U0123456789> knows.");
		// A `<` that starts no mention or link is text, and stays.
		const compared = cutAnswer(`${"f".repeat(limit - 10)} a < b ${"g".repeat(200)}`);
		expect(compared.startsWith(`${"f".repeat(limit - 10)} a < b`)).toBe(true);
		expect(holdsSlackToken(`it is ${BOT_TOKEN}`)).toBe(true);
		expect(holdsSlackToken("nothing here")).toBe(false);
	});

	test("the environment keeps no Slack variable and no token", () => {
		const env = answerEnvironment({ PATH: "/bin", SLACK_BOT_TOKEN: "x", my_slack_hook: "y", HIDDEN: BOT_TOKEN, ALSO: `Bearer ${APP_TOKEN}`, HOME: "/home/me" });
		expect(env).toEqual({ PATH: "/bin", HOME: "/home/me" });
	});

	test("the registry's answer recipes: Claude Code's, checked by hand, and not Codex's or Cursor's", () => {
		expect(agentById("claude").answer?.arguments).toEqual(["-p", "--tools", "Read,Grep,Glob", "--restricted", "--strict-mcp-config", "--no-session-persistence"]);
		expect(agentById("codex").answer).toBeNull();
		expect(agentById("cursor").answer).toBeNull();
		expect(noAnswerMode("Cursor CLI")).toBe("Cursor CLI cannot answer from Slack: it has no read-only mode Timber knows");
	});
});

/*
 * A stand-in for an agent: a Bun script named `claude` that writes what it was
 * given (its arguments, folder, environment, input, and when it ran) to a
 * file beside it, then does what the file `behavior` beside it says.
 */
const FAKE_AGENT = `#!/usr/bin/env bun
const { appendFileSync, readFileSync } = require("node:fs");
const { dirname, join } = require("node:path");
const here = dirname(process.argv[1]);
const started = Date.now();
const input = await Bun.stdin.text();
const behavior = readFileSync(join(here, "behavior"), "utf8");
if (behavior === "sleep") await Bun.sleep(60_000);
if (behavior.startsWith("pause")) await Bun.sleep(300);
appendFileSync(join(here, "runs"), JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), env: process.env, input, started, ended: Date.now() }) + "\\n");
if (behavior === "fail") process.exit(3);
if (behavior === "big") process.stdout.write("h".repeat(300 * 1024));
process.stdout.write(behavior.startsWith("pause") ? "answer " + input.split("\\n").at(-1) : behavior.slice("answer:".length));
`;

interface Run {
	args: string[];
	cwd: string;
	env: Record<string, string>;
	input: string;
	started: number;
	ended: number;
}

describe.skipIf(windows)("answering a call", () => {
	let root: string;
	let bin: string;
	let repository: string;
	const CLAUDE: AgentSetting = { name: "Claude Code", command: "claude --dangerously-skip-permissions --model opus" };
	const CURSOR: AgentSetting = { name: "Cursor CLI", command: "cursor-agent --force" };

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-slack-answer-")));
		bin = join(root, "bin");
		repository = join(root, "repository");
		mkdirSync(bin);
		mkdirSync(repository);
		for (const name of ["claude", "cursor-agent", "wrapper"]) {
			writeFileSync(join(bin, name), FAKE_AGENT);
			chmodSync(join(bin, name), 0o755);
		}
	});
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	const runs = (): Run[] => {
		try {
			return readFileSync(join(bin, "runs"), "utf8").trim().split("\n").map(line => JSON.parse(line) as Run);
		} catch {
			return [];
		}
	};
	const behave = (behavior: string) => {
		writeFileSync(join(bin, "behavior"), behavior);
		rmSync(join(bin, "runs"), { force: true });
	};
	const call = (text: string, ts = "1700000002.000100"): SlackCall => ({ repository, bot: "helper", mode: "answer", caller: "U0123456789", channel: "C0123456789", ts, threadTs: "1700000001.000100", text, permalink: null, teammate: false });

	function answers(extra: { agents?: AgentSetting[]; timeoutMilliseconds?: number; listed?: boolean; thread?: () => Promise<ThreadLine[] | null>; failFirstReply?: boolean } = {}) {
		const replies: string[] = [];
		let replied = 0;
		const answering = createSlackAnswers({
			isListed: async () => extra.listed ?? true,
			agents: async () => extra.agents ?? [CLAUDE],
			locate: agent => ({ state: "found", path: join(bin, agent.command.split(" ")[0]!) }),
			repositoryAgent: async () => null,
			thread: extra.thread ?? (async () => [{ who: "Ada", text: "Is CI red?" }]),
			reply: async (_, text) => {
				replied += 1;
				if (extra.failFirstReply && replied === 1) throw new Error("Slack is gone");
				replies.push(text);
				return { outcome: "posted", ts: "1" };
			},
			environment: { PATH: process.env.PATH, HOME: process.env.HOME, SLACK_APP_TOKEN: APP_TOKEN, SLACK_SIGNING: "s", TIMBER_KEEP: "kept", PASTED: BOT_TOKEN },
			...extra.timeoutMilliseconds === undefined ? {} : { timeoutMilliseconds: extra.timeoutMilliseconds },
			log: () => {},
		});
		return { answering, replies };
	}

	test("runs the registry's arguments in the primary checkout, none of the saved row's, with the prompt on its input", async () => {
		behave("answer:It is green now.");
		const { answering, replies } = answers();
		await answering.answer(call("Why?"), { agent: null, instructions: "Answer about the build." });
		expect(replies).toEqual(["It is green now."]);
		const [run] = runs();
		expect(run!.args).toEqual([...agentById("claude").answer!.arguments]);
		expect(run!.args).not.toContain("--dangerously-skip-permissions");
		expect(run!.args).not.toContain("opus");
		expect(run!.cwd).toBe(repository);
		expect(run!.input).toBe("Answer about the build.\n\nAda: Is CI red?\n\nWhy?");
	});

	test("its environment holds no Slack variable and no token", async () => {
		behave("answer:ok");
		const { answering } = answers();
		await answering.answer(call("Why?"), { agent: null, instructions: "" });
		const { env } = runs()[0]!;
		expect(env.TIMBER_KEEP).toBe("kept");
		expect(Object.keys(env).filter(name => /slack/iu.test(name))).toEqual([]);
		const values = Object.values(env).join("\n");
		expect(values).not.toContain(BOT_TOKEN);
		expect(values).not.toContain(APP_TOKEN);
	});

	test("an answer over 3,900 characters is cut with the note", async () => {
		behave(`answer:${"c".repeat(5000)}`);
		const { answering, replies } = answers();
		await answering.answer(call("Why?"), { agent: null, instructions: "" });
		expect(replies[0]!.length).toBeLessThanOrEqual(SLACK_ANSWER_LIMIT);
		expect(replies[0]!.endsWith(SLACK_ANSWER_CUT)).toBe(true);
	});

	test("an agent past its time is stopped, and the thread hears so", async () => {
		behave("sleep");
		const { answering, replies } = answers({ timeoutMilliseconds: 500 });
		await answering.answer(call("Why?"), { agent: null, instructions: "" });
		expect(replies).toEqual([SLACK_ANSWER_LATE]);
	});

	test("two calls to one bot run one after the other, in order", async () => {
		behave("pause");
		const { answering, replies } = answers();
		await Promise.all([answering.answer(call("first", "1700000002.000100"), { agent: null, instructions: "" }), answering.answer(call("second", "1700000003.000100"), { agent: null, instructions: "" })]);
		expect(replies).toEqual(["answer first", "answer second"]);
		const [one, two] = runs();
		expect(two!.started).toBeGreaterThanOrEqual(one!.ended);
	});

	test("an agent that fails says only that it could not answer", async () => {
		behave("fail");
		const { answering, replies } = answers();
		await answering.answer(call("Why?"), { agent: null, instructions: "" });
		expect(replies).toEqual([SLACK_ANSWER_FAILED]);
	});

	test("an agent with no read-only mode is never run", async () => {
		behave("answer:should not run");
		const { answering, replies } = answers({ agents: [CURSOR] });
		await answering.answer(call("Why?"), { agent: "Cursor CLI", instructions: "" });
		expect(replies).toEqual([noAnswerMode("Cursor CLI")]);
		expect(runs()).toEqual([]);
	});

	test("an agent the bot names that is not saved runs nothing", async () => {
		behave("answer:should not run");
		const { answering, replies } = answers();
		await answering.answer(call("Why?"), { agent: "Gone", instructions: "" });
		expect(replies).toEqual([SLACK_ANSWER_FAILED]);
		expect(runs()).toEqual([]);
	});

	test("a reply that throws does not stop the bot's next answer", async () => {
		behave("pause");
		const { answering, replies } = answers({ failFirstReply: true });
		await Promise.all([answering.answer(call("first", "1700000002.000100"), { agent: null, instructions: "" }), answering.answer(call("second", "1700000003.000100"), { agent: null, instructions: "" })]);
		expect(replies).toEqual(["answer second"]);
	});

	test("a bot that stopped listening while its call waited, or a repository left out of the list, runs and posts nothing", async () => {
		behave("answer:should not run");
		for (const extra of [{ thread: async () => null }, { listed: false }]) {
			const { answering, replies } = answers(extra);
			await answering.answer(call("Why?"), { agent: null, instructions: "" });
			expect(replies).toEqual([]);
		}
		expect(runs()).toEqual([]);
	});

	test("an answer that looks like it holds a token is not posted", async () => {
		behave(`answer:here it is: ${APP_TOKEN}`);
		const { answering, replies } = answers();
		await answering.answer(call("Why?"), { agent: null, instructions: "" });
		expect(replies).toEqual([SLACK_ANSWER_FAILED]);
	});

	test("an answer bot whose agent has no read-only mode is listed invalid, keeping its approval and switch; others stay", async () => {
		const bot = (name: string, agent: string | null, mode: "answer" | "issue"): ListedBot => ({
			name, path: `${repository}/.timber/bots/${name}.md`, digest: "a", workflowDigest: "b", error: null, approval: "approved", on: true,
			settings: { name, agent, instructions: "", slack: { mode, app: null, owner: null, channels: null, direct: true, callers: [] } } as unknown as BotSettings,
		});
		const list: BotList = { state: "listed", slack: true, bots: [bot("asker", "Cursor CLI", "answer"), bot("claude-asker", null, "answer"), bot("maker", "Cursor CLI", "issue"), bot("lost", "Gone", "answer")] };
		const agents = { agents: async () => [CLAUDE, CURSOR], locate: (agent: AgentSetting) => ({ state: "found" as const, path: join(bin, agent.command.split(" ")[0]!) }), repositoryAgent: async () => null };
		const marked = await withAnswerModes(repository, list, agents);
		expect(marked.state === "listed" && marked.bots.map(each => [each.name, each.settings === null ? each.error : "valid", each.approval, each.on])).toEqual([
			["asker", noAnswerMode("Cursor CLI"), "approved", true],
			["claude-asker", "valid", "approved", true],
			["maker", "valid", "approved", true],
			// Not saved: a call says why, so the file is not called invalid.
			["lost", "valid", "approved", true],
		]);
		// A list without an answer bot reads no agents.
		const plain: BotList = { state: "listed", slack: true, bots: [bot("maker", "Cursor CLI", "issue")] };
		expect(await withAnswerModes(repository, plain, { ...agents, agents: async () => { throw new Error("read"); } })).toBe(plain);
	});

	test("a watch bot with an agent job needs a read-only mode too, and one without such a job reads no agents", async () => {
		const watcher = (name: string, agent: boolean): ListedBot => ({
			name, path: `/bots/${name}.md`, digest: "d", workflowDigest: "w", error: null, on: true, approval: "approved",
			settings: { agent: "Cursor CLI", slack: { mode: "watch" }, watch: { timezone: "UTC", files: [], jobs: { daily: { agent } } } } as unknown as BotSettings,
		});
		const agents = { agents: async () => [CLAUDE, CURSOR], locate: (agent: AgentSetting) => ({ state: "found" as const, path: join(bin, agent.command.split(" ")[0]!) }), repositoryAgent: async () => null };
		const marked = await withAnswerModes(repository, { state: "listed", slack: true, bots: [watcher("judged", true), watcher("plain", false)] }, agents);
		expect(marked.state === "listed" && marked.bots.map(each => [each.name, each.settings === null ? each.error : "valid"])).toEqual([
			["judged", noWatchAgentMode("Cursor CLI")],
			["plain", "valid"],
		]);
		const plain: BotList = { state: "listed", slack: true, bots: [watcher("plain", false)] };
		expect(await withAnswerModes(repository, plain, { ...agents, agents: async () => { throw new Error("read"); } })).toBe(plain);
	});

	test("a thread that cannot be read leaves the question alone", async () => {
		behave("answer:ok");
		const { answering, replies } = answers({ thread: async () => { throw new Error("Slack refused conversations.replies"); } });
		await answering.answer(call("Why?"), { agent: null, instructions: "Body." });
		expect(replies).toEqual(["ok"]);
		expect(runs()[0]!.input).toBe("Body.\n\nWhy?");
	});

	test("an answer too long to keep whole is not posted", async () => {
		behave("big");
		const { answering, replies } = answers();
		await answering.answer(call("Why?"), { agent: null, instructions: "" });
		expect(replies).toEqual([SLACK_ANSWER_FAILED]);
	});

	test("a wrapper picked as Claude Code is not run, since it may not pass the read-only arguments on", async () => {
		behave("answer:should not run");
		const wrapped: AgentSetting = { name: "Wrapped", command: "wrapper", agent: "claude" };
		const { answering, replies } = answers({ agents: [wrapped] });
		await answering.answer(call("Why?"), { agent: "Wrapped", instructions: "" });
		expect(replies).toEqual([noAnswerMode("Wrapped")]);
		expect(runs()).toEqual([]);
	});

	test("stopAll kills an answer under way, and nothing is posted", async () => {
		behave("sleep");
		const { answering, replies } = answers();
		const answered = answering.answer(call("Why?"), { agent: null, instructions: "" });
		await Bun.sleep(300);
		answering.stopAll();
		await answered;
		expect(replies).toEqual([]);
	});

	test("after stopAll, a waiting answer runs nothing", async () => {
		behave("answer:late");
		const { answering, replies } = answers();
		answering.stopAll();
		await answering.answer(call("Why?"), { agent: null, instructions: "" });
		expect(replies).toEqual([]);
		expect(runs()).toEqual([]);
	});
});
