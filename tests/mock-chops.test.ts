import { describe, expect, test } from "bun:test";
import { chopAgent, readChopsText, sampleChopsFiles, sessionProblem } from "../src/mainview/engine/mock-chops";
import { createMockEngine } from "../src/mainview/engine/mock";
import type { AgentSetting } from "../src/shared/agent";
import { type Chop, chopAsks } from "../src/shared/chops";

const prompt: Chop = { name: "Review", kind: "prompt", text: "Review it.", description: "", agent: null };
const command: Chop = { name: "Test", kind: "command", text: "bun test", description: "", agent: null };
const claude = { name: "Claude Code", command: "claude" } as AgentSetting;

describe("the mock chops' parts", () => {
	test("a file is missing, read, or damaged", () => {
		expect(readChopsText(undefined)).toEqual({ file: { state: "missing" }, chops: [] });
		const read = readChopsText(sampleChopsFiles["/work/timber"]);
		expect(read.file).toEqual({ state: "read" });
		expect(read.chops.map(chop => chop.name)).toEqual(["Test", "Dev server", "Review the diff"]);
		const damaged = readChopsText("{ not json");
		expect(damaged.file.state).toBe("damaged");
		expect(damaged.chops).toEqual([]);
	});

	test("only a prompt goes to a session, and only to one named by its id", () => {
		expect(sessionProblem({}, command)).toBeNull();
		expect(sessionProblem({ session: "s1" }, prompt)).toBeNull();
		expect(sessionProblem({ session: 7 as never }, prompt)).toBe("The request names no session. Nothing was sent.");
		expect(sessionProblem({ session: "s1" }, command)).toBe("Test is a command, which runs in a new session only. Nothing was started.");
	});

	test("a command, or a prompt for a session, starts no agent", () => {
		expect(chopAgent(command, {}, [claude], [], null)).toEqual({ ok: true, agent: null });
		expect(chopAgent(prompt, { session: "s1" }, [claude], [], null)).toEqual({ ok: true, agent: null });
	});

	test("a prompt starts the agent it names, or says that agent is not saved", () => {
		expect(chopAgent({ ...prompt, agent: "Claude Code" }, {}, [claude], [], null)).toEqual({ ok: true, agent: claude });
		const missing = chopAgent({ ...prompt, agent: "Codex" }, {}, [claude], [], null);
		expect(missing.ok).toBe(false);
		expect(missing.ok ? null : missing.message).toStartWith(`No agent called "Codex" is saved`);
	});

	test("a prompt for the default agent needs one", () => {
		const none = chopAgent(prompt, {}, [], [], null);
		expect(none.ok ? null : none.message).toBe("No agent is saved in Settings, Agents, so the prompt has no agent to go to. Copy it instead.");
	});

	test("the list says which chops ask before their first run, and is told changed once one is approved", async () => {
		const engine = createMockEngine();
		const repository = "/work/timber";
		const list = () => engine.listChops({ repository });
		expect(chopAsks(await list(), { name: "Test" })).toBe(true);
		const heard: string[] = [];
		const stop = engine.onChopsChanged(changed => heard.push(changed));
		const worktree = (await engine.listRepositories()).find(candidate => candidate.path === repository)!.worktrees[0]!.path;
		const run = { repository, worktree, chop: "Test", cols: 80, rows: 24 };
		expect((await engine.runChop(run)).outcome).toBe("needs-approval");
		expect(heard).toEqual([]);
		await engine.runChop({ ...run, approve: "bun test" });
		await Bun.sleep(0);
		stop();
		expect(heard).toEqual([repository]);
		const after = await list();
		expect(chopAsks(after, { name: "Test" })).toBe(false);
		expect(chopAsks(after, { name: "Dev server" })).toBe(true);
		expect(chopAsks(null, { name: "Test" })).toBe(false);
	});
});
