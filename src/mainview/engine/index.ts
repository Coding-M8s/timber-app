import { setCommandStyle } from "../../shared/command-style";
import type { Engine } from "../../shared/engine";
import { isWindows } from "../platform";
import { browserSampleRepositories, browserSampleTags, createMockEngine, sampleTimberStatuses } from "./mock";
import { applyLandingSample, landingSampleRepository } from "./mock-landing-sample";
import { browserSampleAgents } from "./mock-sample-agents";
import { browserSessionStorage } from "./mock-session-storage";

/**
 * Pick the engine for where the interface is running. Electrobun injects
 * `__electrobunWebviewId` into its webviews before any script runs; a plain
 * browser tab has no such value and gets sample data instead.
 */
/** In a browser, ?timber=not-found or ?timber=too-old shows the notice for that state, and ?timber=newer-release the banner. */
function browserTimberStatus(state: string | null) {
	if (state === "newer-release") return { ...sampleTimberStatuses.ready, newerRelease: "9.9.9" };
	if (state !== null && Object.hasOwn(sampleTimberStatuses, state)) return sampleTimberStatuses[state as keyof typeof sampleTimberStatuses];
	return sampleTimberStatuses.ready;
}

export async function createEngine(): Promise<Engine> {
	if ("__electrobunWebviewId" in window) {
		// The main process writes them the same way: it compares some of them with what the window showed.
		if (isWindows()) setCommandStyle("powershell");
		const { createDesktopEngine } = await import("./desktop");
		return createDesktopEngine();
	}
	const timber = browserTimberStatus(new URLSearchParams(location.search).get("timber"));
	// Acted commands take a moment here, so a dialog's running state can be seen.
	// The open sessions are kept in localStorage, so a reload acts out quitting and opening the app again.
	// The sidebar starts with worktrees of every tag, the timber header colored, and a colored group, Clients.
	// Agents start too: three working in timber and api-server, one that needs you, and one done (issue 561). They are not saved at quit.
	const engine = createMockEngine([...browserSampleRepositories, landingSampleRepository], timber, { commandMilliseconds: 1200, savedSessions: browserSessionStorage(), sidebar: browserSampleTags, sampleAgents: browserSampleAgents });
	// The last repository has twelve finished branches to land, once Settings, Orchestration shows Landing.
	applyLandingSample(engine);
	// A reload or a closed tab is the quit of the browser build.
	globalThis.addEventListener("pagehide", () => engine.saveSessionsNow());
	// The browser console can act out what the main process would do, for example
	// timberMock.failReads("Git is busy"), timberMock.announceChange("/work/timber"),
	// timberMock.failTimber("/work/timber", "Not a Git repository: /work/timber"),
	// timberMock.pickFolder("/tmp") to choose what Add repository picks, or
	// timberMock.endCommands("setup-fails") to choose how timber new and timber open end.
	// For the Rebase dialog: timberMock.endRebaseResults("conflicts") chooses how timber rebase ends: "rebased", "up-to-date",
	// "conflicts", "refused", "failed", or "no-result".
	// timberMock.endRebaseResolves(1) makes Resolve with AI end at once with Timber's message and exit code 1 (null keeps it running).
	// timberMock.setTimberConfig("/work/timber", { agent: { command: "claude", args: [], enabled: true, resolve_handoff: "codex" } }) acts out a handoff
	// that does not match the coding assistant, which the Rebase dialog and Settings, Agents point out.
	// For Pull: timberMock.endSyncActions("diverged") chooses how a pull ends: "pulled", "fetch-failed", "diverged",
	// "local-changes", or "failed". For Push: timberMock.endSyncActions("remote-moved") chooses how a push ends: "pushed",
	// "push-up-to-date", "remote-moved", "offline", "sign-in", or "failed".
	// For Align: timberMock.rewriteUpstream("/work/timber", "fix/macos-portability", "them") acts out who rewrote a branch ("them",
	// "you", or null when nobody can tell), and timberMock.endSyncActions(...) chooses "aligned", "fetch-failed", "local-changes", or "failed".
	// For the Done dialog: timberMock.setChanges(path, { modified: ["a.ts"] }),
	// timberMock.expirePreviewsAfter(5000), timberMock.failBranchDeletion(true), and
	// timberMock.setDoneDelay(3000) to close the dialog while a removal runs.
	// For Open in editor: timberMock.endEditorLaunches("not-found") or ("fails").
	// For the Changes view: timberMock.setNoCommit(path, true) acts out a worktree with no commit yet, so Unstage is git rm --cached -f.
	// For Uninstall in About: timberMock.endUninstalls("fails"), ("keeps-settings"), or ("unavailable").
	// For Restart now after saving a setting read at start: timberMock.endRestarts("fails") or ("unavailable"), and
	// timberMock.restartCount() counts the restarts acted out. Nothing quits.
	// For an agent writing files: timberMock.announceChangesEvery("/work/timber", 1000, true) reports a change every second and adds a file each time (null stops it).
	// For the Changes view: timberMock.failFileChanges("Git is busy"), or timberMock.setFileChanges(path, files).
	// For the file viewer: timberMock.setWorktreeFile(worktree, "notes.md", "text"), { kind: "bytes", bytes: [0] }, or null for a missing file.
	// Changing the open file acts out an agent writing it: a file tab shows it within a few seconds, or, while it holds
	// unsaved edits, says it changed on disk. timberMock.delayFileSaves(2000) slows saves.
	// For themes: timberMock.setThemeImport(text) gives Import a file, and timberMock.exportedThemes() lists what Export wrote.
	// For icons: timberMock.setIconFile(bytes) gives Choose image file its bytes (else the browser's picker opens), and
	// timberMock.setRemoteIcon(path, null) acts out a repository whose origin is not on GitHub or Bitbucket.
	// For a question on a card of the Orchestration board: timberMock.askCrew(session, "Which port?\n1. 8080\n2. 3000"),
	// with a session's id from timberMock.listTerminals().
	// For agent sessions: timberMock.missingExecutables(["codex"]) acts out an agent that is not on the PATH.
	// For timber new typed in a terminal: timberMock.typeTimberNew("/work/timber", "feat/x", true) hands a new worktree to the app,
	// timberMock.typeTimberNew("/work/timber", "feat/x", true, { setup: { workflow: null } }) one whose setup Timber left to the app,
	// and timberMock.typeTimberNew("/work/timber", "feat/x", true, { workflow: "review" }) one made with --workflow review.
	// For sessions after a restart: timberMock.saveSessionsNow() saves the open sessions as quitting does, a reload opens
	// them again, and timberMock.missingConversations([id]) acts out a conversation that is gone.
	// For agent status: timberMock.agentStatus(id, "state=blocked:kind=permission") acts out an OSC 7501 report,
	// timberMock.notices() lists the desktop notifications on screen, timberMock.alertSounds() the sounds played with their sessions, and timberMock.clickNotice(id) clicks one.
	// For tasks (subagents and background tasks): type subagents in a session to act out four child records, and subagents clear to clear them.
	// For fetching: timberMock.endFetches("offline"), ("authentication"), or ("failed") chooses how Fetch now ends,
	// and timberMock.forcePush("/work/timber", "main") acts out a fetch that found a rewritten upstream.
	// For Timber's settings: timberMock.setTimberConfig("/work/timber", { remote: "origin" }) acts out a change made
	// outside the app (a save based on the earlier read is then a conflict), timberMock.breakTimberConfig(path, "Invalid TOML")
	// a file Timber cannot read, and timberMock.setConnection(false) a login check that fails. Removing the Bitbucket login in
	// Settings, Machine makes /work/billing's pull requests need Bitbucket sign-in, and saving one reads them again;
	// timberMock.setBitbucketLoginUnknown(true) acts out a Timber that says nothing of a Bitbucket login.
	// timberMock.setCopiedFilesUnsupported(true) acts out a Timber released before copied files, which refuses to save them.
	// For workflows: timberMock.setWorkflows("/work/timber", { ok: false, message: "..." }), or null for the sample.
	// For the New worktree Tracker field: timber has GitHub and Jira, api-server GitHub only. timberMock.setGithubRemote(path, false)
	// takes GitHub away (null for the sample), and saving or removing a Jira or Linear login in Settings adds or takes away that tracker.
	// For backups: timberMock.setBackups("/work/timber", { state: "failed", message: "..." }), or null for the sample, and
	// timberMock.endBackupCommands("refused"), ("partial"), or ("no-result") chooses how a restore or delete ends.
	// For arenas: timberMock.setArenaPresets("/work/timber", [{ name: "fast", tool: "codex" }]) adds presets to New arena,
	// timberMock.endArenaCommands("setup-fails") or ("keeps") chooses how a create or pick ends, and billing has no arenas.
	// For bots: /work/timber has bug-fixer, review-watcher, and an invalid file. timberMock.setBots(path, { state: "unsupported" })
	// or a list, null for the sample; timberMock.setBotIssues(path, "bug-fixer", [{ key: "12", title: "...", url: "https://..." }]),
	// timberMock.endBotTakes("already-claimed"), ("stale-digest"), ("failed"), or ("stopped"), and timberMock.botApprovals().
	// Slack bots there: slack-triage (not connected), slack-fixer (connected), slack-teammate (a teammate's app), and
	// slack-helper (answer mode). timberMock.setSlackSupport(false) acts out a Timber older than slack blocks, which lists
	// neither answer bots nor slack blocks and cannot take --slack or create issues; timberMock.setIssueCreates(result).
	// /work/billing, on Bitbucket, has the pr bot invoice-fixer: approve it and turn it on, give it an issue with
	// timberMock.setBotIssues("/work/billing", "invoice-fixer", [...]), end its agent, then make its pull request merged
	// with timberMock.setPullRequests and its merge checked with timberMock.setBotVerify(path, worktree, { outcome: "verified", ... }).
	// A failed verify with Timber's words shows in the bot's log.
	// For a landing: timberMock.holdLanding(true) stops it between steps, timberMock.stepLanding("/work/timber-landing") takes one,
	// and timberMock.moveLandingMain("/work/timber-landing") acts out main moving before the approval.
	// The billing worktree feat/tax-rules shows every kind of change.
	// A removal and a fetch take a moment here, so the running state can be seen.
	engine.setDoneDelay(900);
	engine.setFetchDelay(900);
	Object.assign(window, { timberMock: engine });
	return engine;
}
