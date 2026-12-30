import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createChops } from "../src/bun/chops";
import { createEngineCore } from "../src/bun/engine-core";
import { createRemovals } from "../src/bun/removals";
import type { ChopInput } from "../src/bun/terminals";
import type { PersonalChop, RunChopRequest } from "../src/shared/chops";
import type { Repository } from "../src/shared/model";
import { defaultPreferences } from "../src/shared/preferences";
import { BEING_REMOVED_ALREADY } from "../src/shared/removals";
import type { SavedSession } from "../src/shared/saved-sessions";
import type { StartGate, StartPreview } from "../src/shared/sleeping-sessions";
import type { OpenTerminalRequest, OpenTerminalResult, TerminalSession } from "../src/shared/terminal";
import { fakeEngineParts } from "./support/engine-parts";

/*
 * A phone starts and sends nothing in a worktree that waits to be removed or is being removed (issue 1623): its
 * openTerminal, wakeSession, and runChop, through the core the app builds, over the app's own record of removals,
 * its own wakes, and its own chops. The terminals are pretend ones that ask the start gate as the real ones do;
 * that the real ones ask it after the wait for the session host is in terminals-kept.test.ts.
 */

const NOT_STARTED = `${BEING_REMOVED_ALREADY} Nothing was started.`;
const NOT_SENT = `${BEING_REMOVED_ALREADY} Nothing was sent.`;

let root: string;
let primary: string;
let linked: string;

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "timber-removing-start-"));
	primary = join(root, "sample");
	linked = join(root, "feat");
	mkdirSync(join(primary, ".timber"), { recursive: true });
	mkdirSync(linked);
	// A repository's chop asks before its first run.
	writeFileSync(join(primary, ".timber", "chops.json"), JSON.stringify({ version: 1, chops: [{ name: "Shared", kind: "command", text: "make" }] }));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const mine = (name: string, kind: "command" | "prompt"): PersonalChop => ({ name, kind, text: "go", description: "", agent: null, repository: null, sound: null });
const SHELL: SavedSession = { kind: "terminal" };

function desktop() {
	const record = createRemovals({
		apply: async () => { throw new Error("No removal runs here."); },
		mayDeleteReview: () => false, paired: () => true, whyStopped: () => null, describe: async () => null,
		settled: () => undefined, tellWindow: () => undefined, tellPhones: () => undefined,
	});
	const state = {
		/** What started, was sent to a running agent, was approved, and was told of as run. */
		started: [] as OpenTerminalRequest[],
		sent: [] as string[],
		approved: [] as string[],
		ran: [] as string[],
		/** Whether the last start was given a gate. */
		gated: false,
		/** What happens while a start waits, before its gate is asked, and while a chop reads the approvals. */
		starting: () => {},
		reading: () => {},
	};
	const terminals = {
		list: (): TerminalSession[] => [],
		close: async () => {},
		preview: async () => ({ ok: true as const, start: { command: "sh", program: null, loss: null, identity: "sh" } }),
		async open(request: OpenTerminalRequest, _chop?: ChopInput, _editor?: unknown, gate?: StartGate): Promise<OpenTerminalResult> {
			state.starting();
			state.gated = gate !== undefined;
			const refusal = gate?.({ command: "sh", program: null, loss: null, identity: "sh" } satisfies StartPreview) ?? null;
			if (refusal !== null) return { outcome: "failed", message: refusal };
			state.started.push(request);
			return { outcome: "opened", session: { id: `s${state.started.length}` } as TerminalSession };
		},
	};
	const listed = async (): Promise<Repository> => ({
		path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [primary, linked].map(path => ({ id: path, path, canonicalPath: path, pathExists: true })),
	}) as unknown as Repository;
	const chops = createChops({
		findRepository: listed,
		personal: async () => [mine("Run", "command"), mine("Ask", "prompt")],
		approvals: async () => (state.reading(), {}),
		approve: async (_, digest) => void state.approved.push(digest),
		openTerminal: (request, chop, gate) => terminals.open(request, chop, undefined, gate),
		sendPrompt: (_id, _repository, _worktree, text) => (state.sent.push(text), { outcome: "pasted" }),
		session: id => ({ id }) as TerminalSession,
		agents: async () => [{ name: "Plain", command: "/bin/sh" }],
		locate: () => ({ state: "found", path: "/bin/sh" }),
		ran: (_, chop) => void state.ran.push(chop),
	});
	const parts = fakeEngineParts({
		find: { known: listed, fresh: listed },
		removals: record,
		chops,
		repositories: { includes: async () => true, agentOf: async () => null },
		preferences: { load: async () => defaultPreferences() },
		terminals: { ...terminals, locateAgents: async () => [] },
		saved: { sleepingIn: () => [{ index: 0, session: SHELL, snoozed: false }] },
	});
	const phone = createEngineCore(parts, { by: "phone" });
	const window = createEngineCore(parts, { by: "window" });
	const where = () => ({ repository: primary, worktree: linked, cols: 80, rows: 24 });
	const chop = (name: string, more: Partial<RunChopRequest> = {}): RunChopRequest => ({ ...where(), chop: name, ...more });
	return {
		state, record, phone, window, where, chop,
		open: (whyGone: () => string | null = () => null) => phone.openTerminal(where(), whyGone),
		wake: async () => {
			const [sleeping] = await window.listSleepingSessions(where());
			return phone.wakeSession({ repository: primary, worktree: linked, index: 0, key: sleeping!.key }, () => null);
		},
		/** As the window's Done waits behind Clean up merged, or runs. */
		remove: (status: "waiting" | "removing" = "removing") => record.windowRemoving([{ repository: primary, path: linked, status }]),
	};
}

describe("a phone's starts in a worktree that is being removed (issue 1623)", () => {
	for (const status of ["waiting", "removing"] as const) {
		test(`start and send nothing while it is ${status}`, async () => {
			const at = desktop();
			const wake = at.wake;
			at.remove(status);
			expect(await at.open()).toEqual({ outcome: "failed", message: NOT_STARTED });
			expect(await wake()).toEqual({ outcome: "failed", message: NOT_STARTED });
			expect(await at.phone.runChop(at.chop("Run"))).toEqual({ outcome: "failed", message: NOT_STARTED });
			expect(await at.phone.runChop(at.chop("Ask"))).toEqual({ outcome: "failed", message: NOT_STARTED });
			expect(await at.phone.runChop(at.chop("Ask", { session: "s9" }))).toEqual({ outcome: "failed", message: NOT_SENT });
			// Nothing is asked about or kept of a chop that cannot run.
			expect(await at.phone.runChop(at.chop("Shared", { approve: "make" }))).toEqual({ outcome: "failed", message: NOT_STARTED });
			expect(at.state).toMatchObject({ started: [], sent: [], approved: [], ran: [] });
		});
	}

	test("also while a phone's own Done of it runs", async () => {
		const at = desktop();
		let end = () => {};
		const done = at.record.run({ repository: primary, path: linked }, "phone", () => new Promise(resolve => end = () => resolve({ outcome: "removed" } as never)));
		expect(await at.open()).toEqual({ outcome: "failed", message: NOT_STARTED });
		end();
		await done;
		expect((await at.open()).outcome).toBe("opened");
	});

	test("a removal that begins while the program starts stops it", async () => {
		for (const start of [
			(at: ReturnType<typeof desktop>) => at.open(),
			(at: ReturnType<typeof desktop>) => at.wake(),
			(at: ReturnType<typeof desktop>) => at.phone.runChop(at.chop("Run")),
			(at: ReturnType<typeof desktop>) => at.phone.runChop(at.chop("Ask")),
		]) {
			const at = desktop();
			at.state.starting = () => at.remove();
			expect(await start(at)).toEqual({ outcome: "failed", message: NOT_STARTED });
			expect(at.state).toMatchObject({ started: [], ran: [] });
		}
	});

	test("a phone removed while the program starts stops its openTerminal", async () => {
		const at = desktop();
		let gone: string | null = null;
		at.state.starting = () => gone = "This phone was removed.";
		expect(await at.open(() => gone)).toEqual({ outcome: "failed", message: "This phone was removed." });
		expect(at.state.started).toEqual([]);
	});

	test("with no removal a repository's chop the phone approved runs, and the approval is kept", async () => {
		const at = desktop();
		expect((await at.phone.runChop(at.chop("Shared", { approve: "make" }))).outcome).toBe("opened");
		expect([at.state.approved.length, at.state.ran]).toEqual([1, ["Shared"]]);
	});

	test("a removal that begins while a chop is read stops a prompt to a running agent", async () => {
		const at = desktop();
		at.state.reading = () => at.remove();
		expect(await at.phone.runChop(at.chop("Ask", { session: "s9" }))).toEqual({ outcome: "failed", message: NOT_SENT });
		expect(at.state).toMatchObject({ sent: [], ran: [] });
	});

	test("the window starts and sends as before, with no gate", async () => {
		const at = desktop();
		at.remove();
		for (const start of [
			() => at.window.openTerminal(at.where()),
			() => at.window.runChop(at.chop("Run")),
		]) {
			expect((await start()).outcome).toBe("opened");
			expect(at.state.gated).toBe(false);
		}
		expect((await at.window.runChop(at.chop("Ask", { session: "s9" }))).outcome).toBe("sent");
		const [sleeping] = await at.window.listSleepingSessions(at.where());
		expect((await at.window.wakeSession({ repository: primary, worktree: linked, index: 0, key: sleeping!.key })).outcome).toBe("opened");
	});
});
