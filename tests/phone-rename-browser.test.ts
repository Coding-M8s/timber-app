import { describe, expect, test } from "bun:test";
import { browserPath } from "./support/browser";
import { agentId, phone, repository, stopBridge, terminals, onScreen, openAgent, pairToWorkspace, setUpPhoneTerminal, standIns, startBridge } from "./support/phone-terminal";

/* Renaming a session from a phone, and finding it by name on Workspace (issue 1493), over the real bridge and sessions. What it runs on: ./support/phone-terminal.ts. */

setUpPhoneTerminal();

const rename = (parts: { id: string; name: string }) => Promise.resolve(terminals.rename(parts.id, parts.name));
const bridged = () => startBridge({ handlers: { renameTerminal: rename } }).link;
const nameOf = (id: string) => terminals.list().find(session => session.id === id)?.name;

/** A shell of its own in feat-x. */
async function openShell(): Promise<string> {
	const opened = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 80, rows: 24 });
	if (opened.outcome !== "opened") throw new Error("no shell");
	return opened.session.id;
}

/** Pairs, and stops on the Sessions tab of feat-x. */
async function openSessionsTab(link: string): Promise<void> {
	await openAgent(link);
	await phone!.tap(`button[aria-label="Back to feat-x"]`);
	await onScreen("worktree");
}

const SHEET = "[data-sheet=rename-session]";
const FIELD = `${SHEET} input`;
const SAVE = `${SHEET} [data-action=rename]`;
const saveOff = () => phone!.evaluate<boolean>(`document.querySelector("${SAVE}").disabled`);
const rowName = (id: string) => `document.querySelector('[data-session="${id}"] .row-name')?.textContent`;
const headerName = `document.querySelector(".terminal-name")?.textContent`;
const sheetShown = () => phone!.until(`document.querySelector("${SHEET}") && document.activeElement === document.querySelector("${FIELD}")`, "the rename sheet showed, its field focused");
const sheetGone = () => phone!.until(`!document.querySelector("${SHEET}")`, "the rename sheet went");

describe.skipIf(browserPath === null)("renaming a session on the phone", () => {
	test("from its row: an empty name is refused, and the new one shows on the row and in the desktop's sessions", async () => {
		const id = await openShell();
		await openSessionsTab(bridged());
		const before = nameOf(id)!;
		await phone!.tap(`[data-rename-session="${id}"]`);
		await sheetShown();
		expect(await phone!.evaluate(`document.querySelector("${FIELD}").value`)).toBe(before);

		await phone!.press("Backspace");
		await phone!.until(`document.querySelector("${SHEET}").textContent.includes("A name cannot be empty.")`, "the sheet refused an empty name");
		expect(await saveOff()).toBe(true);

		await phone!.type("dev server");
		await phone!.tap(SAVE);
		await sheetGone();
		await phone!.until(`${rowName(id)} === "dev server"`, "the row had the new name");
		expect(nameOf(id)).toBe("dev server");
		// What a quit saves, so the name is there after a restart (tests/session-restore.test.tsx).
		expect(terminals.running().find(session => session.id === id)?.name).toBe("dev server");
		await terminals.close(id);
	});

	test("from the terminal's header, and a rename on the desktop shows without a refresh", async () => {
		await openAgent(bridged());
		// 44px to the finger: also above and below the name's own line.
		expect(await phone!.evaluate<boolean[]>(`(() => {
			const button = document.querySelector(".terminal-rename");
			const box = button.getBoundingClientRect();
			return [box.top - 8, box.bottom + 8].map(y => button.contains(document.elementFromPoint(box.left + 10, y)));
		})()`)).toEqual([true, true]);
		await phone!.tap(".terminal-rename");
		await sheetShown();
		await phone!.type("fix login");
		await phone!.press("Enter");
		await sheetGone();
		await phone!.until(`${headerName} === "fix login"`, "the header had the new name");
		expect(nameOf(agentId)).toBe("fix login");

		terminals.rename(agentId, "from the desktop");
		await phone!.until(`${headerName} === "from the desktop"`, "the desktop's name showed");
	});

	test("a name left as it was is not sent over one the desktop gave meanwhile", async () => {
		const id = await openShell();
		await openSessionsTab(bridged());
		await phone!.tap(`[data-rename-session="${id}"]`);
		await sheetShown();
		terminals.rename(id, "kept");
		await phone!.until(`${rowName(id)} === "kept"`, "the desktop's name showed");
		await phone!.tap(SAVE);
		await sheetGone();
		expect(nameOf(id)).toBe("kept");
		await terminals.close(id);
	});

	test("a connection lost before Save says the name cannot be saved", async () => {
		await openSessionsTab(bridged());
		await phone!.tap(`[data-rename-session="${agentId}"]`);
		await sheetShown();
		stopBridge();
		await phone!.until(`document.querySelector("${SHEET}").textContent.includes("Not connected to Timber, so the name cannot be saved.")`, "the sheet said why");
		expect(await saveOff()).toBe(true);
	});

	test("a connection lost while saving says the name may not have been saved", async () => {
		const asked = Promise.withResolvers<void>();
		const { link } = startBridge({ handlers: { renameTerminal: () => {
			asked.resolve();
			return new Promise(() => {});
		} } });
		await openSessionsTab(link);
		await phone!.tap(`[data-rename-session="${agentId}"]`);
		await sheetShown();
		await phone!.type("never answered");
		await phone!.tap(SAVE);
		await asked.promise;
		stopBridge();
		await phone!.until(`document.querySelector("${SHEET} [data-problem=rename]")?.textContent.startsWith("The name may not have been saved.")`, "the sheet said it may not have been saved");
	});

	test("Workspace finds a session by its name and opens it, over a list that stays where it was, in a page no taller than the window", async () => {
		const ids = [];
		for (let index = 0; index < 8; index += 1) ids.push(await openShell());
		terminals.rename(ids[3]!, "needle in the sessions");
		await pairToWorkspace(bridged());
		// A short window, so the list itself scrolls.
		await phone!.turn("sideways", true);
		const list = `document.querySelector(".workspace-list")`;
		await phone!.until(`${list}.scrollHeight > ${list}.clientHeight`, "the list was taller than its room");
		// The list may still be moving back into place after the turn: its place is read once the field has the keyboard.
		await phone!.tap("#session-search-field");
		const top = await phone!.evaluate<number>(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => {
			if (${list}.scrollTop === 0) ${list}.scrollTop = 40;
			requestAnimationFrame(() => done(${list}.scrollTop));
		})))`);
		expect(top).toBeGreaterThan(0);
		await phone!.type("needle");
		await phone!.until(`document.querySelector("[data-found-session]")`, "the search found the session");
		expect(await phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-found-session]")].map(row => row.dataset.foundSession)`)).toEqual([ids[3]!]);
		expect(await phone!.evaluate(`document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth`)).toBe(true);
		expect(await phone!.evaluate(`${list}.inert`)).toBe(true);

		await phone!.tap(`button[aria-label="Clear the search"]`);
		await phone!.until(`!document.querySelector(".session-results")`, "the results went");
		expect(await phone!.evaluate<number>(`${list}.scrollTop`)).toBe(top);

		await phone!.tap("#session-search-field");
		await phone!.type("no such name");
		await phone!.until(`document.querySelector(".session-results")?.textContent === "No session has that name."`, "the search said none");
		await phone!.tap(`button[aria-label="Clear the search"]`);

		await phone!.tap("#session-search-field");
		await phone!.type("needle");
		await phone!.tap(`[data-found-session="${ids[3]}"]`);
		await onScreen("terminal");
		await phone!.until(`${headerName} === "needle in the sessions"`, "the found session opened");
		for (const id of ids) await terminals.close(id);
	});

	test("sideways, the search field and its x stay clear of the notch", async () => {
		await pairToWorkspace(bridged());
		await phone!.turn("sideways");
		// The field shows once the sessions have arrived, which pairing does not wait for.
		await phone!.until(`document.querySelector("#session-search-field")`, "the search field showed");
		await phone!.tap("#session-search-field");
		await phone!.type("x");
		expect(await phone!.evaluate(`(() => {
			const field = document.querySelector("#session-search-field").getBoundingClientRect();
			const clear = document.querySelector(".workspace-search .file-search-clear").getBoundingClientRect();
			return field.left >= 47 && field.right <= innerWidth - 47 && clear.right <= innerWidth - 47;
		})()`)).toBe(true);
	});

	test("on the narrowest phone a long name shows whole beside Mark read, the pencil, and the x", async () => {
		const opened = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 80, rows: 24, agent: "Prober" });
		if (opened.outcome !== "opened") throw new Error("no agent");
		const { id } = opened.session;
		terminals.rename(id, "a-very-long-automatic-session-name-here");
		standIns.at(-1)!.end(3);
		await openSessionsTab(bridged());
		await phone!.turn("upright", true);
		await phone!.until(`document.querySelector('[data-mark-read="${id}"]')`, "the ended agent was unread");
		expect(await phone!.evaluate(`document.documentElement.scrollWidth <= innerWidth`)).toBe(true);
		const name = await phone!.evaluate<{ width: number; cut: boolean; row: number }>(`(() => {
			const name = document.querySelector('[data-session="${id}"] .row-name');
			return { width: name.clientWidth, cut: name.scrollWidth > name.clientWidth, row: name.closest(".session-item").offsetHeight };
		})()`);
		expect(name.cut).toBe(false);
		expect(name.width).toBeGreaterThan(160);
		await terminals.close(id);
	});
});
