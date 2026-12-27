import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSignInReader } from "../src/bun/agent-sign-in";
import { createUsageReader } from "../src/bun/agent-usage";
import { locateAgent } from "../src/bun/find-executable";
import type { AgentSetting } from "../src/shared/agent";
import { USAGE_FLOOR_MILLISECONDS } from "../src/shared/agent-usage";
import { HANDOFF_VARIABLE } from "../src/shared/handoff";
import { STATUS_VARIABLE } from "../src/shared/status-hooks";
import { until, windows } from "./support/runtime";

const CLAUDE: AgentSetting = { name: "Claude Code", command: "claude" };
const CODEX: AgentSetting = { name: "Codex", command: "codex" };
const AGY: AgentSetting = { name: "Antigravity", command: "agy" };
const fixture = (name: string) => join(import.meta.dir, "fixtures", "agent-usage", name);

let root: string;

/*
 * Stand-ins for the agents' own executables, as shell scripts: each answers
 * its status command, and for its usage recipe reads what it is sent, prints
 * a recorded answer, then waits as the real clients do, until it is stopped.
 */
const RECORD = `echo "$*" >> "$OUT/runs"; env > "$OUT/env"; pwd > "$OUT/cwd"`;
const claudeScript = (answer: string, signedIn = true) => `
if [ "$1" = auth ]; then ${signedIn ? `echo '{"loggedIn":true}'` : `echo '{"loggedIn":false}'; exit 1`}; exit 0; fi
${RECORD}
read line; echo "$line" > "$OUT/stdin"
sleep 60 & echo $! > "$OUT/child"
cat '${fixture(answer)}'; wait`;
const codexScript = (answer: string, outcome = "reset") => `
if [ "$1" = login ]; then echo 'Logged in using ChatGPT' >&2; exit 0; fi
${RECORD}
while read line; do echo "$line" >> "$OUT/stdin"; case "$line" in *rateLimits/read*) if [ -f "$OUT/slow" ]; then sleep 30; fi; cat '${fixture(answer)}';; *rateLimitResetCredit/consume*) sleep 0.3; said=$(cat "$OUT/outcome" 2>/dev/null); echo '{"id":2,"result":{"outcome":"'"\${said:-${outcome}}"'"}}';; esac; done
echo ended > "$OUT/ended"`;

/* Antigravity CLI reads nothing, prints one line, and ends on its own, with the exit code given. */
const agyScript = (answer: string, { signedIn = true, exit = 0 }: { signedIn?: boolean; exit?: number } = {}) => `
if [ "$1" = login ]; then ${signedIn ? `echo 'Signed in as sam@example.com (Sample).'; exit 0` : `echo "Error: not signed in; run 'agy login' to sign in" >&2; exit 1`}; fi
${RECORD}
cat > "$OUT/stdin"
cat '${fixture(answer)}'
sleep 0.3; echo ended > "$OUT/ended"; exit ${exit}`;

function sample(name: string, scripts: Record<string, string>, initial: readonly AgentSetting[], { timeout, start = 1_000_000 }: { timeout?: number; start?: number } = {}) {
	const folder = join(root, name);
	const bin = join(folder, "bin");
	const temporaryRoot = join(folder, "tmp");
	for (const made of [bin, temporaryRoot]) mkdirSync(made, { recursive: true });
	for (const [executable, script] of Object.entries(scripts)) {
		const out = join(folder, executable);
		mkdirSync(out);
		writeFileSync(join(bin, executable), `#!/bin/sh\nOUT='${out}'\n${script}\n`);
		chmodSync(join(bin, executable), 0o755);
	}
	let agents = initial;
	let time = start;
	const locate = (agent: AgentSetting) => locateAgent(agent, bin, false);
	const environment = { ...process.env, HOME: "/home/sam", [HANDOFF_VARIABLE]: "/handoff", [STATUS_VARIABLE]: "/status" };
	const signIns = createSignInReader({ agents: async () => agents, locate, environment, temporaryRoot });
	const reader = createUsageReader({
		agents: async () => agents, locate, signIn: setting => signIns.readOne(setting), environment, temporaryRoot, now: () => time,
		...(timeout === undefined ? {} : { timeoutMilliseconds: timeout }),
	});
	return {
		reader,
		save: (next: readonly AgentSetting[]) => void (agents = next),
		pass: (milliseconds: number) => void (time += milliseconds),
		read: (executable: string, file: string) => readFileSync(join(folder, executable, file), "utf8"),
		/** Have a stand-in see a file from now on, as Codex's answer to a reset (`outcome`) or a slow read (`slow`). */
		tell: (executable: string, file: string, text = "") => writeFileSync(join(folder, executable, file), text),
		untell: (executable: string, file: string) => rmSync(join(folder, executable, file)),
		/** The idempotency keys the stand-in Codex was sent to use a reset, in order. */
		keys: () => readFileSync(join(folder, "codex", "stdin"), "utf8").trim().split("\n").map(line => JSON.parse(line) as { method?: string; params?: { idempotencyKey: string } })
			.flatMap(message => message.method === "account/rateLimitResetCredit/consume" ? [message.params!.idempotencyKey] : []),
		runs: (executable: string) => existsSync(join(folder, executable, "runs")) ? readFileSync(join(folder, executable, "runs"), "utf8").trim().split("\n") : [],
		left: () => readdirSync(temporaryRoot),
	};
}

async function gone(pid: number): Promise<boolean> {
	return until(() => {
		const state = Bun.spawnSync(["ps", "-o", "stat=", "-p", String(pid)]).stdout.toString().trim();
		return state === "" || state.startsWith("Z");
	});
}

// The stand-ins are shell scripts, and Windows has no process groups: not tried there.
describe.skipIf(windows)("asking the agents' own clients for their plan limits, with stand-ins", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-usage-test-")));
	});
	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("Claude Code with get_usage, Codex with its app server: the registry's arguments, an empty folder, stopped once answered", async () => {
		const s = sample("both", { claude: claudeScript("claude-get-usage.jsonl"), codex: codexScript("codex-rate-limits-plus.jsonl") }, [CLAUDE, CODEX]);
		const start = Date.now();
		const usage = await s.reader.read();
		expect(Date.now() - start).toBeLessThan(10_000);
		expect(usage.map(entry => [entry.setting.name, entry.agent, entry.readAt, entry.reading.state])).toEqual([["Claude Code", "claude", 1_000_000, "read"], ["Codex", "codex", 1_000_000, "read"]]);
		expect(s.runs("claude")).toEqual(["-p --tools  --restricted --safe-mode --strict-mcp-config --no-session-persistence --input-format stream-json --output-format stream-json --verbose"]);
		expect(JSON.parse(s.read("claude", "stdin"))).toEqual({ type: "control_request", request_id: "timber-usage", request: { subtype: "get_usage", skip_behaviors: true } });
		// Its as_of, of 2026, is after the stand-in's clock: ignored, so it reads from when it was read.
		expect(usage[0]?.stale).toBeUndefined();
		expect(s.runs("codex")).toEqual(["app-server"]);
		expect(s.read("codex", "stdin").trim().split("\n").map(line => JSON.parse(line).method)).toEqual(["initialize", "initialized", "account/rateLimits/read"]);
		// Stopped once it answered, with what it started.
		expect(await gone(Number(s.read("claude", "child")))).toBe(true);
		// What a client printed never leaves: the account's id is dropped.
		expect(JSON.stringify(usage)).not.toContain("00000000-0000-4000-8000-000000000000");
		expect(s.read("claude", "cwd").trim()).toStartWith(join(root, "both", "tmp", "timber-app-usage-"));
		const env = s.read("claude", "env").split("\n");
		expect(env.some(line => line.startsWith(`${HANDOFF_VARIABLE}=`) || line.startsWith(`${STATUS_VARIABLE}=`))).toBe(false);
		expect(s.left()).toEqual([]);
	}, 30_000);

	test("asked at most once in 5 minutes: the last reading is answered until then", async () => {
		const s = sample("floor", { claude: claudeScript("claude-get-usage.jsonl") }, [CLAUDE]);
		const first = await s.reader.read();
		s.pass(USAGE_FLOOR_MILLISECONDS - 1);
		expect(await s.reader.read()).toEqual(first);
		expect(s.runs("claude")).toHaveLength(1);
		s.pass(1);
		const later = await s.reader.read();
		expect(s.runs("claude")).toHaveLength(2);
		expect(later[0]?.readAt).toBe(1_000_000 + USAGE_FLOOR_MILLISECONDS);
	}, 30_000);

	test("Refresh asks again at once, whatever the 5 minutes; a read after it waits them again", async () => {
		const s = sample("fresh", { claude: claudeScript("claude-get-usage.jsonl") }, [CLAUDE]);
		await s.reader.read();
		s.pass(1_000);
		const fresh = await s.reader.read({ fresh: true });
		expect(s.runs("claude")).toHaveLength(2);
		expect(fresh[0]?.readAt).toBe(1_001_000);
		s.pass(1_000);
		expect(await s.reader.read()).toEqual(fresh);
		expect(s.runs("claude")).toHaveLength(2);
	}, 30_000);

	test("Claude Code's last numbers, 17 minutes old: read from its as_of and stale; the 5 minutes still count from the question", async () => {
		const s = sample("cached", { claude: claudeScript("claude-get-usage-cached.jsonl") }, [CLAUDE], { start: Date.parse("2026-12-05T21:08:25Z") });
		const first = await s.reader.read();
		expect(first.map(entry => [entry.readAt, entry.stale])).toEqual([[Date.parse("2026-12-05T20:51:25Z"), true]]);
		s.pass(USAGE_FLOOR_MILLISECONDS - 1);
		expect(await s.reader.read()).toEqual(first);
		expect(s.runs("claude")).toHaveLength(1);
		s.pass(1);
		await s.reader.read();
		expect(s.runs("claude")).toHaveLength(2);
		// Refresh asks at once, as before.
		await s.reader.read({ fresh: true });
		expect(s.runs("claude")).toHaveLength(3);
	}, 30_000);

	test("numbers a few seconds old read from their as_of and are not stale", async () => {
		const asOf = Date.parse("2026-12-05T22:54:44.917Z");
		const s = sample("recent", { claude: claudeScript("claude-get-usage-skip-behaviors.jsonl") }, [CLAUDE], { start: asOf + 14_000 });
		const usage = await s.reader.read();
		expect(usage.map(entry => [entry.readAt, entry.stale])).toEqual([[asOf, undefined]]);
	}, 30_000);

	test("a section's own Refresh asks only its account at once; a name no account has asks none", async () => {
		const s = sample("one", { claude: claudeScript("claude-get-usage.jsonl"), codex: codexScript("codex-rate-limits-plus.jsonl") }, [CLAUDE, CODEX]);
		await s.reader.read();
		s.pass(1_000);
		const usage = await s.reader.read({ fresh: true, name: "Codex" });
		expect([s.runs("claude").length, s.runs("codex").length]).toEqual([1, 2]);
		expect(usage.map(entry => [entry.setting.name, entry.readAt])).toEqual([["Claude Code", 1_000_000], ["Codex", 1_001_000]]);
		await s.reader.read({ fresh: true, name: "Renamed" });
		expect([s.runs("claude").length, s.runs("codex").length]).toEqual([1, 2]);
	}, 30_000);

	test("a reset runs Codex's own client with the attempt's key; a second ask shares it; the next read asks at once", async () => {
		const s = sample("reset", { codex: codexScript("codex-rate-limits-plus.jsonl") }, [CODEX]);
		const before = await s.reader.read();
		expect(before[0]?.reading).toHaveProperty("resets.available", 2);
		const [one, other] = await Promise.all([s.reader.useReset("Codex", "attempt-1"), s.reader.useReset("Codex", "attempt-2")]);
		expect([one, other]).toEqual(["reset", "reset"]);
		const consumed = s.read("codex", "stdin").trim().split("\n").map(line => JSON.parse(line)).filter(message => message.method === "account/rateLimitResetCredit/consume");
		expect(consumed).toEqual([{ id: 2, method: "account/rateLimitResetCredit/consume", params: { idempotencyKey: "attempt-1" } }]);
		expect(s.runs("codex")).toEqual(["app-server", "app-server"]);
		s.pass(1_000);
		await s.reader.read();
		expect(s.runs("codex")).toHaveLength(3);
		expect(s.left()).toEqual([]);
	}, 30_000);

	// Issue 1357: the window and a phone each make their own id for a press.
	test("an ask that shared another's reset is sent that key again, so a lost answer never uses a second reset", async () => {
		const s = sample("shared", { codex: codexScript("codex-rate-limits-plus.jsonl") }, [CODEX]);
		await Promise.all([s.reader.useReset("Codex", "window"), s.reader.useReset("Codex", "phone")]);
		expect(await s.reader.useReset("Codex", "phone")).toBe("reset");
		expect(s.keys()).toEqual(["window", "window"]);
	}, 30_000);

	test("while a reset got no answer the next is sent its key, whoever asks, and a late ask of an older press leaves it", async () => {
		const s = sample("unanswered", { codex: codexScript("codex-rate-limits-plus.jsonl") }, [CODEX]);
		await s.reader.useReset("Codex", "first");
		s.tell("codex", "outcome", "later");
		expect(await s.reader.useReset("Codex", "window")).toBe("failed");
		s.tell("codex", "outcome", "alreadyRedeemed");
		// An older press asked again keeps its own key, and does not settle the unanswered one.
		expect(await s.reader.useReset("Codex", "first")).toBe("already-redeemed");
		expect(await s.reader.useReset("Codex", "phone")).toBe("already-redeemed");
		// Answered, so the next press is its own; the phone's, asked again, sends what it sent before.
		await s.reader.useReset("Codex", "next");
		await s.reader.useReset("Codex", "phone");
		expect(s.keys()).toEqual(["first", "window", "first", "window", "next", "window"]);
	}, 30_000);

	test("a question begun before a reset keeps nothing: the next read asks again", async () => {
		const s = sample("overtaken", { codex: codexScript("codex-rate-limits-plus.jsonl") }, [CODEX]);
		await s.reader.read();
		s.tell("codex", "slow");
		s.pass(1_000);
		const before = s.reader.read({ fresh: true });
		await until(() => s.runs("codex").length === 2);
		await Bun.sleep(300);
		s.untell("codex", "slow");
		expect(await s.reader.useReset("Codex", "attempt")).toBe("reset");
		s.pass(1_000);
		const after = await s.reader.read({ fresh: true, name: "Codex" });
		expect(s.runs("codex")).toHaveLength(4);
		expect(after[0]?.readAt).toBe(1_002_000);
		await before;
		expect(await s.reader.read()).toEqual(after);
	}, 30_000);

	test("a reset Codex refuses leaves the 5 minutes; a row that has no resets or is not saved runs nothing", async () => {
		const s = sample("no-reset", { claude: claudeScript("claude-get-usage.jsonl"), codex: codexScript("codex-rate-limits-plus.jsonl", "nothingToReset") }, [CLAUDE, CODEX]);
		await s.reader.read();
		expect(await s.reader.useReset("Codex", "attempt-1")).toBe("nothing-to-reset");
		s.pass(1_000);
		await s.reader.read();
		expect(s.runs("codex")).toHaveLength(2);
		expect(await s.reader.useReset("Claude Code", "attempt-2")).toBe("failed");
		expect(await s.reader.useReset("Gone", "attempt-3")).toBe("failed");
		expect(s.runs("claude")).toHaveLength(1);
	}, 30_000);

	test("Dispatch reads a saved account's plan as a read does, for its row or a workflow's command (issue 1230)", async () => {
		const s = sample("plan", { claude: claudeScript("claude-get-usage.jsonl"), codex: codexScript("codex-rate-limits-plus.jsonl") }, [CLAUDE]);
		const plan = await s.reader.planFor({ name: "the ship workflow's agent", command: "claude /ship" });
		expect(plan).toMatchObject({ account: s.reader.accountFor(CLAUDE)!, name: "Claude Code", agent: "claude", reading: { state: "read" }, readAt: 1_000_000, stale: false });
		// The same 5 minutes as the readout's.
		await s.reader.read();
		expect((await s.reader.planFor(CLAUDE))?.readAt).toBe(1_000_000);
		expect(s.runs("claude")).toHaveLength(1);
		// An account no saved row has is never asked.
		expect(await s.reader.planFor(CODEX)).toBeNull();
		expect(await s.reader.planFor({ name: "Elsewhere", command: "claude", configFolder: "/home/sam/other" })).toBeNull();
		expect(s.runs("codex")).toEqual([]);
		expect(s.runs("claude")).toHaveLength(1);
	}, 30_000);

	test("a row with its limits off has no plan to read, and still says which account it is on (issue 1230)", async () => {
		const off: AgentSetting = { ...CLAUDE, planLimits: false };
		const s = sample("plan-off", { claude: claudeScript("claude-get-usage.jsonl") }, [off]);
		expect(await s.reader.planFor(off)).toBeNull();
		expect(s.runs("claude")).toEqual([]);
		expect(s.reader.accountFor(off)).toBe(s.reader.accountFor(CLAUDE)!);
		expect(s.reader.accountFor({ name: "Gone", command: "not-there" })).toBeNull();
	}, 30_000);

	test("a question that answers nothing leaves Dispatch the last numbers, as stale (issue 1230)", async () => {
		const once = `if [ -f "$OUT/runs" ] && [ "$1" != auth ]; then ${RECORD}; exit 1; fi`;
		const s = sample("plan-last", { claude: claudeScript("claude-get-usage.jsonl").replace(RECORD, `${once}\n${RECORD}`) }, [CLAUDE]);
		const first = await s.reader.planFor(CLAUDE);
		s.pass(USAGE_FLOOR_MILLISECONDS);
		expect(await s.reader.planFor(CLAUDE)).toEqual({ ...first!, stale: true });
		expect(s.runs("claude")).toHaveLength(2);
		// The readout itself says what the client answered.
		expect((await s.reader.read())[0]?.reading).toEqual({ state: "unavailable" });
	}, 30_000);

	test("a read during another shares its question; rows of one account give one reading", async () => {
		const again: AgentSetting = { name: "Claude again", command: "claude --continue" };
		const work: AgentSetting = { name: "Claude work", command: "claude", configFolder: "/home/sam/work" };
		const s = sample("shared", { claude: claudeScript("claude-get-usage.jsonl") }, [CLAUDE, again, work]);
		const [one, other] = await Promise.all([s.reader.read(), s.reader.read()]);
		expect(one).toEqual(other);
		expect(one.map(entry => entry.setting.name)).toEqual(["Claude Code", "Claude work"]);
		expect(s.runs("claude")).toHaveLength(2);
	}, 30_000);

	test("an agent not installed, a wrapper, and one signed out are not asked", async () => {
		const wrapper: AgentSetting = { name: "Claude wrapped", command: "claude-work", agent: "claude" };
		const s = sample("skipped", { claude: claudeScript("claude-get-usage.jsonl", false), "claude-work": claudeScript("claude-get-usage.jsonl") }, [CLAUDE, wrapper, CODEX]);
		expect((await s.reader.read()).map(entry => [entry.setting.name, entry.reading])).toEqual([["Claude Code", { state: "not-signed-in" }]]);
		expect(s.runs("claude")).toEqual([]);
		expect(s.runs("claude-work")).toEqual([]);
	}, 30_000);

	test("a wrapper with a config folder: the agent's own executable is asked with that folder, never the wrapper", async () => {
		const personal: AgentSetting = { name: "Claude Personal", command: "claude-personal", agent: "claude", configFolder: "/home/sam/personal" };
		const same: AgentSetting = { name: "Claude personal again", command: "claude", configFolder: "/home/sam/personal" };
		const s = sample("wrapped-folder", { claude: claudeScript("claude-get-usage.jsonl"), "claude-personal": claudeScript("claude-get-usage.jsonl") }, [personal, same]);
		const read = await s.reader.read();
		expect(read.map(entry => [entry.setting.name, entry.agent, entry.reading.state])).toEqual([["Claude Personal", "claude", "read"]]);
		expect(s.runs("claude-personal")).toEqual([]);
		expect(s.runs("claude")).toHaveLength(1);
		expect(s.read("claude", "env").split("\n")).toContain("CLAUDE_CONFIG_DIR=/home/sam/personal");
	}, 30_000);

	test("one that hangs is killed once its time is up and is unavailable, and still waits 5 minutes", async () => {
		const s = sample("hang", { claude: `if [ "$1" = auth ]; then echo '{"loggedIn":true}'; exit 0; fi\n${RECORD}\ntrap '' TERM\nsleep 60 & echo $! > "$OUT/child"; wait` }, [CLAUDE], { timeout: 1500 });
		const start = Date.now();
		expect((await s.reader.read()).map(entry => entry.reading)).toEqual([{ state: "unavailable" }]);
		expect(Date.now() - start).toBeLessThan(10_000);
		expect(await gone(Number(s.read("claude", "child")))).toBe(true);
		await s.reader.read();
		expect(s.runs("claude")).toHaveLength(1);
		expect(s.left()).toEqual([]);
	}, 30_000);

	test("turned off: never asked, the reading is dropped, and on again it still waits 5 minutes", async () => {
		const off: AgentSetting = { ...CLAUDE, planLimits: false };
		const s = sample("off", { claude: claudeScript("claude-get-usage.jsonl") }, [off]);
		expect(await s.reader.read()).toEqual([]);
		expect(s.runs("claude")).toEqual([]);
		s.save([CLAUDE]);
		expect(await s.reader.read()).toHaveLength(1);
		s.save([off]);
		expect(await s.reader.read()).toEqual([]);
		s.save([CLAUDE]);
		expect(await s.reader.read()).toEqual([]);
		expect(s.runs("claude")).toHaveLength(1);
		s.pass(USAGE_FLOOR_MILLISECONDS);
		expect(await s.reader.read()).toHaveLength(1);
		expect(s.runs("claude")).toHaveLength(2);
	}, 30_000);

	test("turned off while it is being asked: the question is killed and keeps nothing", async () => {
		const s = sample("off-running", { claude: `if [ "$1" = auth ]; then echo '{"loggedIn":true}'; exit 0; fi\n${RECORD}\nsleep 60 & echo $! > "$OUT/child"; wait` }, [CLAUDE], { timeout: 20_000 });
		const asking = s.reader.read();
		expect(await until(() => existsSync(join(root, "off-running", "claude", "child")))).toBe(true);
		s.save([{ ...CLAUDE, planLimits: false }]);
		expect(await s.reader.read()).toEqual([]);
		expect(await asking).toEqual([]);
		expect(await gone(Number(s.read("claude", "child")))).toBe(true);
	}, 30_000);

	test("turned off while its status command runs: the client is never started", async () => {
		const status = `if [ "$1" = auth ]; then touch "$OUT/status"; while [ ! -e "$OUT/go" ]; do sleep 0.05; done; echo '{"loggedIn":true}'; exit 0; fi`;
		const s = sample("off-signing-in", { claude: `${status}\n${RECORD}\ncat '${fixture("claude-get-usage.jsonl")}'` }, [CLAUDE], { timeout: 20_000 });
		const folder = join(root, "off-signing-in", "claude");
		const asking = s.reader.read();
		expect(await until(() => existsSync(join(folder, "status")))).toBe(true);
		s.save([{ ...CLAUDE, planLimits: false }]);
		expect(await s.reader.read()).toEqual([]);
		writeFileSync(join(folder, "go"), "");
		expect(await asking).toEqual([]);
		expect(s.runs("claude")).toEqual([]);
	}, 30_000);

	test("Antigravity CLI: usage --json in an empty folder, sent nothing, waited for until it ends, and only its windows kept", async () => {
		const s = sample("agy", { agy: agyScript("agy-usage.json") }, [AGY]);
		const usage = await s.reader.read();
		expect(usage.map(entry => [entry.setting.name, entry.agent, entry.reading.state])).toEqual([["Antigravity", "antigravity", "read"]]);
		expect(usage[0]?.reading).toMatchObject({ windows: [{ label: "5-hour", model: null }, { label: "Weekly", model: null }, { label: "5-hour", model: "Claude and GPT models" }, { label: "Weekly", model: "Claude and GPT models" }] });
		expect(s.runs("agy")).toEqual(["usage --json"]);
		expect(s.read("agy", "stdin")).toBe("");
		// It answered before it ended, and was left to end.
		expect(s.read("agy", "ended").trim()).toBe("ended");
		expect(s.read("agy", "cwd").trim()).toStartWith(join(root, "agy", "tmp", "timber-app-usage-"));
		expect(JSON.stringify(usage)).not.toContain("11111111-2222-4333-8444-555555555555");
		expect(s.left()).toEqual([]);
		// The 5 minutes hold for it as for every agent.
		await s.reader.read();
		expect(s.runs("agy")).toHaveLength(1);
	}, 30_000);

	test("Antigravity CLI: an exit code other than 0 is unavailable, even with an answer printed, and so is an answer of another shape", async () => {
		const failed = sample("agy-failed", { agy: agyScript("agy-usage.json", { exit: 1 }) }, [AGY]);
		expect((await failed.reader.read()).map(entry => entry.reading)).toEqual([{ state: "unavailable" }]);
		expect(failed.runs("agy")).toHaveLength(1);
		const other = sample("agy-other", { agy: agyScript("codex-rate-limits-plus.jsonl") }, [AGY]);
		expect((await other.reader.read()).map(entry => entry.reading)).toEqual([{ state: "unavailable" }]);
	}, 30_000);

	test("Antigravity CLI signed out, as its status command says: not signed in, and usage is never run", async () => {
		const s = sample("agy-signed-out", { agy: agyScript("agy-usage.json", { signedIn: false }) }, [AGY]);
		expect((await s.reader.read()).map(entry => entry.reading)).toEqual([{ state: "not-signed-in" }]);
		expect(s.runs("agy")).toEqual([]);
	}, 30_000);

	test("after stopAll nothing is asked", async () => {
		const s = sample("stopped", { claude: claudeScript("claude-get-usage.jsonl") }, [CLAUDE]);
		s.reader.stopAll();
		expect(await s.reader.read()).toEqual([]);
		expect(s.runs("claude")).toEqual([]);
	});
});
