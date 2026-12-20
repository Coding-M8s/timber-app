import type { Engine } from "../shared/engine";
import type { Repository } from "../shared/model";
import type { MockEngine } from "../mainview/engine/mock";
import type { PhoneEngine, PhoneHandover, PhoneLive, PhonePush, PhoneTerminalSize, PhoneTerminals } from "../shared/phone/methods";
import { type PhoneFileEditing, textDigest } from "../shared/phone/file-saves";
import { NOT_SAVED } from "../shared/worktree-files";
import { fromB64 } from "../shared/phone/secure-channel";
import { demoBots } from "./demo-bots";
import { type PhoneUploads, uploadProblem } from "../shared/phone/uploads";
import { addSampleArena, demoPick } from "./demo-arena";

/** The sample worktree the demo leaves in the middle of a merge. */
export const DEMO_CONFLICT_WORKTREE = "/work/api-server-worktrees/feat-rate-limit-headers";

/**
 * The phone page's demo: the mock engine of `bun run dev:web`, on its sample
 * repositories, with a few sample sessions open. It is held in memory only,
 * so no socket is opened and nothing is saved (see docs/phone.md). It is
 * imported when the demo starts, so the page a phone loads from a desktop does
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
export async function createDemoEngine(): Promise<PhoneEngine> {
	const [{ browserSampleTags, createMockEngine, sampleRepositories }, { conflictedSample, modifiedSample }] = await Promise.all([import("../mainview/engine/mock"), import("../mainview/engine/mock-file-changes")]);
	// The browser build's own tags, a colored header, and a colored group (issue 912), so the demo shows the list in color.
	const engine = createMockEngine(sampleRepositories, undefined, { sidebar: browserSampleTags });
	// One worktree is in the middle of a merge with a conflict, for its Changes tab (issue 817).
	engine.setFileChanges(DEMO_CONFLICT_WORKTREE, [conflictedSample("src/limits.ts"), modifiedSample("src/headers.ts")]);
	engine.setOperation(DEMO_CONFLICT_WORKTREE, "merge");
	const timber = sampleRepositories.find(repository => repository.name === "timber");
	const worktree = timber?.worktrees.find(each => !each.primary);
	if (!timber || !worktree) throw new Error("The sample repositories have no linked worktree of timber to open sessions in.");
	const where = (path: string) => ({ repository: timber.path, worktree: path, cols: 80, rows: 24 });
	const agent = await engine.openTerminal({ ...where(worktree.path), agent: "Claude Code" });
	const shell = await engine.openTerminal(where(worktree.path));
	if (agent.outcome !== "opened" || shell.outcome !== "opened") throw new Error("The demo could not open its sample sessions.");
	await engine.renameTerminal(shell.session.id, "zsh");
	await startSampleAgents(engine, agent.session.id, sampleRepositories, timber, worktree.path);
	// An empty group beside the sample's own (issue 913): a repository can be moved into it, and the two groups past each other.
	await engine.createRepositoryGroup("Tools");
	await addSampleArena(engine, timber);
	// The mock's own calls, taken before the demo's `widenTerminal` replaces the mock's on the same object.
	const { readTerminal, terminalSize, widenTerminal, see } = engine;
	const bots = await demoBots(engine, timber.path, worktree);
	const { removeRepository, listTerminals, closeTerminal } = engine;
	/** The sessions of a removed repository end with it, as the desktop ends them for a phone (issue 914). The mock leaves that to the window, as the desktop does for its own. */
	const removing: Pick<Engine, "removeRepository"> = {
		async removeRepository(path) {
			const result = await removeRepository(path);
			if (result.outcome !== "removed") return result;
			for (const session of await listTerminals()) if (session.repository === path) await closeTerminal(session.id);
			return result;
		},
	};
	return Object.assign(engine, removing, bots, demoTerminals({ readTerminal, terminalSize, widenTerminal, see }), demoPush(), demoUploads(), demoFileEditing(engine), demoLive(), { pickArena: demoPick(engine) });
}

/**
 * The demo's agents (issue 815), so the summary at the top of Workspace shows all three counts: the Claude Code agent
 * working, another that needs you in a second worktree of timber, and one that is done in api-server's own folder. Each
 * is in a listed worktree. A sample that cannot start is left out, as the mock's own samples are.
 */
async function startSampleAgents(
	engine: Pick<MockEngine, "openTerminal" | "agentStatus">, working: string, repositories: readonly Repository[], timber: Repository, shown: string,
): Promise<void> {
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
		if (opened.outcome === "opened") engine.agentStatus(opened.session.id, sample.report);
	}
}

/**
 * Following a terminal in the demo, as the bridge answers it: the snapshot from `readTerminal` with the size the
 * session has, then every part the mock engine prints. A phone turned sideways lends columns with `widenTerminal`,
 * and the listeners of `onTerminalSize` hear the size that gives.
 */
export function demoTerminals(
	engine: Pick<Engine, "readTerminal"> & {
		terminalSize(id: string): { cols: number; rows: number } | null;
		widenTerminal(id: string, cols: number | null): void;
		/** The mock's `see`: a session seen on a phone is read on every other screen too (issue 815). */
		see(id: string): void;
	},
): PhoneTerminals {
	const listeners = new Set<(size: PhoneTerminalSize) => void>();
	return {
		async subscribeTerminal(id) {
			const snapshot = await engine.readTerminal(id);
			const size = engine.terminalSize(id);
			if (snapshot === null || size === null) return { outcome: "gone" };
			return { outcome: "subscribed", data: snapshot.data, seq: snapshot.seq, cols: size.cols, rows: size.rows };
		},
		unsubscribeTerminal: () => undefined,
		seeTerminal: id => engine.see(id),
		widenTerminal(id, cols) {
			const before = engine.terminalSize(id);
			engine.widenTerminal(id, cols);
			const after = engine.terminalSize(id);
			if (after === null || (before !== null && before.cols === after.cols && before.rows === after.rows)) return;
			for (const listener of [...listeners]) listener({ id, ...after });
		},
		onTerminalSize(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		onShownAsked: () => () => undefined,
		answerShown: () => undefined,
	};
}

/** The demo sends no notifications: the desktop's switch reads off, and turning one on says why not. */
export function demoPush(): PhonePush & PhoneHandover {
	return {
		readPush: async () => ({ key: "", enabled: false, subscribed: false, held: null }),
		setPush: () => Promise.reject(new Error("The demo sends no notifications.")),
		onNoticeCleared: () => () => undefined,
		newAppCode: () => Promise.reject(new Error("The demo has no desktop to pair an app with.")),
	};
}

/**
 * Files in the demo (issue 866): held in memory only, as the desktop holds them in a folder. A file is whole once
 * its size has come; sending needs every id to be a whole file, and uses them up. Nothing is typed anywhere.
 */
export function demoUploads(): PhoneUploads {
	const files = new Map<string, { size: number; received: number }>();
	let last = 0;
	return {
		async startUpload({ name, size }) {
			const problem = uploadProblem({ name, size });
			if (problem !== null) throw new Error(problem);
			last += 1;
			const id = `demo-upload-${last}`;
			files.set(id, { size, received: 0 });
			return { id };
		},
		async uploadPart({ id, offset, data }) {
			const file = files.get(id);
			if (file === undefined) throw new Error("This file is not being sent.");
			const bytes = fromB64(data);
			if (bytes === null || offset !== file.received || file.received + bytes.length > file.size) throw new Error("This part does not follow the last one.");
			file.received += bytes.length;
		},
		async dropUpload(id) {
			files.delete(id);
		},
		async sendUploads({ ids }) {
			const unusable = ids.some(id => {
				const file = files.get(id);
				return file === undefined || file.received !== file.size;
			});
			if (unusable) return { outcome: "refused", message: "A file is not whole or was already sent. Remove it and attach it again." };
			for (const id of ids) files.delete(id);
			return { outcome: "pasted" };
		},
	};
}

/** Editing in the demo (issue 823): the mock engine's own pretend disk, with the desktop's check that the file still holds the text the edit started from. */
export function demoFileEditing(engine: Pick<Engine, "readWorktreeFile" | "writeWorktreeFile">): PhoneFileEditing {
	return {
		async saveWorktreeFile({ text, base, ...file }) {
			const now = await engine.readWorktreeFile(file);
			if (now.outcome !== "read") return now;
			if (now.content.kind !== "text" || textDigest(now.content.text) !== base) return { outcome: "changed", path: file.path, content: now.content, message: `${file.path} changed on the desktop since it was opened. ${NOT_SAVED}` };
			const answer = await engine.writeWorktreeFile({ ...file, text, expected: now.content.text });
			return answer.outcome === "saved" ? { outcome: "saved", path: answer.path } : answer;
		},
	};
}

/**
 * The demo has no files to watch: watching a worktree resolves, and what the desktop would tell about its agents, its
 * notifications, and edits never happens. The mock engine's own `onSidebarChanged` and `onPullRequestsChanged` fire
 * when the demo changes the sidebar. Its fetches show only Fetch now's answer, as before the current desktop wired
 * the demo as it wires a desktop (issue 1078): the mock's `fetchChanged` is not passed on.
 */
export function demoLive(): PhoneLive & Pick<PhoneEngine, "onFetchChanged"> {
	return {
		onFetchChanged: () => () => undefined,
		onAgentsChanged: () => () => undefined,
		onChopOptionsChanged: () => () => undefined,
		onSleepingChanged: () => () => undefined,
		onPushChanged: () => () => undefined,
		readPermissions: async () => ({ conflicts: true, edit: true, repositories: true, removal: true }),
		onPermissionsChanged: () => () => undefined,
		watchWorktree: async () => undefined,
		onWorktreeEdited: () => () => undefined,
	};
}
