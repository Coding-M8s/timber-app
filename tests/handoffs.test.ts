import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BURST_LIMIT, BURST_WINDOW_MS, type HandoffFolder, forgetInheritedHandoff, openHandoffFolder } from "../src/bun/handoffs";
import { OTHER_TERMINAL_VARIABLES, SILENCING_VARIABLES, sessionEnvironment } from "../src/bun/terminals";
import { HANDOFF_SETUP_VARIABLE, HANDOFF_SIZE_LIMIT, HANDOFF_VARIABLE, type WorktreeHandoff, isHandoffName, parseHandoff } from "../src/shared/handoff";
import { HANDOFF_NO_AGENT, describeHandoffNotListed, handoffSession, handoffSessions } from "../src/mainview/handoff-format";
import type { AgentLocation } from "../src/shared/agent-lookup";
import { DEFAULT_AGENTS } from "../src/shared/agent";
import { until, windows } from "./support/runtime";
import { fingerprint, git, makeRepository } from "./support/timber";

/** A record as Timber's `timber new` writes it (Timber's docs/ide-contract.md). */
const record = (repository: string, worktree: string, agent = true, extra: object = {}) => JSON.stringify({
	schemaVersion: 1, command: "new", repository: { primaryWorktreeRoot: repository }, worktree: { path: worktree, branch: "feature" }, agent, ...extra,
});

describe("reading a handoff record", () => {
	test("takes Timber's v1 record and nothing else", () => {
		expect(parseHandoff(record("/repo", "/repo-worktrees/feature"))).toEqual({ repository: "/repo", worktree: "/repo-worktrees/feature", agent: true });
		expect(parseHandoff(JSON.stringify({ ...JSON.parse(record("/repo", "/w")), command: "open" }))?.worktree).toBe("/w");
		expect(parseHandoff(record("C:\\repo", "C:\\repo-worktrees\\feature", false))).toEqual({ repository: "C:\\repo", worktree: "C:\\repo-worktrees\\feature", agent: false });
		for (const text of [
			"", "not json", "[]", "null",
			JSON.stringify({ ...JSON.parse(record("/repo", "/w")), schemaVersion: 2 }),
			JSON.stringify({ ...JSON.parse(record("/repo", "/w")), command: "done" }),
			record("relative", "/w"), record("/repo", "w"), record("/repo", "/w\0x"),
			JSON.stringify({ ...JSON.parse(record("/repo", "/w")), agent: "yes" }),
			JSON.stringify({ ...JSON.parse(record("/repo", "/w")), worktree: "/w" }),
		]) expect(parseHandoff(text)).toBeNull();
	});

	test("keeps the setup Timber left to the app, with its workflow, for `new` and `open`", () => {
		expect(parseHandoff(record("/repo", "/w", true, { setup: { skipped: true, workflow: null } }))).toEqual({ repository: "/repo", worktree: "/w", agent: true, setup: { workflow: null } });
		expect(parseHandoff(record("/repo", "/w", false, { setup: { skipped: true, workflow: "review-2_x" } }))).toEqual({ repository: "/repo", worktree: "/w", agent: false, setup: { workflow: "review-2_x" } });
		expect(parseHandoff(JSON.stringify({ ...JSON.parse(record("/repo", "/w", true, { setup: { skipped: true, workflow: "review" } })), command: "open" }))?.setup).toEqual({ workflow: "review" });
	});

	test("a setup field that cannot be read is left out, and the rest of the record is kept", () => {
		for (const setup of [
			null, [], "yes", true, {},
			{ skipped: false, workflow: null }, { skipped: "true", workflow: null }, { skipped: 1, workflow: null },
			// Timber always writes the workflow, as a name or null.
			{ skipped: true },
			// Names Timber would refuse, so never from Timber: `--workflow` would read them as something else.
			{ skipped: true, workflow: 7 }, { skipped: true, workflow: "" }, { skipped: true, workflow: "--setup" }, { skipped: true, workflow: "../x" }, { skipped: true, workflow: "Review" },
		]) expect(parseHandoff(record("/repo", "/w", true, { setup }))).toEqual({ repository: "/repo", worktree: "/w", agent: true });
	});

	test("reads only finished records: Timber writes a dot-file and renames it", () => {
		expect(isHandoffName("1-2-abc.json")).toBe(true);
		expect(isHandoffName(".1-2-abc.tmp")).toBe(false);
		expect(isHandoffName(".1-2-abc.json")).toBe(false);
		expect(isHandoffName("notes.txt")).toBe(false);
	});

	test("starts the default agent, the first saved one found, only when Timber wanted its agent, and says why a terminal opened instead", () => {
		const handoff: WorktreeHandoff = { repository: "/repo", worktree: "/w", agent: true };
		const located = (missing: string[]): AgentLocation[] => DEFAULT_AGENTS.map(agent => ({
			name: agent.name, command: agent.command, lookup: missing.includes(agent.name) ? { state: "not-found" } : { state: "found", path: `/bin/${agent.command}` },
		}));
		expect(handoffSession(handoff, DEFAULT_AGENTS, located([]), null)).toEqual({ kind: "agent", agent: DEFAULT_AGENTS[0]! });
		// Never a missing agent ahead of one that is there.
		expect(handoffSession(handoff, DEFAULT_AGENTS, located([DEFAULT_AGENTS[0]!.name]), null)).toEqual({ kind: "agent", agent: DEFAULT_AGENTS[1]! });
		expect(handoffSession(handoff, DEFAULT_AGENTS, located(DEFAULT_AGENTS.map(agent => agent.name)), null)).toEqual({ kind: "terminal", toast: HANDOFF_NO_AGENT["none-found"] });
		expect(handoffSession(handoff, DEFAULT_AGENTS, null, null)).toEqual({ kind: "terminal", toast: HANDOFF_NO_AGENT["not-known"] });
		// A look from before an agent's command changed does not know the agent as it is now.
		expect(handoffSession(handoff, [{ ...DEFAULT_AGENTS[0]!, command: "claude --fast" }], located([]), null)).toEqual({ kind: "terminal", toast: HANDOFF_NO_AGENT["not-known"] });
		expect(handoffSession(handoff, [], [], null)).toEqual({ kind: "terminal", toast: HANDOFF_NO_AGENT["none-saved"] });
		expect(handoffSession({ ...handoff, agent: false }, DEFAULT_AGENTS, located([]), null)).toEqual({ kind: "terminal", toast: null });
	});

	test("opens the Setup session first when Timber left setup to the app, then the agent or a shell, and as before without it", () => {
		const handoff: WorktreeHandoff = { repository: "/repo", worktree: "/w", agent: true };
		const agent = { kind: "agent" as const, agent: DEFAULT_AGENTS[0]! };
		const terminal = { kind: "terminal" as const, toast: null };
		const saved = { kind: "saved" as const, name: DEFAULT_AGENTS[0]!.name };
		expect(handoffSessions(handoff, agent)).toEqual({ kind: "sessions", sessions: { setup: false, agent: saved, shell: false } });
		expect(handoffSessions(handoff, terminal)).toEqual({ kind: "shell" });
		expect(handoffSessions({ ...handoff, setup: { workflow: null } }, agent)).toEqual({ kind: "sessions", sessions: { setup: true, agent: saved, shell: false } });
		expect(handoffSessions({ ...handoff, setup: { workflow: "review" } }, terminal)).toEqual({ kind: "sessions", sessions: { setup: true, workflow: "review", agent: null, shell: true } });
	});

	test("a path that is not listed is shown cleaned and quoted for the shell", () => {
		const text = describeHandoffNotListed({ repository: "/repo", worktree: "/o'ne\u001b[2Jx", agent: true });
		expect(text).not.toContain("\u001b");
		expect(text).toEndWith("timber open --agent --no-editor -- '/o'\\''ne\uFFFD[2Jx'");
		expect(describeHandoffNotListed({ repository: "/repo", worktree: "/w", agent: false })).toEndWith("Add its repository to open it here.");
	});

	test("a path that is not listed says the setup Timber left to the app has not run, and how to run it", () => {
		expect(describeHandoffNotListed({ repository: "/repo", worktree: "/o'ne", agent: true, setup: { workflow: null } })).toEndWith(
			"so no session opened. Setup has not run. Add its repository, then run setup and start the agent with: timber open --setup --agent --no-editor -- '/o'\\''ne'",
		);
		expect(describeHandoffNotListed({ repository: "/repo", worktree: "/w", agent: false, setup: { workflow: "review" } })).toEndWith(
			"so no session opened. Setup has not run. Add its repository, then run it with: timber open --setup --workflow review --no-editor -- '/w'",
		);
	});
});

describe("a terminal session's environment", () => {
	test("names this run's handoff folder, never one inherited from the app's own environment", () => {
		const inherited = { PATH: "/bin", [HANDOFF_VARIABLE]: "/old/run" };
		expect(sessionEnvironment(inherited, "/run/now")).toMatchObject({ PATH: "/bin", TERM_PROGRAM: "timber-app", [HANDOFF_VARIABLE]: "/run/now" });
		expect(HANDOFF_VARIABLE in sessionEnvironment(inherited, null)).toBe(false);
	});

	test("asks Timber to leave setup to the app wherever it names the handoff folder, and never passes on an inherited answer", () => {
		expect(sessionEnvironment({ PATH: "/bin" }, "/run/now")).toMatchObject({ [HANDOFF_VARIABLE]: "/run/now", [HANDOFF_SETUP_VARIABLE]: "1" });
		for (const value of ["0", "1"]) {
			const inherited = { PATH: "/bin", [HANDOFF_VARIABLE]: "/old/run", [HANDOFF_SETUP_VARIABLE]: value };
			expect(sessionEnvironment(inherited, "/run/now")[HANDOFF_SETUP_VARIABLE]).toBe("1");
			const without = sessionEnvironment(inherited, null);
			expect(HANDOFF_VARIABLE in without || HANDOFF_SETUP_VARIABLE in without).toBe(false);
		}
	});

	test("the app's own environment loses both handoff variables at start, so the Timber commands it runs have neither", () => {
		const environment: Record<string, string | undefined> = { PATH: "/bin", [HANDOFF_VARIABLE]: "/old/run", [HANDOFF_SETUP_VARIABLE]: "1" };
		forgetInheritedHandoff(environment);
		expect(environment).toEqual({ PATH: "/bin" });
	});

	test("never says it is inside the terminal or multiplexer the app was started from, and keeps everything else", () => {
		// Each of these, inherited, kept Grok Build 1.0.92 from asking whether the terminal reads OSC 7501.
		expect<string[]>([...SILENCING_VARIABLES]).toEqual(["ALACRITTY_SOCKET", "CURSOR_TRACE_ID", "HERDR_ENV", "STY", "TERMINAL_EMULATOR", "TERMINATOR_UUID", "TERM_SESSION_ID", "TMUX", "VTE_VERSION", "WT_SESSION", "ZELLIJ", "ZELLIJ_SESSION_NAME"]);
		expect<string[]>([...OTHER_TERMINAL_VARIABLES]).toEqual([...SILENCING_VARIABLES, "ALACRITTY_WINDOW_ID", "TERM_PROGRAM_VERSION", "TMUX_PANE", "ZELLIJ_PANE_ID"]);
		// Git asks for a password through VS Code's, and ssh through the agent's socket.
		const kept = { PATH: "/bin", HOME: "/home/a", SSH_AUTH_SOCK: "/run/ssh", SSH_TTY: "/dev/pts/1", GIT_ASKPASS: "/code/askpass.sh", VSCODE_GIT_ASKPASS_MAIN: "/code/askpass-main.js", GROK_HOME: "/home/a/.grok" };
		const inherited = { ...kept, TERM: "tmux-256color", TERM_PROGRAM: "tmux", ...Object.fromEntries(OTHER_TERMINAL_VARIABLES.map(name => [name, "1"])) };
		const before = { ...inherited };
		expect(sessionEnvironment(inherited, null)).toEqual({ ...kept, TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "timber-app", TIMBER_AGENT_REVIEWS: "on", TIMBER_REVIEW_PUBLISH: "ask" });
		expect(inherited).toEqual(before);
	});
});

// Folder modes, symbolic links, and a shell writing as Timber does are part of what is tested.
describe.skipIf(windows)("the handoff folder, with a real repository", () => {
	let root: string;
	let primary: string;
	let linked: string;
	let folder: HandoffFolder;
	let heard: WorktreeHandoff[];
	let problems: string[];
	let clock: number;

	beforeEach(async () => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-handoff-test-")));
		primary = makeRepository(root, "repo");
		linked = join(root, "repo-worktrees", "feature");
		git(primary, "worktree", "add", "-b", "feature", linked);
		heard = [];
		problems = [];
		clock = 1_000_000;
		folder = await openHandoffFolder({ parent: root, onHandoff: handoff => heard.push(handoff), onProblem: message => problems.push(message), now: () => clock });
	});
	afterEach(() => {
		folder.close();
		rmSync(root, { recursive: true, force: true });
	});

	/** Write a record as Timber does: a private dot-file, renamed into place. */
	function handOff(text: string, name = `${Date.now()}-1-${Math.random().toString(16).slice(2, 14)}`) {
		const temporary = join(folder.path, `.${name}.tmp`);
		writeFileSync(temporary, text, { mode: 0o600 });
		Bun.spawnSync(["mv", temporary, join(folder.path, `${name}.json`)]);
	}

	test("is private to this user and removed on close", () => {
		expect(statSync(folder.path).mode & 0o777).toBe(0o700);
		folder.close();
		expect(existsSync(folder.path)).toBe(false);
		folder.close();
	});

	test("hears a record written by a shell in a session, deletes it, and leaves the repository untouched", async () => {
		const before = { refs: git(primary, "show-ref"), worktrees: git(primary, "worktree", "list", "--porcelain"), files: fingerprint(linked) };
		// What the session's program gets, as `timber new` would: the folder in TIMBER_APP_HANDOFF.
		const env = sessionEnvironment({ PATH: process.env.PATH }, folder.path) as Record<string, string>;
		const script = `printf '%s' "$RECORD" > "$${HANDOFF_VARIABLE}/.one.tmp" && mv "$${HANDOFF_VARIABLE}/.one.tmp" "$${HANDOFF_VARIABLE}/one.json"`;
		const shell = Bun.spawnSync(["/bin/sh", "-c", script], { cwd: primary, env: { ...env, RECORD: record(primary, linked) } });
		expect(shell.exitCode).toBe(0);
		expect(await until(() => heard.length === 1)).toBe(true);
		expect(heard).toEqual([{ repository: primary, worktree: linked, agent: true }]);
		expect(await until(() => readdirSync(folder.path).length === 0)).toBe(true);
		expect({ refs: git(primary, "show-ref"), worktrees: git(primary, "worktree", "list", "--porcelain"), files: fingerprint(linked) }).toEqual(before);
		expect(problems).toEqual([]);
	});

	test("never reads a record still being written, and reads it once renamed", async () => {
		writeFileSync(join(folder.path, ".half.tmp"), "{\"schemaVersion\":");
		await folder.scan();
		expect(heard).toEqual([]);
		expect(readdirSync(folder.path)).toEqual([".half.tmp"]);
		handOff(record(primary, linked, false));
		await folder.scan();
		expect(heard).toEqual([{ repository: primary, worktree: linked, agent: false }]);
	});

	test("deletes links, oversized and broken records without passing them on, and leaves folders alone", async () => {
		const outside = join(root, "outside.json");
		writeFileSync(outside, record(primary, linked));
		symlinkSync(outside, join(folder.path, "link.json"));
		mkdirSync(join(folder.path, "folder.json"));
		handOff(record(primary, linked, true, { padding: "x".repeat(HANDOFF_SIZE_LIMIT) }), "big");
		handOff("not json", "broken");
		await folder.scan();
		expect(heard).toEqual([]);
		expect(readdirSync(folder.path)).toEqual(["folder.json"]);
		// The link was removed, not what it points to.
		expect(existsSync(outside)).toBe(true);
	});

	test("passes on at most a few records at a time, deletes the rest, and takes more once the burst is over", async () => {
		for (let index = 0; index < BURST_LIMIT + 3; index += 1) handOff(record(primary, linked), `burst-${index}`);
		await folder.scan();
		expect(await until(() => readdirSync(folder.path).length === 0)).toBe(true);
		expect(heard).toHaveLength(BURST_LIMIT);
		expect(problems).toEqual(Array(3).fill("Dropped a handed-off worktree: too many came at once."));
		clock += BURST_WINDOW_MS;
		handOff(record(primary, linked), "later");
		await folder.scan();
		expect(heard).toHaveLength(BURST_LIMIT + 1);
	});
});
