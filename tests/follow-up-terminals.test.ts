/** When a follow-up is typed into a real program, and when it is not (issue 1239). */
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TerminalDependencies, type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import { type AgentTurn, type FollowUpSettled, TYPING_WHILE_ASKING } from "../src/shared/follow-up";
import type { Repository } from "../src/shared/model";
import { bracketedPaste } from "../src/shared/terminal";
import { until } from "./support/runtime";

const posix = process.platform !== "win32";
const TEXT = "Fix the failing check.";
const PASTE = bracketedPaste(TEXT);

describe.skipIf(!posix)("a follow-up and a running agent", () => {
	let root: string;
	let bin: string;
	let worktree: string;
	let sessions: TerminalSessions;
	let turns: AgentTurn[];

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-follow-up-")));
		bin = join(root, "bin");
		worktree = join(root, "repo-worktrees", "feat");
		for (const folder of [bin, join(root, "repo"), worktree]) mkdirSync(folder, { recursive: true });
		// A pretend agent: it asks for bracketed paste, keeps every byte typed into it, and prints what the test tells it to.
		for (const name of ["fake-agent", "copilot", "silent-agent"]) {
			mkdirSync(join(bin, `ctl-${name}`));
			writeFileSync(join(bin, name), `#!/bin/sh\ndir="$(dirname "$0")/ctl-$(basename "$0")"\nstty raw -echo\n: > "$dir/typed"\ncase "$0" in *silent-agent) ;; *) printf '\\033[?2004h' ;; esac\n( while :; do if mv "$dir/report" "$dir/report.taken" 2>/dev/null; then cat "$dir/report.taken"; fi; sleep 0.01; done ) &\ncat >> "$dir/typed"\n`);
			chmodSync(join(bin, name), 0o755);
		}
	});

	afterAll(() => rmSync(root, { recursive: true, force: true }));
	afterEach(() => sessions?.killAll());

	const listed = (): Repository => ({
		path: join(root, "repo"), name: "repo", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [join(root, "repo"), worktree].map((path, index) => ({
			id: `id:${path}`, path, canonicalPath: path, branch: index === 0 ? "main" : "feat", head: null, primary: index === 0, detached: false,
			locked: false, prunable: false, pathExists: true, changes: { kind: "known" as const, modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		})),
	});

	/** An agent at work in the worktree, with what drives and reads it. */
	async function agent(name: "fake-agent" | "copilot" | "silent-agent" = "fake-agent", overrides: Partial<TerminalDependencies> = {}) {
		turns = [];
		rmSync(join(bin, `ctl-${name}`, "typed"), { force: true });
		sessions = createTerminalSessions({
			findRepository: async () => listed(),
			onOutput: () => {},
			onChange: () => {},
			onTurn: (_session, turn) => void turns.push(turn),
			environment: { PATH: `${bin}:/usr/bin:/bin`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
			agents: async () => [{ name: "Agent", command: name }],
			closeMilliseconds: 200,
			promptEnterMilliseconds: 30,
			...overrides,
		});
		const opened = await sessions.open({ repository: join(root, "repo"), worktree, cols: 80, rows: 24, agent: "Agent" });
		if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
		const { id } = opened.session;
		const typedFile = join(bin, `ctl-${name}`, "typed");
		const typed = () => existsSync(typedFile) ? readFileSync(typedFile, "utf8") : "";
		const block = () => sessions.followUpSessions(worktree)[0]?.block;
		/** Have the program print these status reports in one write. */
		const report = (...states: string[]) => {
			const file = join(bin, `ctl-${name}`, "report");
			writeFileSync(`${file}.next`, states.map(state => `\x1b]7501;state=${state}\x1b\\`).join(""));
			renameSync(`${file}.next`, file);
		};
		const becomes = async (expected: ReturnType<typeof block>) => {
			await until(() => block() === expected);
			expect(block()).toBe(expected);
		};
		const got = async (text: string) => expect(await until(() => typed() === text)).toBe(true);
		// Ready once it reads keys, and asked for bracketed paste if it does.
		expect(await until(() => existsSync(typedFile) && (name === "silent-agent" || block() !== "no-paste"))).toBe(true);
		return { id, typed, block, report, becomes, got };
	}

	test("nothing is typed while it asks, itself or through a child, or works; then it is typed with Enter", async () => {
		const { id, report, becomes, got, typed } = await agent();
		const settled: FollowUpSettled[] = [];
		for (const [state, block] of [["blocked:kind=permission", "asking"], ["working", "busy"], ["working\x1b\\\x1b]7501;state=blocked:id=child", "asking"]] as const) {
			report(state);
			await becomes(block);
			expect(sessions.followUp(id, TEXT, true)).toEqual({ outcome: "waits", block });
			// A person's press does not pass it either.
			expect(sessions.followUp(id, TEXT, false)).toEqual({ outcome: "waits", block });
		}
		expect(typed()).toBe("");
		report("clear", "done");
		await becomes(null);
		expect(sessions.followUp(id, TEXT, true, outcome => void settled.push(outcome))).toEqual({ outcome: "typed" });
		await got(`${PASTE}\r`);
		expect(settled).toEqual(["entered"]);
	});

	test("a program that did not ask for bracketed paste gets nothing, also on a press", async () => {
		const { id, typed, becomes } = await agent("silent-agent");
		await becomes("no-paste");
		expect(sessions.followUp(id, TEXT, false)).toEqual({ outcome: "waits", block: "no-paste" });
		expect(typed()).toBe("");
	});

	test("an agent that reported nothing takes it only on a press, with no Enter", async () => {
		const { id, got } = await agent();
		expect(sessions.followUp(id, TEXT, true)).toEqual({ outcome: "waits", block: "unknown" });
		expect(sessions.followUp(id, TEXT, false)).toEqual({ outcome: "typed" });
		await got(PASTE);
	});

	test("a question that comes before Enter is not answered by it", async () => {
		const { id, report, becomes, typed, got } = await agent("fake-agent", { promptEnterMilliseconds: 400 });
		report("done");
		await becomes(null);
		const settled: FollowUpSettled[] = [];
		sessions.followUp(id, TEXT, true, outcome => void settled.push(outcome));
		report("working", "blocked:kind=question");
		expect(await until(() => settled.length === 1)).toBe(true);
		expect(settled).toEqual(["asked"]);
		await got(PASTE);
		expect(typed()).not.toContain("\r");
		// Nothing else types into a question either.
		expect(sessions.paste(id, "a review")).toEqual({ outcome: "not-ready", message: TYPING_WHILE_ASKING });
	});

	test("text typed and not sent holds it, also after the turn ends, until a turn takes it", async () => {
		const { id, report, becomes } = await agent();
		report("working");
		await becomes("busy");
		sessions.write(id, "half a thought");
		report("done");
		await becomes("typing");
		sessions.write(id, "\r");
		// Entered, and not yet seen to start: still held.
		expect(sessions.followUpSessions(worktree)[0]!.block).toBe("typing");
		report("working");
		await becomes("busy");
		report("done");
		await becomes(null);
	});

	test("keys that put no text in the input do not hold it", async () => {
		const { id, report, becomes } = await agent();
		report("done");
		await becomes(null);
		for (const key of ["\x1b[Z", "\x0f", "\x1b[B", "\x7f"]) sessions.write(id, key);
		expect(sessions.followUpSessions(worktree)[0]!.block).toBeNull();
		// Up brings an earlier message back.
		sessions.write(id, "\x1b[A");
		expect(sessions.followUpSessions(worktree)[0]!.block).toBe("typing");
	});

	test("a phone's files are not sent into a question, and with no Enter are left as they are", async () => {
		const { id, report, becomes, typed } = await agent();
		report("blocked:kind=permission");
		await becomes("asking");
		expect(sessions.sendAttachments(id, ["/photos/a.jpg"], "Look.")).toEqual({ outcome: "not-ready", message: TYPING_WHILE_ASKING });
		expect(typed()).toBe("");
		expect(sessions.sendAttachments(id, ["/photos/a.jpg"], "", false)).toEqual({ outcome: "pasted" });
	});

	test("Esc at a prompt holds, since it can open a menu there", async () => {
		const { id, report, becomes } = await agent();
		report("done");
		await becomes(null);
		sessions.write(id, "\x1b");
		expect(sessions.followUpSessions(worktree)[0]!.block).toBe("typing");
	});

	test("Esc that interrupts a turn holds nothing once the agent is ready", async () => {
		const { id, report, becomes } = await agent();
		report("working");
		await becomes("busy");
		sessions.write(id, "\x1b[27u");
		report("done");
		await becomes(null);
	});

	test("keys that answer a question leave nothing in the input", async () => {
		const { id, report, becomes } = await agent();
		report("blocked:kind=permission");
		await becomes("asking");
		sessions.write(id, "y");
		report("done");
		await becomes(null);
	});

	test("a review pasted for the person to send holds it", async () => {
		const { id, report, becomes } = await agent();
		report("done");
		await becomes(null);
		expect(sessions.paste(id, "a review")).toEqual({ outcome: "pasted" });
		expect(sessions.followUpSessions(worktree)[0]!.block).toBe("typing");
		report("working", "done");
		expect(await until(() => turns.length === 3)).toBe(true);
		// A whole turn told in one write is still heard.
		expect(turns).toEqual(["ready", "working", "ready"]);
		// The paste was never sent, so it is still there.
		expect(sessions.followUpSessions(worktree)[0]!.block).toBe("typing");
	});

	test("an error ends a turn like done does, and Copilot's first idle may be a question", async () => {
		const first = await agent();
		first.report("error");
		await first.becomes(null);
		sessions.killAll();
		const copilot = await agent("copilot");
		copilot.report("idle");
		await copilot.becomes("unknown");
		copilot.report("working");
		await copilot.becomes("busy");
		copilot.report("idle");
		await copilot.becomes(null);
	});

	test("a session that ended takes nothing, and never types into its shell", async () => {
		const { id } = await agent();
		await sessions.close(id);
		expect(sessions.followUp(id, TEXT, true)).toEqual({ outcome: "waits", block: "gone" });
		expect(sessions.followUpSessions(worktree)).toEqual([]);
	});
});
