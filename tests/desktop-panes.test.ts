import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ControlState, PageBox } from "../src/bun/test-control";
import { worktreeId } from "../src/shared/model";
import { type SavedSession, parseSavedSessions, serializeSavedSessions } from "../src/shared/saved-sessions";
import { type RunningApp, type Sandbox, createRepository, createSandbox, desktopLauncher, launchApp, openShell, outputOf, pollUntil, removeSandbox, shellsIn } from "./support/desktop-app";
import { ownXClipboard, readXClipboard } from "./support/x-clipboard";
import { type Point, type Pointer, openPointer } from "./support/x-pointer";

/*
 * The pane menu's Copy and Paste, and dragging an asleep tab, in the built
 * app's web view (issue 845; docs/architecture.md, "The desktop test"). The
 * mouse is the X display's own and the clipboard is read and filled by
 * another program, so this runs only on a display made for it, never on the
 * person's: `bun run test:desktop` with xvfb-run installed.
 */
const ownDisplay = process.env.TIMBER_APP_DESKTOP_OWN_DISPLAY === "1";

let sandbox: Sandbox;
let pointer: Pointer;
let clipboard: { stop(): void } | null = null;

beforeEach(() => {
	sandbox = createSandbox();
	pointer = openPointer();
});

afterEach(() => {
	clipboard?.stop();
	clipboard = null;
	// Undefined when the display could not be opened, whose error is the one to show.
	pointer?.close();
	removeSandbox(sandbox);
});

// The app's window fills the display (1280x800, scripts/test-desktop.ts) from its corner, so a place in the page is the same place on the display.
const centerOf = ({ left, top, width, height }: PageBox): Point => ({ x: left + width / 2, y: top + height / 2 });

const paneBox = (state: ControlState, id: string): PageBox => state.page.panes.find(pane => pane.id === id)!.box;
const chipOf = (state: ControlState, id: string) => state.page.chips.find(chip => chip.id === id);

/** Put a text on the clipboard as another program would. */
async function fillClipboard(text: string): Promise<void> {
	clipboard?.stop();
	clipboard = await ownXClipboard(text);
	expect(await readXClipboard()).toBe(text);
}

/** Right click in the middle of a pane, and answer the entry of its menu with this label. */
async function openMenu(app: RunningApp, pane: string, label: string) {
	await pointer.click(centerOf(paneBox(await app.state(), pane)), "right");
	const open = await app.waitFor("the pane's menu", state => state.page.menu.some(item => item.label === label));
	return open.page.menu.find(item => item.label === label)!;
}

/** Right click in a pane and click an entry of its menu. */
async function chooseInPane(app: RunningApp, pane: string, label: string): Promise<void> {
	await pointer.click(centerOf((await openMenu(app, pane, label)).box));
	await app.waitFor("the menu to close", state => state.page.menu.length === 0);
}

describe.skipIf(desktopLauncher === null || !ownDisplay)("panes in the desktop app", () => {
	test("Copy puts a pane's selection on the system clipboard, and is off with nothing selected", async () => {
		// Without copy on select, only the menu copies.
		const repository = createRepository(sandbox, { preferences: { copyOnSelect: false } });
		const app = launchApp(sandbox, desktopLauncher!);
		const shell = await openShell(app, repository);
		const pane = chipOf(await app.state(), shell.id)!.pane!;
		await app.write(shell.id, "clear; i=0; while [ $i -lt 30 ]; do i=$((i + 1)); echo copied-$((800 + 45)); done\r");
		await app.waitFor("the lines to copy", state => outputOf(state, shell.id).split("copied-845").length === 31);
		await fillClipboard("before the copy");

		const off = await openMenu(app, pane, "Copy");
		expect(off).toMatchObject({ disabled: true, note: "Nothing is selected." });
		await pointer.click(centerOf(off.box));
		// An entry that is off leaves the menu open; a press outside puts it away.
		expect((await app.state()).page.menu).not.toEqual([]);
		expect(await readXClipboard()).toBe("before the copy");
		const box = paneBox(await app.state(), pane);
		await pointer.click({ x: box.left + box.width / 2, y: box.top + 20 });
		await app.waitFor("the menu to close", state => state.page.menu.length === 0);

		// From the start of one line to the start of a line below: whole lines.
		const from = { x: box.left + 14, y: box.top + box.height / 2 };
		await pointer.drag(from, { x: from.x, y: from.y + 90 });
		expect(await readXClipboard()).toBe("before the copy");
		expect(await openMenu(app, pane, "Copy")).toMatchObject({ disabled: false, note: null });
		await pointer.click(centerOf((await app.state()).page.menu.find(item => item.label === "Copy")!.box));
		const copied = await pollUntil(async () => {
			// Nothing can be read for a moment while the clipboard changes hands.
			const text = await readXClipboard().catch(() => null);
			return text === null || text === "before the copy" ? undefined : text;
		}, 10_000, () => new Error("Copy put nothing on the clipboard."));
		// The press may land a letter into the first line, by the font.
		expect(copied).toMatch(/(copied-845\n){2,}/);

		await app.quit();
	}, 120_000);

	test("Paste types the clipboard, of several lines, into the terminal of the pane it was asked in", async () => {
		const repository = createRepository(sandbox);
		const app = launchApp(sandbox, desktopLauncher!);
		const left = await openShell(app, repository);
		const leftPane = chipOf(await app.state(), left.id)!.pane!;
		await chooseInPane(app, leftPane, "Split right");
		const split = await app.waitFor("a second pane with a shell", state => state.page.panes.length === 2 && shellsIn(state, repository).length === 2 && state.page.chips.length === 2);
		const right = shellsIn(split, repository).find(session => session.id !== left.id)!;
		expect(chipOf(split, right.id)!.pane).not.toBe(leftPane);

		// Each shell writes what is typed into it to a file of its own. The new pane has the focus; the paste goes to the other.
		const typedInto = (name: string) => join(sandbox.root, name);
		await app.write(left.id, `cat > ${typedInto("left")}\r`);
		await app.write(right.id, `cat > ${typedInto("right")}\r`);
		await pollUntil(async () => (existsSync(typedInto("left")) && existsSync(typedInto("right"))) || undefined, 10_000, () => new Error("cat did not start."));
		const text = "first line\n  second line, indented\n\nfourth: caf\u00e9 $HOME\n";
		await fillClipboard(text);
		await chooseInPane(app, leftPane, "Paste");
		await app.waitFor("the pasted text", state => outputOf(state, left.id).includes("fourth: caf\u00e9 $HOME"));
		await app.write(left.id, "\x04");
		await app.write(right.id, "\x04");
		await pollUntil(async () => readFileSync(typedInto("left"), "utf8") === text || undefined, 10_000, () => new Error(`Pasted: ${JSON.stringify(readFileSync(typedInto("left"), "utf8"))}`));
		expect(readFileSync(typedInto("right"), "utf8")).toBe("");

		await app.quit();
	}, 120_000);

	test("an asleep tab dragged to another pane moves there and stays asleep, pressed on its icon or its name", async () => {
		const repository = createRepository(sandbox);
		// Two panes, the left one with a shell and an agent that was put to sleep, as the last run left them.
		const asleep: SavedSession = { kind: "terminal", name: "asleep-agent", asleep: true, typed: { program: "claude", executable: "claude", conversation: "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11" } };
		// What waking it would run: found before a real one, and it stays, so a woken tab is seen as a session.
		mkdirSync(join(sandbox.root, "bin"));
		writeFileSync(join(sandbox.root, "bin", "claude"), "#!/bin/sh\nexec sleep 60\n", { mode: 0o755 });
		const sessionsFile = join(dirname(sandbox.settingsFile), "sessions.json");
		const worktree = worktreeId(join(repository, ".git"), { path: repository, canonicalPath: repository });
		writeFileSync(sessionsFile, serializeSavedSessions({
			selected: worktree,
			worktrees: {
				[worktree]: {
					shown: 0,
					sessions: [{ kind: "terminal", name: "left" }, { kind: "terminal", name: "right" }, asleep],
					panes: { tree: { axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [0, 2], active: 0 }, { tabs: [1], active: 1 }] } },
				},
			},
		}));
		const app = launchApp(sandbox, desktopLauncher!);
		// The left shell's tab looks asleep too, under an id of its own, until the page has its session: wait until only the agent's does in that pane. The right shell is not the shown tab, so it stays asleep.
		const asleepInLeft = (state: ControlState) => state.page.chips.filter(each => each.sleeping && each.pane === state.page.panes[0]?.id);
		const before = await app.waitFor("both panes and only the agent's tab asleep in the left one", state => state.page.panes.length === 2 && state.page.chips.length === 3 && asleepInLeft(state).length === 1 && state.sessions.some(session => session.name === "left" && session.running), 60_000);
		const [leftPane, rightPane] = before.page.panes.map(pane => pane.id) as [string, string];
		const chip = asleepInLeft(before)[0]!;

		// Pressed on its icon, then on its name: the web view must not start a drag of its own from either.
		const pressAt = (state: ControlState, fromLeft: number): Point => {
			const { left, top, height } = chipOf(state, chip.id)!.box;
			return { x: left + fromLeft, y: top + height / 2 };
		};
		const settled = await app.state();
		await pointer.drag(pressAt(settled, 28), centerOf(paneBox(settled, rightPane)));
		const moved = await app.waitFor("the tab to be in the right pane", state => chipOf(state, chip.id)?.pane === rightPane);
		expect(chipOf(moved, chip.id)!.sleeping).toBe(true);
		const again = await app.state();
		await pointer.drag(pressAt(again, 60), centerOf(paneBox(again, leftPane)));
		await app.waitFor("the tab to be back in the left pane", state => chipOf(state, chip.id)?.pane === leftPane);
		// Waking takes a moment, so look again after one.
		await Bun.sleep(2000);
		const later = await app.state();
		expect(chipOf(later, chip.id)).toMatchObject({ sleeping: true, pane: leftPane });
		expect(later.sessions.map(session => session.name)).not.toContain("asleep-agent");

		await app.quit();
		// A tab that only has not started looks the same in the strip; the saved session says it is asleep.
		const read = parseSavedSessions(readFileSync(sessionsFile, "utf8"));
		expect(read.ok && read.saved.worktrees[worktree]?.sessions.find(session => session.name === "asleep-agent")).toEqual(asleep);
	}, 120_000);
});
