/**
 * The test control channel (issue 926): how the desktop test
 * (tests/desktop-restart.test.ts, launched by tests/support/desktop-app.ts)
 * asks the running app what it shows, acts in its window, types into a
 * session, and quits it. See docs/architecture.md, "The desktop test".
 *
 * It is a small HTTP server on a Unix socket, and it exists only in a
 * development build (channel `dev`) started with TIMBER_APP_TEST_CONTROL set
 * to the socket's path, in a folder only its owner can open. A stable or
 * canary build never starts it, whatever its environment says, and neither
 * does a build whose channel could not be read. The whole decision is
 * `startTestControlFor`; the main process makes no other check.
 *
 * What it can do in the window is a fixed list of scripts (`PAGE_ACTIONS`),
 * never text sent by the caller.
 */
import { lstatSync, rmSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import type { TerminalReading, TerminalSession } from "../shared/terminal";
import { messageOf } from "../shared/error-message";

/** The variable that names the control socket's path. */
export const TEST_CONTROL_VARIABLE = "TIMBER_APP_TEST_CONTROL";

/** A place in the window, in CSS pixels from the page's top left corner. */
export interface PageBox {
	left: number;
	top: number;
	width: number;
	height: number;
}

/** An entry of the open menu: its words, whether it is off, the note under it that says why, and its place. */
export interface PageMenuItem {
	label: string;
	disabled: boolean;
	note: string | null;
	box: PageBox;
}

/** What the window shows, as `PAGE_STATE_SCRIPT` reads it. `loaded` is false until the sidebar is drawn, or when the window did not answer. */
export interface PageState {
	loaded: boolean;
	/** The worktree rows in the sidebar, by their labels (name and kind). */
	rows: string[];
	/** The label of the selected row, or null. */
	selected: string | null;
	/** The chips of the selected worktree: each the session's id (or a sleeping chip's), from its element id, whether it sleeps, the pane whose strip holds it (null when its strip names none), and its place. */
	chips: { id: string; sleeping: boolean; pane: string | null; box: PageBox }[];
	/** The Workspace's panes, by their ids, without their tab strips. */
	panes: { id: string; box: PageBox }[];
	/** The entries of the open menu, empty when none is open. */
	menu: PageMenuItem[];
}

/** A session as the control answers it: what the main process knows, and the end of what it printed. */
export interface ControlSession {
	id: string;
	name: string;
	kind: TerminalSession["kind"];
	worktree: string;
	path: string;
	running: boolean;
	restored: boolean;
	/** Whether the session host holds it, so it outlives a quit (the keepSessions preference). */
	kept: boolean;
	output: string;
}

export interface ControlState {
	page: PageState;
	sessions: ControlSession[];
}

/** The page script's answer when the window cannot be asked. */
export const PAGE_NOT_LOADED: PageState = { loaded: false, rows: [], selected: null, chips: [], panes: [], menu: [] };

/** How much of each session's output the state carries. */
const OUTPUT_TAIL = 4000;

/**
 * Read in the page by Electrobun's built-in `evaluateJavascriptWithResponse`,
 * which runs it as a function body, so it returns its answer.
 */
export const PAGE_STATE_SCRIPT = `
const sidebar = document.querySelector('aside[aria-label="Worktrees"]');
const rows = sidebar ? [...sidebar.querySelectorAll("button.row[aria-label]")] : [];
const chips = [...document.querySelectorAll('[aria-label="Tabs in this worktree"] [role="tab"]')];
const boxOf = element => {
	const { left, top, width, height } = element.getBoundingClientRect();
	return { left, top, width, height };
};
return {
	loaded: document.readyState === "complete" && sidebar !== null,
	rows: rows.map(row => row.getAttribute("aria-label") || ""),
	selected: rows.find(row => row.getAttribute("aria-current") === "true")?.getAttribute("aria-label") ?? null,
	chips: chips.map(chip => ({ id: chip.id.replace(/^session-chip-/, ""), sleeping: chip.closest(".sleeping") !== null, pane: chip.closest("[data-strip]")?.dataset.strip ?? null, box: boxOf(chip) })),
	panes: [...document.querySelectorAll("[data-pane]")].map(pane => ({ id: pane.dataset.pane, box: boxOf(pane) })),
	menu: [...document.querySelectorAll(".worktree-menu-entry")].map(entry => {
		const item = entry.querySelector("button");
		return { label: item.querySelector(".session-menu-label").textContent, disabled: item.getAttribute("aria-disabled") === "true", note: entry.querySelector(".worktree-menu-note")?.textContent ?? null, box: boxOf(item) };
	}),
};`;

/** What the test may do in the window: each a script that clicks what a person would, and answers whether it found it. */
export const PAGE_ACTIONS = {
	/** Select the first worktree row in the sidebar. */
	"select-first-worktree": `
const row = document.querySelector('aside[aria-label="Worktrees"] button.row[aria-label]');
if (!row) return false;
row.click();
return true;`,
	/** Click Open terminal in the selected worktree's empty pane. */
	"open-terminal": `
const button = document.getElementById("session-add");
if (!button || button.disabled) return false;
button.click();
return true;`,
} as const;

export type PageAction = keyof typeof PAGE_ACTIONS;

export function isPageAction(name: unknown): name is PageAction {
	return typeof name === "string" && Object.hasOwn(PAGE_ACTIONS, name);
}

/** What the control needs from the app. */
export interface ControlHandlers {
	/** Run a script in the window and answer its result. May throw or time out. */
	runInPage: (script: string) => Promise<unknown>;
	sessions: () => TerminalSession[];
	read: (id: string) => TerminalReading | null;
	write: (id: string, data: string) => void;
	/** Quit as the person's Quit answer does, ending the kept sessions too with `stopKept`. */
	quit: (options: { stopKept: boolean }) => unknown;
}

function json(value: unknown, status = 200): Response {
	return Response.json(value, { status });
}

/** The page's answer, or not loaded when it is not the shape the script returns. */
export function readPageState(value: unknown): PageState {
	if (typeof value !== "object" || value === null) return PAGE_NOT_LOADED;
	const page = value as Partial<PageState>;
	if (typeof page.loaded !== "boolean" || ![page.rows, page.chips, page.panes, page.menu].every(Array.isArray)) return PAGE_NOT_LOADED;
	return { ...(page as PageState), selected: typeof page.selected === "string" ? page.selected : null };
}

async function pageState(handlers: ControlHandlers): Promise<PageState> {
	try {
		return readPageState(await handlers.runInPage(PAGE_STATE_SCRIPT));
	} catch {
		return PAGE_NOT_LOADED;
	}
}

function controlSession(session: TerminalSession, reading: TerminalReading | null): ControlSession {
	return {
		id: session.id,
		name: session.name,
		kind: session.kind,
		worktree: session.worktree,
		path: session.path,
		running: session.state.kind === "running",
		restored: session.restored !== undefined,
		kept: session.kept === true,
		output: (reading?.data ?? "").slice(-OUTPUT_TAIL),
	};
}

async function body(request: Request): Promise<Record<string, unknown> | null> {
	try {
		const value: unknown = await request.json();
		return typeof value === "object" && value !== null ? value as Record<string, unknown> : null;
	} catch {
		return null;
	}
}

/**
 * Answer one request:
 * - `GET /state`: the window's `PageState` and every session.
 * - `POST /page` `{ action }`: run one of `PAGE_ACTIONS`; `{ done }` says whether it found what it clicks.
 * - `POST /write` `{ id, data }`: type into a session, as the window's terminal does.
 * - `POST /quit` `{ stopKept? }`: answered first, then the app quits.
 */
export async function answerControl(request: Request, handlers: ControlHandlers): Promise<Response> {
	const route = `${request.method} ${new URL(request.url).pathname}`;
	if (route === "GET /state") {
		const page = await pageState(handlers);
		const sessions = handlers.sessions().map(session => controlSession(session, handlers.read(session.id)));
		return json({ page, sessions } satisfies ControlState);
	}
	if (route === "POST /page") {
		const action = (await body(request))?.action;
		if (!isPageAction(action)) return json({ error: "Unknown page action." }, 400);
		try {
			return json({ done: await handlers.runInPage(PAGE_ACTIONS[action]) === true });
		} catch (error) {
			return json({ error: messageOf(error) }, 502);
		}
	}
	if (route === "POST /write") {
		const given = await body(request);
		if (typeof given?.id !== "string" || typeof given.data !== "string") return json({ error: "Give id and data." }, 400);
		handlers.write(given.id, given.data);
		return json({ done: true });
	}
	if (route === "POST /quit") {
		const stopKept = (await body(request))?.stopKept === true;
		// After the answer is on its way: quitting ends this server with the app.
		setTimeout(() => void handlers.quit({ stopKept }), 50);
		return json({ done: true });
	}
	return json({ error: `No such route: ${route}.` }, 404);
}

/** Why the socket's folder may not hold the control socket, or null when it is the person's own and private. */
export function socketFolderProblem(socket: string, uid: number | null = process.getuid?.() ?? null): string | null {
	const folder = dirname(socket);
	try {
		const info = lstatSync(folder);
		if (!info.isDirectory() || info.isSymbolicLink()) return `${folder} is not a folder.`;
		if (uid !== null && info.uid !== uid) return `${folder} belongs to another user.`;
		if ((info.mode & 0o077) !== 0) return `${folder} can be opened by others.`;
		return null;
	} catch (error) {
		return messageOf(error);
	}
}

export interface TestControl {
	socket: string;
	stop(): void;
}

/**
 * Start the control when, and only when, the build is a development one and
 * TIMBER_APP_TEST_CONTROL names a socket in a private folder of the person's
 * own. `channel` is null when it could not be read. Null when nothing started.
 */
export function startTestControlFor(
	channel: string | null,
	environment: Record<string, string | undefined>,
	handlers: ControlHandlers,
	warn: (message: string) => void = console.warn,
): TestControl | null {
	if (channel !== "dev") return null;
	const socket = environment[TEST_CONTROL_VARIABLE];
	if (socket === undefined || socket === "") return null;
	if (!isAbsolute(socket)) {
		warn(`${TEST_CONTROL_VARIABLE} must be an absolute path. The test control is off.`);
		return null;
	}
	const problem = socketFolderProblem(socket);
	if (problem !== null) {
		warn(`The test control is off: ${problem}`);
		return null;
	}
	// A socket file left by a run of the app that was killed would refuse the new one. Whatever is at the path goes:
	// it is in a folder only the person can open, in a development build.
	rmSync(socket, { force: true });
	const server = Bun.serve({
		unix: socket,
		fetch: request => answerControl(request, handlers).catch(error => json({ error: messageOf(error) }, 500)),
	});
	console.log(`Test control listening at ${socket}`);
	return { socket, stop: () => void server.stop(true) };
}
