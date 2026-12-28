import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { agentDraftsOf, agentSignInLine } from "../src/mainview/agent-format";
import { AgentField } from "../src/mainview/components/NewWorktreeDialog";
import { AgentsSectionView } from "../src/mainview/components/settings/AgentsSection";
import { signInChoice } from "../src/mainview/components/worktree-modes/agent-choice";
import { createMockEngine } from "../src/mainview/engine/mock";
import { NO_SIGN_IN_PLACE, primaryPlace, settingsSignInPlace, signInDialogWords } from "../src/mainview/sign-in-format";
import { createAppStore } from "../src/mainview/store/store";
import type { AgentSetting } from "../src/shared/agent";
import type { AgentLocation } from "../src/shared/agent-lookup";
import { AGENTS, agentById } from "../src/shared/agent-registry";
import { type AgentSignIn, type SignInState, loginCommandLine, offersSignIn, signInOffer } from "../src/shared/agent-sign-in";
import { requestedSignInOf, signInLaunchOf } from "../src/shared/open-request";
import type { OpenTerminalRequest } from "../src/shared/terminal";

const CLAUDE: AgentSetting = { name: "Claude Code", command: "claude" };
const CODEX: AgentSetting = { name: "Codex", command: "codex" };
const COPILOT: AgentSetting = { name: "Copilot", command: "copilot" };

const located = (...agents: AgentSetting[]): AgentLocation[] => agents.map(agent => ({ name: agent.name, command: agent.command, lookup: { state: "found", path: `/usr/local/bin/${agent.command}` } }));
const said = (setting: AgentSetting, signIn: SignInState, login: string | null = "codex login", agent: AgentSignIn["agent"] = "codex"): AgentSignIn => ({ setting, agent, shown: "codex login status", signIn, login });

const settle = async () => {
	for (let round = 0; round < 8; round += 1) await Bun.sleep(0);
};

describe("each agent's own login (issue 348)", () => {
	test("is the agent's executable and the registry's arguments, for each agent whose login was run", () => {
		const logins = Object.fromEntries(AGENTS.map(agent => [agent.id, agent.signIn.login && loginCommandLine(agent.executables[0]!, agent.signIn.login)]));
		expect(logins).toEqual({
			claude: "claude auth login",
			codex: "codex login",
			cursor: "cursor-agent login",
			antigravity: "agy login",
			grok: "grok login",
			opencode: "opencode auth login",
			copilot: "copilot login",
			// Qwen Code, Pi, and Amp were not run.
			qwen: null,
			pi: null,
			amp: null,
		});
		for (const agent of AGENTS) if (agent.signIn.login) expect(agent.signIn.login.checked).toMatch(/ on Linux on 2026-\d\d-\d\d$/);
	});

	test("is written with the row's executable as typed, quoted as any command line", () => {
		expect(loginCommandLine("/opt/my tools/codex", agentById("codex").signIn.login!)).toBe("'/opt/my tools/codex' login");
	});

	test("is offered signed out, or not known for want of a status command, time, or an answer; never signed in, for a key, or a command that did not start", () => {
		const offered = (signIn: SignInState) => offersSignIn(signIn);
		expect(offered({ state: "signed-out" })).toBe(true);
		expect(offered({ state: "not-known", reason: "no-command" })).toBe(true);
		expect(offered({ state: "not-known", reason: "too-long" })).toBe(true);
		expect(offered({ state: "not-known", reason: "unreadable" })).toBe(true);
		expect(offered({ state: "signed-in" })).toBe(false);
		expect(offered({ state: "not-known", reason: "key-set", variable: "CURSOR_API_KEY" })).toBe(false);
		expect(offered({ state: "not-known", reason: "not-started" })).toBe(false);
		expect(offered({ state: "not-known", reason: "not-asked" })).toBe(false);
		expect(signInOffer(said(CODEX, { state: "signed-out" }))).toBe("codex login");
		expect(signInOffer(said(CODEX, { state: "signed-out" }, null))).toBeNull();
		expect(signInOffer(null)).toBeNull();
	});
});

describe("a request to sign in", () => {
	const base: OpenTerminalRequest = { repository: "/r", worktree: "/r", cols: 80, rows: 24 };
	const asked = { agent: "Codex", shown: "codex login" };

	test("is read alone, as two texts", () => {
		expect(requestedSignInOf(base, undefined, undefined)).toEqual({ ok: true, signIn: null });
		expect(requestedSignInOf({ ...base, signIn: asked }, undefined, undefined)).toEqual({ ok: true, signIn: asked });
		for (const signIn of [{ agent: "", shown: "x" }, { agent: "Codex", shown: "" }, { agent: 1, shown: "x" }, "Codex", null]) {
			expect(requestedSignInOf({ ...base, signIn } as unknown as OpenTerminalRequest, undefined, undefined).ok).toBe(false);
		}
		const others: Partial<OpenTerminalRequest>[] = [
			{ agent: "Codex" }, { multiplexer: "tmux" }, { timberWorktreeSetup: {} }, { timberRebaseResolve: {} }, { arenaAttempt: { arena: "a", attempt: "b" } },
			{ workflowAgent: { workflow: "w" } }, { command: "ls" }, { review: "r" }, { resume: "x" }, { restore: { worktree: "w", index: 0 } }, { name: "n" },
		];
		for (const other of others) expect(requestedSignInOf({ ...base, signIn: asked, ...other }, undefined, undefined).ok).toBe(false);
		expect(requestedSignInOf({ ...base, signIn: asked }, { kind: "command", name: "ls", text: "ls" }, undefined).ok).toBe(false);
		expect(requestedSignInOf({ ...base, signIn: asked }, undefined, { name: "vim" }).ok).toBe(false);
	});

	test("starts only the row's executable with the registry's login, and only as shown", () => {
		const codex = agentById("codex");
		expect(signInLaunchOf("Codex", { executable: "codex", agent: codex, own: true }, "codex login")).toEqual({ ok: true, executable: "codex", arguments: ["login"] });
		// Copilot has no config folder variable and no status command, and signs in all the same (issue 1066).
		expect(signInLaunchOf("Copilot", { executable: "copilot", agent: agentById("copilot"), own: true }, "copilot login")).toEqual({ ok: true, executable: "copilot", arguments: ["login"] });
		const refused = (row: Parameters<typeof signInLaunchOf>[1], shown = "codex login") => {
			const result = signInLaunchOf("Codex", row, shown);
			return result.ok ? null : result.result;
		};
		expect(refused(null)).toMatchObject({ outcome: "not-configured" });
		expect(refused({ executable: "codex", agent: codex, own: true }, "codex login --device-auth")).toEqual({ outcome: "not-configured", message: "The login of Codex changed after it was shown. Nothing was started." });
		expect(refused({ executable: "codex-work", agent: codex, own: false }, "codex-work login")).toEqual({ outcome: "not-configured", message: "The app does not run codex-work to sign in, as it is not named codex. Nothing was started." });
		expect(refused({ executable: "qwen", agent: agentById("qwen"), own: true }, "qwen")).toEqual({ outcome: "not-configured", message: "The app knows no login command of Qwen Code. Nothing was started." });
	});
});

describe("Sign in in Settings, Agents", () => {
	const noop = () => {};
	const view = (signIns: AgentSignIn[], place: { repository: string; worktree: string; where: string } | null) => renderToStaticMarkup(
		<AgentsSectionView
			drafts={agentDraftsOf([CLAUDE, CODEX])} saved={[CLAUDE, CODEX]} locations={located(CLAUDE, CODEX)} signIns={signIns}
			save={{ state: "idle" }} onAdd={noop} onEdit={noop} onRemove={noop} onSave={noop} signIn={{ place, onRun: noop }}
		/>,
	);
	const place = { repository: "/work/app", worktree: "/work/app", where: "/work/app" };

	test("is on the Sign-in line of a signed out agent, and not of a signed in one", () => {
		const markup = view([said(CLAUDE, { state: "signed-in" }, "claude auth login", "claude"), said(CODEX, { state: "signed-out" })], place);
		expect(markup).toContain('aria-label="Sign in to Codex"');
		expect(markup).not.toContain('aria-label="Sign in to Claude Code"');
		expect(markup).toContain("Sign in…");
		expect(agentSignInLine(CODEX, [CODEX], located(CODEX), [said(CODEX, { state: "not-known", reason: "no-command" })])?.login).toBe("codex login");
	});

	test("is on Copilot's line with its own login, though no command says whether it is signed in (issue 1066)", async () => {
		const engine = createMockEngine();
		await engine.savePreferences({ agents: [COPILOT] });
		const signIns = await engine.agentSignIns();
		expect(signIns).toEqual([{ setting: COPILOT, agent: "copilot", shown: null, signIn: { state: "not-known", reason: "no-command" }, login: "copilot login" }]);
		expect(agentSignInLine(COPILOT, [COPILOT], located(COPILOT), signIns)?.login).toBe("copilot login");
	});

	test("is off, and says why, when there is no worktree to run it in", () => {
		const markup = view([said(CODEX, { state: "signed-out" })], null);
		expect(markup).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Sign in to Codex"/);
		expect(markup).toContain(NO_SIGN_IN_PLACE);
	});

	test("is not drawn when the view is given no way to run it", () => {
		const markup = renderToStaticMarkup(
			<AgentsSectionView drafts={agentDraftsOf([CODEX])} saved={[CODEX]} locations={located(CODEX)} signIns={[said(CODEX, { state: "signed-out" })]} save={{ state: "idle" }} onAdd={noop} onEdit={noop} onRemove={noop} onSave={noop} />,
		);
		expect(markup).not.toContain("Sign in…");
	});
});

describe("Sign in in the New worktree dialog's Agent field", () => {
	const pick = (agent: AgentSetting) => ({ source: "pick" as const, agent, workflow: null, unread: false });

	test("is offered for the chosen agent only while it says it is signed out", () => {
		const locations = located(CLAUDE, CODEX);
		expect(signInChoice(pick(CODEX), locations, [said(CODEX, { state: "signed-out" })])).toEqual({ agent: "Codex", login: "codex login" });
		expect(signInChoice(pick(CODEX), locations, [said(CODEX, { state: "signed-in" })])).toBeNull();
		expect(signInChoice(pick(CODEX), locations, [said(CODEX, { state: "not-known", reason: "no-command" })])).toBeNull();
		expect(signInChoice(pick(CODEX), [{ ...CODEX, lookup: { state: "not-found" } }], [said(CODEX, { state: "signed-out" })])).toBeNull();
		const markup = renderToStaticMarkup(<AgentField agents={[CLAUDE, CODEX]} locations={locations} signIns={[said(CODEX, { state: "signed-out" })]} plan={pick(CODEX)} repositoryAgent={null} onPick={() => {}} onSignIn={() => {}} />);
		expect(markup).toContain('aria-label="Sign in to Codex"');
	});
});

describe("where a login runs, and what its dialog says", () => {
	const worktree = (path: string, primary: boolean) => ({ id: path, path, primary }) as never;

	test("from Settings, the selected worktree, else the first repository's primary checkout, else nowhere", () => {
		const repositories = [{ path: "/work/app", name: "app", worktrees: [worktree("/work/app", true), worktree("/work/app-feature", false)] }] as never;
		expect(settingsSignInPlace({ selection: { repository: "/work/app", worktree: "/work/app-feature" }, repositories })).toEqual({ repository: "/work/app", worktree: "/work/app-feature", where: "/work/app-feature" });
		expect(settingsSignInPlace({ selection: null, repositories })).toEqual({ repository: "/work/app", worktree: "/work/app", where: "app's primary checkout, /work/app" });
		expect(settingsSignInPlace({ selection: null, repositories: [] })).toBeNull();
		expect(primaryPlace({ path: "/work/app", name: "app", worktrees: [] })).toBeNull();
	});

	test("says where it runs, and that the app keeps nothing of it", () => {
		const words = signInDialogWords("Codex", { repository: "/r", worktree: "/r", where: "/r" });
		expect(words.title).toBe("Sign in to Codex");
		expect(words.lead).toBe("Runs Codex's own login in a new session in /r. Answer its questions there, and finish in the browser if it opens one.");
		expect(words.note).toContain("The app keeps no token, key, or anything the login prints");
	});
});

describe("the store's Sign in", () => {
	async function started() {
		const engine = createMockEngine();
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		await store.loadAgentSignIns();
		const repository = store.getState().repositories[0]!;
		const primary = repository.worktrees.find(candidate => candidate.primary)!;
		return { engine, store, repository: repository.path, worktree: primary.path };
	}

	test("from Settings: Settings closes, the login opens in the worktree, and its end asks again whether each agent is signed in", async () => {
		const { engine, store, repository, worktree } = await started();
		store.openDialog({ kind: "settings", section: "agents" });
		const before = engine.signInRequests();
		await store.signInAgent({ agent: "Codex", shown: "codex login", repository, worktree }, "settings");
		expect(store.getState().dialog).toBeNull();
		const session = store.getState().terminals.find(candidate => candidate.kind === "sign-in")!;
		expect(session).toMatchObject({ name: "Sign in to Codex", path: worktree });
		expect(store.getState().selection?.worktree).toBe(session.worktree);
		expect(engine.signInRequests()).toBe(before);
		await store.closeTerminal(session.id);
		await settle();
		expect(engine.signInRequests()).toBe(before + 1);
	});

	test("from the New worktree dialog: it is put aside while the login runs, and shows again once it ends", async () => {
		const { store, repository, worktree } = await started();
		store.openDialog({ kind: "new-worktree", repository });
		const dialog = store.getState().dialog;
		await store.signInAgent({ agent: "Codex", shown: "codex login", repository, worktree }, "new-worktree");
		const session = store.getState().terminals.find(candidate => candidate.kind === "sign-in")!;
		// Out of `dialog`, so the window is not held as by an open dialog.
		expect(store.getState().dialog).toBeNull();
		expect(store.getState().signInWait).toEqual({ dialog: dialog!, session: session.id });
		await store.closeTerminal(session.id);
		await settle();
		expect(store.getState().signInWait).toBeNull();
		expect(store.getState().dialog).toBe(dialog);
	});

	test("a dialog opened meanwhile drops the one put aside", async () => {
		const { store, repository, worktree } = await started();
		store.openDialog({ kind: "new-worktree", repository });
		await store.signInAgent({ agent: "Codex", shown: "codex login", repository, worktree }, "new-worktree");
		const session = store.getState().terminals.find(candidate => candidate.kind === "sign-in")!;
		store.openDialog({ kind: "palette" });
		expect(store.getState().signInWait).toBeNull();
		store.closeDialog();
		await store.closeTerminal(session.id);
		await settle();
		expect(store.getState().dialog).toBeNull();
	});

	test("a login that does not start shows the dialog again at once, and says so, also from Settings", async () => {
		const { store, repository, worktree } = await started();
		store.openDialog({ kind: "new-worktree", repository });
		const dialog = store.getState().dialog;
		await store.signInAgent({ agent: "Codex", shown: "codex login --other", repository, worktree }, "new-worktree");
		expect(store.getState().signInWait).toBeNull();
		expect(store.getState().dialog).toBe(dialog);
		expect(store.getState().terminals.some(candidate => candidate.kind === "sign-in")).toBe(false);
		expect(store.getState().toasts.at(-1)?.text).toBe("The login of Codex did not start. The terminal pane says why.");
		store.openDialog({ kind: "settings", section: "agents" });
		await store.signInAgent({ agent: "Codex", shown: "codex login --other", repository, worktree }, "settings");
		expect(store.getState().dialog).toBeNull();
		expect(store.getState().toasts.at(-1)?.text).toStartWith("The login of Codex did not start.");
	});
});
