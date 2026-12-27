import type { Repository } from "../shared/model";
import type { TerminalSession } from "../shared/terminal";
import { type PickArenaRequest, type PickArenaResult, arenaOf } from "../shared/arenas";
import type { MockEngine } from "../mainview/engine/mock";
import { type MockFileChange, sampleNewFilePatch, samplePatch, sampleSpreadEdit } from "../mainview/engine/mock-file-changes";

/**
 * The demo's sample arena (issue 920), made through the mock engine's own calls and controls: an arena in the timber
 * repository with three attempts, one whose agent works, one whose agent is done, and a manual one, each with its own
 * sample changes since the arena's base. The two agents' files overlap in `src/retry.ts` and differ in the others, so
 * the comparison shows files both changed and files only one changed.
 */

export const DEMO_ARENA = "retry-backoff";

const base = (kind: "modified" | "added", path: string, patch: string): MockFileChange => ({ change: { area: "base", kind, path, previousPath: null, added: null, removed: null, version: "" }, patch });

/** What each attempt did, by label. */
const SAMPLE_CHANGES: Record<string, MockFileChange[]> = {
	"codex-1": [
		base("modified", "src/retry.ts", samplePatch("src/retry.ts")),
		base("added", "src/backoff.ts", sampleNewFilePatch("src/backoff.ts", ["export const backoff = (attempt: number) => 2 ** attempt * 100;", "export const jitter = () => Math.random() * 50;"])),
		base("modified", "README.md", samplePatch("README.md")),
	],
	"claude-1": [
		base("modified", "src/retry.ts", sampleSpreadEdit("src/retry.ts", 40, [6, 28]).patch),
		base("added", "tests/retry.test.ts", sampleNewFilePatch("tests/retry.test.ts", ["import { retry } from \"../src/retry\";", "", "test(\"retries three times\", () => {", "\texpect(retry).toBeDefined();", "});"])),
		base("modified", "README.md", samplePatch("README.md")),
	],
	"manual-1": [
		base("modified", "src/retry.ts", sampleSpreadEdit("src/retry.ts", 12, [3]).patch),
	],
};

/**
 * Makes the arena, saves each attempt's base so its changes since the base can be listed, gives each its sample
 * changes, and opens the two agents' sessions: Codex working and Claude Code done. Returns those two attempts, which
 * the demo's Dispatch keeps as a race (issue 1324).
 */
export async function addSampleArena(engine: MockEngine, repository: Repository): Promise<{ label: string; path: string }[]> {
	const made = await engine.newArena({
		repository: repository.path, name: DEMO_ARENA, task: "Retry the request with a backoff.",
		groups: [
			{ kind: "tool", tool: "codex", model: null, effort: null, runs: 1 },
			{ kind: "tool", tool: "claude", model: null, effort: null, runs: 1 },
			{ kind: "tool", tool: "manual", model: null, effort: null, runs: 1 },
		],
		base: null,
	});
	if (made.outcome !== "created") throw new Error("The demo could not make its sample arena.");
	const where = (path: string) => ({ repository: repository.path, worktree: path, cols: 80, rows: 24 });
	for (const attempt of made.arena.attempts) {
		const saved = await engine.setWorktreeBase({ repository: repository.path, worktree: attempt.path, base: made.arena.base.ref });
		if (saved.outcome !== "set") throw new Error("The demo could not save its sample arena's base.");
		engine.setFileChanges(attempt.path, SAMPLE_CHANGES[attempt.label] ?? []);
	}
	const [working, done] = made.arena.attempts;
	const codex = await engine.openTerminal({ ...where(working!.path), agent: "Codex" });
	const claude = await engine.openTerminal({ ...where(done!.path), agent: "Claude Code" });
	if (codex.outcome !== "opened" || claude.outcome !== "opened") throw new Error("The demo could not open its sample arena's agents.");
	engine.agentStatus(codex.session.id, "state=working");
	engine.agentStatus(claude.session.id, "state=done");
	return [working!, done!];
}

/**
 * Keep in the demo, standing in for the window's own: the winner's sessions stop first, since Timber refuses to move
 * a folder with a session in it, and start again where the winner is afterwards, as the window's store does.
 */
export function demoPick(engine: MockEngine): (request: PickArenaRequest) => Promise<PickArenaResult> {
	const pick = engine.pickArena.bind(engine);
	return async request => {
		const arena = arenaOf(await engine.listArenas(request.repository), request.arena);
		const winner = arena?.outcome === "read" ? arena.attempts.find(attempt => attempt.label === request.winner) : undefined;
		const stopped = winner === undefined ? [] : (await engine.listTerminals()).filter(session => session.path === winner.path);
		for (const session of stopped) await engine.closeTerminal(session.id);
		const result = await pick(request);
		const folder = result.outcome === "picked" && result.pick.rename !== null ? result.pick.rename.toPath : winner?.path;
		if (folder !== undefined) await startAgain(engine, request.repository, folder, stopped);
		return result;
	};
}

async function startAgain(engine: MockEngine, repository: string, worktree: string, stopped: readonly TerminalSession[]): Promise<void> {
	for (const session of stopped) await engine.openTerminal({ repository, worktree, cols: 80, rows: 24, ...(session.kind === "agent" ? { agent: session.name } : {}) });
}
