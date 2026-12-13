import { expect, test } from "bun:test";
import { createDemoEngine } from "../src/phone/demo-engine";
import type { Engine } from "../src/shared/engine";
import { sampleRepositories } from "../src/mainview/engine/mock";

test("the demo engine lists the sample repositories and a sample agent and shell in a listed worktree", async () => {
	const engine = await createDemoEngine();
	const repositories = await engine.listRepositories();
	expect(repositories).toEqual(sampleRepositories);

	const sessions = await engine.listTerminals();
	expect(sessions.map(session => [session.name, session.kind]).sort()).toEqual([["Claude Code", "agent"], ["zsh", "terminal"]]);
	const worktrees = new Set(repositories.flatMap(repository => repository.worktrees.map(worktree => worktree.id)));
	for (const session of sessions) expect(worktrees.has(session.worktree)).toBe(true);
});

test("each demo engine is its own: closing or renaming a session in one leaves the other as it was", async () => {
	const first = await createDemoEngine();
	const second = await createDemoEngine();
	// The demo is the whole mock engine at run time; the phone's type shows only what it may call.
	const whole = first as unknown as Pick<Engine, "closeTerminal" | "renameTerminal">;
	const [agent, shell] = await first.listTerminals();
	await whole.renameTerminal(agent!.id, "renamed in the first");
	await whole.closeTerminal(shell!.id);
	expect((await first.listTerminals()).map(session => session.name)).toEqual(["renamed in the first"]);
	expect((await second.listTerminals()).map(session => session.name).sort()).toEqual(["Claude Code", "zsh"]);
});

test("a demo run does not change sampleRepositories", async () => {
	const before = structuredClone(sampleRepositories);
	const engine = await createDemoEngine();
	await engine.listRepositories();
	await engine.listTerminals();
	expect(sampleRepositories).toEqual(before);
});

test("it opens its sessions on a page with no crypto.randomUUID, as a phone's plain http page has", async () => {
	const real = globalThis.crypto;
	Object.defineProperty(globalThis, "crypto", { configurable: true, value: { getRandomValues: <T extends ArrayBufferView>(array: T) => real.getRandomValues(array) } });
	try {
		expect(typeof crypto.randomUUID).toBe("undefined");
		expect(await (await createDemoEngine()).listTerminals()).toHaveLength(2);
	} finally {
		Object.defineProperty(globalThis, "crypto", { configurable: true, value: real });
	}
});

test("the demo follows a terminal as the bridge does: its scrollback and size, then what it prints, and typing reaches it", async () => {
	const engine = await createDemoEngine();
	const [agent] = await engine.listTerminals();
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

test("the demo's phone lends columns: the size listeners hear each change once, and the session's record says so", async () => {
	const engine = await createDemoEngine();
	const [agent] = await engine.listTerminals();
	const heard: Array<{ id: string; cols: number; rows: number }> = [];
	const stop = engine.onTerminalSize(size => void heard.push(size));
	engine.widenTerminal(agent!.id, 140);
	engine.widenTerminal(agent!.id, 140);
	expect(heard).toEqual([{ id: agent!.id, cols: 140, rows: 24 }]);
	expect(await engine.subscribeTerminal(agent!.id)).toMatchObject({ cols: 140, rows: 24 });
	await Bun.sleep(20);
	expect((await engine.listTerminals()).find(session => session.id === agent!.id)?.phoneColumns).toBe(140);
	engine.widenTerminal(agent!.id, null);
	expect(heard.at(-1)).toEqual({ id: agent!.id, cols: 80, rows: 24 });
	stop();
	engine.widenTerminal(agent!.id, 120);
	expect(heard).toHaveLength(2);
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

test("the demo takes files in memory: parts must follow one another, a whole file may be sent once, and a dropped one cannot", async () => {
	const engine = await createDemoEngine();
	const [agent] = await engine.listTerminals();
	const a = await engine.startUpload({ name: "a.png", size: 6 });
	const b = await engine.startUpload({ name: "b.txt", size: 2 });
	expect(a.id).not.toBe(b.id);
	await engine.uploadPart({ id: a.id, offset: 0, data: btoa("abc") });
	await expect(engine.uploadPart({ id: a.id, offset: 0, data: btoa("abc") })).rejects.toThrow("does not follow");
	await expect(engine.uploadPart({ id: a.id, offset: 3, data: btoa("defgh") })).rejects.toThrow("does not follow");
	expect(await engine.sendUploads({ session: agent!.id, text: "", ids: [a.id] })).toMatchObject({ outcome: "refused" });
	await engine.uploadPart({ id: a.id, offset: 3, data: btoa("def") });
	await engine.uploadPart({ id: b.id, offset: 0, data: btoa("hi") });
	await engine.dropUpload(b.id);
	expect(await engine.sendUploads({ session: agent!.id, text: "x", ids: [a.id, b.id] })).toMatchObject({ outcome: "refused" });
	expect(await engine.sendUploads({ session: agent!.id, text: "x", ids: [a.id] })).toEqual({ outcome: "pasted" });
	expect(await engine.sendUploads({ session: agent!.id, text: "x", ids: [a.id] })).toMatchObject({ outcome: "refused" });
	await expect(engine.uploadPart({ id: "demo-upload-99", offset: 0, data: btoa("a") })).rejects.toThrow("not being sent");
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
	for (const stop of [engine.onAgentsChanged(() => {}), engine.onPushChanged(() => {}), engine.onWorktreeEdited(() => {}), engine.onSidebarChanged(() => {}), engine.onPullRequestsChanged(() => {})]) expect(() => stop()).not.toThrow();
});

test("a change to the sidebar made in the demo is told to its listeners, as the desktop's main process would", async () => {
	const engine = await createDemoEngine();
	const heard: unknown[] = [];
	engine.onSidebarChanged(state => heard.push(state));
	const whole = engine as unknown as Pick<Engine, "setHeaderColor">;
	const [repository] = await engine.listRepositories();
	await whole.setHeaderColor({ kind: "repository", path: repository!.path }, 3);
	expect(heard).toHaveLength(1);
});
