import { afterEach, beforeEach, describe, expect, test, spyOn } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { CREW_ENDED_MILLISECONDS, type CrewAsks, type CrewAsksDependencies, createCrewAsks, knowsKeptSessions } from "../src/bun/crew";
import { type FindWaitingAsks, createWaitingAsks } from "../src/bun/crew-waiting";
import { type TerminalDependencies, type TerminalSessions, createTerminalSessions, sessionEnvironment } from "../src/bun/terminals";
import type { Repository } from "../src/shared/model";
import { crewSessionOf } from "../src/bun/engine-parts";
import { MOVED_ORCHESTRATOR } from "../src/shared/orchestrator";
import type { TerminalSession } from "../src/shared/terminal";
import { type CrewQuestion, CREW_NOTE_LIMIT, CREW_OFF, CREW_QUESTION_LIMIT, crewNoteFile, waitingReason, CREW_TEXT_LIMIT, CREW_VARIABLE, crewChoices, crewReplyFile, HELD_FOR_ORCHESTRATOR, NOT_ORCHESTRATOR, parseCrewRequest, whyNotAnswer } from "../src/shared/crew";
import { TIMBER_PIN, vendorFolder } from "../src/shared/timber-pin";
import { until } from "./support/runtime";

const linux = process.platform === "linux";
const posix = process.platform !== "win32";
const windows = process.platform === "win32";
/** The bundled Timber, for Linux or Windows (issue 1591), where it was fetched (CI fetches it). Its `crew ask` is the other end of this contract. */
const TIMBER = resolve(import.meta.dir, "..", vendorFolder(TIMBER_PIN.version, windows ? "windows-x64" : "linux-x64"), windows ? "timber.exe" : "timber");

const SESSION = "11111111-0000-4000-8000-000000000001";
const id = (digit: string) => digit.repeat(32);
const record = (fields: Record<string, unknown> = {}) => ({ schemaVersion: 1, id: id("a"), command: "ask", session: SESSION, text: "Which port?", ...fields });
const json = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

describe("a crew request", () => {
	test("a question of this session is shown", () => {
		expect(parseCrewRequest(JSON.stringify(record()), SESSION)).toEqual({ kind: "question", id: id("a"), text: "Which port?" });
	});

	test("one the app will not take is refused by its id, with why", () => {
		const reason = (fields: Record<string, unknown>) => {
			const reading = parseCrewRequest(JSON.stringify(record(fields)), SESSION);
			return reading.kind === "refused" ? reading.reason : reading.kind;
		};
		expect(reason({ session: "another" })).toBe("The request names another session.");
		expect(reason({ command: "spawn" })).toBe("The Timber app does not answer this command yet.");
		expect(reason({ schemaVersion: 2 })).toBe("This version of the app reads version 1 requests only.");
		expect(reason({ text: " " })).toBe("The question is empty.");
		expect(reason({ text: "é".repeat(CREW_TEXT_LIMIT / 2 + 1) })).toBe("The question is over 16 KiB.");
	});

	test("a file that names no request is left alone", () => {
		for (const raw of ["", "{", "[]", JSON.stringify(record({ id: "../../x" })), JSON.stringify(record({ id: undefined }))]) {
			expect(parseCrewRequest(raw, SESSION)).toEqual({ kind: "ignored" });
		}
	});

	test("the numbered list that ends a question gives its card's choices", () => {
		expect(crewChoices("Which port?\n1. 8080\n2. 3000\n")).toEqual(["8080", "3000"]);
		expect(crewChoices("Pick:\n  1) Keep it\n  2) Drop it")).toEqual(["Keep it", "Drop it"]);
		expect(crewChoices("Steps so far:\n1. Built it\n2. Tested it\nShall I push?")).toEqual([]);
		expect(crewChoices("Only one:\n1. Yes")).toEqual([]);
		expect(crewChoices("From two:\n2. a\n3. b")).toEqual([]);
		expect(crewChoices("Many:\n1. a\n2. b\n3. c\n4. d\n5. e\n6. f\n7. g")).toEqual([]);
	});

	test("an empty or a too long answer is not sent", () => {
		expect(whyNotAnswer("8080")).toBeNull();
		expect(whyNotAnswer("  \n")).toBe("Write an answer first.");
		expect(whyNotAnswer("x".repeat(CREW_TEXT_LIMIT + 1))).toBe("The answer is over 16 KiB. Shorten it.");
	});
});

describe("who may hand out work", () => {
	const session = (change: Partial<TerminalSession>) => ({ repository: "/r", worktree: "w", path: "/r", name: "Claude Code", kind: "agent", state: { kind: "running" }, orchestrator: true, ...change }) as TerminalSession;

	test("a chat another took over from is told so, and one that never led is not (issue 1557)", () => {
		const { orchestrator: _mark, ...plain } = session({});
		const leads = session({ id: "next" });
		const asked = (chat: object, others = [leads]) => crewSessionOf({ ...plain, ...chat } as TerminalSession, others).moved;
		expect(asked({ briefed: true })).toBe(true);
		expect(asked({ briefed: false })).toBe(true);
		expect(asked({})).toBeUndefined();
		expect(asked({ briefed: true }, [])).toBeUndefined();
	});

	test("only the orchestrator the app started, at work in the primary checkout", () => {
		expect(crewSessionOf(session({})).orchestrator).toBe(true);
		// The shell an ended orchestrator left keeps the mark, and an agent typed into it is not the app's.
		expect(crewSessionOf(session({ kind: "terminal" as TerminalSession["kind"] })).orchestrator).toBe(false);
		expect(crewSessionOf(session({ kind: "terminal" as TerminalSession["kind"], typed: { program: "claude" } as NonNullable<TerminalSession["typed"]> })).orchestrator).toBe(false);
		expect(crewSessionOf(session({ path: "/w/GH-1" })).orchestrator).toBe(false);
		const { orchestrator: _mark, ...worker } = session({});
		expect(crewSessionOf(worker as TerminalSession).orchestrator).toBe(false);
	});
});

describe("the orchestrator's commands", () => {
	const read = (fields: Record<string, unknown>) => parseCrewRequest(JSON.stringify(record(fields)), SESSION);

	test("each is read with its own fields", () => {
		expect(read({ command: "propose", text: "{}" })).toEqual({ kind: "command", id: id("a"), request: { id: id("a"), command: "propose", text: "{}" } });
		expect(read({ command: "delegate", worker: "GH-12", role: "implementer", agent: "Plain", model: "opus", text: "Do it." }))
			.toEqual({ kind: "command", id: id("a"), request: { id: id("a"), command: "delegate", text: "Do it.", worker: "GH-12", role: "implementer", agent: "Plain", model: "opus" } });
		for (const command of ["wait", "status"] as const) expect(read({ command, text: undefined })).toEqual({ kind: "command", id: id("a"), request: { id: id("a"), command } });
		// A Timber that reads the states of a worker's pull request says so (issue 1376).
		for (const command of ["wait", "status"] as const) expect(read({ command, reads: "pull-states" })).toMatchObject({ request: { command, pullStates: true } });
		expect(read({ command: "send", worker: "GH-12", text: "Fix it." }))
			.toEqual({ kind: "command", id: id("a"), request: { id: id("a"), command: "send", worker: "GH-12", text: "Fix it." } });
		expect(read({ command: "send", worker: "GH-12", questionId: id("b"), text: "Yes." })).toMatchObject({ request: { questionId: id("b") } });
		expect(read({ command: "send", text: "Fix it." })).toMatchObject({ kind: "refused" });
		expect(read({ command: "send", worker: "GH-12", text: "" })).toMatchObject({ kind: "refused", reason: "The message is empty." });
	});

	test("one with no plan or brief, no worker, or a name with a control character is refused", () => {
		expect(read({ command: "propose", text: "" })).toMatchObject({ kind: "refused", reason: "The plan is empty." });
		expect(read({ command: "delegate", text: "Do it." })).toMatchObject({ kind: "refused" });
		expect(read({ command: "delegate", worker: "GH-12", agent: "a\u0007", text: "Do it." })).toMatchObject({ kind: "refused" });
	});
});

describe("a waiting note (issue 1555)", () => {
	const read = (file: string) => JSON.parse(file) as { schemaVersion: number; id: string; reason: string };

	test("says what to press and then why, or only why where there is no button", () => {
		expect(waitingReason("Send now on the worker's card", "This worker is not in the approved plan."))
			.toBe("it waits for the person to press Send now on the worker's card. This worker is not in the approved plan.");
		expect(waitingReason(null, "Orchestration is off.")).toBe("it waits. Orchestration is off.");
	});

	test("is one line in the contract's shape", () => {
		expect(crewNoteFile(id("a"), " it waits.\n\tThe plan\u0007 races GH-12. "))
			.toBe(`{"schemaVersion":1,"id":"${id("a")}","reason":"it waits. The plan races GH-12."}\n`);
	});

	test("is cut to 4 KiB as written, never inside a character", () => {
		for (const long of ['"\\'.repeat(4000), "é".repeat(4000), `x${"😀".repeat(3000)}`]) {
			const file = crewNoteFile(id("a"), long);
			expect(Buffer.byteLength(file)).toBeLessThanOrEqual(CREW_NOTE_LIMIT);
			expect(long.startsWith(read(file).reason)).toBe(true);
			expect(read(file).reason.isWellFormed()).toBe(true);
			expect(read(file).reason.length).toBeGreaterThan(400);
		}
	});
});

describe("the folders of kept sessions at launch", () => {
	test("may go only where every session the host keeps is known", () => {
		const known = { elsewhere: false, attached: true, hostListens: true, otherVersion: false, foreign: 0 };
		expect(knowsKeptSessions(known)).toBe(true);
		expect(knowsKeptSessions({ ...known, attached: false, hostListens: false })).toBe(true);
		for (const unknown of [{ attached: false }, { elsewhere: true }, { otherVersion: true }, { foreign: 1 }]) {
			expect(knowsKeptSessions({ ...known, ...unknown })).toBe(false);
		}
	});
});

describe.skipIf(!posix)("the sessions' crew folders", () => {
	let root: string;
	let mapFile: string;
	let told: CrewQuestion[][];
	let enabled: boolean;
	let clock: number;
	/** The questions a command waits for, by folder; null where it cannot be told. */
	let waiting: Map<string, string[]> | null;
	const made: CrewAsks[] = [];

	beforeEach(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-crew-test-")));
		mapFile = join(root, "crew-folders.json");
		told = [];
		enabled = true;
		clock = 1000;
		waiting = null;
	});

	afterEach(() => {
		for (const crew of made.splice(0)) crew.stop();
		rmSync(root, { recursive: true, force: true });
	});

	const running = { repository: "/work/repo", worktree: "/work/repo-worktrees/feat", path: "/work/repo-worktrees/feat", name: "Claude Code" };
	const start = (more: Partial<CrewAsksDependencies> = {}): CrewAsks => {
		const findWaiting: FindWaitingAsks = async () => waiting;
		const crew = createCrewAsks({
			root, mapFile, session: () => running, enabled: () => enabled, onChange: questions => void told.push(questions), waiting: findWaiting, now: () => clock, beatMilliseconds: 0, ...more,
		});
		made.push(crew);
		return crew;
	};

	/** A session with its folder and `app` file, as one that runs. */
	async function session(crew = start()): Promise<{ crew: CrewAsks; folder: string }> {
		const folder = crew.add(SESSION)!;
		await crew.beat();
		return { crew, folder };
	}

	const leave = (folder: string, fields: Record<string, unknown> = {}, name = String(fields.id ?? id("a"))) => {
		const path = join(folder, `ask-${name}.request.json`);
		writeFileSync(path, JSON.stringify(record(fields)), { mode: 0o600 });
		return path;
	};
	const reply = (folder: string, request = id("a")) => join(folder, `${request}.reply.json`);
	const answer = (crew: CrewAsks, text = "8080", request = id("a")) => crew.answer({ session: SESSION, id: request, text });

	test("a session gets a private folder of its own, with an app file the beat keeps touching", async () => {
		const { crew, folder } = await session();
		expect(folder.startsWith(join(root, "timber-app-crew-"))).toBe(true);
		expect(statSync(folder).mode & 0o777).toBe(0o700);
		const app = join(folder, "app");
		expect(json(app)).toEqual({ schemaVersion: 1, session: SESSION, commands: ["ask", "propose", "delegate", "wait", "status", "send", "add"] });
		const old = new Date(0);
		utimesSync(app, old, old);
		await crew.beat();
		expect(statSync(app).mtimeMs).toBeGreaterThan(0);
	});

	test("while Orchestration is off the app file stays, a new question is refused saying why, and one that waited is kept", async () => {
		const { crew, folder } = await session();
		leave(folder);
		await crew.beat();
		enabled = false;
		leave(folder, { id: id("b"), text: "And which host?" });
		await crew.beat();
		expect(existsSync(join(folder, "app"))).toBe(true);
		expect(json(reply(folder, id("b")))).toMatchObject({ outcome: "refused", reason: CREW_OFF });
		expect(existsSync(reply(folder))).toBe(false);
		enabled = true;
		await crew.beat();
		expect(crew.questions().map(question => question.id)).toEqual([id("a")]);
	});

	test("a question is told once with its session's place, and the request is left as it was", async () => {
		const { crew, folder } = await session();
		const request = leave(folder);
		const before = readFileSync(request, "utf8");
		await crew.beat();
		await crew.beat();
		expect(told).toHaveLength(1);
		expect(told[0]).toEqual([{ session: SESSION, id: id("a"), ...running, text: "Which port?", askedAt: expect.any(Number), waiting: null }]);
		expect(crew.questions()).toEqual(told[0]!);
		expect(readFileSync(request, "utf8")).toBe(before);
	});

	test("the first answer wins: it is written once, and a second is refused, also after Timber took the files", async () => {
		const { crew, folder } = await session();
		const request = leave(folder);
		await crew.beat();
		expect(await answer(crew, " 8080\n")).toEqual({ outcome: "sent" });
		expect(json(reply(folder))).toEqual({ schemaVersion: 1, id: id("a"), outcome: "answered", from: "person", text: "8080" });
		expect(crew.questions()).toEqual([]);
		expect(await answer(crew, "3000")).toEqual({ outcome: "refused", message: "This question was answered already." });
		rmSync(request);
		rmSync(reply(folder));
		expect(await answer(crew, "3000")).toEqual({ outcome: "refused", message: "This question was answered already." });
		expect(existsSync(reply(folder))).toBe(false);
	});

	test("a reply that is there already is never written over", async () => {
		const { crew, folder } = await session();
		leave(folder);
		await crew.beat();
		writeFileSync(reply(folder), "theirs");
		expect(await answer(crew)).toEqual({ outcome: "refused", message: "This question was answered already." });
		expect(readFileSync(reply(folder), "utf8")).toBe("theirs");
	});

	test("an answer to a question that is gone is refused and writes nothing", async () => {
		const { crew, folder } = await session();
		const request = leave(folder);
		await crew.beat();
		rmSync(request);
		expect(await answer(crew)).toEqual({ outcome: "refused", message: "The agent no longer asks this question." });
		expect(existsSync(reply(folder))).toBe(false);
	});

	test("a record from another session, or one too large, is refused and not shown", async () => {
		const { crew, folder } = await session();
		leave(folder, { id: id("b"), session: "another" });
		leave(folder, { id: id("c"), text: "x".repeat(130 * 1024) });
		await crew.beat();
		expect(crew.questions()).toEqual([]);
		expect(json(reply(folder, id("b")))).toEqual({ schemaVersion: 1, id: id("b"), outcome: "refused", reason: "The request names another session." });
		expect(json(reply(folder, id("c")))).toEqual({ schemaVersion: 1, id: id("c"), outcome: "refused", reason: "The request is over 128 KiB." });
	});

	test("questions past the limit are refused, the oldest kept", async () => {
		const { crew, folder } = await session();
		for (let at = 0; at <= CREW_QUESTION_LIMIT; at++) {
			const request = at.toString(16).padStart(32, "0");
			const path = leave(folder, { id: request, text: `Question ${at}` });
			utimesSync(path, new Date(at * 1000), new Date(at * 1000));
		}
		await crew.beat();
		expect(crew.questions().map(question => question.text)).toEqual(Array.from({ length: CREW_QUESTION_LIMIT }, (_, at) => `Question ${at}`));
		expect(json(reply(folder, CREW_QUESTION_LIMIT.toString(16).padStart(32, "0")))).toMatchObject({ outcome: "refused", reason: "Too many questions are waiting." });
	});

	test("a question that left its card takes no place among the waiting ones", async () => {
		const { crew, folder } = await session();
		const numbered = (at: number) => at.toString(16).padStart(32, "0");
		const ask = (at: number) => {
			const path = leave(folder, { id: numbered(at), text: `Question ${at}` });
			utimesSync(path, new Date(at * 1000), new Date(at * 1000));
		};
		waiting = new Map();
		for (let at = 0; at < CREW_QUESTION_LIMIT; at++) ask(at);
		crew.agentEnded(SESSION);
		await crew.beat();
		expect(crew.questions()).toEqual([]);
		ask(CREW_QUESTION_LIMIT);
		await crew.beat();
		expect(crew.questions().map(question => question.text)).toEqual([`Question ${CREW_QUESTION_LIMIT}`]);
		expect(existsSync(reply(folder, numbered(CREW_QUESTION_LIMIT)))).toBe(false);
		// Asked again, one that left is back.
		waiting = new Map([[folder, ["Question 0"]]]);
		await crew.beat();
		expect(crew.questions().map(question => question.text)).toContain("Question 0");
	});

	test("while the settings cannot be read the app file is still touched", async () => {
		let broken = false;
		const crew = start({
			enabled: () => {
				if (broken) throw new Error("The settings could not be read.");
				return true;
			},
		});
		const { folder } = await session(crew);
		broken = true;
		const app = join(folder, "app");
		utimesSync(app, new Date(0), new Date(0));
		const warn = spyOn(console, "warn").mockImplementation(() => {});
		try {
			await crew.beat();
			await crew.beat();
			expect(warn).toHaveBeenCalledTimes(1);
		} finally {
			warn.mockRestore();
		}
		expect(statSync(app).mtimeMs).toBeGreaterThan(0);
	});

	test("an agent that ended with nothing asked takes nothing off a later question", async () => {
		const { crew, folder } = await session();
		crew.agentEnded(SESSION);
		await crew.beat();
		waiting = new Map();
		leave(folder);
		await crew.beat();
		expect(crew.questions()).toHaveLength(1);
	});

	test("a command whose question cannot be read leaves only its own session's unknown", async () => {
		const proc = join(root, "proc");
		const command = (pid: number, folder: string, file: string) => {
			mkdirSync(join(proc, String(pid), "cwd"), { recursive: true });
			writeFileSync(join(proc, String(pid), "cmdline"), ["timber", "crew", "ask", file, ""].join("\0"));
			writeFileSync(join(proc, String(pid), "environ"), `${CREW_VARIABLE}=${folder}\0`);
			writeFileSync(join(proc, String(pid), "stat"), `${pid} (timber) S 0`);
		};
		command(10, "/tmp/one", "gone.md");
		command(11, "/tmp/two", "question.md");
		writeFileSync(join(proc, "11", "cwd", "question.md"), "Which port?");
		const find = createWaitingAsks({ proc, platform: "linux" });
		expect(await find(new Set(["/tmp/one", "/tmp/two", "/tmp/three"]))).toEqual(new Map([["/tmp/one", null], ["/tmp/two", ["Which port?"]]]));
	});

	test("a link in place of a request is not followed", async () => {
		const { crew, folder } = await session();
		const elsewhere = join(root, "elsewhere.json");
		writeFileSync(elsewhere, JSON.stringify(record()));
		symlinkSync(elsewhere, join(folder, "ask-link.request.json"));
		await crew.beat();
		expect(crew.questions()).toEqual([]);
		expect(existsSync(reply(folder))).toBe(false);
	});

	test("a session that ends loses its folder and its questions", async () => {
		const { crew, folder } = await session();
		leave(folder);
		await crew.beat();
		crew.remove(SESSION);
		expect(existsSync(folder)).toBe(false);
		expect(told.at(-1)).toEqual([]);
		expect(await answer(crew)).toEqual({ outcome: "refused", message: "The session has ended, so nobody waits for this answer." });
	});

	test("letting go removes an ordinary session's folder, and keeps a kept one's without its app file", async () => {
		const ordinary = await session();
		ordinary.crew.release(SESSION);
		expect(existsSync(ordinary.folder)).toBe(false);
		const kept = await session();
		kept.crew.keep(SESSION);
		leave(kept.folder);
		kept.crew.release(SESSION);
		expect(readdirSync(kept.folder)).toEqual([`ask-${id("a")}.request.json`]);
	});

	test("an unanswered question of a kept session is there after a restart, and is answered then", async () => {
		const first = await session();
		first.crew.keep(SESSION);
		leave(first.folder);
		first.crew.release(SESSION);
		const next = start();
		expect(next.adopt(SESSION)).toBe(first.folder);
		await next.beat();
		expect(next.questions().map(question => question.text)).toEqual(["Which port?"]);
		expect(existsSync(join(first.folder, "app"))).toBe(true);
		expect(await answer(next)).toEqual({ outcome: "sent" });
	});

	const command = (folder: string, fields: Record<string, unknown>) => leave(folder, { command: "propose", text: "{}", ...fields });

	test("a command from a chat another took over from says another chat orchestrates now (issue 1557)", async () => {
		const { crew, folder } = await session(start({ session: () => ({ ...running, moved: true as const }) }));
		command(folder, {});
		await crew.beat();
		expect(json(reply(folder))).toMatchObject({ outcome: "refused", reason: MOVED_ORCHESTRATOR });
	});

	test("a command from a session that is not the orchestrator is refused, and reaches nothing", async () => {
		const heard: unknown[] = [];
		const { crew, folder } = await session(start({ command: async (_caller, request) => (heard.push(request), null) }));
		command(folder, {});
		await crew.beat();
		expect(json(reply(folder))).toEqual({ schemaVersion: 1, id: id("a"), outcome: "refused", reason: NOT_ORCHESTRATOR });
		expect(heard).toEqual([]);
	});

	test("the orchestrator's command is acted on once at a time, without holding up the beat, and its reply is written when there is one", async () => {
		let answerWith: (text: string | null) => void = () => {};
		let asked = 0;
		const callers: unknown[] = [];
		const { crew, folder } = await session(start({
			session: () => ({ ...running, orchestrator: true }),
			command: (caller, _request) => {
				asked += 1;
				callers.push(caller);
				return new Promise(resolve => {
					answerWith = resolve;
				});
			},
		}));
		command(folder, {});
		// Neither beat waits for the command.
		await crew.beat();
		await crew.beat();
		expect(asked).toBe(1);
		expect(callers).toEqual([{ session: SESSION, repository: running.repository }]);
		answerWith(null);
		await Bun.sleep(0);
		await crew.beat();
		expect(asked).toBe(2);
		answerWith(crewReplyFile(id("a"), {}));
		await Bun.sleep(0);
		expect(json(reply(folder))).toEqual({ schemaVersion: 1, id: id("a"), outcome: "answered" });
		await crew.beat();
		expect(asked).toBe(2);
		expect(crew.questions()).toEqual([]);
	});

	test("while Orchestration is off a command still reaches the runner, which says that it is off", async () => {
		let asked = 0;
		const { crew, folder } = await session(start({ session: () => ({ ...running, orchestrator: true }), command: async () => (asked += 1, null) }));
		enabled = false;
		command(folder, {});
		await crew.beat();
		expect(asked).toBe(1);
	});

	test("settings that cannot be read at launch refuse nothing, since they do not say Orchestration is off", async () => {
		const { crew, folder } = await session(start({
			enabled: () => {
				throw new Error("No settings.");
			},
		}));
		leave(folder);
		await crew.beat();
		expect(existsSync(reply(folder))).toBe(false);
		expect(crew.questions()).toHaveLength(1);
	});

	test("any session's add is handed on, and no other command of one that is not the orchestrator", async () => {
		const asked: string[] = [];
		const { crew, folder } = await session(start({ command: async (_caller, request) => (asked.push(request.command), null) }));
		command(folder, { command: "add", worker: "GH-12" });
		command(folder, { id: id("b"), command: "wait" });
		await crew.beat();
		expect(asked).toEqual(["add"]);
		expect(json(reply(folder, id("b")))).toMatchObject({ outcome: "refused", reason: NOT_ORCHESTRATOR });
	});

	test("a reply to an add is forgotten once its session read it, though it is no orchestrator", async () => {
		const seen: string[][] = [];
		const { crew, folder } = await session(start({ command: async () => null, present: (_caller, ids) => void seen.push([...ids]) }));
		const request = command(folder, { command: "add", worker: "GH-12" });
		await crew.beat();
		rmSync(request);
		await crew.beat();
		expect(seen).toEqual([[id("a")], []]);
	});

	test("an add is read with its brief or with none, and refused when its brief or worker cannot be taken", () => {
		const read = (fields: Record<string, unknown>) => parseCrewRequest(JSON.stringify(record({ command: "add", ...fields })), SESSION);
		expect(read({ worker: "GH-12" })).toMatchObject({ kind: "command", request: { command: "add", worker: "GH-12", text: "Which port?" } });
		expect(read({ worker: "GH-12", text: undefined })).toEqual({ kind: "command", id: id("a"), request: { id: id("a"), command: "add", worker: "GH-12" } });
		expect(read({ worker: "GH-12", text: "" })).toMatchObject({ kind: "refused", reason: "The brief is empty." });
		expect(read({ worker: "GH-12", text: "x".repeat(CREW_TEXT_LIMIT + 1) })).toMatchObject({ kind: "refused", reason: "The brief is over 16 KiB." });
		expect(read({ text: undefined })).toMatchObject({ kind: "refused", reason: "The request names no worker." });
	});

	test("the requests a folder holds are told, so one that was received is known to be gone", async () => {
		const seen: string[][] = [];
		const { crew, folder } = await session(start({ session: () => ({ ...running, orchestrator: true }), command: async () => null, present: (_caller, ids) => void seen.push([...ids]) }));
		const request = command(folder, { command: "wait" });
		await crew.beat();
		rmSync(request);
		await crew.beat();
		expect(seen.slice(-2)).toEqual([[id("a")], []]);
	});

	test("a folder that goes is told a last time, so a reply read just before is not given again (issue 1249)", async () => {
		const seen: string[][] = [];
		const { crew, folder } = await session(start({ session: () => ({ ...running, orchestrator: true }), command: async () => null, present: (_caller, ids) => void seen.push([...ids]) }));
		crew.keep(SESSION);
		const request = command(folder, { command: "wait" });
		await crew.beat();
		// Read, and the session closed before the next beat.
		rmSync(request);
		crew.remove(SESSION);
		await crew.reportsSaved();
		expect(seen.at(-1)).toEqual([]);
	});

	test("a folder that goes with a reply not read yet still says its request is there", async () => {
		const seen: string[][] = [];
		const { crew, folder } = await session(start({ session: () => ({ ...running, orchestrator: true }), command: async () => null, present: (_caller, ids) => void seen.push([...ids]) }));
		crew.keep(SESSION);
		command(folder, { command: "wait" });
		await crew.beat();
		crew.remove(SESSION);
		await crew.reportsSaved();
		expect(seen.at(-1)).toEqual([id("a")]);
	});

	test("the folder of a kept orchestrator that ended while the app was closed is told of at the launch", async () => {
		const first = start();
		const folder = first.add(SESSION)!;
		first.keep(SESSION);
		command(folder, { command: "wait" });
		first.stop();
		const seen: unknown[] = [];
		const next = start({ present: (caller, ids) => void seen.push([caller, [...ids]]) });
		next.cleanup(new Set());
		await next.reportsSaved();
		expect(seen).toEqual([[{ session: SESSION, repository: running.repository }, [id("a")]]]);
	});

	test("a folder that is not the orchestrator's is not told of", async () => {
		const seen: string[][] = [];
		const { crew } = await session(start({ session: () => running, command: async () => null, present: (_caller, ids) => void seen.push([...ids]) }));
		await crew.beat();
		expect(seen).toEqual([]);
	});

	test("an app file an older run left, listing fewer commands, is written over when the session is taken up", async () => {
		const first = await session();
		first.crew.keep(SESSION);
		const app = join(first.folder, "app");
		writeFileSync(app, JSON.stringify({ schemaVersion: 1, session: SESSION, commands: ["ask"] }));
		first.crew.stop();
		const next = start();
		expect(next.adopt(SESSION)).toBe(first.folder);
		await next.beat();
		expect(json(app)).toMatchObject({ commands: ["ask", "propose", "delegate", "wait", "status", "send", "add"] });
	});

	test("only kept sessions are recorded, and a session without a record is not taken up", async () => {
		await session();
		expect(existsSync(mapFile)).toBe(false);
		expect(start().adopt(SESSION)).toBeNull();
	});

	test("a recorded path this app could not have made is neither taken up nor removed", () => {
		const other = join(root, "keep-me");
		mkdirSync(other, { mode: 0o700 });
		const open = join(root, "timber-app-crew-open");
		mkdirSync(open);
		chmodSync(open, 0o755);
		const link = join(root, "timber-app-crew-link");
		symlinkSync(other, link);
		writeFileSync(mapFile, JSON.stringify({ sessions: { one: { folder: other }, two: { folder: open }, three: { folder: link } } }));
		const crew = start();
		for (const each of ["one", "two", "three"]) expect(crew.adopt(each)).toBeNull();
		crew.cleanup(new Set());
		expect([other, open, link].map(existsSync)).toEqual([true, true, true]);
		expect(json(mapFile)).toEqual({ sessions: {} });
	});

	test("the folders of kept sessions that are gone are removed at the next launch, and the others kept", async () => {
		const first = start();
		const gone = first.add("gone")!;
		first.keep("gone");
		const alive = first.add("alive")!;
		first.keep("alive");
		start().cleanup(new Set(["alive"]));
		expect([existsSync(gone), existsSync(alive)]).toEqual([false, true]);
		expect(json(mapFile)).toEqual({ sessions: { alive: { folder: alive, cleared: [], repository: running.repository, path: running.path } } });
	});

	test("a session another copy of the app took is not touched again", async () => {
		const { crew, folder } = await session();
		crew.keep(SESSION);
		leave(folder);
		await crew.beat();
		const before = readFileSync(mapFile, "utf8");
		crew.abandon(SESSION);
		crew.remove(SESSION);
		expect(crew.questions()).toEqual([]);
		expect(readdirSync(folder)).toContain("app");
		expect(readFileSync(mapFile, "utf8")).toBe(before);
	});

	test("a question leaves the card once its command ended, also after a restart, and returns when it is asked again", async () => {
		const { crew, folder } = await session();
		crew.keep(SESSION);
		leave(folder);
		waiting = new Map([[folder, ["Which port?"]]]);
		await crew.beat();
		expect(crew.questions().map(question => question.waiting)).toEqual([true]);
		// Between two runs of the command it stays: the agent takes a moment to run it again.
		waiting = new Map();
		clock += CREW_ENDED_MILLISECONDS - 1;
		await crew.beat();
		expect(crew.questions().map(question => question.waiting)).toEqual([false]);
		clock += 1;
		await crew.beat();
		expect(crew.questions()).toEqual([]);
		crew.release(SESSION);
		const next = start();
		next.adopt(SESSION);
		await next.beat();
		expect(next.questions()).toEqual([]);
		waiting = new Map([[folder, ["Which port?"]]]);
		await next.beat();
		expect(next.questions().map(question => question.waiting)).toEqual([true]);
	});

	test("a question never seen waiting stays, unless the agent that could ask again ended", async () => {
		const { crew, folder } = await session();
		leave(folder);
		waiting = new Map();
		clock += CREW_ENDED_MILLISECONDS * 10;
		await crew.beat();
		expect(crew.questions()).toHaveLength(1);
		crew.agentEnded(SESSION);
		await crew.beat();
		expect(crew.questions()).toEqual([]);
	});

	test("where the commands cannot be seen, no question leaves its card", async () => {
		const { crew, folder } = await session();
		leave(folder);
		waiting = null;
		crew.agentEnded(SESSION);
		clock += CREW_ENDED_MILLISECONDS * 10;
		await crew.beat();
		expect(crew.questions().map(question => question.waiting)).toEqual([null]);
	});

	/** A folder a run that was killed left: its `app` file last touched long ago. */
	const leftBehind = (crew: CrewAsks, session: string) => {
		const folder = crew.add(session)!;
		crew.stop();
		const old = new Date(Date.now() - 60_000);
		utimesSync(join(folder, "app"), old, old);
		return folder;
	};

	test("a folder a killed run left is removed at the next launch, also with no kept sessions (issue 1591)", () => {
		const folder = leftBehind(start(), "killed");
		expect(existsSync(folder)).toBe(true);
		start().cleanup(new Set());
		expect(existsSync(folder)).toBe(false);
		expect(existsSync(mapFile)).toBe(false);
	});

	test("the cleanup at launch leaves kept sessions, this run's sessions, and another copy's touched folders (issue 1591)", () => {
		const first = start();
		const kept = first.add("kept")!;
		first.keep("kept");
		first.release("kept");
		utimesSync(kept, new Date(0), new Date(0));
		const touched = first.add("another copy's")!;
		first.stop();
		const next = start();
		const own = leftBehind(next, "this run's");
		next.cleanup(new Set(["kept"]));
		expect([kept, touched, own].map(existsSync)).toEqual([true, true, true]);
	});

	test("the cleanup at launch leaves what this app could not have made (issue 1591)", () => {
		const other = join(root, "keep-me");
		mkdirSync(other, { mode: 0o700 });
		const open = join(root, "timber-app-crew-open");
		mkdirSync(open);
		chmodSync(open, 0o755);
		const link = join(root, "timber-app-crew-link");
		symlinkSync(other, link);
		const file = join(root, "timber-app-crew-file");
		writeFileSync(file, "");
		start().cleanup(new Set());
		expect([other, open, link, file].map(existsSync)).toEqual([true, true, true, true]);
	});

	describe("the note beside a request that waits (issue 1555)", () => {
		const note = (folder: string, request = id("a")) => join(folder, `${request}.note.json`);
		const reasonIn = (folder: string) => (json(note(folder)) as { reason: string }).reason;

		/** An orchestrator's `send` that the person holds, unless a test answers it. */
		async function holding(more: Partial<CrewAsksDependencies> = {}) {
			const held = { reply: null as string | null, reason: "it waits. One." as string | null, asked: 0 };
			const { crew, folder } = await session(start({
				session: () => ({ ...running, orchestrator: true }),
				command: async () => held.reply,
				note: async () => {
					held.asked += 1;
					return held.reason;
				},
				...more,
			}));
			const request = leave(folder, { command: "send", worker: "GH-12" });
			const beat = async () => {
				await crew.beat();
				await Bun.sleep(5);
			};
			return { crew, folder, held, request, beat };
		}

		test("is written, left alone while the reason holds, replaced when it changes, and removed when none is left", async () => {
			const { folder, held, beat } = await holding();
			await beat();
			expect(json(note(folder))).toEqual({ schemaVersion: 1, id: id("a"), reason: "it waits. One." });
			expect(statSync(note(folder)).mode & 0o777).toBe(0o600);
			const old = new Date(0);
			utimesSync(note(folder), old, old);
			await beat();
			expect(statSync(note(folder)).mtimeMs).toBe(0);
			held.reason = "it waits. Two.";
			await beat();
			expect(reasonIn(folder)).toBe("it waits. Two.");
			held.reason = null;
			await beat();
			expect(existsSync(note(folder))).toBe(false);
		});

		test("goes with the reply, and none is written after it", async () => {
			const { folder, held, beat } = await holding();
			await beat();
			held.reply = crewReplyFile(id("a"), {});
			await beat();
			expect(existsSync(reply(folder))).toBe(true);
			expect(existsSync(note(folder))).toBe(false);
			const asked = held.asked;
			await beat();
			expect(existsSync(note(folder))).toBe(false);
			expect(held.asked).toBe(asked);
		});

		test("is not written for a request accepted at once, nor for another command", async () => {
			const { folder, held, beat } = await holding();
			held.reply = crewReplyFile(id("a"), {});
			leave(folder, { id: id("b"), command: "wait" });
			leave(folder, { id: id("c"), command: "propose", text: "{}" });
			await beat();
			await beat();
			expect(readdirSync(folder).filter(name => name.endsWith(".note.json"))).toEqual([]);
			expect(held.asked).toBe(0);
			held.reply = null;
			leave(folder, { id: id("d"), command: "wait" });
			await beat();
			expect(held.asked).toBe(0);
		});

		test("a `delegate` has one too", async () => {
			const { folder, beat } = await holding();
			leave(folder, { id: id("b"), command: "delegate", worker: "GH-13" });
			await beat();
			expect(existsSync(note(folder, id("b")))).toBe(true);
		});

		test("is removed once its request is gone, also one left from before", async () => {
			const { folder, request, beat } = await holding();
			writeFileSync(note(folder, id("e")), crewNoteFile(id("e"), "it waits. Old."));
			await beat();
			expect(existsSync(note(folder, id("e")))).toBe(false);
			expect(existsSync(note(folder))).toBe(true);
			rmSync(request);
			await beat();
			expect(existsSync(note(folder))).toBe(false);
		});

		test("stays while a request cannot be read, which may be its own", async () => {
			const { folder, beat } = await holding();
			writeFileSync(note(folder, id("e")), crewNoteFile(id("e"), "it waits. Old."));
			symlinkSync(join(root, "elsewhere"), join(folder, "ask-link.request.json"));
			await beat();
			expect(existsSync(note(folder, id("e")))).toBe(true);
		});

		test("one that cannot be written, or a reason that cannot be read, holds up neither the request nor its reply", async () => {
			for (const fails of ["write", "read"] as const) {
				const { folder, held, beat } = await holding(fails === "read" ? { note: async () => Promise.reject(new Error("broken")) } : {});
				const warned = spyOn(console, "warn").mockImplementation(() => {});
				if (fails === "write") mkdirSync(note(folder));
				await beat();
				expect(existsSync(reply(folder))).toBe(false);
				held.reply = crewReplyFile(id("a"), {});
				await beat();
				expect(json(reply(folder))).toEqual({ schemaVersion: 1, id: id("a"), outcome: "answered" });
				warned.mockRestore();
			}
		});

		test("is not written for a session that went while its reason was read", async () => {
			let answerWith: (reason: string) => void = () => {};
			const { crew, folder, beat } = await holding({ note: () => new Promise(resolve => (answerWith = resolve)) });
			await beat();
			// A kept session's folder stays, so only the runner's own check keeps the note out of it.
			crew.keep(SESSION);
			crew.release(SESSION);
			answerWith("it waits. Late.");
			await Bun.sleep(5);
			expect(existsSync(folder)).toBe(true);
			expect(existsSync(note(folder))).toBe(false);
		});
	});
});

describe("the sessions' crew folders on Windows (issue 1591)", () => {
	let root: string;
	let mapFile: string;
	const made: CrewAsks[] = [];

	beforeEach(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-crew-windows-test-")));
		mapFile = join(root, "crew-folders.json");
	});

	afterEach(() => {
		for (const crew of made.splice(0)) crew.stop();
		rmSync(root, { recursive: true, force: true });
	});

	const running = { repository: "C:\\work\\repo", worktree: "C:\\work\\repo-worktrees\\feat", path: "C:\\work\\repo-worktrees\\feat", name: "Claude Code" };
	const start = (more: Partial<CrewAsksDependencies> = {}): CrewAsks => {
		const crew = createCrewAsks({
			root, mapFile, platform: "win32", prepareRoot: () => null, session: () => running, enabled: () => true, onChange: () => {}, waiting: async () => null, now: () => 1000, beatMilliseconds: 0, ...more,
		});
		made.push(crew);
		return crew;
	};

	test("a session gets a folder in the crew parent, made ready once before the first", async () => {
		const prepared: string[] = [];
		const crew = start({ prepareRoot: path => (prepared.push(path), null) });
		const one = crew.add("one")!;
		const two = crew.add("two")!;
		expect(prepared).toEqual([root]);
		for (const folder of [one, two]) expect(folder.startsWith(join(root, "timber-app-crew-"))).toBe(true);
		await crew.beat();
		expect(json(join(one, "app"))).toMatchObject({ schemaVersion: 1, session: "one" });
	});

	test("a parent that cannot be kept to the person gives no folder, and says why once", () => {
		const warn = spyOn(console, "warn").mockImplementation(() => {});
		try {
			const crew = start({ prepareRoot: () => "icacls could not keep it to this user" });
			expect(crew.add("one")).toBeNull();
			expect(crew.add("two")).toBeNull();
			expect(warn.mock.calls.map(call => String(call[0]))).toEqual(["timber crew finds no app in this app's sessions: icacls could not keep it to this user."]);
			expect(readdirSync(root)).toEqual([]);
		} finally {
			warn.mockRestore();
		}
	});

	test("a kept session's folder is taken up after a restart, and a killed run's is removed", () => {
		const first = start();
		const kept = first.add("kept")!;
		first.keep("kept");
		first.release("kept");
		const killed = first.add("killed")!;
		first.stop();
		const old = new Date(Date.now() - 60_000);
		utimesSync(join(killed, "app"), old, old);
		const next = start();
		expect(next.adopt("kept")).toBe(kept);
		next.cleanup(new Set(["kept"]));
		expect([existsSync(kept), existsSync(killed)]).toEqual([true, false]);
	});
});

/** Timber starts slowly the first time on Windows, while the system scans it. */
const RUNS_TIMBER = 60_000;

describe.skipIf(!(linux || windows) || !existsSync(TIMBER))("timber crew ask in a session", () => {
	let root: string;
	let folder: string;
	let crew: CrewAsks;
	let clock: number;
	const children: ReturnType<typeof Bun.spawn>[] = [];
	const running = { repository: "/work/repo", worktree: "/work/repo", path: "/work/repo", name: "Codex" };

	const start = () => createCrewAsks({
		root, mapFile: join(root, "crew-folders.json"), session: () => running, enabled: () => true, onChange: () => {}, waiting: createWaitingAsks(), now: () => clock, beatMilliseconds: 0,
	});

	beforeEach(async () => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-crew-ask-")));
		clock = 1000;
		crew = start();
		folder = crew.add(SESSION)!;
		crew.keep(SESSION);
		await crew.beat();
		writeFileSync(join(root, "question.md"), "Which port?\n1. 8080\n2. 3000\n");
	});

	afterEach(() => {
		for (const child of children.splice(0)) child.kill();
		rmSync(root, { recursive: true, force: true });
	});

	/** The command as an agent runs it, from its own folder, with the question by a relative name. */
	const ask = () => {
		const child = Bun.spawn([TIMBER, "crew", "ask", "question.md"], { cwd: root, env: { PATH: process.env.PATH, HOME: root, ...windows && { SystemRoot: process.env.SystemRoot, USERPROFILE: root }, [CREW_VARIABLE]: folder }, stdout: "pipe", stderr: "pipe" });
		children.push(child);
		return child;
	};

	test("every command the app answers reaches it from Timber, and Timber prints the answer (issue 1591)", async () => {
		const heard: string[] = [];
		const replies: Record<string, object> = {
			propose: { decision: "approved", text: "" },
			add: { decision: "rejected", text: "Not now." },
			wait: { event: { type: "finished", worker: "GH-12", text: "Done." } },
			status: { status: { schemaVersion: 1, workers: [], queue: [], pullRequests: [], checks: [], limits: [] } },
			delegate: {},
			send: {},
		};
		const orchestrator = createCrewAsks({
			root, mapFile: join(root, "crew-folders.json"), session: () => ({ ...running, orchestrator: true }), enabled: () => true, onChange: () => {}, waiting: async () => null, beatMilliseconds: 0,
			command: async (_caller, request) => (heard.push(request.command), crewReplyFile(request.id, replies[request.command] as Record<string, never>)),
		});
		const own = orchestrator.add("orchestrator")!;
		writeFileSync(join(root, "brief.md"), "Fix it.\n");
		const run = async (...args: string[]) => {
			const child = Bun.spawn([TIMBER, "crew", ...args], { cwd: root, env: { PATH: process.env.PATH, HOME: root, ...windows && { SystemRoot: process.env.SystemRoot, USERPROFILE: root }, [CREW_VARIABLE]: own }, stdout: "pipe", stderr: "pipe" });
			children.push(child);
			let done = false;
			void child.exited.then(() => (done = true));
			await until(async () => (await orchestrator.beat(), done), 50_000);
			return { code: await child.exited, out: await new Response(child.stdout).text() };
		};
		try {
			expect(await run("propose", "brief.md")).toEqual({ code: 0, out: expect.stringContaining("\"approved\"") });
			expect(await run("delegate", "GH-12", "brief.md")).toEqual({ code: 0, out: expect.stringContaining("accepted") });
			expect(await run("wait")).toEqual({ code: 0, out: expect.stringContaining("\"finished\"") });
			expect(await run("send", "GH-12", "brief.md")).toEqual({ code: 0, out: expect.stringContaining("accepted") });
			expect(await run("status", "--json")).toEqual({ code: 0, out: expect.stringContaining("\"pullRequests\":[]") });
			expect(await run("add", "GH-13", "brief.md")).toEqual({ code: 0, out: expect.stringContaining("\"rejected\"") });
			// A beat may read a request again before Timber took its reply.
			expect([...new Set(heard)]).toEqual(["propose", "delegate", "wait", "send", "status", "add"]);
		} finally {
			orchestrator.stop();
		}
	}, 6 * RUNS_TIMBER);

	const asked = async (waits: boolean) => {
		expect(await until(async () => {
			await crew.beat();
			return crew.questions()[0]?.waiting === waits;
		}, 20_000)).toBe(true);
		return crew.questions()[0]!;
	};

	test("its question is shown, and it prints the answer given", async () => {
		const child = ask();
		const question = await asked(true);
		expect(question.text).toBe("Which port?\n1. 8080\n2. 3000\n");
		expect(await crew.answer({ session: SESSION, id: question.id, text: "8080" })).toEqual({ outcome: "sent" });
		expect(await child.exited).toBe(0);
		expect(await new Response(child.stdout).text()).toContain("8080");
	}, RUNS_TIMBER);

	test("interrupted in the terminal, its question leaves the card", async () => {
		const child = ask();
		await asked(true);
		child.kill("SIGINT");
		await child.exited;
		await asked(false);
		clock += CREW_ENDED_MILLISECONDS;
		await crew.beat();
		expect(crew.questions()).toEqual([]);
	}, RUNS_TIMBER);

	test("an answer given after a restart reaches the same command run again", async () => {
		const first = ask();
		const question = await asked(true);
		first.kill("SIGINT");
		await first.exited;
		crew.release(SESSION);
		crew = start();
		crew.adopt(SESSION);
		await crew.beat();
		expect(await crew.answer({ session: SESSION, id: question.id, text: "3000" })).toEqual({ outcome: "sent" });
		const again = ask();
		expect(await again.exited).toBe(0);
		expect(await new Response(again.stdout).text()).toContain("3000");
	}, RUNS_TIMBER);
});

describe("the crew folder in a session's environment", () => {
	test("is the session's own, never one the app inherited", () => {
		const inherited = { PATH: "/usr/bin", [CREW_VARIABLE]: "/tmp/another-runs-folder" };
		expect(sessionEnvironment(inherited, null)[CREW_VARIABLE]).toBeUndefined();
		expect(sessionEnvironment(inherited, null, null, null, "linux", undefined, "/tmp/own")[CREW_VARIABLE]).toBe("/tmp/own");
	});
});

describe.skipIf(!posix)("terminal sessions and their crew folders", () => {
	let root: string;
	let repository: string;
	let crew: CrewAsks;
	let sessions: TerminalSessions;
	let printed: Map<string, string>;

	beforeEach(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-crew-sessions-")));
		repository = join(root, "repo");
		mkdirSync(repository);
		mkdirSync(join(root, "bin"));
		for (const name of ["claude", "codex"]) {
			writeFileSync(join(root, "bin", name), '#!/bin/sh\nprintf "ARGS:"; for arg in "$@"; do printf "[%s]" "$arg"; done; echo\necho "CREW:$TIMBER_APP_CREW:END"\nexit 0\n');
			chmodSync(join(root, "bin", name), 0o755);
		}
		printed = new Map();
		crew = createCrewAsks({ root, mapFile: join(root, "crew-folders.json"), session: () => null, enabled: () => true, onChange: () => {}, beatMilliseconds: 0 });
	});

	afterEach(() => {
		sessions?.killAll();
		rmSync(root, { recursive: true, force: true });
	});

	const listed = (): Repository => ({
		path: repository, name: "repo", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [{
			id: "id:repo", path: repository, canonicalPath: repository, branch: "main", head: null, primary: true, detached: false,
			locked: false, prunable: false, pathExists: true, changes: { kind: "known" as const, modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		}],
	});

	const start = (more: Partial<TerminalDependencies> = {}) => sessions = createTerminalSessions({
		findRepository: async () => listed(),
		onOutput: output => void printed.set(output.id, (printed.get(output.id) ?? "") + output.data),
		onChange: () => {},
		environment: { PATH: `${join(root, "bin")}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8", [CREW_VARIABLE]: "/tmp/another-runs-folder" },
		closeMilliseconds: 500,
		agents: async () => [{ name: "Codex", command: "codex --full-auto" }, { name: "Claude Code", command: "claude" }],
		crew,
		...more,
	});

	const folders = () => readdirSync(root).filter(name => name.startsWith("timber-app-crew-"));
	const open = async (extra: { agent?: string } = {}) => {
		const opened = await sessions.open({ repository, worktree: repository, cols: 400, rows: 24, ...extra });
		if (opened.outcome !== "opened") throw new Error(JSON.stringify(opened));
		return opened.session;
	};
	const says = async (id: string, text: string) => expect(await until(() => (printed.get(id) ?? "").includes(text))).toBe(true);

	test("each session is told its own folder, which goes when the session closes", async () => {
		start();
		const one = await open();
		const two = await open();
		expect(folders()).toHaveLength(2);
		sessions.write(one.id, `echo "CREW:\$${CREW_VARIABLE}:END"\n`);
		await says(one.id, `CREW:${join(root, "timber-app-crew-")}`);
		await sessions.close(one.id);
		await sessions.close(two.id);
		expect(folders()).toEqual([]);
	});

	test("Codex is also given the folder by name, at the start only, and the shell after an agent keeps it", async () => {
		start();
		const codex = await open({ agent: "Codex" });
		const [folder] = folders();
		await says(codex.id, `ARGS:[--full-auto][-c][shell_environment_policy.set.${CREW_VARIABLE}="${join(root, folder!)}"]`);
		await says(codex.id, `CREW:${join(root, folder!)}:END`);
		expect(codex.command).not.toContain(CREW_VARIABLE);
		// The agent ended and a shell took over: the folder stays until the session closes.
		sessions.write(codex.id, `echo "SHELL:\$${CREW_VARIABLE}:END"\n`);
		await says(codex.id, `SHELL:${join(root, folder!)}:END`);
		await sessions.close(codex.id);
		expect(folders()).toEqual([]);
	});

	test("another agent is started as it is set up", async () => {
		start();
		const claude = await open({ agent: "Claude Code" });
		await says(claude.id, "CREW:");
		expect(printed.get(claude.id)).not.toContain("shell_environment_policy");
	});

	test("quitting removes the folders of sessions that end with the app", async () => {
		start();
		await open();
		await sessions.closeAll();
		expect(folders()).toEqual([]);
	});
});

describe.skipIf(!posix)("a worker's report and its answered questions (issue 1242)", () => {
	let root: string;
	let mapFile: string;
	let heard: [string, string][];
	const made: CrewAsks[] = [];
	const running = { repository: "/work/repo", worktree: "id:feat", path: "/work/repo-worktrees/feat", name: "Codex" };

	beforeEach(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-crew-report-")));
		mapFile = join(root, "crew-folders.json");
		heard = [];
	});

	afterEach(() => {
		for (const crew of made.splice(0)) crew.stop();
		rmSync(root, { recursive: true, force: true });
	});

	const start = (more: Partial<CrewAsksDependencies> = {}) => {
		const crew = createCrewAsks({
			root, mapFile, session: () => running, enabled: () => true, onChange: () => {}, waiting: async () => null, beatMilliseconds: 0,
			report: async (place, text) => void heard.push([place.path, text]), ...more,
		});
		made.push(crew);
		return crew;
	};
	const report = (folder: string, text: string) => writeFileSync(join(folder, "report.md"), text);
	const ask = (folder: string) => writeFileSync(join(folder, `ask-${id("a")}.request.json`), JSON.stringify(record()), { mode: 0o600 });
	const answer = (crew: CrewAsks, text: string, from: "person" | "orchestrator") => crew.answer({ session: SESSION, id: id("a"), text }, from);

	test("is saved once, again once it changed, and cut when it is too long", async () => {
		const crew = start();
		const folder = crew.add(SESSION)!;
		await crew.beat();
		report(folder, "Done.\n");
		await crew.beat();
		await crew.beat();
		expect(heard).toEqual([[running.path, "Done."]]);
		report(folder, "x".repeat(5000));
		await crew.beat();
		expect(heard[1]![1]).toEndWith("[The report was cut here: it is over 4 KB.]");
		expect(heard[1]![1].length).toBeLessThan(4200);
	});

	test("of an older session in the same worktree does not replace a newer one", async () => {
		const crew = start();
		const older = crew.add(SESSION)!;
		const newer = crew.add("newer")!;
		report(newer, "New.");
		await crew.beat();
		report(older, "Old.");
		const past = new Date(Date.now() - 60_000);
		utimesSync(join(older, "report.md"), past, past);
		await crew.beat();
		expect(heard).toEqual([[running.path, "New."]]);
	});

	test("is not read through a link", async () => {
		const crew = start();
		const folder = crew.add(SESSION)!;
		writeFileSync(join(root, "secret"), "secret");
		symlinkSync(join(root, "secret"), join(folder, "report.md"));
		await crew.beat();
		expect(heard).toEqual([]);
	});

	test("that could not be saved is read again at the next beat", async () => {
		let fails = true;
		const crew = start({ report: async (place, text) => {
			if (fails) throw new Error("disk full");
			heard.push([place.path, text]);
		} });
		const warn = spyOn(console, "warn").mockImplementation(() => {});
		report(crew.add(SESSION)!, "Done.");
		await crew.beat();
		fails = false;
		await crew.beat();
		expect(heard).toEqual([[running.path, "Done."]]);
		warn.mockRestore();
	});

	test("is read before the folder of a session that ended goes", async () => {
		const crew = start();
		const folder = crew.add(SESSION)!;
		await crew.beat();
		report(folder, "Last words.");
		crew.remove(SESSION);
		await Bun.sleep(0);
		expect(heard).toEqual([[running.path, "Last words."]]);
		expect(existsSync(folder)).toBe(false);
	});

	test("of a kept worker that ended while the app was closed is read at the next launch", async () => {
		const first = start();
		const folder = first.add(SESSION)!;
		first.keep(SESSION);
		first.stop();
		report(folder, "Ended alone.");
		start().cleanup(new Set());
		await Bun.sleep(0);
		expect(heard).toEqual([[running.path, "Ended alone."]]);
		expect(existsSync(folder)).toBe(false);
	});

	test("a question shows once it is judged, and a held one takes no answer from the person", async () => {
		const answered: [string, string][] = [];
		const crew = start({ judge: async () => ({ held: true }), answered: async (_question, from, text) => void answered.push([from, text]) });
		const folder = crew.add(SESSION)!;
		ask(folder);
		await crew.beat();
		expect(crew.questions()).toMatchObject([{ held: true, path: running.path }]);
		expect(await answer(crew, "3000", "person")).toEqual({ outcome: "refused", message: HELD_FOR_ORCHESTRATOR });
		expect(await answer(crew, "8080", "orchestrator")).toEqual({ outcome: "sent" });
		expect(answered).toEqual([["orchestrator", "8080"]]);
		expect(crew.questions()).toEqual([]);
	});

	test("whose judging fails is the person's to answer", async () => {
		const warn = spyOn(console, "warn").mockImplementation(() => {});
		const crew = start({ judge: async () => { throw new Error("no settings"); } });
		ask(crew.add(SESSION)!);
		await crew.beat();
		expect(await answer(crew, "3000", "person")).toEqual({ outcome: "sent" });
		warn.mockRestore();
	});

	test("answered by both at once takes the first one only", async () => {
		// The person's answer waits for the judgment; the orchestrator's is written meanwhile.
		const crew = start({ judge: async () => (await Bun.sleep(20), {}) });
		const folder = crew.add(SESSION)!;
		ask(folder);
		await crew.beat();
		const [person, orchestrator] = await Promise.all([answer(crew, "3000", "person"), answer(crew, "8080", "orchestrator")]);
		expect(orchestrator).toEqual({ outcome: "sent" });
		expect(person).toEqual({ outcome: "refused", message: "The orchestrator answered this question first." });
		expect(json(join(folder, `${id("a")}.reply.json`))).toMatchObject({ text: "8080" });
	});

	test("an answer is sent even when the card cannot keep it", async () => {
		const warn = spyOn(console, "warn").mockImplementation(() => {});
		const crew = start({ answered: async () => { throw new Error("disk full"); } });
		ask(crew.add(SESSION)!);
		await crew.beat();
		expect(await answer(crew, "3000", "person")).toEqual({ outcome: "sent" });
		warn.mockRestore();
	});
});
