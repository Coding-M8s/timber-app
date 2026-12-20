// Tests of the multiplexers setting and where it starts a session.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { addAgentDraft, agentDraftsOf, agentsDraftModel, editAgentDraft, sessionMenuChoice, sessionMenuItems } from "../src/mainview/agent-format";
import { MultiplexersSectionView } from "../src/mainview/components/settings/MultiplexersSection";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { multiplexersDraftModel } from "../src/mainview/multiplexer-format";
import { SETTINGS_SECTIONS, sessionsOf } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { SETTINGS_SECTION_LABELS } from "../src/mainview/shell";
import { closeTerminalLabel, describeSessionChip, sessionKindMark } from "../src/mainview/terminal-format";
import { AGENT_COMMAND_LIMIT, DEFAULT_AGENTS } from "../src/shared/agent";
import {
	MULTIPLEXER_LIMIT, MULTIPLEXER_PRESETS, findMultiplexer, multiplexerCommand, multiplexerProblem, multiplexerSessionName, readMultiplexerSettings,
	sameMultiplexerSettings, writeMultiplexerSettings,
} from "../src/shared/multiplexer";
import { defaultPreferences, readPreferences } from "../src/shared/preferences";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const featureId = sampleRepositories[0]!.worktrees.find(worktree => worktree.path === FEATURE)!.id;

async function startedStore() {
	const store = createAppStore(createMockEngine(), () => () => {});
	store.start();
	await settle();
	store.select(featureId);
	return store;
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);

describe("the multiplexers preference", () => {
	test("starts as Zellij and tmux, and a saved empty list stays empty", () => {
		expect(defaultPreferences().multiplexers).toEqual([
			{ name: "Zellij", command: "zellij attach --create {session}" },
			{ name: "tmux", command: "tmux new-session -A -s {session}" },
		]);
		expect(readPreferences({}).multiplexers).toEqual(MULTIPLEXER_PRESETS);
		expect(readPreferences({ multiplexers: [] }).multiplexers).toEqual([]);
	});

	test("is read whole: one entry that cannot be read puts the presets back", () => {
		const custom = [{ name: "Byobu", command: "byobu new-session -A -s {session}" }, { name: "Zellij", command: "zellij --layout x attach --create {session}" }];
		expect(readMultiplexerSettings(custom)).toEqual(custom);
		expect(readMultiplexerSettings(writeMultiplexerSettings(custom))).toEqual(custom);
		for (const bad of [
			"tmux",
			{},
			[{ name: "A" }],
			[{ name: "A", command: 7 }],
			[{ name: "", command: "a" }],
			[{ name: " padded ", command: "a" }],
			[{ name: "A", command: "" }],
			[{ name: "A", command: `"open` }],
			[{ name: "A", command: "x".repeat(1001) }],
			[{ name: "A", command: "a" }, { name: "a", command: "b" }],
			[{ name: "Terminal", command: "bash" }],
			Array.from({ length: MULTIPLEXER_LIMIT + 1 }, (_, index) => ({ name: `Mux ${index}`, command: "a" })),
		]) {
			expect(readMultiplexerSettings(bad)).toBeUndefined();
			expect(readPreferences({ sidebarSide: "right", multiplexers: bad })).toEqual({ ...defaultPreferences(), sidebarSide: "right" });
		}
		expect(readMultiplexerSettings(Array.from({ length: MULTIPLEXER_LIMIT }, (_, index) => ({ name: `Mux ${index}`, command: "a" })))).toHaveLength(MULTIPLEXER_LIMIT);
		expect(readMultiplexerSettings([{ name: "A", command: "x".repeat(1000) }])).toHaveLength(1);
	});

	test("a command is at most as long as an agent's, and a longer one is refused with the same words", () => {
		const exact = { name: "Long", command: "x".repeat(AGENT_COMMAND_LIMIT) };
		const over = { name: "Long", command: "x".repeat(AGENT_COMMAND_LIMIT + 1) };
		expect(multiplexerProblem(exact, [])).toBeNull();
		expect(multiplexerProblem(over, [])).toBe(`The command is longer than ${AGENT_COMMAND_LIMIT} characters.`);
		expect(readMultiplexerSettings([over])).toBeUndefined();
		expect(readPreferences({ multiplexers: [over] }).multiplexers).toEqual(MULTIPLEXER_PRESETS);
		expect(multiplexerCommand(over, "s").ok).toBe(false);
	});

	test("a name differs from Terminal, every agent, and the other multiplexers, ignoring case", () => {
		expect(multiplexerProblem({ name: "terminal", command: "a" }, [])).toContain("plain shell");
		expect(multiplexerProblem({ name: "codex", command: "a" }, [], ["Codex"])).toBe('An agent is already called "codex". Choose another.');
		expect(multiplexerProblem({ name: "TMUX", command: "a" }, ["tmux"])).toBe('Another multiplexer is already called "TMUX".');
		expect(multiplexerProblem({ name: "Zellij", command: "zellij" }, ["tmux"], ["Codex"])).toBeNull();
		expect(multiplexerProblem({ name: " ", command: "a" }, [])).toBe("Give the multiplexer a name.");
		expect(multiplexerProblem({ name: "Z", command: "" }, [])).toBe("The command is empty.");
		expect(findMultiplexer(MULTIPLEXER_PRESETS, "tmux")).toEqual(MULTIPLEXER_PRESETS[1]!);
		expect(findMultiplexer(MULTIPLEXER_PRESETS, "TMUX")).toBeNull();
		expect(sameMultiplexerSettings(MULTIPLEXER_PRESETS, [...MULTIPLEXER_PRESETS].reverse())).toBe(false);
	});

	test("the Agents section refuses an agent named like a multiplexer, and the Multiplexers section one named like an agent", () => {
		const agents = agentDraftsOf([{ name: "zellij", command: "claude" }]);
		expect(agentsDraftModel(agents, [], ["Zellij"]).rows[0]!.problem).toBe('A multiplexer is already called "zellij". Choose another.');
		expect(agentsDraftModel(agents, [], []).rows[0]!.problem).toBeNull();
		const multiplexers = agentDraftsOf([{ name: "CODEX", command: "tmux" }]);
		expect(multiplexersDraftModel(multiplexers, [], ["Codex"])).toMatchObject({ canSave: false, rows: [{ problem: 'An agent is already called "CODEX". Choose another.' }] });
		expect(multiplexersDraftModel(multiplexers, [], [])).toMatchObject({ canSave: true });
	});
});

describe("{session}", () => {
	test("is the repository's folder and the branch, joined by a dash", () => {
		expect(multiplexerSessionName("/work/timber", "feat/github-issue-lookup", "/work/timber-worktrees/x")).toBe("timber-feat-github-issue-lookup");
		expect(multiplexerSessionName("/home/me/my repo/", "main", "/x")).toBe("my-repo-main");
		expect(multiplexerSessionName("C:\\work\\repo", "main", "C:\\work\\repo-wt")).toBe("repo-main");
	});

	test("turns every character outside letters, digits, dash, and underscore into a dash, and squeezes runs", () => {
		expect(multiplexerSessionName("/r/app", "fix: spaces  and / slashes // here", "/w")).toBe("app-fix-spaces-and-slashes-here");
		expect(multiplexerSessionName("/r/app", "feature_x.1", "/w")).toBe("app-feature_x-1");
		// One dash for each run, whatever it is made of, and each character of a run counts once.
		expect(multiplexerSessionName("/r/app", "a--b---c", "/w")).toBe("app-a-b-c");
		expect(multiplexerSessionName("/r/app", "caf\u00e9/\u65e5\u672c\u8a9e/\u{1f600}x", "/w")).toBe("app-caf-x");
		expect(multiplexerSessionName("/r/app", "a;b$(c)`d`|e&f'g\"h", "/w")).toBe("app-a-b-c-d-e-f-g-h");
	});

	test("uses the worktree's folder name on a detached HEAD, and when the branch is empty", () => {
		expect(multiplexerSessionName("/work/timber", null, "/work/timber-worktrees/review 42")).toBe("timber-review-42");
		expect(multiplexerSessionName("/work/timber", "", "/work/timber-worktrees/review 42")).toBe("timber-review-42");
	});

	test("is cut to 60 characters, never starts or ends with a dash, and is never empty", () => {
		const long = multiplexerSessionName("/work/timber", "x".repeat(200), "/w");
		expect(long).toHaveLength(60);
		expect(long.startsWith("timber-xxx")).toBe(true);
		// A cut that lands after a dash drops that dash.
		expect(multiplexerSessionName("/r/app", `${"a".repeat(55)}/bbbbbbbbbb`, "/w")).toBe(`app-${"a".repeat(55)}`);
		expect(multiplexerSessionName("/r/.hidden", "-x", "/w")).toBe("hidden-x");
		expect(multiplexerSessionName("/r/.dot", "main", "/w")).toBe("dot-main");
		expect(multiplexerSessionName("", null, "")).toBe("timber");
		expect(multiplexerSessionName("/r/\u65e5\u672c", "\u8a9e", "/w")).toBe("timber");
	});

	test("is the same for the same worktree, and differs between worktrees", () => {
		const one = multiplexerSessionName("/work/timber", "feat/a", "/work/timber-worktrees/a");
		expect(multiplexerSessionName("/work/timber", "feat/a", "/work/timber-worktrees/a")).toBe(one);
		expect(multiplexerSessionName("/work/timber", "feat/b", "/work/timber-worktrees/b")).not.toBe(one);
		expect(multiplexerSessionName("/work/other", "feat/a", "/work/other-worktrees/a")).not.toBe(one);
	});

	test("replaces an argument that is exactly {session}, or holds it, and nothing else", () => {
		expect(multiplexerCommand(MULTIPLEXER_PRESETS[0]!, "app-main")).toEqual({ ok: true, executable: "zellij", arguments: ["attach", "--create", "app-main"] });
		expect(multiplexerCommand(MULTIPLEXER_PRESETS[1]!, "app-main")).toEqual({ ok: true, executable: "tmux", arguments: ["new-session", "-A", "-s", "app-main"] });
		expect(multiplexerCommand({ command: `x --n={session}-{session} '{session}' $HOME {Session} {session}` }, "a")).toEqual({
			ok: true, executable: "x", arguments: ["--n=a-a", "a", "$HOME", "{Session}", "a"],
		});
		// The executable is never expanded.
		expect(multiplexerCommand({ command: "{session} attach" }, "a")).toEqual({ ok: true, executable: "{session}", arguments: ["attach"] });
		expect(multiplexerCommand({ command: "" }, "a")).toEqual({ ok: false, message: "The command is empty." });
	});
});

describe("the + menu with multiplexers", () => {
	test("lists the multiplexers after the agents, each with its exact command", () => {
		expect(sessionMenuItems(DEFAULT_AGENTS, MULTIPLEXER_PRESETS)).toEqual([
			{ agent: null, label: "Terminal", detail: "Your shell" },
			{ agent: "Claude Code", label: "Claude Code", detail: "claude" },
			{ agent: "Codex", label: "Codex", detail: "codex" },
			{ agent: "Zellij", label: "Zellij", multiplexer: true, detail: "zellij attach --create '{session}'" },
			{ agent: "tmux", label: "tmux", multiplexer: true, detail: "tmux new-session -A -s '{session}'" },
		]);
	});

	test("each multiplexer starts as one, and the two entries after them open Settings", () => {
		const items = sessionMenuItems(DEFAULT_AGENTS, MULTIPLEXER_PRESETS);
		expect(sessionMenuChoice(items, 3, [], true)).toEqual({ kind: "start", agent: "Zellij", multiplexer: true });
		expect(sessionMenuChoice(items, 2, [], true)).toEqual({ kind: "start", agent: "Codex" });
		expect(sessionMenuChoice(items, 5, [], true)).toEqual({ kind: "set-up" });
		expect(sessionMenuChoice(items, 6, [], true)).toEqual({ kind: "set-up", section: "multiplexers" });
		expect(sessionMenuChoice(items, 7, [], true)).toBeNull();
		expect(sessionMenuChoice(items, 6)).toBeNull();
	});

	test("the sidebar names the section, and Settings lists it after Agents and Orchestration", () => {
		expect(SETTINGS_SECTIONS.indexOf("multiplexers")).toBe(SETTINGS_SECTIONS.indexOf("orchestration") + 1);
		expect(SETTINGS_SECTIONS.indexOf("orchestration")).toBe(SETTINGS_SECTIONS.indexOf("agents") + 1);
		expect(SETTINGS_SECTION_LABELS.multiplexers).toBe("Multiplexers");
	});

	test("the pane with no session offers each multiplexer, and the menu offers both ways to Settings", async () => {
		const store = await startedStore();
		const markup = render(store);
		expect(markup).toContain('title="Start Zellij: zellij attach --create &#x27;{session}&#x27;">Start Zellij</button>');
		expect(markup).toContain('title="Start tmux: tmux new-session -A -s &#x27;{session}&#x27;">Start tmux</button>');
		expect(markup).toContain(">Set up agents</button>");
		expect(markup).toContain(">Set up multiplexers</button>");
		await store.savePreferences({ multiplexers: [] });
		expect(render(store)).not.toContain("Start Zellij");
	});
});

describe("multiplexer sessions in the store", () => {
	test("start from their name, as kind multiplexer, named after the multiplexer, with the session name in the command", async () => {
		const store = await startedStore();
		const start = (multiplexer: string) => store.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, multiplexer });
		await start("Zellij");
		await start("tmux");
		await start("Zellij");
		await settle();
		const sessions = sessionsOf(store.getState(), featureId);
		expect(sessions.map(session => [session.kind, session.name, session.path])).toEqual([
			["multiplexer", "Zellij", FEATURE], ["multiplexer", "tmux", FEATURE], ["multiplexer", "Zellij 2", FEATURE],
		]);
		expect(sessions[0]!.command).toBe("/usr/local/bin/zellij attach --create timber-feat-github-issue-lookup");
		expect(sessions[1]!.command).toBe("/usr/local/bin/tmux new-session -A -s timber-feat-github-issue-lookup");
		expect(describeSessionChip(sessions[0]!, false)).toBe("Multiplexer, zellij");
		expect(closeTerminalLabel(sessions[0]!)).toBe("Close Zellij. Its multiplexer sessions keep running");
		expect(sessionKindMark("multiplexer")).toBe("\u229E");
		const markup = render(store);
		expect(markup).toContain('<span class="session-name">Zellij</span>');
		expect(markup).toContain('<span class="session-kind" aria-hidden="true">\u229E</span>');
	});

	test("a multiplexer that is not saved starts nothing, not even a shell, and says where to set it up", async () => {
		const store = await startedStore();
		await store.savePreferences({ multiplexers: [] });
		await store.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, multiplexer: "Zellij" });
		expect(store.getState().terminals).toEqual([]);
		expect(store.getState().terminalProblem).toMatchObject({ agent: "Zellij" });
		expect(store.getState().terminalProblem?.message).toContain('No multiplexer called "Zellij" is set in Settings, Multiplexers');
	});

	test("a multiplexer and an agent run side by side in one worktree", async () => {
		const store = await startedStore();
		await store.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, agent: "Codex" });
		await store.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, multiplexer: "tmux" });
		await settle();
		expect(sessionsOf(store.getState(), featureId).map(session => [session.kind, session.name])).toEqual([["agent", "Codex"], ["multiplexer", "tmux"]]);
	});
});

describe("the Multiplexers section of Settings", () => {
	const noop = () => {};
	const view = (drafts: ReturnType<typeof agentDraftsOf>, saved = MULTIPLEXER_PRESETS, agentNames: string[] = []) =>
		renderToStaticMarkup(
			<MultiplexersSectionView
				drafts={drafts} save={{ state: "idle" }} onAdd={noop} onEdit={noop} onRemove={noop} onSave={noop}
				model={multiplexersDraftModel(drafts, saved, agentNames)}
			/>,
		);

	test("shows each multiplexer's name, command, and the exact command, offers the missing presets, and says what a chip is", () => {
		const markup = view(agentDraftsOf([{ name: "tmux", command: "tmux new-session -A -s {session}" }]));
		expect(markup).toContain("<h3");
		expect(markup).toContain("Multiplexers");
		expect(markup).toContain('value="tmux"');
		expect(markup).toContain('aria-label="Command of tmux">tmux new-session -A -s &#x27;{session}&#x27;</pre>');
		expect(markup).toContain(">Add Zellij</button>");
		expect(markup).not.toContain(">Add tmux</button>");
		expect(markup).toContain(">Add another multiplexer</button>");
		expect(markup).toContain("One chip runs the whole multiplexer, so its panes get no chips of their own. Zellij reports one status for all its panes, tmux none. Closing the chip leaves the multiplexer&#x27;s sessions running.");
		expect(view([])).toContain("No multiplexers. The + menu offers none.");
	});

	test("Save is unavailable until something differs, and while a row cannot be saved", () => {
		const saved = agentDraftsOf(MULTIPLEXER_PRESETS);
		expect(multiplexersDraftModel(saved, MULTIPLEXER_PRESETS, []).canSave).toBe(false);
		const added = addAgentDraft(saved, { name: "Byobu", command: "byobu new-session -A -s {session}" });
		expect(multiplexersDraftModel(added, MULTIPLEXER_PRESETS, [])).toMatchObject({ canSave: true, multiplexers: [...MULTIPLEXER_PRESETS, { name: "Byobu", command: "byobu new-session -A -s {session}" }] });
		const blank = addAgentDraft(saved);
		expect(multiplexersDraftModel(blank, MULTIPLEXER_PRESETS, []).rows[2]!.problem).toBe("Give the multiplexer a name.");
		expect(view(blank)).not.toContain('role="alert"');
		const clash = editAgentDraft(blank, blank[2]!.key, { name: "ZELLIJ", command: "z" });
		expect(view(clash)).toContain('Another multiplexer is already called &quot;ZELLIJ&quot;.');
		expect(multiplexersDraftModel([], MULTIPLEXER_PRESETS, [])).toMatchObject({ canSave: true, multiplexers: [] });
		const tooMany = agentDraftsOf(Array.from({ length: MULTIPLEXER_LIMIT + 1 }, (_, index) => ({ name: `M ${index}`, command: "m" })));
		expect(multiplexersDraftModel(tooMany, [], [])).toMatchObject({ canSave: false, error: "The list can hold 20 multiplexers at most. Remove 1." });
	});

	test("saves only the multiplexers, and the menu follows what was saved", async () => {
		const store = await startedStore();
		await store.savePreferences({ multiplexers: [{ name: "Byobu", command: "byobu new-session -A -s {session}" }] });
		expect(store.getState().preferences.multiplexers).toEqual([{ name: "Byobu", command: "byobu new-session -A -s {session}" }]);
		expect(store.getState().preferences.agents).toEqual(DEFAULT_AGENTS);
		expect(render(store)).toContain(">Start Byobu</button>");
		expect(render(store)).not.toContain(">Start Zellij</button>");
	});
});
