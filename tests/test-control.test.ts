import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type ControlHandlers,
	PAGE_ACTIONS,
	PAGE_NOT_LOADED,
	PAGE_STATE_SCRIPT,
	TEST_CONTROL_VARIABLE,
	type TestControl,
	answerControl,
	readPageState,
	socketFolderProblem,
	startTestControlFor,
} from "../src/bun/test-control";
import type { TerminalSession } from "../src/shared/terminal";

const folders: string[] = [];
const started: TestControl[] = [];

afterEach(() => {
	for (const control of started.splice(0)) control.stop();
	for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A private folder for the socket, as the desktop test makes, and the socket's path in it. */
function privateSocket(): string {
	const folder = mkdtempSync(join(tmpdir(), "test-control-"));
	folders.push(folder);
	chmodSync(folder, 0o700);
	return join(folder, "control.sock");
}

const session = (id: string, restored = false, kept = false): TerminalSession => ({
	id,
	kind: "terminal",
	name: "Terminal",
	repository: "/work/repo",
	worktree: "/work/repo",
	path: "/work/repo",
	shell: "/bin/sh",
	state: { kind: "running" },
	...(restored ? { restored: { worktree: "/work/repo", index: 0 } } : {}),
	...(kept ? { kept: true } : {}),
} as TerminalSession);

function handlers(overrides: Partial<ControlHandlers> = {}) {
	const calls: string[] = [];
	const value: ControlHandlers = {
		runInPage: async script => {
			calls.push(`page ${script === PAGE_STATE_SCRIPT ? "state" : script}`);
			return script === PAGE_STATE_SCRIPT ? { loaded: true, rows: ["main Primary checkout"], selected: null, chips: [], panes: [], menu: [] } : true;
		},
		sessions: () => [session("one"), session("two", true, true)],
		read: id => ({ data: `output of ${id}`, seq: 1, cols: 80, rows: 24 }),
		write: (id, data) => void calls.push(`write ${id} ${JSON.stringify(data)}`),
		quit: options => void calls.push(`quit ${options.stopKept}`),
		...overrides,
	};
	return { value, calls };
}

const quiet = () => {};

describe("the test control is off in release builds", () => {
	for (const channel of ["stable", "canary", null, "", "Dev", "unknown"]) {
		test(`channel ${JSON.stringify(channel)}: nothing starts, even with ${TEST_CONTROL_VARIABLE} set`, () => {
			const socket = privateSocket();
			expect(startTestControlFor(channel, { [TEST_CONTROL_VARIABLE]: socket }, handlers().value, quiet)).toBeNull();
			expect(existsSync(socket)).toBe(false);
		});
	}

	test("a development build without the variable starts nothing", () => {
		expect(startTestControlFor("dev", {}, handlers().value, quiet)).toBeNull();
		expect(startTestControlFor("dev", { [TEST_CONTROL_VARIABLE]: "" }, handlers().value, quiet)).toBeNull();
	});

	// Folder modes are POSIX ones.
	test.skipIf(process.platform === "win32")("a relative path, a folder others can open, or a missing folder starts nothing, and says why", () => {
		const warnings: string[] = [];
		const warn = (message: string) => void warnings.push(message);
		expect(startTestControlFor("dev", { [TEST_CONTROL_VARIABLE]: "control.sock" }, handlers().value, warn)).toBeNull();

		const open = privateSocket();
		chmodSync(join(open, ".."), 0o755);
		expect(startTestControlFor("dev", { [TEST_CONTROL_VARIABLE]: open }, handlers().value, warn)).toBeNull();
		expect(existsSync(open)).toBe(false);

		expect(startTestControlFor("dev", { [TEST_CONTROL_VARIABLE]: join(privateSocket(), "..", "missing", "control.sock") }, handlers().value, warn)).toBeNull();
		expect(warnings).toHaveLength(3);
		expect(warnings[1]).toContain("can be opened by others");
	});
});

describe.skipIf(process.platform === "win32")("socketFolderProblem", () => {
	test("a private folder of the person's own is fine; another user's, or a link to one, is not", () => {
		const socket = privateSocket();
		const uid = process.getuid!();
		expect(socketFolderProblem(socket, uid)).toBeNull();
		expect(socketFolderProblem(socket, uid + 1)).toContain("belongs to another user");
		const link = `${join(socket, "..")}-link`;
		folders.push(link);
		symlinkSync(join(socket, ".."), link);
		expect(socketFolderProblem(join(link, "control.sock"), uid)).toContain("is not a folder");
	});
});

describe.skipIf(process.platform === "win32")("the test control in a development build", () => {
	test("listens on the socket, in place of a file a killed run left, and answers there", async () => {
		const socket = privateSocket();
		// What an app that was killed leaves at the path.
		writeFileSync(socket, "");
		const control = startTestControlFor("dev", { [TEST_CONTROL_VARIABLE]: socket }, handlers().value, quiet);
		expect(control).not.toBeNull();
		started.push(control!);
		const response = await fetch("http://localhost/state", { unix: socket });
		expect(response.status).toBe(200);
		const state = await response.json() as { page: { loaded: boolean }; sessions: { id: string }[] };
		expect(state.page.loaded).toBe(true);
		expect(state.sessions.map(each => each.id)).toEqual(["one", "two"]);
	});
});

describe("answerControl", () => {
	const ask = (method: string, path: string, body?: unknown) =>
		new Request(`http://localhost${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

	test("state: the page as the window answers it, and each session, whether it is kept, with the end of its output", async () => {
		const response = await answerControl(ask("GET", "/state"), handlers().value);
		expect(await response.json()).toEqual({
			page: { loaded: true, rows: ["main Primary checkout"], selected: null, chips: [], panes: [], menu: [] },
			sessions: [
				{ id: "one", name: "Terminal", kind: "terminal", worktree: "/work/repo", path: "/work/repo", running: true, restored: false, kept: false, output: "output of one" },
				{ id: "two", name: "Terminal", kind: "terminal", worktree: "/work/repo", path: "/work/repo", running: true, restored: true, kept: true, output: "output of two" },
			],
		});
	});

	test("state: a window that does not answer, or answers something else, is not loaded", async () => {
		const failing = handlers({ runInPage: async () => { throw new Error("timed out"); } }).value;
		expect(((await (await answerControl(ask("GET", "/state"), failing)).json()) as { page: unknown }).page).toEqual(PAGE_NOT_LOADED);
		expect(readPageState("Error: x")).toEqual(PAGE_NOT_LOADED);
		expect(readPageState({ loaded: true })).toEqual(PAGE_NOT_LOADED);
		expect(readPageState({ loaded: true, rows: [], selected: null, chips: [] })).toEqual(PAGE_NOT_LOADED);
	});

	test("page: runs only a named action from the fixed list, never text it is sent", async () => {
		const { value, calls } = handlers();
		const done = await answerControl(ask("POST", "/page", { action: "open-terminal" }), value);
		expect(await done.json()).toEqual({ done: true });
		expect(calls).toEqual([`page ${PAGE_ACTIONS["open-terminal"]}`]);

		for (const action of ["document.body.remove()", "toString", undefined]) {
			const refused = await answerControl(ask("POST", "/page", { action }), value);
			expect(refused.status).toBe(400);
		}
		expect(calls).toHaveLength(1);
	});

	test("write: types into a session; a request without id and data is refused", async () => {
		const { value, calls } = handlers();
		expect((await answerControl(ask("POST", "/write", { id: "one", data: "tty\r" }), value)).status).toBe(200);
		expect((await answerControl(ask("POST", "/write", { id: "one" }), value)).status).toBe(400);
		expect((await answerControl(ask("POST", "/write", "not an object"), value)).status).toBe(400);
		expect(calls).toEqual([`write one "tty\\r"`]);
	});

	test("quit: answers first, then quits, with the kept sessions only when asked", async () => {
		const { value, calls } = handlers();
		expect(await (await answerControl(ask("POST", "/quit", {}), value)).json()).toEqual({ done: true });
		expect(calls).toEqual([]);
		await answerControl(ask("POST", "/quit", { stopKept: true }), value);
		await Bun.sleep(120);
		expect(calls).toEqual(["quit false", "quit true"]);
	});

	test("anything else is not found", async () => {
		expect((await answerControl(ask("GET", "/quit"), handlers().value)).status).toBe(404);
		expect((await answerControl(ask("DELETE", "/state"), handlers().value)).status).toBe(404);
	});
});
