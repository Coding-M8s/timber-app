import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { handleWaitingKey } from "../src/mainview/components/WaitingShortcut";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { browserSampleAgents } from "../src/mainview/engine/mock-sample-agents";
import { memorySessionStorage } from "../src/mainview/engine/mock-session-storage";
import { paletteEntries } from "../src/mainview/palette";
import { runPaletteEntry } from "../src/mainview/palette-run";
import { waitingSessions, workingAgents, workingSessions } from "../src/mainview/store/state";
import { onScreen, sessionShown } from "../src/mainview/on-screen";
import { createAppStore } from "../src/mainview/store/store";
import { takeTerminalFocus } from "../src/mainview/terminal-focus";
import {
	NONE_WORKING, WORKING_LABEL, describeWorking, describeWorkingButton, describeWorkingFor, describeWorkingWhere, goToAgentLabel, isWorkingAgent, workingHint, workingOrder,
} from "../src/mainview/working-agents";
import { withWorkingSince } from "../src/shared/session-status";
import { DEFAULT_SHORTCUTS } from "../src/shared/shortcuts";
import type { TerminalSession } from "../src/shared/terminal";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const API = "/work/api-server";
const featureId = sampleRepositories[0]!.worktrees.find(worktree => worktree.path === FEATURE)!.id;
const primaryId = sampleRepositories[0]!.worktrees.find(worktree => worktree.path === TIMBER)!.id;
const apiId = sampleRepositories[1]!.worktrees.find(worktree => worktree.path === API)!.id;
const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);

const blocked = { state: "blocked", kind: "permission", progress: null, app: null, title: null, message: null } as const;
const working = { ...blocked, state: "working", kind: null } as const;
const done = { ...blocked, state: "done", kind: null } as const;
const session = (id: string, change: Partial<TerminalSession> = {}): TerminalSession => ({
	id, kind: "agent", name: "Codex", repository: TIMBER, worktree: featureId, path: FEATURE, shell: "/usr/local/bin/codex", command: "codex",
	state: { kind: "running" }, status: null, children: [], ...change,
});

describe("when a session started working", () => {
	test("is stamped when it starts, kept while it works, and dropped when it stops", () => {
		const started = withWorkingSince(session("a"), session("a", { status: working }), 1000);
		expect(started.workingSince).toBe(1000);
		// Still working later, even as a change that does not carry the time: the time it started stays.
		const { workingSince: _, ...plain } = started;
		expect(withWorkingSince(started, { ...plain, status: { ...working, message: "Thinking" } }, 5000).workingSince).toBe(1000);
		// Needs you, done, and exited each end it.
		for (const after of [session("a", { status: blocked }), session("a", { status: done }), { ...started, state: { kind: "exited", exitCode: 0, signal: null } } as TerminalSession]) {
			expect(withWorkingSince(started, after, 5000).workingSince).toBeUndefined();
			expect("workingSince" in withWorkingSince(started, { ...after, workingSince: 1000 }, 5000)).toBe(false);
		}
		// A child that needs the person ends it, as it makes the session Needs you.
		const child = { ...blocked, id: "review" };
		expect(withWorkingSince(started, { ...started, children: [child] }, 5000).workingSince).toBeUndefined();
		// Working again starts a new time.
		expect(withWorkingSince(session("a", { status: blocked }), { ...plain, status: working }, 9000).workingSince).toBe(9000);
	});

	test("answers the same session when nothing changes", () => {
		const idle = session("a");
		expect(withWorkingSince(null, idle, 1)).toBe(idle);
		const stamped = session("a", { status: working, workingSince: 3 });
		expect(withWorkingSince(stamped, stamped, 9)).toBe(stamped);
	});
});

describe("how long a session worked (issue 920)", () => {
	test("adds each spell that ends, once, and keeps the total while it works again", () => {
		const started = withWorkingSince(session("a"), session("a", { status: working }), 1000);
		expect(started.worked).toBeUndefined();
		const finished = withWorkingSince(started, session("a", { status: done }), 5000);
		expect(finished.worked).toBe(4000);
		expect("workingSince" in finished).toBe(false);
		// A change after it ended adds nothing more.
		expect(withWorkingSince(finished, { ...finished, status: { ...done, message: "ok" } }, 9000).worked).toBe(4000);
		// Working again: the total stays, a new spell starts, and its end adds to it.
		const again = withWorkingSince(finished, { ...finished, status: working }, 10_000);
		expect(again).toMatchObject({ workingSince: 10_000, worked: 4000 });
		expect(withWorkingSince(again, { ...again, status: blocked }, 10_500).worked).toBe(4500);
		// A change that does not carry the total keeps the one `before` has.
		const { worked: _w, ...bare } = again;
		expect(withWorkingSince(again, { ...bare, status: done }, 11_000).worked).toBe(5000);
	});

	test("reads the spell from after when there is no before, so a spread of the old session counts once", () => {
		const working1 = session("a", { status: working, workingSince: 2000, worked: 100 });
		const ended = withWorkingSince(null, { ...working1, status: done }, 3000);
		expect(ended.worked).toBe(1100);
		expect("workingSince" in ended).toBe(false);
		expect(withWorkingSince(null, ended, 9000).worked).toBe(1100);
		// Working with no spell recorded yet takes none from `worked`.
		expect(withWorkingSince(null, (({ workingSince: _s, ...rest }) => rest)(working1), 7000)).toMatchObject({ workingSince: 7000, worked: 100 });
		// A clock that went back adds nothing negative.
		expect(withWorkingSince(null, { ...working1, status: done }, 1000).worked).toBe(100);
	});

	test("a session that never worked keeps no total, and an unchanged one is answered as it is", () => {
		const idle = session("a");
		expect(withWorkingSince(idle, idle, 5).worked).toBeUndefined();
		const total = session("a", { worked: 50 });
		expect(withWorkingSince(total, total, 5)).toBe(total);
		const busy = session("a", { status: working, workingSince: 3, worked: 50 });
		expect(withWorkingSince(busy, busy, 9)).toBe(busy);
	});
});

describe("the working order", () => {
	test("lists running agents that work, the one that has worked longest first", () => {
		const a = session("a", { status: working, workingSince: 300 });
		const b = session("b", { status: working, workingSince: 100 });
		const c = session("c", { status: working, workingSince: 200 });
		expect(workingOrder([a, b, c])).toEqual(["b", "c", "a"]);
	});

	test("leaves out plain terminals, exited sessions, and agents that need you, are done, or report nothing", () => {
		const terminal = session("t", { kind: "terminal", status: working, workingSince: 1 });
		const exited = session("x", { status: working, workingSince: 1, state: { kind: "exited", exitCode: 0, signal: null } });
		const asks = session("q", { status: working, workingSince: 1, children: [{ ...blocked, id: "review" }] });
		const quiet = session("n");
		const finished = session("d", { status: done });
		for (const one of [terminal, exited, asks, quiet, finished]) expect(isWorkingAgent(one)).toBe(false);
		expect(workingOrder([terminal, exited, asks, quiet, finished, session("w", { status: working, workingSince: 5 })])).toEqual(["w"]);
	});

	test("counts an agent typed into a Terminal chip while it works, and only then (issue 693)", () => {
		const typed = { program: "codex", executable: "codex" } as const;
		const terminal = (id: string, change: Partial<TerminalSession> = {}) => session(id, { kind: "terminal", shell: "/usr/bin/zsh", command: "/usr/bin/zsh", typed, ...change });
		const working = terminal("w", { status: { ...blocked, state: "working", kind: null }, workingSince: 5 });
		expect(isWorkingAgent(working)).toBe(true);
		const { typed: _left, ...left } = working;
		// Quiet, done, or asking the person; an agent that left; a shell that ended; an editor with a stray mark.
		const out = [
			terminal("q"),
			terminal("d", { status: done }),
			terminal("b", { status: blocked }),
			{ ...left, id: "l" },
			{ ...working, id: "x", state: { kind: "exited", exitCode: 0, signal: null } } as TerminalSession,
			{ ...working, id: "e", kind: "editor" } as TerminalSession,
		];
		for (const one of out) expect(isWorkingAgent(one)).toBe(false);
		// Beside a launched agent, each is listed once, longest working first.
		expect(workingOrder([...out, working, session("a", { status: { ...blocked, state: "working", kind: null }, workingSince: 1 })])).toEqual(["a", "w"]);
	});

	test("one with no time comes after those with one, and ties keep the order the sessions started", () => {
		const unknown = session("u", { status: working });
		const first = session("f", { status: working, workingSince: 50 });
		const second = session("s", { status: working, workingSince: 50 });
		expect(workingOrder([unknown, first, second])).toEqual(["f", "s", "u"]);
	});
});

describe("the working agents' words", () => {
	test("count, time, place, and labels", () => {
		expect(describeWorking(0)).toBe("");
		expect(describeWorking(3)).toBe("3 working");
		expect(describeWorkingButton(1)).toBe("1 working agent");
		expect(describeWorkingButton(2)).toBe("2 working agents");
		expect(describeWorkingFor(undefined, 10)).toBe("");
		expect(describeWorkingFor(10_000, 10_000)).toBe("0s");
		expect(describeWorkingFor(0, 45_900)).toBe("45s");
		expect(describeWorkingFor(0, 14 * 60_000 + 5_000)).toBe("14m");
		expect(describeWorkingFor(0, 2 * 3_600_000)).toBe("2h");
		expect(describeWorkingFor(0, 2 * 3_600_000 + 5 * 60_000)).toBe("2h 5m");
		// A clock behind the main process's says no time, not a negative one.
		expect(describeWorkingFor(5000, 1000)).toBe("0s");
		expect(describeWorkingWhere("timber", "feat/login")).toBe("timber / feat/login");
		expect(goToAgentLabel("Claude Code")).toBe("Go to agent: Claude Code");
		expect(goToAgentLabel("Terminal 2", "Codex")).toBe("Go to agent: Terminal 2 (Codex)");
		expect(workingHint(false)).toBe("Show working agents (Ctrl+Shift+M)");
		expect(workingHint(true)).toBe("Show working agents (Cmd+Shift+M)");
		expect(workingHint(false, "Ctrl+Shift+F")).toBe("Show working agents (Ctrl+Shift+F)");
	});

	test("the default key is free", () => {
		expect(DEFAULT_SHORTCUTS["next-working"]).toBe("Ctrl+Shift+M");
		const others = Object.entries(DEFAULT_SHORTCUTS).filter(([id]) => id !== "next-working").map(([, chord]) => chord);
		expect(others).not.toContain("Ctrl+Shift+M");
	});
});

/** A started store on the mock engine with Codex in the timber feature worktree and Claude Code in api-server, and the timber primary checkout selected. */
async function inTwoRepositories() {
	const engine = createMockEngine();
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	await store.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, agent: "Codex" });
	await store.openTerminal({ repository: API, worktree: API, cols: 80, rows: 24, agent: "Claude Code" });
	await store.openTerminal({ repository: TIMBER, worktree: TIMBER, cols: 80, rows: 24 });
	await settle();
	store.select(primaryId);
	await settle();
	const [codex, claude, shell] = store.getState().terminals;
	const report = async (id: string, pairs: string) => {
		engine.agentStatus(id, pairs);
		await settle();
		// A later report is stamped later, so the order is the order of the reports.
		await Bun.sleep(3);
	};
	return { engine, store, codex: codex!, claude: claude!, shell: shell!, report };
}

describe("the title bar's agent status, after the name or at the right (issues 783 and 887)", () => {
	/** Where each part of the title bar starts in its markup, in the order drawn, which is the order the keyboard reaches them. */
	const titleBarOrder = (store: ReturnType<typeof createAppStore>) => {
		const html = render(store);
		const header = html.slice(html.indexOf('<header class="titlebar"'), html.indexOf("</header>"));
		const parts = { logo: 'class="titlebar-logo"', breadcrumb: 'class="breadcrumb', branch: 'class="titlebar-branch"', waiting: 'class="titlebar-waiting"', working: 'class="titlebar-working"', palette: "titlebar-palette" };
		const found = Object.entries(parts).map(([name, pattern]) => [name, header.indexOf(pattern)] as const);
		expect(found.every(([, at]) => at > -1)).toBe(true);
		return found.sort((one, other) => one[1] - other[1]).map(([name]) => name);
	};
	/** The breadcrumb's class, and whether the free space after the chips is drawn. */
	const layout = (store: ReturnType<typeof createAppStore>) => {
		const html = render(store);
		return { breadcrumb: /<div class="(breadcrumb[^"]*)"/.exec(html)?.[1], space: html.includes('class="titlebar-space"') };
	};

	test("at the right by default, after the breadcrumb; after the name, the breadcrumb fits its text and the free space follows the chips, once saved", async () => {
		const { store, codex, claude, report } = await inTwoRepositories();
		await report(codex.id, "state=working");
		await report(claude.id, "state=blocked:kind=permission");
		expect(store.getState().preferences.agentChipsPlace).toBe("right");
		expect(titleBarOrder(store)).toEqual(["logo", "breadcrumb", "branch", "waiting", "working", "palette"]);
		expect(layout(store)).toEqual({ breadcrumb: "breadcrumb", space: false });
		await store.savePreferences({ agentChipsPlace: "after-name" });
		// The same order, which is the order the keyboard reaches them; only where the free space falls differs.
		expect(titleBarOrder(store)).toEqual(["logo", "breadcrumb", "branch", "waiting", "working", "palette"]);
		expect(layout(store)).toEqual({ breadcrumb: "breadcrumb breadcrumb-fit", space: true });
		const header = render(store);
		expect(header.indexOf('class="titlebar-working"')).toBeLessThan(header.indexOf('class="titlebar-space"'));
		expect(header.indexOf('class="titlebar-space"')).toBeLessThan(header.indexOf("titlebar-palette"));
		// The same buttons in both places: their words, names, and tooltips.
		const html = render(store);
		expect(html).toContain(`aria-label="${describeWorkingButton(1)}"`);
		expect(html).toContain(`title="${workingHint(false)}"`);
		expect(html).toContain('class="titlebar-waiting" aria-label="1 needs you"');
		await store.savePreferences({ agentChipsPlace: "right" });
		expect(titleBarOrder(store)).toEqual(["logo", "breadcrumb", "branch", "waiting", "working", "palette"]);
		expect(layout(store)).toEqual({ breadcrumb: "breadcrumb", space: false });
	});
});

describe("the next working agent, across repositories", () => {
	test("none working: the shortcut does nothing, the title bar shows nothing, the palette says why", async () => {
		const { store, shell, report } = await inTwoRepositories();
		// A plain terminal whose program reports working is not an agent at work.
		await report(shell.id, "state=working");
		const before = store.getState();
		expect(workingSessions(before)).toEqual([]);
		expect(store.jumpToWorking()).toBe(false);
		expect(store.getState().selection).toEqual(before.selection);
		expect(render(store)).not.toContain("titlebar-working");
		const entry = paletteEntries(store.getState()).find(candidate => candidate.label === WORKING_LABEL)!;
		expect(entry.disabledReason).toBe(NONE_WORKING);
		expect(paletteEntries(store.getState()).some(candidate => candidate.label.startsWith("Go to agent: "))).toBe(false);
	});

	test("cycles longest working first, wraps, and each leaves once it stops working", async () => {
		const { store, codex, claude, report } = await inTwoRepositories();
		// Claude Code in api-server starts working first, then Codex in timber.
		await report(claude.id, "state=working");
		await report(codex.id, "state=working");
		expect(workingSessions(store.getState())).toEqual([claude.id, codex.id]);
		const html = render(store);
		expect(html).toContain("2 working");
		expect(html).toContain(`aria-label="${describeWorkingButton(2)}"`);
		expect(html).toContain('aria-haspopup="menu"');
		expect(html).toContain('aria-expanded="false"');
		expect(html).toContain(`title="${workingHint(false)}"`);
		// The Needs you / Done button is not drawn: none needs you or is done.
		expect(html).not.toContain("titlebar-waiting");

		expect(store.jumpToWorking()).toBe(true);
		let state = store.getState();
		expect(state.selection).toEqual({ repository: API, worktree: apiId });
		expect(state.tab).toBe("workspace");
		expect(sessionShown(onScreen(state))?.id).toBe(claude.id);
		expect(takeTerminalFocus(apiId)).toBe(true);

		expect(store.jumpToWorking()).toBe(true);
		state = store.getState();
		expect(state.selection).toEqual({ repository: TIMBER, worktree: featureId });
		expect(sessionShown(onScreen(state))?.id).toBe(codex.id);

		// Around again to the one that has worked longest.
		expect(store.jumpToWorking()).toBe(true);
		expect(sessionShown(onScreen(store.getState()))?.id).toBe(claude.id);

		// Claude Code asks for permission: it leaves the working list and joins Needs you, which the waiting jump has to itself.
		await report(claude.id, "state=blocked:kind=permission");
		expect(workingSessions(store.getState())).toEqual([codex.id]);
		expect(waitingSessions(store.getState())).toEqual([claude.id]);
		expect(render(store)).toContain("1 working");
		expect(render(store)).toContain("1 needs you");

		// Back at work, it joins at the end: it started working again after Codex.
		await report(claude.id, "state=working");
		expect(workingSessions(store.getState())).toEqual([codex.id, claude.id]);

		// Done and closed both leave.
		await report(codex.id, "state=done");
		expect(workingSessions(store.getState())).toEqual([claude.id]);
		await store.closeTerminal(claude.id);
		await settle();
		expect(workingSessions(store.getState())).toEqual([]);
		expect(render(store)).not.toContain("titlebar-working");
		expect(store.jumpToWorking()).toBe(false);
	});

	test("nothing happens behind a dialog", async () => {
		const { store, claude, report } = await inTwoRepositories();
		await report(claude.id, "state=working");
		store.openDialog({ kind: "settings" });
		const before = store.getState().selection;
		expect(store.jumpToWorking()).toBe(false);
		expect(store.getState().selection).toEqual(before);
	});

	test("the palette has the next-working entry and one entry per working agent, which reveals it", async () => {
		const { store, codex, claude, report } = await inTwoRepositories();
		await report(claude.id, "state=working");
		await report(codex.id, "state=working");
		const entries = paletteEntries(store.getState());
		const next = entries.find(candidate => candidate.label === WORKING_LABEL)!;
		expect(next.disabledReason).toBeNull();
		expect(next.detail).toBe("2 working");
		expect(next.shortcut).toBe("Ctrl+Shift+M");
		const agents = entries.filter(candidate => candidate.label.startsWith("Go to agent: "));
		expect(agents.map(candidate => [candidate.label, candidate.detail])).toEqual([
			[goToAgentLabel(claude.name), "api-server / main"],
			[goToAgentLabel(codex.name), "timber / feat/github-issue-lookup"],
		]);
		expect(agents[1]!.keywords).toContain("feat/github-issue-lookup");
		expect(agents[1]!.keywords).toContain("timber");

		runPaletteEntry(store, agents[1]!, () => ({ cols: 80, rows: 24 }));
		expect(sessionShown(onScreen(store.getState()))?.id).toBe(codex.id);
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: featureId });

		runPaletteEntry(store, next, () => ({ cols: 80, rows: 24 }));
		expect(sessionShown(onScreen(store.getState()))?.id).toBe(claude.id);
	});

	test("the shortcut is its own key, as set, and leaves the waiting jump alone", async () => {
		const { store, codex, claude, report } = await inTwoRepositories();
		await report(codex.id, "state=working");
		await report(claude.id, "state=blocked:kind=permission");
		const press = (key: string) => ({ type: "keydown", key, ctrlKey: true, shiftKey: true, metaKey: false, altKey: false, repeat: false, preventDefault: () => {} });
		expect(handleWaitingKey(press("M"), () => store.jumpToWorking(), false, DEFAULT_SHORTCUTS["next-working"])).toBe(true);
		expect(sessionShown(onScreen(store.getState()))?.id).toBe(codex.id);
		expect(handleWaitingKey(press("J"), () => store.jumpToWorking(), false, DEFAULT_SHORTCUTS["next-working"])).toBe(false);
		expect(handleWaitingKey(press("J"), () => store.jumpToWaiting(), false, DEFAULT_SHORTCUTS["next-waiting"])).toBe(true);
		expect(sessionShown(onScreen(store.getState()))?.id).toBe(claude.id);
	});

	test("an agent typed into a Terminal chip in another repository counts while it works, once, and the shortcut and palette reach it (issue 693)", async () => {
		const { store, codex, report } = await inTwoRepositories();
		await store.openTerminal({ repository: API, worktree: API, cols: 80, rows: 24 });
		await settle();
		const typedIn = store.getState().terminals.at(-1)!;
		store.select(primaryId);
		await settle();
		const type = async (line: string) => {
			store.writeTerminal(typedIn.id, `${line}\r`);
			await settle();
			await Bun.sleep(3);
		};
		// An idle shell and an ordinary command stay out.
		await type("pwd");
		expect(workingSessions(store.getState())).toEqual([]);
		// Codex typed in, quiet: its mark shows, but it is not working.
		await type("codex");
		expect(store.getState().terminals.find(one => one.id === typedIn.id)!.typed?.program).toBe("codex");
		expect(workingSessions(store.getState())).toEqual([]);
		// The launched Codex works first, then the typed one: each once, in the order they started.
		await report(codex.id, "state=working");
		await type("fix the tests");
		expect(workingSessions(store.getState())).toEqual([codex.id, typedIn.id]);
		expect(render(store)).toContain("2 working");

		const entries = paletteEntries(store.getState()).filter(candidate => candidate.label.startsWith("Go to agent: "));
		const entry = entries.find(candidate => candidate.label === goToAgentLabel(typedIn.name, "Codex"))!;
		expect(entry.detail).toBe("api-server / main");
		expect(entry.hint).toBe(`Shows ${typedIn.name}, running Codex, working in api-server on main.`);
		expect(entry.keywords).toContain("Codex");
		expect(entries.find(candidate => candidate.label === goToAgentLabel(codex.name))!.hint).toBe(`Shows ${codex.name}, working in timber on feat/github-issue-lookup.`);

		// The shortcut goes to the launched one, then to the typed one in its own worktree.
		expect(store.jumpToWorking()).toBe(true);
		expect(sessionShown(onScreen(store.getState()))?.id).toBe(codex.id);
		expect(store.jumpToWorking()).toBe(true);
		expect(store.getState().selection).toEqual({ repository: API, worktree: apiId });
		expect(sessionShown(onScreen(store.getState()))?.id).toBe(typedIn.id);
		store.select(primaryId);
		await settle();
		runPaletteEntry(store, entry, () => ({ cols: 80, rows: 24 }));
		expect(sessionShown(onScreen(store.getState()))?.id).toBe(typedIn.id);

		// Done, it leaves; at work again, it joins at the end.
		await type("done");
		expect(workingSessions(store.getState())).toEqual([codex.id]);
		await type("and the docs");
		expect(workingSessions(store.getState())).toEqual([codex.id, typedIn.id]);
		// It exits to the shell mid-turn: it leaves, and typed again it is not working until it says so.
		await type("exit");
		expect(workingSessions(store.getState())).toEqual([codex.id]);
		const shell = store.getState().terminals.find(one => one.id === typedIn.id)!;
		expect(shell.typed).toBeUndefined();
		expect(shell.workingSince).toBeUndefined();
		await type("codex");
		expect(workingSessions(store.getState())).toEqual([codex.id]);
	});

	test("the menu's rows name each agent's repository and branch", async () => {
		const { store, codex, claude, report } = await inTwoRepositories();
		await report(claude.id, "state=working");
		await report(codex.id, "state=working");
		expect(workingAgents(store.getState()).map(agent => [agent.session.id, agent.repository, agent.branch])).toEqual([
			[claude.id, "api-server", "main"],
			[codex.id, "timber", "feat/github-issue-lookup"],
		]);
	});
});

describe("the browser build's sample agents", () => {
	test("work in two repositories beside one that needs you and one done, and are not saved at quit", async () => {
		const storage = memorySessionStorage();
		const engine = createMockEngine(undefined, undefined, { sampleAgents: browserSampleAgents, savedSessions: storage });
		const store = createAppStore(engine, () => () => {});
		store.start();
		for (let round = 0; round < 20 && store.getState().terminals.length < browserSampleAgents.length; round += 1) await settle();
		await settle();
		const state = store.getState();
		expect(state.terminals).toHaveLength(browserSampleAgents.length);
		const repositories = new Set(workingAgents(state).map(agent => agent.repository));
		expect(workingSessions(state)).toHaveLength(3);
		expect([...repositories].sort()).toEqual(["api-server", "timber"]);
		expect(waitingSessions(state)).toHaveLength(1);
		for (const id of [...waitingSessions(state)]) expect(workingSessions(state)).not.toContain(id);
		engine.saveSessionsNow();
		// Nothing else runs, so the save holds no session at all.
		expect(JSON.parse(storage.read() ?? "{}").worktrees).toEqual({});
		// Left out of the save only: each can still be put to sleep as any agent with a conversation can.
		const refusals = await engine.sleepable(state.terminals.map(terminal => terminal.id));
		expect(Object.values(refusals)).toEqual(state.terminals.map(() => null));
	});
});
