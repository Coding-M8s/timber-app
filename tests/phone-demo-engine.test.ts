import { taskName } from "../src/shared/dispatch";
import { expect, test } from "bun:test";
import { DEMO_CONFLICT_WORKTREE, createDemoEngine } from "../src/phone/demo-engine";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPhoneUploads } from "../src/bun/phone-uploads";
import { textDigest } from "../src/shared/phone/file-saves";
import type { Engine } from "../src/shared/engine";
import { MOCK_WORDS } from "../src/mainview/engine/mock-speech";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { withForcePushable } from "../src/mainview/engine/mock-sync";
import { agentsSummary } from "../src/phone/phone-format";
import { shownStatus } from "../src/shared/session-status";

/** The sessions of the sample arena's attempts, which the other tests leave out. */
const outsideArena = <Session extends { path: string }>(sessions: readonly Session[]) => sessions.filter(session => !session.path.includes("-worktrees/arena-"));

test("the demo engine lists the sample repositories, with the sample arena's attempts added to timber's, and sample agents and a shell in listed worktrees", async () => {
	const engine = await createDemoEngine();
	const repositories = await engine.listRepositories();
	// The one worktree stopped in a merge on a conflict carries it (issue 839). Every other sample worktree is there as it was, and timber has the three attempts of the sample arena besides.
	const conflicted = { files: 1, operation: "merge" as const };
	const arenaPaths = ["codex-1", "claude-1", "manual-1"].map(label => `/work/timber-worktrees/arena-retry-backoff-${label}`);
	const isAttempt = (repository: string, worktree: string) => repository === "/work/timber" && arenaPaths.includes(worktree);
	expect(repositories.map(repository => ({ ...repository, worktrees: repository.worktrees.filter(worktree => !isAttempt(repository.path, worktree.path)) }))).toEqual(sampleRepositories.map(repository => ({
		...repository,
		// A diverged sample branch is listed as one Force push may update, as the main process marks it.
		worktrees: repository.worktrees.map(withForcePushable).map(worktree => worktree.path === DEMO_CONFLICT_WORKTREE ? { ...worktree, conflicts: conflicted }
			// The one reviewed branch's latest round is new to the demo's person, so its row's chip is there to tap (issue 1520).
			: repository.path === "/work/timber" && worktree.branch === "feat/github-issue-lookup" ? { ...worktree, newReview: { round: 2, by: "mona-lee" } } : worktree),
	})));
	expect(repositories.find(repository => repository.path === "/work/timber")!.worktrees.map(worktree => worktree.path).filter(path => isAttempt("/work/timber", path)).sort()).toEqual([...arenaPaths].sort());

	const sessions = outsideArena(await engine.listTerminals());
	expect(sessions.map(session => [session.name, session.kind]).sort()).toEqual([["Claude Code", "agent"], ["Docs pass", "agent"], ["Tests", "agent"], ["zsh", "terminal"]]);
	const worktrees = new Set(repositories.flatMap(repository => repository.worktrees.map(worktree => worktree.id)));
	for (const session of sessions) expect(worktrees.has(session.worktree)).toBe(true);
});

test("the demo's folders are listed from its home folder down, and only a repository that is not listed yet is added (issue 914)", async () => {
	const engine = await createDemoEngine();
	const home = await engine.listHostFolders({ path: null });
	if (home.outcome !== "listed") throw new Error(home.message);
	expect([home.path, home.parent, home.more]).toEqual(["/work", null, 0]);
	const marks = Object.fromEntries(home.folders.map(folder => [folder.name, folder.repository]));
	expect(marks).toMatchObject({ "docs-site": true, notes: false, timber: true });
	expect(await engine.listHostFolders({ path: "/work/notes" })).toEqual({ outcome: "listed", path: "/work/notes", parent: "/work", folders: [{ name: "drafts", repository: false }, { name: "ideas", repository: false }], more: 0 });
	for (const path of ["/etc", "/work/../etc"]) expect(await engine.listHostFolders({ path })).toMatchObject({ outcome: "outside" });
	expect(await engine.listHostFolders({ path: "/work/none" })).toMatchObject({ outcome: "missing" });

	expect(await engine.addRepositoryFolder({ folder: "/work/docs-site" })).toMatchObject({ outcome: "added", repository: { path: "/work/docs-site" } });
	expect(await engine.addRepositoryFolder({ folder: "/work/docs-site" })).toEqual({ outcome: "already-listed", repository: "/work/docs-site" });
	expect(await engine.addRepositoryFolder({ folder: "/work/notes" })).toEqual({ outcome: "not-a-repository", folder: "/work/notes" });
	expect(await engine.addRepositoryFolder({ folder: "/etc" })).toMatchObject({ outcome: "outside" });
	expect(await engine.addRepositoryFolder({ folder: "/work/none" })).toMatchObject({ outcome: "missing" });
	expect((await engine.listRepositories()).filter(repository => repository.path === "/work/docs-site")).toHaveLength(1);
});

test("each demo engine is its own: closing or renaming a session in one leaves the other as it was", async () => {
	const first = await createDemoEngine();
	const second = await createDemoEngine();
	// The demo is the whole mock engine at run time; the phone's type shows only what it may call.
	const whole = first as unknown as Pick<Engine, "closeTerminal" | "renameTerminal">;
	const [agent, shell] = outsideArena(await first.listTerminals());
	await whole.renameTerminal(agent!.id, "renamed in the first");
	await whole.closeTerminal(shell!.id);
	expect(outsideArena(await first.listTerminals()).map(session => session.name)).toEqual(["renamed in the first", "Tests", "Docs pass"]);
	expect(outsideArena(await second.listTerminals()).map(session => session.name).sort()).toEqual(["Claude Code", "Docs pass", "Tests", "zsh"]);
});

test("a demo run does not change sampleRepositories", async () => {
	const before = structuredClone(sampleRepositories);
	const engine = await createDemoEngine();
	await engine.listRepositories();
	await engine.listTerminals();
	expect(sampleRepositories).toEqual(before);
});

test("the demo's agents show all three counts, the sample arena's two among them, each in a listed worktree (issues 815 and 920)", async () => {
	const engine = await createDemoEngine();
	const worktrees = new Set((await engine.listRepositories()).flatMap(repository => repository.worktrees.map(worktree => worktree.id)));
	const agents = (await engine.listTerminals()).filter(session => session.kind === "agent");
	expect(agents.map(session => shownStatus(session).kind).sort()).toEqual(["done", "done", "needs-you", "working", "working"]);
	for (const session of agents) expect(worktrees.has(session.worktree)).toBe(true);
	expect(agentsSummary(await engine.listTerminals(), await engine.listRepositories(), null)!.words).toBe("1 needs you, 2 working, 2 done");
});

test("seeing a session on the phone reads it in the demo, once, and only a Done, Error, or crash can be (issue 815)", async () => {
	const engine = await createDemoEngine();
	const find = async (kind: string) => (await engine.listTerminals()).find(session => shownStatus(session).kind === kind)!;
	const done = await find("done");
	const waiting = await find("needs-you");
	const changes: unknown[] = [];
	const stop = (engine as unknown as Pick<Engine, "onTerminalChanged">).onTerminalChanged(change => void changes.push(change));
	engine.seeTerminal(waiting.id);
	engine.seeTerminal("gone");
	await Bun.sleep(20);
	expect(changes).toEqual([]);
	engine.seeTerminal(done.id);
	engine.seeTerminal(done.id);
	await Bun.sleep(20);
	stop();
	expect(changes).toHaveLength(1);
	expect((await find("done")).seen).toBe("done");
	expect((await engine.listTerminals()).find(session => session.id === waiting.id)!.seen).toBeUndefined();
	expect(agentsSummary(await engine.listTerminals(), await engine.listRepositories(), null)!.words).toBe("1 needs you, 2 working, 1 done");
});

test("it opens its sessions on a page with no crypto.randomUUID, as a phone's plain http page has", async () => {
	const real = globalThis.crypto;
	Object.defineProperty(globalThis, "crypto", { configurable: true, value: { getRandomValues: <T extends ArrayBufferView>(array: T) => real.getRandomValues(array) } });
	try {
		expect(typeof crypto.randomUUID).toBe("undefined");
		expect(outsideArena(await (await createDemoEngine()).listTerminals())).toHaveLength(4);
	} finally {
		Object.defineProperty(globalThis, "crypto", { configurable: true, value: real });
	}
});

test("the demo follows a terminal as the bridge does: its scrollback and size, then what it prints, and typing reaches it", async () => {
	const engine = await createDemoEngine();
	const [agent] = outsideArena(await engine.listTerminals());
	const followed = await engine.subscribeTerminal(agent!.id);
	if (followed.outcome !== "subscribed") throw new Error(`not subscribed: ${followed.outcome}`);
	expect(followed).toMatchObject({ cols: 80, rows: 24 });
	expect(followed).toEqual({ outcome: "subscribed", ...(await engine.readTerminal(agent!.id))!, cols: 80, rows: 24 });
	engine.writeTerminal(agent!.id, "x");
	expect((engine as unknown as { typedInto(id: string): string }).typedInto(agent!.id)).toBe("x");
	expect(await engine.subscribeTerminal("gone")).toEqual({ outcome: "gone" });
	// Nothing in the demo changes a size, and unsubscribing has nothing to stop.
	expect(() => engine.onTerminalSize(() => {})()).not.toThrow();
	expect(() => engine.unsubscribeTerminal(agent!.id)).not.toThrow();
	// The demo is never asked whether it shows a session, and answering does nothing.
	expect(() => engine.onShownAsked(() => {})()).not.toThrow();
	expect(() => engine.answerShown(1, true)).not.toThrow();
});

test("the demo has no notifications: the desktop's switch reads off, and turning one on says why not", async () => {
	const engine = await createDemoEngine();
	expect(await engine.readPush()).toEqual({ key: "", enabled: false, subscribed: false, held: null });
	await expect(engine.setPush(null)).rejects.toThrow("The demo sends no notifications.");
});

test("the demo answers the file browser's calls with a tree, an ignored entry, a text file to color, and a picture (issue 822)", async () => {
	const engine = await createDemoEngine();
	const repository = (await engine.listRepositories()).find(each => each.name === "timber")!;
	const worktree = repository.worktrees.find(each => !each.primary)!;
	const place = { repository: repository.path, worktree: worktree.path };
	expect(await engine.readShowIgnoredFiles()).toBe(true);
	const root = await engine.listWorktreeFolder({ ...place, folder: "", ignored: true });
	if (root.outcome !== "listed") throw new Error("the demo did not list the worktree");
	expect(root.entries.find(entry => entry.name === "src")).toMatchObject({ kind: "folder", ignored: false });
	expect(root.entries.find(entry => entry.name === "node_modules")).toMatchObject({ kind: "folder", ignored: true });
	const hidden = await engine.listWorktreeFolder({ ...place, folder: "", ignored: false });
	expect(hidden.outcome === "listed" && hidden.entries.some(entry => entry.ignored)).toBe(false);
	const files = await engine.listWorktreeFiles({ ...place, ignored: true });
	expect(files.outcome === "listed" && files.files.some(file => file.path === "src/long.ts" && !file.ignored) && files.files.some(file => file.ignored)).toBe(true);
	expect(await engine.readWorktreeFile({ ...place, path: "src/long.ts" })).toMatchObject({ outcome: "read", content: { kind: "text" } });
	expect(await engine.readImageFile({ ...place, path: "logo.png" })).toMatchObject({ outcome: "read", content: { kind: "image", type: "png" } });
	expect(await engine.readWorktreeFile({ ...place, path: "../x" })).toMatchObject({ outcome: "outside" });
});

test("an out-of-order part gives the same message in the demo as on a desktop (issue 1080)", async () => {
	const engine = await createDemoEngine();
	const folder = mkdtempSync(join(tmpdir(), "timber-app-demo-uploads-"));
	const desktop = createPhoneUploads({ folder, deliver: () => ({ outcome: "pasted" }) });
	try {
		const inDemo = await engine.startUpload({ name: "a.txt", size: 6 });
		const onDesktop = desktop.start("phone", desktop, { name: "a.txt", size: 6 });
		await engine.uploadPart({ id: inDemo.id, offset: 0, data: btoa("abc") });
		desktop.part("phone", desktop, { id: onDesktop.id, offset: 0, bytes: new TextEncoder().encode("abc") });
		const demoSays = await engine.uploadPart({ id: inDemo.id, offset: 0, data: btoa("abc") }).then(() => "", (error: Error) => error.message);
		let desktopSays = "";
		try {
			desktop.part("phone", desktop, { id: onDesktop.id, offset: 0, bytes: new TextEncoder().encode("abc") });
		} catch (error) {
			desktopSays = (error as Error).message;
		}
		expect(demoSays).toBe("This part starts at 0, but 3 bytes came. Attach the file again.");
		expect(demoSays).toBe(desktopSays);
	} finally {
		desktop.stopped();
		rmSync(folder, { recursive: true, force: true });
	}
});

test("the demo's uploads run on the desktop's ledger: a whole file is sent once (issue 1080)", async () => {
	const engine = await createDemoEngine();
	const [agent] = await engine.listTerminals();
	const { id } = await engine.startUpload({ name: "a.png", size: 3 });
	await engine.uploadPart({ id, offset: 0, data: btoa("abc") });
	expect(await engine.sendUploads({ session: agent!.id, text: "x", ids: [id] })).toEqual({ outcome: "pasted" });
	expect(await engine.sendUploads({ session: agent!.id, text: "x", ids: [id] })).toEqual({ outcome: "refused", message: "A file is no longer on the desktop. Remove it and attach it again." });
});

test("the demo allows editing, and its save is written to its pretend disk and read back (issues 823 and 1080)", async () => {
	const engine = await createDemoEngine();
	expect(await engine.readPermissions()).toEqual({ conflicts: true, edit: true, repositories: true, issues: true, removal: true, landings: true });
	const timber = sampleRepositories.find(repository => repository.name === "timber")!;
	const place = { repository: timber.path, worktree: timber.worktrees.find(each => !each.primary)!.path, path: "src/long.ts" };
	const before = await engine.readWorktreeFile(place);
	if (before.outcome !== "read" || before.content.kind !== "text") throw new Error("the demo's sample file is not text");
	expect(await engine.saveWorktreeFile({ ...place, text: "mine\n", base: textDigest(before.content.text) })).toEqual({ outcome: "saved", path: place.path });
	expect(await engine.readWorktreeFile(place)).toMatchObject({ content: { text: "mine\n" } });
});

test("removing a repository in the demo ends its sessions and leaves the others (issues 914 and 1080)", async () => {
	const engine = await createDemoEngine();
	const timber = sampleRepositories.find(repository => repository.name === "timber")!;
	expect(await engine.removeRepository(timber.path)).toEqual({ outcome: "removed" });
	expect((await engine.listTerminals()).map(session => session.name)).toEqual(["Docs pass"]);
});

test("the demo refuses a name or size the desktop would", async () => {
	const engine = await createDemoEngine();
	await expect(engine.startUpload({ name: "a/b", size: 1 })).rejects.toThrow("name cannot be used");
	await expect(engine.startUpload({ name: "a", size: 0 })).rejects.toThrow("empty");
});

test("the demo watches nothing: watching a worktree resolves, and the live listeners take and drop a listener", async () => {
	const engine = await createDemoEngine();
	const [repository] = await engine.listRepositories();
	await expect(engine.watchWorktree({ repository: repository!.path, worktree: repository!.worktrees[0]!.path })).resolves.toBeUndefined();
	await expect(engine.watchWorktree(null)).resolves.toBeUndefined();
	for (const stop of [engine.onAgentsChanged(() => {}), engine.onChopOptionsChanged(() => {}), engine.onChopsChanged(() => {}), engine.onPushChanged(() => {}), engine.onWorktreeEdited(() => {}), engine.onSidebarChanged(() => {}), engine.onPullRequestsChanged(() => {})]) expect(() => stop()).not.toThrow();
});

test("a change to the sidebar made in the demo is told to its listeners, as the desktop's main process would", async () => {
	const engine = await createDemoEngine();
	const heard: unknown[] = [];
	engine.onSidebarChanged(state => heard.push(state));
	const whole = engine as unknown as Pick<Engine, "setHeaderColor">;
	const [repository] = await engine.listRepositories();
	// The sample timber header is color 3 already, so another color is a change.
	await whole.setHeaderColor({ kind: "repository", path: repository!.path }, 2);
	expect(heard).toHaveLength(1);
});

test("the demo engine answers a text search of a sample worktree, so the Files tab has results to show", async () => {
	const engine = await createDemoEngine();
	const timber = sampleRepositories.find(repository => repository.name === "timber")!;
	const worktree = timber.worktrees.find(each => !each.primary)!;
	// Whatever the first listed file holds, searching its first word finds that file.
	const files = await engine.listWorktreeFiles({ repository: timber.path, worktree: worktree.path, ignored: false });
	if (files.outcome !== "listed") throw new Error("the demo listed no files");
	const first = await engine.readWorktreeFile({ repository: timber.path, worktree: worktree.path, path: files.files[0]!.path });
	if (first.outcome !== "read" || first.content.kind !== "text") throw new Error("the demo's first file is not text");
	const word = first.content.text.split(/\s+/).find(each => each.length >= 3)!;
	const answer = await engine.searchWorktreeText({ repository: timber.path, worktree: worktree.path, query: word });
	expect(answer.outcome).toBe("found");
	if (answer.outcome === "found") expect(answer.matches.some(match => match.path === files.files[0]!.path)).toBe(true);
	expect((await engine.searchWorktreeText({ repository: timber.path, worktree: "/not/listed", query: word })).outcome).toBe("not-listed");
});

test("the demo's start sheet offers its found agents with their registry agent and its saved multiplexers, and a typed command opens a shell named after it (issue 950)", async () => {
	const engine = await createDemoEngine();
	const starts = await engine.listSessionStarts();
	expect(starts.agents.map(agent => agent.name)).toEqual(await engine.listStartableAgents());
	expect(starts.agents.find(agent => agent.name === "Claude Code")?.program).toBe("claude");
	expect(starts.multiplexers).toEqual(["Zellij", "tmux"]);
	const timber = sampleRepositories.find(repository => repository.name === "timber")!;
	const worktree = timber.worktrees.find(each => !each.primary)!;
	const opened = await engine.openTerminal({ repository: timber.path, worktree: worktree.path, cols: 80, rows: 24, command: "npm run dev" });
	expect(opened.outcome === "opened" && [opened.session.kind, opened.session.name]).toEqual(["terminal", "npm run dev"]);
});

test("the demo has the browser build's tags, a colored header, and a colored group, on repositories and worktrees it lists (issue 912)", async () => {
	const engine = await createDemoEngine();
	const [repositories, tags, groups, preferences] = await Promise.all([engine.listRepositories(), engine.listSidebarTags(), engine.listRepositoryGroups(), engine.listTags()]);
	const timber = repositories.find(repository => repository.name === "timber")!;
	expect(tags.repositories[timber.path]).toBe(3);
	expect(tags.groups[groups.groups[0]!.id]).toBe(2);
	expect(preferences.length).toBeGreaterThan(2);
	// The sample tags of a repository the demo does not list (billing) draw nothing.
	const tagged = Object.entries(tags.worktrees).filter(([path]) => repositories.some(repository => repository.path === path)).flatMap(([path, own]) => Object.entries(own).map(([worktree, tag]) => ({ path, worktree, tag })));
	expect(tagged.length).toBe(4);
	for (const { path, worktree, tag } of tagged) {
		expect(repositories.find(repository => repository.path === path)?.worktrees.some(listed => listed.path === worktree)).toBe(true);
		expect(preferences.some(each => each.id === tag)).toBe(true);
	}
	// A color set from the phone shows in what the demo lists, as the desktop's own would.
	const set = engine.setHeaderColor({ kind: "group", id: groups.groups[0]!.id }, null);
	expect(await set).toMatchObject({ outcome: "saved" });
	expect((await engine.listSidebarTags()).groups).toEqual({});
});

test("the demo has a second, empty group, so a repository, a group, and a worktree can all be moved (issue 913)", async () => {
	const engine = await createDemoEngine();
	const { groups, membership } = await engine.listRepositoryGroups();
	expect(groups.map(group => group.name)).toEqual(["Clients", "Tools"]);
	expect(Object.values(membership)).toContain(groups[0]!.id);
	expect(Object.values(membership)).not.toContain(groups[1]!.id);
});

test("a move in the demo is saved and told, as the desktop does: the order changes and sidebarChanged fires", async () => {
	const engine = await createDemoEngine();
	const told: string[][] = [];
	engine.onSidebarChanged(state => void told.push(state.repositories));
	const before = (await engine.listRepositories()).map(repository => repository.path);
	const order = [...before].reverse();
	expect(await engine.reorderRepositories(order)).toEqual({ outcome: "saved" });
	expect(told.at(-1)).toEqual(order);
});

const REPOSITORY = "/work/timber";

async function sampleArena(engine: Awaited<ReturnType<typeof createDemoEngine>>) {
	const list = await engine.listArenas(REPOSITORY);
	if (list.state !== "listed") throw new Error("no arenas listed");
	const arena = list.arenas[0]!;
	if (arena.outcome !== "read") throw new Error("the arena was not read");
	return arena;
}

test("the demo has a sample arena of three attempts: one agent working, one done, and a manual one", async () => {
	const engine = await createDemoEngine();
	const arena = await sampleArena(engine);
	expect(arena.name).toBe("retry-backoff");
	expect(arena.attempts.map(attempt => [attempt.label, attempt.tool])).toEqual([["codex-1", "codex"], ["claude-1", "claude"], ["manual-1", "manual"]]);
	const sessions = await engine.listTerminals();
	const stateIn = (path: string) => sessions.find(session => session.path === path)?.status?.state ?? null;
	expect(arena.attempts.map(attempt => stateIn(attempt.path))).toEqual(["working", "done", null]);
	// None of the arena's attempts sleeps; the demo's sleeping agents are in another worktree (issue 1164).
	expect((await engine.listSleepingAgents()).filter(id => arena.attempts.some(attempt => id.endsWith(attempt.path)))).toEqual([]);
});

test("the sample arena's attempts changed different files since the base: some both changed, some only one", async () => {
	const engine = await createDemoEngine();
	const arena = await sampleArena(engine);
	const files = await Promise.all(arena.attempts.map(async attempt => {
		const answer = await engine.readFileChanges({ repository: REPOSITORY, worktree: attempt.path, compare: "base" });
		if (answer.outcome !== "read") throw new Error(`not read: ${answer.message}`);
		// The base is saved, so the list is Base's: committed work shows.
		expect(answer.compared).toBe("base");
		return answer.files.map(file => file.path).sort();
	}));
	expect(files[0]).toEqual(["README.md", "src/backoff.ts", "src/retry.ts"]);
	expect(files[1]).toEqual(["README.md", "src/retry.ts", "tests/retry.test.ts"]);
	expect(files[2]).toEqual(["src/retry.ts"]);
});

test("Keep in the demo takes the arena's name, and the winner's sessions stop first and start again where it is now", async () => {
	const engine = await createDemoEngine();
	const arena = await sampleArena(engine);
	const winner = arena.attempts[1]!;
	const result = await engine.pickArena({ repository: REPOSITORY, arena: arena.name, winner: winner.label, takeName: true });
	expect(result.outcome).toBe("picked");
	const sessions = await engine.listTerminals();
	// The others' sessions ended; the winner's agent runs again, in the folder it moved to.
	expect(sessions.filter(session => session.path.includes("arena-retry-backoff-codex-1"))).toEqual([]);
	const again = sessions.filter(session => session.name === "Claude Code" && session.path !== sampleRepositories[0]!.worktrees.find(worktree => !worktree.primary)!.path);
	expect(again).toHaveLength(1);
	expect(again[0]!.path).toBe("/work/timber-worktrees/retry-backoff");
	// As on a real desktop, another attempt cannot take its place after.
	expect(await engine.pickArena({ repository: REPOSITORY, arena: arena.name, winner: arena.attempts[0]!.label, takeName: true })).toMatchObject({
		outcome: "failed", ran: false, failure: { diagnostic: "claude-1 was already kept in this arena, so codex-1 cannot be kept. Nothing was run." },
	});
});

test("the demo has bots in the window's words: one at work with its session, and a switch that is told to the listeners (issue 917)", async () => {
	const engine = await createDemoEngine();
	const { path } = (await engine.listRepositories()).find(repository => repository.name === "timber")!;
	const read = async () => {
		const overview = await engine.readBotOverview(path);
		return new Map((overview.state === "listed" ? overview.bots : []).map(bot => [bot.name, bot]));
	};
	const bots = await read();
	expect(bots.get("bug-fixer")).toMatchObject({ state: "on", approved: true, last: { text: "Started the agent for 128." }, worktrees: [{ key: "128" }] });
	expect(bots.get("review-watcher")).toMatchObject({ state: "off", approved: true, canSwitch: true });
	expect(bots.get("broken")!.state).toBe("invalid");
	expect(bots.get("slack-fixer")!.slack!.tone).toBe("connected");
	expect((await engine.listTerminals()).some(session => session.path === bots.get("bug-fixer")!.worktrees[0]!.path && session.kind === "agent")).toBe(true);
	const heard: string[] = [];
	const stop = engine.onBotsChanged(repository => heard.push(repository));
	expect(await engine.setBotEnabled(path, "review-watcher", true)).toEqual({ ok: true });
	expect((await read()).get("review-watcher")!.state).toBe("on");
	stop();
	await engine.setBotEnabled(path, "review-watcher", false);
	expect(heard).toEqual([path]);
});

test("the demo says Orchestration is on and has two issues queued, both blocked, which never start by themselves (issue 1093)", async () => {
	const engine = await createDemoEngine();
	expect(await engine.readShowOrchestration()).toBe(true);
	// Pull requests read free the places of the workers that have one, and still neither starts.
	await engine.readPullRequests(REPOSITORY);
	for (let turn = 0; turn < 20; turn += 1) await new Promise(resolve => setTimeout(resolve, 0));
	const state = await engine.readDispatches(REPOSITORY);
	expect([state?.limit, state?.starting, state?.queue.map(line => [taskName(line), line.wait])]).toEqual([5, [], [["TIM-95", { on: "tracker" }], ["TIM-96", { on: "blockers", blockers: [{ key: "TIM-91", url: "https://example.atlassian.net/browse/TIM-91" }] }]]]);
	// The sample arena's two agents are a race (issue 1324).
	expect(state?.workers.map(worker => [taskName(worker), worker.workflow, worker.attempt?.label])).toEqual([["41", "implement", undefined], ["retry-backoff", null, "codex-1"], ["retry-backoff", null, "claude-1"]]);
});

test("the demo's desktop turns a recording into its sample words, and gives one up (issue 829)", async () => {
	const engine = await createDemoEngine();
	expect(await engine.speechStatus()).toEqual({ kind: "ready" });
	expect(await engine.dictateClip(new Uint8Array(32_000), new AbortController().signal)).toEqual({ outcome: "words", text: MOCK_WORDS });
	const stop = new AbortController();
	const given = engine.dictateClip(new Uint8Array(32_000), stop.signal);
	stop.abort();
	expect(await given).toEqual({ outcome: "cancelled" });
});

test("the demo dispatches and starts a queued issue as a desktop does, and removing one starts no other (issue 1094)", async () => {
	const engine = await createDemoEngine();
	const state = async () => (await engine.readDispatches(REPOSITORY))!;
	const settle = async (what: (now: Awaited<ReturnType<typeof state>>) => boolean) => {
		for (let turn = 0; turn < 200 && !what(await state()); turn += 1) await new Promise(resolve => setTimeout(resolve, 0));
	};
	const at = (key: string) => ({ tracker: "jira" as const, key });
	expect(await engine.changeDispatchQueue({ repository: REPOSITORY, change: { kind: "start", issue: at("TIM-96") } })).toEqual({ outcome: "changed" });
	await settle(now => now.workers.some(worker => taskName(worker) === "TIM-96"));
	expect(await engine.dispatchIssues({ repository: REPOSITORY, issues: [{ tracker: "github", key: "42", workflow: null, agent: "Claude Code" }] })).toEqual({ outcome: "started" });
	expect(await engine.changeDispatchQueue({ repository: REPOSITORY, change: { kind: "remove", issue: at("TIM-95") } })).toEqual({ outcome: "changed" });
	await settle(now => now.workers.some(worker => taskName(worker) === "42") && now.queue.every(line => taskName(line) !== "TIM-95"));
	expect((await state()).queue).toEqual([]);
	expect((await state()).workers.map(taskName)).toEqual(["41", "retry-backoff", "retry-backoff", "TIM-96", "42"]);
});

test("one worktree of the demo has sleeping sessions: an agent in its conversation, one whose conversation is gone, and a shell, and one wakes (issue 1164)", async () => {
	const engine = await createDemoEngine();
	const worktree = sampleRepositories.find(({ path }) => path === REPOSITORY)!.worktrees.filter(each => !each.primary)[1]!;
	const place = { repository: REPOSITORY, worktree: worktree.path };
	const asleep = await engine.listSleepingSessions(place);
	expect(asleep.map(({ name, what }) => [name, what])).toEqual([
		["Port docs", "Claude Code, back in its conversation"], ["Codex", "Codex, in a new conversation"], ["Logs", `Terminal in ${worktree.path}`],
	]);
	expect(await engine.wakeSession({ ...place, index: 0, key: asleep[0]!.key })).toMatchObject({ outcome: "opened", session: { name: "Port docs" } });
	expect((await engine.listSleepingSessions(place)).map(({ name }) => name)).toEqual(["Codex", "Logs"]);
});

test("the demo races an issue from Dispatch, as a desktop does (issue 1324)", async () => {
	const engine = await createDemoEngine();
	expect((await engine.listArenaTools(REPOSITORY)).state).toBe("listed");
	const racers = [{ agent: "Codex" }, { agent: "Claude Code" }];
	expect(await engine.dispatchIssues({ repository: REPOSITORY, issues: [{ tracker: "github", key: "42", workflow: null, agent: null, racers }] })).toEqual({ outcome: "started" });
	for (let turn = 0; turn < 200; turn += 1) {
		const state = await engine.readDispatches(REPOSITORY);
		if (state?.workers.filter(worker => worker.attempt?.arena === "gh-42").length === 2) return;
		await new Promise(resolve => setTimeout(resolve, 5));
	}
	throw new Error("The demo's race did not start.");
});

test("the demo plans and starts a landing on the sample repository, and hears it change (issue 1549)", async () => {
	const engine = await createDemoEngine();
	expect(await engine.readLandingLook()).toEqual({ shown: true, colors: {} });
	const repository = (await engine.listRepositories()).find(each => each.name === "timber")!;
	const branches = (await engine.listBranches(repository.path))!.filter(branch => branch.kind === "local").map(branch => branch.selector).slice(0, 2);
	const planned = await engine.planLanding({ repository: repository.path, branches });
	if (planned.outcome !== "planned") throw new Error(planned.message);
	const heard: string[] = [];
	const stop = engine.onLandingChanged(({ landing }) => void heard.push(landing?.phase ?? "forgotten"));
	const { main, branch, command } = planned.plan;
	const started = await engine.startLanding({ repository: repository.path, branches: planned.plan.branches, main, branch, command, check: "bun run test" });
	stop();
	expect(started.outcome).toBe("done");
	expect(heard[0]).toBe("planning");
	expect((await engine.readLanding(repository.path))?.branch).toBe(branch);
});
