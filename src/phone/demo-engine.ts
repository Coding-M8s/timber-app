import { REMOVAL_OUTPUT_LIMIT, failureText } from "../shared/failure-text";
import { worktreeLabel } from "../shared/worktree-label";
import type { EndedRemovals, PhoneRemovalCalls, PhoneRemovals, StartRemovals } from "../shared/removals";
import { doneRemovedWorktree, reviewsNotDone } from "../shared/timber-done";
import { setCommandStyle } from "../shared/command-style";
import type { Engine } from "../shared/engine";
import type { Repository, Worktree } from "../shared/model";
import { type MockEngine, browserSampleTags, createMockEngine, sampleRepositories } from "../mainview/engine/mock";
import { conflictedSample, modifiedSample } from "../mainview/engine/mock-file-changes";
import { type MockSessionStorage, memorySessionStorage } from "../mainview/engine/mock-session-storage";
import type { PhoneEngine, PhoneHandover, PhoneLive, PhonePush, PhoneTerminals } from "../shared/phone/methods";
import { type PhoneFileEditing, saveIfUnchanged } from "../shared/phone/file-saves";
import type { PhoneClips } from "../shared/phone/clips";
import { type PlanLimitsShown, planAccount } from "../shared/plan-limits-shown";
import { removeWithSessions } from "../shared/phone/remove-with-sessions";
import { b64 } from "../shared/phone/secure-channel";
import { createUploadLedger } from "../shared/phone/upload-ledger";
import { demoBots } from "./demo-bots";
import type { PhoneReporting } from "../shared/phone/reports";
import { type PhoneUploads, readUploadPartParams, readUploadSendParams, readUploadStartParams } from "../shared/phone/uploads";
import { DEMO_ARENA, addSampleArena, demoPick } from "./demo-arena";

/** The sample worktree the demo leaves in the middle of a merge. */
export const DEMO_CONFLICT_WORKTREE = "/work/api-server-worktrees/feat-rate-limit-headers";

/**
 * The phone page's demo: the mock engine of `bun run dev:web`, on its sample
 * repositories, with a few sample sessions open. It is held in memory only,
 * so no socket is opened and nothing is saved (see docs/phone.md). The page
 * imports it when the demo starts, so what a phone loads from a desktop does
 * not carry it until then. It has the browser build's sample tags and header colors, so Worktree colors show.
 *
 * It answers as the whole mock engine, typed as the phone's `PhoneEngine`, so
 * a later phone issue that adds an Engine call to PHONE_METHODS needs no
 * change here: its sample data goes into the mock engine, where the desktop's
 * window uses it too. The calls the bridge answers itself, following a
 * terminal (issue 450), are not the Engine's: `demoTerminals` answers them
 * from the mock engine's own read, output, and sizes. What the desktop's window
 * writes for a phone, its bots (issue 917), is in ./demo-bots.ts.
 */
export async function createDemoEngine(answers: () => boolean = () => false): Promise<PhoneEngine> {
	// The sample folders are POSIX ones, whatever desktop was connected before.
	setCommandStyle("posix");
	// The browser build's own tags, a colored header, and a colored group (issue 912), so the demo shows the list in color.
	const engine = createMockEngine(sampleRepositories, undefined, { sidebar: browserSampleTags, savedSessions: sampleSleeping(sampleRepositories) });
	engine.missingConversations([GONE_CONVERSATION]);
	// One worktree is in the middle of a merge with a conflict, for its Changes tab (issue 817).
	engine.setFileChanges(DEMO_CONFLICT_WORKTREE, [conflictedSample("src/limits.ts"), modifiedSample("src/headers.ts")]);
	engine.setOperation(DEMO_CONFLICT_WORKTREE, "merge");
	const timber = sampleRepositories.find(repository => repository.name === "timber");
	const worktree = timber?.worktrees.find(each => !each.primary);
	if (!timber || !worktree) throw new Error("The sample repositories have no linked worktree of timber to open sessions in.");
	// Its branch has the sample review, whose latest round nobody has seen (issue 1520).
	engine.markNewReview(timber.path, worktree.branch!, 2, "mona-lee");
	const where = (path: string) => ({ repository: timber.path, worktree: path, cols: 80, rows: 24 });
	const agent = await engine.openTerminal({ ...where(worktree.path), agent: "Claude Code" });
	const shell = await engine.openTerminal(where(worktree.path));
	if (agent.outcome !== "opened" || shell.outcome !== "opened") throw new Error("The demo could not open its sample sessions.");
	await engine.renameTerminal(shell.session.id, "zsh");
	const asking = await startSampleAgents(engine, agent.session.id, sampleRepositories, timber, worktree.path);
	// An empty group beside the sample's own (issue 913): a repository can be moved into it, and the two groups past each other.
	await engine.createRepositoryGroup("Tools");
	const raced = await addSampleArena(engine, timber);
	await addSampleQueue(engine, timber.path, worktree, raced);
	const { readTerminal, terminalSize, see } = engine;
	const bots = await demoBots(engine, timber.path, worktree);
	const { removeRepository, listTerminals, closeTerminal } = engine;
	/** The sessions of a removed repository end with it, by the desktop's own rule for a phone (issue 914). The mock leaves that to the window, as the desktop does for its own. */
	const removing: Pick<Engine, "removeRepository"> = {
		removeRepository: path => removeWithSessions({ removeRepository, listTerminals, closeTerminal }, path),
	};
	return Object.assign(engine, removing, bots, demoTerminals({ readTerminal: demoQuestion({ readTerminal, printInto: engine.printInto }, asking, answers), terminalSize, see }), demoPush(), demoUploads(), demoReporting(), demoFileEditing(engine), await demoDictation(engine), demoLive(engine), demoRemovals(engine), demoAttempts(), demoContainers(engine), { pickArena: demoPick(engine) });
}

/** The mock's own containers, with what a desktop tells a phone besides (issue 1621): the demo marks none Expected. */
function demoContainers({ readContainers }: Pick<Engine, "readContainers">): Pick<Engine, "readContainers"> {
	return {
		readContainers: async request => {
			const result = await readContainers(request);
			return result.outcome === "read" ? { ...result, desktop: { expected: [], windows: false } } : result;
		},
	};
}

/** A conversation the demo's desktop no longer has. */
const GONE_CONVERSATION = "7d3b9a10-52c4-4e8f-9b61-0c5f2e8a4d17";

/** What sleeps in timber's second worktree, for its Sessions tab (issue 1164): an agent that goes back to its conversation, one whose conversation is gone, and a shell. */
function sampleSleeping(repositories: readonly Repository[]): MockSessionStorage {
	const storage = memorySessionStorage();
	const worktree = repositories.find(repository => repository.name === "timber")?.worktrees.filter(each => !each.primary)[1];
	if (worktree === undefined) return storage;
	const sessions = [
		{ kind: "agent", agent: "Claude Code", conversation: "3f0c2b7e-8d41-4a65-b0f2-61c9d7e5a823", name: "Port docs", asleep: true },
		{ kind: "agent", agent: "Codex", conversation: GONE_CONVERSATION },
		{ kind: "terminal", name: "Logs" },
	];
	storage.write(JSON.stringify({ version: 1, worktrees: { [worktree.id]: { shown: 0, sessions } } }));
	return storage;
}

/**
 * The demo's agents (issue 815), so the summary at the top of Workspace shows all three counts: the Claude Code agent
 * working, another that needs you in a second worktree of timber, and one that is done in api-server's own folder. Each
 * is in a listed worktree. A sample that cannot start is left out, as the mock's own samples are. Answers the one that needs you.
 */
async function startSampleAgents(
	engine: Pick<MockEngine, "openTerminal" | "agentStatus">, working: string, repositories: readonly Repository[], timber: Repository, shown: string,
): Promise<string | null> {
	let asking: string | null = null;
	engine.agentStatus(working, `state=working:msg=${btoa("Reading the issue")}`);
	const other = timber.worktrees.find(each => !each.primary && each.path !== shown) ?? timber.worktrees[0];
	const api = repositories.find(repository => repository.name === "api-server")?.worktrees[0];
	const samples = [
		{ worktree: other, agent: "Codex", name: "Tests", report: `state=blocked:kind=permission:msg=${btoa("approve Bash: bun run test")}` },
		{ worktree: api, agent: "Claude Code", name: "Docs pass", report: `state=done:msg=${btoa("Turn complete")}` },
	];
	for (const sample of samples) {
		if (sample.worktree === undefined) continue;
		const owner = sample.worktree === api ? repositories.find(repository => repository.name === "api-server")!.path : timber.path;
		const opened = await engine.openTerminal({ repository: owner, worktree: sample.worktree.path, cols: 80, rows: 24, agent: sample.agent, name: sample.name });
		if (opened.outcome !== "opened") continue;
		engine.agentStatus(opened.session.id, sample.report);
		if (sample.report.startsWith("state=blocked")) asking = opened.session.id;
	}
	return asking;
}

/** The question Codex CLI 0.179.0 draws before it runs a command, as recorded, for the demo's session that needs you. */
const SAMPLE_QUESTION = [
	"  Would you like to run the following command?", "", "  Environment: local", "", "  Reason: Do you want to run the tests outside the sandbox?", "",
	"  $ bun run test", "", "", "\x1b[36m› 1. Yes, proceed (y)\x1b[0m", "  2. Yes, and don't ask again for commands that start with `bun run test` (p)",
	"  3. No, and tell Codex what to do differently (esc)", "", "\x1b[2m  Press enter to confirm or esc to cancel\x1b[0m",
].join("\r\n");

/** The sample session `asking` shows its question once it is opened with the phone's Answer buttons on (issue 1163). With them off the demo is as it was. */
function demoQuestion(engine: Pick<MockEngine, "readTerminal" | "printInto">, asking: string | null, answers: () => boolean): Engine["readTerminal"] {
	let drawn = false;
	return id => {
		if (id === asking && !drawn && answers()) {
			drawn = true;
			engine.printInto(id, `\x1b[2J\x1b[H${SAMPLE_QUESTION}`);
		}
		return engine.readTerminal(id);
	};
}

/**
 * What Dispatch keeps for timber, for the Orchestration board (issue 1093): the first worktree is a worker it made, and
 * two issues wait, each blocked in the tracker, one by another issue. Orchestration is on in the mock's own settings,
 * so Dispatch and Start now work as at a desktop (issue 1094), and the two start only when the person says so. The
 * sample arena's two agents are a race (issue 1324), with what the orchestrator recommends of it.
 */
async function addSampleQueue(engine: Pick<MockEngine, "setDispatches" | "savePreferences">, repository: string, { path }: Worktree, raced: readonly { label: string; path: string }[]): Promise<void> {
	const chosen = { tracker: "jira", workflow: "explore", agent: "Claude Code", unread: null } as const;
	const url = (key: string) => `https://example.atlassian.net/browse/${key}`;
	const racers = [{ agent: "Codex" }, { agent: "Claude Code" }];
	const recommended = { label: "claude-1", reason: "It tests the backoff it added." };
	const race = raced.map(attempt => ({
		branch: DEMO_ARENA, brief: "Retry the request with a backoff.", agent: null, workflow: null, racers, worktree: attempt.path,
		attempt: { arena: DEMO_ARENA, label: attempt.label, worked: true as const, recommended },
	}));
	await engine.setDispatches(repository, {
		workers: [{ tracker: "github", key: "41", workflow: "implement", agent: "Claude Code", worktree: path }, ...race],
		queue: [
			{ ...chosen, key: "TIM-95", title: "Ports list misses services started by a second Compose file in a nested folder of the worktree", url: url("TIM-95"), wait: { on: "tracker" } },
			{ ...chosen, key: "TIM-96", title: "Retry the proxy login after a timeout", url: url("TIM-96"), wait: { on: "blockers", blockers: [{ key: "TIM-91", url: url("TIM-91") }] } },
		],
		// The race takes a place for each agent, and one more worker leaves room to dispatch.
		limit: 5,
	});
	await engine.savePreferences({ showOrchestration: true });
}

/**
 * Following a terminal in the demo, as the bridge answers it: the snapshot from `readTerminal` with the size the
 * session has, then every part the mock engine prints.
 */
export function demoTerminals(
	engine: Pick<Engine, "readTerminal"> & {
		terminalSize(id: string): { cols: number; rows: number } | null;
		/** The mock's `see`: a session seen on a phone is read on every other screen too (issue 815). */
		see(id: string): void;
	},
): PhoneTerminals {
	return {
		async subscribeTerminal(id) {
			const snapshot = await engine.readTerminal(id);
			const size = engine.terminalSize(id);
			if (snapshot === null || size === null) return { outcome: "gone" };
			return { outcome: "subscribed", data: snapshot.data, seq: snapshot.seq, cols: size.cols, rows: size.rows };
		},
		unsubscribeTerminal: () => undefined,
		readHiddenInput: async () => false,
		seeTerminal: id => engine.see(id),
		// Only the desktop sizes a terminal, and the demo has none.
		onTerminalSize: () => () => undefined,
		onShownAsked: () => () => undefined,
		// The demo has no connection to lose.
		onTypingLost: () => () => undefined,
		answerShown: () => undefined,
	};
}

/** The demo has no connection to lose, so no answer to an issue or a comment ever is (issue 1166). */
const demoAttempts = (): Pick<PhoneEngine, "readIssueAttempt"> => ({ readIssueAttempt: async () => ({ state: "unknown" }) });

/** The demo sends no notifications: the desktop's switch reads off, and turning one on says why not. */
export function demoPush(): PhonePush & PhoneHandover {
	return {
		readPush: async () => ({ key: "", enabled: false, subscribed: false, held: null }),
		setPush: () => Promise.reject(new Error("The demo sends no notifications.")),
		onNoticeCleared: () => () => undefined,
		newAppCode: () => Promise.reject(new Error("The demo has no desktop to pair an app with.")),
	};
}

/** The demo has no desktop to save a report, and the page never sends it one. */
function demoReporting(): PhoneReporting {
	return { sendProblemReport: async () => undefined };
}

/**
 * Files in the demo (issue 866), by the desktop's own readers and ledger (issue 1080), so a part out of order, a
 * file not whole, and one sent already are refused in the desktop's words. Only the counts are kept: nothing reads
 * the bytes, and nothing is typed anywhere.
 */
export function demoUploads(): PhoneUploads {
	const files = createUploadLedger<{ id: string; size: number; received: number }>();
	let last = 0;
	return {
		async startUpload(request) {
			const { size } = readUploadStartParams(request);
			last += 1;
			const id = `demo-upload-${last}`;
			files.add({ id, size, received: 0 });
			return { id };
		},
		async uploadPart(part) {
			const { id, offset, bytes } = readUploadPartParams(part);
			files.part(id, offset, bytes.length);
		},
		async dropUpload(id) {
			files.drop(id);
		},
		async sendUploads(request) {
			const batch = files.whole(readUploadSendParams(request).ids);
			if (typeof batch === "string") return { outcome: "refused", message: batch };
			files.usedUp(batch);
			return { outcome: "pasted" };
		},
	};
}

/**
 * Dictation through the desktop in the demo (issue 829): the mock engine's pretend speech to text, turned on with its
 * model there, so the switch on the Settings screen has something to use. Every recording says the same words.
 */
export async function demoDictation(engine: Pick<MockEngine, "savePreferences" | "endSpeechDownloads" | "downloadSpeechModel" | "onSpeechChanged" | "transcribeClip" | "cancelTranscription">): Promise<PhoneClips> {
	await engine.savePreferences({ speechToText: true });
	engine.endSpeechDownloads("whole");
	const ready = new Promise<void>(resolve => {
		const stop = engine.onSpeechChanged(({ kind }) => {
			if (kind !== "ready") return;
			stop();
			resolve();
		});
	});
	await engine.downloadSpeechModel();
	await ready;
	let last = 0;
	return {
		dictateClip(clip, signal) {
			last += 1;
			const id = `demo-clip-${last}`;
			signal.addEventListener("abort", () => void engine.cancelTranscription(id), { once: true });
			// The mock reads no audio, so silence as long as the clip stands for it.
			return engine.transcribeClip({ id, audio: b64(new Uint8Array(clip.length)) });
		},
	};
}

/** The demo's desktop removes the ticked worktrees one at a time, as a desktop does (issue 1346), with the mock engine's own Done. */
export function demoRemovals(engine: Pick<Engine, "applyDone" | "listRepositories">): PhoneRemovalCalls {
	let state: PhoneRemovals = { active: [], ended: [] };
	const listeners = new Set<(state: PhoneRemovals) => void>();
	const tell = (next: PhoneRemovals) => {
		state = next;
		for (const listener of [...listeners]) listener(state);
	};
	const without = (repository: string, path: string) => state.active.filter(row => row.repository !== repository || row.path !== path);
	let runs = 0;
	async function run({ repository, worktrees }: StartRemovals): Promise<void> {
		const listed = (await engine.listRepositories()).find(each => each.path === repository);
		const failures: EndedRemovals["failures"] = [];
		const reviews: EndedRemovals["reviews"] = [];
		for (const { path, preview } of worktrees) {
			tell({ ...state, active: state.active.map(row => row.repository === repository && row.path === path ? { ...row, status: "removing" } : row) });
			const result = await engine.applyDone({ repository, path, preview });
			const worktree = listed?.worktrees.find(each => each.path === path);
			const label = worktree ? worktreeLabel(worktree) : path;
			if (result.outcome !== "removed" && !doneRemovedWorktree(result)) failures.push({ label, problem: failureText(result.failure, REMOVAL_OUTPUT_LIMIT) });
			// The mock records a kept review only for one it was asked to delete.
			reviews.push(...reviewsNotDone(label, result.review, true));
			tell({ ...state, active: without(repository, path) });
		}
		runs += 1;
		const end: EndedRemovals = { id: `demo-removals-${runs}`, repository, name: listed?.name ?? repository, removed: worktrees.length - failures.length, failures, reviews };
		tell({ ...state, ended: [...state.ended, end] });
	}
	return {
		async startRemovals(request) {
			tell({ ...state, active: [...state.active, ...request.worktrees.map(({ path }) => ({ repository: request.repository, path, status: "waiting" as const }))] });
			void run(request);
			return { outcome: "started" };
		},
		readRemovals: async () => state,
		dismissRemovals: async id => tell({ ...state, ended: state.ended.filter(end => end.id !== id) }),
		onRemovalsChanged(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
	};
}

/** Editing in the demo (issue 823): the mock engine's own pretend disk, with the desktop's rule that the file still holds the text the edit started from (issue 1080). */
export function demoFileEditing(engine: Pick<Engine, "readWorktreeFile" | "writeWorktreeFile">): PhoneFileEditing {
	return { saveWorktreeFile: request => saveIfUnchanged(engine, request) };
}

/**
 * The demo has no files to watch: watching a worktree resolves, and what the desktop would tell about its agents, its
 * notifications, and edits never happens. The mock engine's own `onSidebarChanged` and `onPullRequestsChanged` fire
 * when the demo changes the sidebar. Its fetches show only Fetch now's answer, as before the current desktop wired
 * the demo as it wires a desktop (issue 1078): the mock's `fetchChanged` is not passed on.
 */
export function demoLive(engine: Pick<Engine, "onDispatchesChanged" | "agentUsage" | "useUsageReset" | "refreshPlanLimits">): PhoneLive & Pick<PhoneEngine, "onFetchChanged" | "readShowOrchestration" | "readPlanLimits" | "useUsageReset" | "refreshPlanLimits"> {
	// No window reads them here, so the demo reads the mock's sample limits itself (issue 1193).
	const readPlanLimits = async () => ({ accounts: (await engine.agentUsage()).map(planAccount), colors: {} });
	const listeners = new Set<(state: PlanLimitsShown) => void>();
	const { useUsageReset, refreshPlanLimits } = engine;
	const tellLimits = async () => {
		const shown = await readPlanLimits();
		for (const listener of listeners) listener(shown);
	};
	return {
		readPlanLimits,
		onPlanLimitsChanged: listener => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		// The mock's pretend reset, which asks no vendor, with the new numbers told as a desktop tells them (issue 1357).
		useUsageReset: async request => {
			const outcome = await useUsageReset(request);
			await tellLimits();
			return outcome;
		},
		// The mock's pretend read, so Refresh says when it was read anew.
		refreshPlanLimits: async request => {
			await refreshPlanLimits(request);
			await tellLimits();
		},
		onFetchChanged: () => () => undefined,
		onAgentsChanged: () => () => undefined,
		onChopOptionsChanged: () => () => undefined,
		onSleepingChanged: () => () => undefined,
		onSleepingSessionsChanged: () => () => undefined,
		onOrchestrationChanged: () => () => undefined,
		readShowOrchestration: async () => true,
		onDispatchesTold: engine.onDispatchesChanged,
		onPushChanged: () => () => undefined,
		readPermissions: async () => ({ conflicts: true, edit: true, repositories: true, issues: true, removal: true }),
		onPermissionsChanged: () => () => undefined,
		watchWorktree: async () => undefined,
		onWorktreeEdited: () => () => undefined,
	};
}
