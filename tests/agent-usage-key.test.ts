import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createUsageReader } from "../src/bun/agent-usage";
import { locateAgent } from "../src/bun/find-executable";
import type { AgentSetting } from "../src/shared/agent";
import type { AgentId } from "../src/shared/agent-registry";
import { USAGE_FLOOR_MILLISECONDS } from "../src/shared/agent-usage";
import { until, windows } from "./support/runtime";

/*
 * Cursor's plan limits with the key the person pasted (issue 556): the main
 * process asks Cursor itself, through a stand-in for fetch here. The
 * stand-in cursor-agent only records that it ran, which it never may.
 */
const CURSOR: AgentSetting = { name: "Cursor CLI", command: "cursor-agent" };
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "agent-usage", name), "utf8");

interface Call {
	url: string;
	init: RequestInit;
}

/** "hang" waits until stopped; "hang-slow" also waits, and ends only well after it is stopped, as a slow connection may. */
type Answer = { status: number; body: string } | "hang" | "hang-slow";

let root: string;

function sample(name: string, answers: (call: Call) => Answer, initial: readonly AgentSetting[] = [CURSOR], { timeout }: { timeout?: number } = {}) {
	const folder = join(root, name);
	const bin = join(folder, "bin");
	mkdirSync(bin, { recursive: true });
	for (const executable of ["cursor-agent", "cursor-work", "opencode"]) {
		writeFileSync(join(bin, executable), `#!/bin/sh\necho "$*" >> '${join(folder, "ran")}'\n`);
		chmodSync(join(bin, executable), 0o755);
	}
	let agents = initial;
	let time = 1_000_000;
	const keys = new Map<AgentId, string>();
	const calls: Call[] = [];
	const signIns: string[] = [];
	const fetcher = async (url: string, init: RequestInit): Promise<Response> => {
		calls.push({ url, init });
		const answer = answers({ url, init });
		if (answer === "hang" || answer === "hang-slow") {
			const delay = answer === "hang" ? 0 : 100;
			return new Promise((_, reject) => init.signal?.addEventListener("abort", () => setTimeout(() => reject(new DOMException("aborted", "AbortError")), delay)));
		}
		return new Response(answer.body, { status: answer.status, headers: { "content-type": "application/json" } });
	};
	const reader = createUsageReader({
		agents: async () => agents,
		locate: agent => locateAgent(agent, bin, false),
		signIn: async setting => {
			signIns.push(setting.name);
			return null;
		},
		key: agent => keys.get(agent) ?? null,
		fetch: fetcher,
		temporaryRoot: folder,
		now: () => time,
		...(timeout === undefined ? {} : { timeoutMilliseconds: timeout }),
	});
	return {
		reader,
		calls,
		signIns,
		setKey: (key: string | null, agent: AgentId = "cursor") => void (key === null ? keys.delete(agent) : keys.set(agent, key)),
		save: (next: readonly AgentSetting[]) => void (agents = next),
		pass: (milliseconds: number) => void (time += milliseconds),
		ran: () => existsSync(join(folder, "ran")),
	};
}

/** Cursor as recorded: the exchange answers a token, the usage its answer, a refused key 403. */
const cursor = (key = "key_good") => ({ url, init }: Call): Answer => {
	const authorization = new Headers(init.headers).get("authorization");
	if (url.endsWith("/auth/exchange_user_api_key")) return authorization === `Bearer ${key}` ? { status: 200, body: fixture("cursor-exchange.json") } : { status: 403, body: "{}" };
	if (url.endsWith("/GetCurrentPeriodUsage")) return authorization === "Bearer fake-token-for-tests" ? { status: 200, body: fixture("cursor-usage.json") } : { status: 401, body: "{}" };
	return { status: 404, body: "" };
};

// The stand-in executable is a shell script; Windows was not tried.
describe.skipIf(windows)("reading Cursor's plan limits with the person's key", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-usage-key-test-")));
	});
	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("with no key: no-key, with no request, nothing run, and no status command", async () => {
		const s = sample("no-key", cursor());
		expect((await s.reader.read()).map(entry => [entry.setting.name, entry.agent, entry.reading])).toEqual([["Cursor CLI", "cursor", { state: "no-key" }]]);
		expect(s.calls).toEqual([]);
		expect(s.signIns).toEqual([]);
		expect(s.ran()).toBe(false);
	});

	test("with a key: exchanged, then the usage asked with the token, never following a redirect; nothing run", async () => {
		const s = sample("key", cursor());
		s.setKey("key_good");
		const usage = await s.reader.read();
		expect(usage.map(entry => entry.reading.state)).toEqual(["read"]);
		expect(usage[0]?.reading.state === "read" && usage[0].reading.windows.map(window => [window.label, window.percentUsed])).toEqual([["Included", 41.3], ["Auto", 22.5], ["API", 61.75], ["On-demand", 25]]);
		expect(s.calls.map(call => [call.url, call.init.method, call.init.redirect])).toEqual([
			["https://api2.cursor.sh/auth/exchange_user_api_key", "POST", "error"],
			["https://api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage", "POST", "error"],
		]);
		// The key goes only to the exchange, the token only to the usage, and neither comes back.
		expect(new Headers(s.calls[0]!.init.headers).get("authorization")).toBe("Bearer key_good");
		expect(new Headers(s.calls[1]!.init.headers).get("authorization")).toBe("Bearer fake-token-for-tests");
		expect(JSON.stringify(usage)).not.toMatch(/key_good|fake-token-for-tests|fake-refresh/);
		expect(s.signIns).toEqual([]);
		expect(s.ran()).toBe(false);
	});

	test("asked at most once in 5 minutes, and rows of the agent share one reading under the first row's name", async () => {
		const wrapper: AgentSetting = { name: "Cursor work", command: "cursor-work", agent: "cursor", configFolder: "/home/sam/work" };
		const s = sample("floor", cursor(), [wrapper, CURSOR]);
		s.setKey("key_good");
		expect((await s.reader.read()).map(entry => entry.setting.name)).toEqual(["Cursor work"]);
		s.pass(USAGE_FLOOR_MILLISECONDS - 1);
		await s.reader.read();
		expect(s.calls).toHaveLength(2);
		s.pass(1);
		await s.reader.read();
		expect(s.calls).toHaveLength(4);
		expect(s.ran()).toBe(false);
	});

	test("a key Cursor refuses reads key-rejected; a usage answer it cannot give reads unavailable", async () => {
		const refused = sample("refused", cursor());
		refused.setKey("key_wrong");
		expect((await refused.reader.read()).map(entry => entry.reading)).toEqual([{ state: "key-rejected" }]);
		expect(refused.calls).toHaveLength(1);
		const broken = sample("broken", ({ url }) => url.endsWith("/auth/exchange_user_api_key") ? { status: 200, body: fixture("cursor-exchange.json") } : { status: 500, body: "oops" });
		broken.setKey("key_good");
		expect((await broken.reader.read()).map(entry => entry.reading)).toEqual([{ state: "unavailable" }]);
	});

	test("one that hangs is stopped once its time is up and is unavailable", async () => {
		const s = sample("hang", () => "hang", [CURSOR], { timeout: 200 });
		s.setKey("key_good");
		expect((await s.reader.read()).map(entry => entry.reading)).toEqual([{ state: "unavailable" }]);
	});

	test("a new key is asked at once and drops the reading before; the same key again waits", async () => {
		const s = sample("new-key", cursor("key_two"));
		s.setKey("key_one");
		expect((await s.reader.read()).map(entry => entry.reading.state)).toEqual(["key-rejected"]);
		s.setKey("key_two");
		s.reader.keyChanged("cursor", true);
		expect((await s.reader.read()).map(entry => entry.reading.state)).toEqual(["read"]);
		expect(s.calls).toHaveLength(3);
		s.reader.keyChanged("cursor", false);
		// Saved again unchanged: the reading goes, and Cursor is not asked again before the 5 minutes.
		expect(await s.reader.read()).toEqual([]);
		expect(s.calls).toHaveLength(3);
	});

	test("removing the key drops the reading at once and reads no-key without a request", async () => {
		const s = sample("removed", cursor());
		s.setKey("key_good");
		expect((await s.reader.read()).map(entry => entry.reading.state)).toEqual(["read"]);
		s.setKey(null);
		s.reader.keyChanged("cursor", false);
		expect((await s.reader.read()).map(entry => entry.reading)).toEqual([{ state: "no-key" }]);
		expect(s.calls).toHaveLength(2);
	});

	test("a key changed while Cursor is being asked: the question is stopped and keeps nothing", async () => {
		let hang = true;
		const s = sample("changed-running", call => hang ? "hang" : cursor()(call), [CURSOR], { timeout: 20_000 });
		s.setKey("key_old");
		const asking = s.reader.read();
		expect(await until(() => s.calls.length === 1)).toBe(true);
		hang = false;
		s.setKey("key_good");
		s.reader.keyChanged("cursor", true);
		expect((await s.reader.read()).map(entry => entry.reading.state)).toEqual(["read"]);
		// The stopped question keeps nothing: never "unavailable" over the new key's reading.
		expect((await asking).map(entry => entry.reading.state)).not.toContain("unavailable");
		expect((await s.reader.read()).map(entry => entry.reading.state)).toEqual(["read"]);
	});

	test("a question stopped by a new key leaves the new one stoppable: removing the key aborts it", async () => {
		const aborted: string[] = [];
		const s = sample("stoppable", ({ init }) => {
			const authorization = new Headers(init.headers).get("authorization") ?? "";
			init.signal?.addEventListener("abort", () => aborted.push(authorization));
			// The old question ends only after the new one started.
			return authorization === "Bearer key_old" ? "hang-slow" : "hang";
		}, [CURSOR], { timeout: 20_000 });
		s.setKey("key_old");
		const first = s.reader.read();
		expect(await until(() => s.calls.length === 1)).toBe(true);
		s.setKey("key_new");
		s.reader.keyChanged("cursor", true);
		const second = s.reader.read();
		expect(await until(() => s.calls.length === 2)).toBe(true);
		await first;
		// The old question's end must not have taken the new one's way to be stopped.
		s.setKey(null);
		s.reader.keyChanged("cursor", false);
		// Stopped at once, not when its 20 seconds are up.
		expect(aborted).toEqual(["Bearer key_old", "Bearer key_new"]);
		await second;
	});

	test("an answer longer than 64 KiB is not read", async () => {
		const s = sample("long", ({ url }) => url.endsWith("/auth/exchange_user_api_key")
			? { status: 200, body: JSON.stringify({ accessToken: "fake-token-for-tests", pad: "x".repeat(70 * 1024) }) }
			: { status: 200, body: fixture("cursor-usage.json") });
		s.setKey("key_good");
		expect((await s.reader.read()).map(entry => entry.reading)).toEqual([{ state: "unavailable" }]);
		expect(s.calls).toHaveLength(1);
	});

	test("turned off: never asked, and its reading goes", async () => {
		const s = sample("off", cursor(), [{ ...CURSOR, planLimits: false }]);
		s.setKey("key_good");
		expect(await s.reader.read()).toEqual([]);
		expect(s.calls).toEqual([]);
	});
});

/*
 * OpenCode Go's plan limits with the key the person pasted (issue 1062): one
 * GET to its documented endpoint, through the stand-in for fetch. The
 * stand-in opencode only records that it ran, which it never may.
 */
const OPENCODE: AgentSetting = { name: "OpenCode", command: "opencode" };

/** OpenCode Go as documented: its example answer for the right key, 401 for any other. */
const openCode = (key = "key_good") => ({ url, init }: Call): Answer => {
	if (url !== "https://opencode.ai/inference/go/v1/usage") return { status: 404, body: "" };
	return new Headers(init.headers).get("authorization") === `Bearer ${key}` ? { status: 200, body: fixture("opencode-go-usage.json") } : { status: 401, body: JSON.stringify({ type: "error", error: { type: "AuthError", message: "Unauthorized" } }) };
};

describe.skipIf(windows)("reading OpenCode Go's plan limits with the person's key", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-usage-key-test-")));
	});
	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("with no key: no-key, with no request and nothing run", async () => {
		const s = sample("opencode-no-key", openCode(), [OPENCODE]);
		expect((await s.reader.read()).map(entry => [entry.setting.name, entry.agent, entry.reading])).toEqual([["OpenCode", "opencode", { state: "no-key" }]]);
		expect(s.calls).toEqual([]);
		expect(s.ran()).toBe(false);
	});

	test("with a key: one GET that sends nothing, never following a redirect, and its windows; nothing run", async () => {
		const s = sample("opencode-key", openCode(), [OPENCODE]);
		s.setKey("key_good", "opencode");
		const usage = await s.reader.read();
		expect(usage.map(entry => entry.reading)).toEqual([{ state: "read", windows: [
			{ label: "5-hour", percentUsed: 30, resetsAt: "2026-11-21T15:00:00.000Z", model: null },
			{ label: "Weekly", percentUsed: 100, resetsAt: "2026-11-23T00:00:00.000Z", model: null },
			{ label: "Monthly", percentUsed: 50, resetsAt: "2026-12-01T00:00:00.000Z", model: null },
		] }]);
		expect(s.calls.map(call => [call.url, call.init.method, call.init.redirect, call.init.body])).toEqual([["https://opencode.ai/inference/go/v1/usage", "GET", "error", undefined]]);
		expect(new Headers(s.calls[0]!.init.headers).get("authorization")).toBe("Bearer key_good");
		expect(JSON.stringify(usage)).not.toContain("key_good");
		expect(s.signIns).toEqual([]);
		expect(s.ran()).toBe(false);
	});

	test("a key OpenCode refuses reads key-rejected, and Cursor's key is never sent to it", async () => {
		const s = sample("opencode-refused", openCode(), [OPENCODE]);
		s.setKey("key_cursor", "cursor");
		s.setKey("key_wrong", "opencode");
		expect((await s.reader.read()).map(entry => entry.reading)).toEqual([{ state: "key-rejected" }]);
		expect(s.calls.map(call => new Headers(call.init.headers).get("authorization"))).toEqual(["Bearer key_wrong"]);
	});

	test("a key without OpenCode Go reads key-rejected; another 403 reads unavailable", async () => {
		const entitlement = sample("opencode-entitlement", () => ({ status: 403, body: fixture("opencode-go-entitlement-error.json") }), [OPENCODE]);
		entitlement.setKey("key_good", "opencode");
		expect((await entitlement.reader.read()).map(entry => entry.reading)).toEqual([{ state: "key-rejected" }]);
		const blocked = sample("opencode-blocked", () => ({ status: 403, body: "Forbidden" }), [OPENCODE]);
		blocked.setKey("key_good", "opencode");
		expect((await blocked.reader.read()).map(entry => entry.reading)).toEqual([{ state: "unavailable" }]);
	});

	test("a new key is asked at once, without waiting the 5 minutes", async () => {
		const s = sample("opencode-new-key", openCode("key_new"), [OPENCODE]);
		s.setKey("key_old", "opencode");
		expect((await s.reader.read()).map(entry => entry.reading.state)).toEqual(["key-rejected"]);
		s.setKey("key_new", "opencode");
		s.reader.keyChanged("opencode", true);
		expect((await s.reader.read()).map(entry => entry.reading.state)).toEqual(["read"]);
		expect(s.calls).toHaveLength(2);
	});
});
