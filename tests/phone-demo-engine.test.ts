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
