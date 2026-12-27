import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Moving and resizing a dialog (issue 837), in a real browser over the mock
 * engine: the title moves it, every edge and corner resizes it with its
 * cursor, it stays in the window and above a least size, a drag in a field
 * selects text, a drag never closes it, it opens again at its default size,
 * and a smaller window keeps it inside. With "Remember each dialog's size and
 * place" on in Settings, it opens where its kind was left, until a
 * double-click on its title resets it (issue 838). The rules are tested without a window
 * in dialog-frame.test.ts. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const NEW_WORKTREE = "dialog.worktree-dialog";
const SETTINGS = "dialog.settings-dialog";
const PALETTE = "dialog.palette";
const OPEN = (selector: string) => `document.querySelector(${JSON.stringify(`${selector}[open]`)}) !== null`;
const CLOSED = (selector: string) => `document.querySelector(${JSON.stringify(`${selector}[open]`)}) === null`;
/** The window's top left corner, on every dialog's backdrop at this size. */
const OUTSIDE = { x: 12, y: 12 };

interface Box { left: number; top: number; right: number; bottom: number; width: number; height: number }

/** A dialog's edges and corners by compass point, each with the cursor it shows and how far the test drags its sides. */
const EDGES = [
	{ edge: "n", cursor: "ns-resize", moves: { left: 0, top: -20, right: 0, bottom: 0 } },
	{ edge: "s", cursor: "ns-resize", moves: { left: 0, top: 0, right: 0, bottom: 20 } },
	{ edge: "e", cursor: "ew-resize", moves: { left: 0, top: 0, right: 30, bottom: 0 } },
	{ edge: "w", cursor: "ew-resize", moves: { left: -30, top: 0, right: 0, bottom: 0 } },
	{ edge: "ne", cursor: "nesw-resize", moves: { left: 0, top: -20, right: 30, bottom: 0 } },
	{ edge: "sw", cursor: "nesw-resize", moves: { left: -30, top: 0, right: 0, bottom: 20 } },
	{ edge: "nw", cursor: "nwse-resize", moves: { left: -30, top: -20, right: 0, bottom: 0 } },
	{ edge: "se", cursor: "nwse-resize", moves: { left: 0, top: 0, right: 30, bottom: 20 } },
];

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("moving and resizing a dialog in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.resize(1280, 820);
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		// Off, so a dialog opens where its stylesheet puts it; the tests of remembering turn it on.
		await page.evaluate(`${STORE}.savePreferences({ rememberDialogs: false }).then(() => null)`);
	}, 30_000);

	const box = (selector: string) => page.evaluate<Box>(`(() => { const { left, top, right, bottom, width, height } = document.querySelector(${JSON.stringify(`${selector}[open]`)}).getBoundingClientRect(); return { left, top, right, bottom, width, height }; })()`);

	const openNewWorktree = async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "new-worktree", repository: ${STORE}.getState().repositories[0].path, mode: "new" })`);
		await page.until(`document.querySelector("${NEW_WORKTREE}[open] input[name=name]") === document.activeElement`, "New worktree opened");
	};

	const openSettings = async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "notifications" })`);
		await page.until(`document.querySelector("${SETTINGS}[open] .settings-panel:not([hidden]) input[type=checkbox]") !== null`, "Settings showed Notifications");
	};

	/** Where on a dialog's edge or corner a press takes it: a pixel inside its box, a corner's own pixel at the corner. */
	const edgePoint = (edge: string, at: Box) => ({
		x: edge.includes("w") ? at.left + 1 : edge.includes("e") ? at.right - 1 : (at.left + at.right) / 2,
		y: edge.includes("n") ? at.top + 1 : edge.includes("s") ? at.bottom - 1 : (at.top + at.bottom) / 2,
	});

	test("dragging the title moves the dialog, and nothing is selected by it", async () => {
		await openNewWorktree();
		const before = await box(NEW_WORKTREE);
		const title = await page.middle(`${NEW_WORKTREE}[open] .dialog-title`);
		await page.dragTo(title, { x: title.x + 60, y: title.y - 20 });
		await page.release();
		const after = await box(NEW_WORKTREE);
		expect({ left: after.left - before.left, top: after.top - before.top, width: after.width, height: after.height }).toEqual({ left: 60, top: -20, width: before.width, height: before.height });
		expect(await page.evaluate<string>(`String(window.getSelection())`)).toBe("");
	}, 30_000);

	test("the space around the title is part of the title area, and Settings has two: its title and a section's head", async () => {
		await openNewWorktree();
		const before = await box(NEW_WORKTREE);
		await page.dragTo({ x: before.left + 300, y: before.top + 8 }, { x: before.left + 330, y: before.top + 38 });
		await page.release();
		expect((await box(NEW_WORKTREE)).left - before.left).toBe(30);
		await page.press("Escape");
		await page.until(CLOSED(NEW_WORKTREE), "New worktree closed");
		await openSettings();
		for (const [selector, dx] of [[".settings-nav .dialog-title", 40], [".settings-panel:not([hidden]) .settings-section-head", -25]] as const) {
			const start = await box(SETTINGS);
			const head = await page.middle(`${SETTINGS}[open] ${selector}`);
			await page.dragTo(head, { x: head.x + dx, y: head.y + 10 });
			await page.release();
			expect({ selector, moved: (await box(SETTINGS)).left - start.left }).toEqual({ selector, moved: dx });
		}
	}, 30_000);

	test("a click on the title that moves nothing leaves the dialog to its stylesheet", async () => {
		await openNewWorktree();
		await page.clickAt(await page.middle(`${NEW_WORKTREE}[open] .dialog-title`));
		expect(await page.evaluate<string>(`document.querySelector("${NEW_WORKTREE}[open]").style.cssText`)).toBe("");
	}, 30_000);

	test("the mode switch in New worktree's title area still switches, and a press on it does not move the dialog", async () => {
		await openNewWorktree();
		const before = await box(NEW_WORKTREE);
		const mode = await page.middle(`${NEW_WORKTREE}[open] .dialog-head label`);
		await page.dragTo(mode, { x: mode.x - 50, y: mode.y + 40 });
		await page.release();
		expect(await box(NEW_WORKTREE)).toEqual(before);
	}, 30_000);

	test("the title area cannot leave the window, and the dialog stays inside it sideways", async () => {
		await openNewWorktree();
		const start = await box(NEW_WORKTREE);
		const title = await page.middle(`${NEW_WORKTREE}[open] .dialog-title`);
		await page.dragTo(title, { x: 1270, y: 810 });
		await page.release();
		const low = await box(NEW_WORKTREE);
		expect(low.right).toBeLessThanOrEqual(1280);
		expect(low.top + title.y - start.top).toBeLessThanOrEqual(820 - 20);
		expect(low.top).toBeGreaterThan(start.top);
		const grip = { x: low.left + 100, y: low.top + 8 };
		await page.dragTo(grip, { x: -400, y: -400 });
		await page.release();
		const high = await box(NEW_WORKTREE);
		expect({ left: high.left, top: high.top }).toEqual({ left: 0, top: 0 });
	}, 30_000);

	test("every edge and corner resizes it, the opposite side staying put, and shows its cursor", async () => {
		for (const { edge, cursor, moves } of EDGES) {
			await openNewWorktree();
			const before = await box(NEW_WORKTREE);
			const grip = edgePoint(edge, before);
			await page.pointAt(grip);
			expect(await page.evaluate<string>(`document.querySelector("${NEW_WORKTREE}[open]").dataset.edge`)).toBe(edge);
			expect({ edge, cursor: await page.evaluate<string>(`getComputedStyle(document.elementFromPoint(${grip.x}, ${grip.y})).cursor`) }).toEqual({ edge, cursor });
			await page.dragTo(grip, { x: grip.x + moves.left + moves.right, y: grip.y + moves.top + moves.bottom });
			await page.release();
			const after = await box(NEW_WORKTREE);
			const moved = { left: after.left - before.left, top: after.top - before.top, right: after.right - before.right, bottom: after.bottom - before.bottom };
			expect({ edge, moved }).toEqual({ edge, moved: moves });
			await page.press("Escape");
			await page.until(CLOSED(NEW_WORKTREE), "closed");
		}
	}, 60_000);

	test("a press a little outside the box takes the edge too, and is not a click on the backdrop", async () => {
		await openNewWorktree();
		const before = await box(NEW_WORKTREE);
		const grip = { x: before.right + 4, y: (before.top + before.bottom) / 2 };
		await page.pointAt(grip);
		expect(await page.evaluate<string>(`getComputedStyle(document.querySelector("${NEW_WORKTREE}[open]")).cursor`)).toBe("ew-resize");
		await page.dragTo(grip, { x: grip.x - 40, y: grip.y });
		await page.release();
		expect((await box(NEW_WORKTREE)).width).toBe(before.width - 40);
		expect(await page.evaluate<boolean>(OPEN(NEW_WORKTREE))).toBe(true);
	}, 30_000);

	test("there is a least size and its most is the window; content scrolls and the footer stays in the dialog", async () => {
		await openNewWorktree();
		const start = await box(NEW_WORKTREE);
		await page.dragTo(edgePoint("se", start), { x: 0, y: 0 });
		await page.release();
		const least = await box(NEW_WORKTREE);
		expect({ width: least.width, height: least.height }).toEqual({ width: 448, height: 493 });
		const footer = await page.evaluate<Box>(`(() => { const { top, bottom } = document.querySelector("${NEW_WORKTREE}[open] .dialog-foot").getBoundingClientRect(); return { top, bottom }; })()`);
		expect(footer.bottom).toBeLessThanOrEqual(least.bottom + 0.5);
		await page.dragTo(edgePoint("nw", least), { x: -300, y: -300 });
		await page.release();
		await page.dragTo(edgePoint("se", await box(NEW_WORKTREE)), { x: 1600, y: 1200 });
		await page.release();
		const most = await box(NEW_WORKTREE);
		expect({ left: most.left, top: most.top, width: most.width, height: most.height }).toEqual({ left: 0, top: 0, width: 1280, height: 820 });
	}, 30_000);

	test("Settings keeps its sections whole at the least size: the panel scrolls, and the page does not", async () => {
		await openSettings();
		const start = await box(SETTINGS);
		await page.dragTo(edgePoint("se", start), { x: 0, y: 0 });
		await page.release();
		const least = await box(SETTINGS);
		expect({ width: least.width, height: least.height }).toEqual({ width: 689, height: 272 });
		const panel = await page.evaluate<{ scrolls: boolean; page: number }>(`(() => { const panel = document.querySelector("${SETTINGS}[open] .settings-panel:not([hidden])"); return { scrolls: panel.scrollHeight > panel.clientHeight, page: document.scrollingElement.scrollHeight }; })()`);
		expect(panel.scrolls).toBe(true);
		expect(panel.page).toBe(820);
	}, 30_000);

	test("a press in a field selects text and does not move the dialog, and a button still clicks", async () => {
		await openNewWorktree();
		await page.type("branch-name");
		const before = await box(NEW_WORKTREE);
		const field = await page.evaluate<Box>(`(() => { const { left, top, right, bottom, width, height } = document.querySelector("${NEW_WORKTREE}[open] input[name=name]").getBoundingClientRect(); return { left, top, right, bottom, width, height }; })()`);
		await page.dragTo({ x: field.right - 20, y: (field.top + field.bottom) / 2 }, { x: field.left + 6, y: (field.top + field.bottom) / 2 });
		await page.release();
		expect(await box(NEW_WORKTREE)).toEqual(before);
		expect(await page.evaluate<string>(`(() => { const input = document.querySelector("${NEW_WORKTREE}[open] input[name=name]"); return input.value.slice(input.selectionStart, input.selectionEnd); })()`)).not.toBe("");
		await page.click(`${NEW_WORKTREE}[open] .dialog-buttons .button:not([type=submit])`);
		await page.until(CLOSED(NEW_WORKTREE), "Cancel closed the dialog");
	}, 30_000);

	test("a drag that ends outside the dialog does not close it; Escape does, as before", async () => {
		await openNewWorktree();
		const title = await page.middle(`${NEW_WORKTREE}[open] .dialog-title`);
		await page.dragTo(title, OUTSIDE);
		await page.release();
		expect(await page.evaluate<boolean>(OPEN(NEW_WORKTREE))).toBe(true);
		const moved = await box(NEW_WORKTREE);
		await page.dragTo(edgePoint("se", moved), { x: 1270, y: 810 });
		await page.release();
		expect(await page.evaluate<boolean>(OPEN(NEW_WORKTREE))).toBe(true);
		await page.press("Escape");
		await page.until(CLOSED(NEW_WORKTREE), "Escape closed it");
	}, 30_000);

	test("it opens again at its default size, centered", async () => {
		await openNewWorktree();
		const first = await box(NEW_WORKTREE);
		await page.dragTo(edgePoint("se", first), { x: 700, y: 600 });
		await page.release();
		const title = await page.middle(`${NEW_WORKTREE}[open] .dialog-title`);
		await page.dragTo(title, { x: title.x + 100, y: title.y + 50 });
		await page.release();
		await page.press("Escape");
		await page.until(CLOSED(NEW_WORKTREE), "closed");
		await openNewWorktree();
		expect(await box(NEW_WORKTREE)).toEqual(first);
	}, 30_000);

	const closeDialog = async (selector: string) => {
		await page.press("Escape");
		await page.until(CLOSED(selector), "closed");
	};

	/** Move a dialog by its title, without closing it. */
	const moveBy = async (selector: string, title: string, dx: number, dy: number) => {
		const grip = await page.middle(`${selector}[open] ${title}`);
		await page.dragTo(grip, { x: grip.x + dx, y: grip.y + dy });
		await page.release();
	};
	const NEW_TITLE = ".dialog-title";
	const SETTINGS_TITLE = ".settings-nav .dialog-title";

	const remembering = () => page.evaluate(`${STORE}.savePreferences({ rememberDialogs: true }).then(() => null)`);

	test("with remembering off, a double-click on the title of a moved dialog does nothing, and nothing is saved", async () => {
		await openNewWorktree();
		await moveBy(NEW_WORKTREE, NEW_TITLE, 60, 20);
		const moved = await box(NEW_WORKTREE);
		await page.clickAt(await page.middle(`${NEW_WORKTREE}[open] ${NEW_TITLE}`), 2);
		expect(await box(NEW_WORKTREE)).toEqual(moved);
		expect(await page.evaluate<object>(`${STORE}.getState().preferences.dialogFrames`)).toEqual({});
	}, 30_000);

	test("the switch in Settings, Layout turns remembering on, and off again back to the default place", async () => {
		const ROW = `[...document.querySelectorAll("${SETTINGS}[open] .settings-panel:not([hidden]) label.check")].find(label => label.textContent.startsWith("Remember each dialog's size and place"))`;
		const flip = async (on: boolean) => {
			await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
			await page.until(`${ROW} !== undefined`, "Settings showed Layout");
			await page.evaluate(`${ROW}.querySelector("input").click()`);
			await page.evaluate(`document.querySelector("${SETTINGS}[open] .settings-panel:not([hidden]) button[type=submit]").click()`);
			await page.until(`${STORE}.getState().preferences.rememberDialogs === ${on}`, "the switch was saved");
			await page.until(`!document.querySelector("${SETTINGS}[open] .settings-panel:not([hidden])").textContent.includes("Saving")`, "the save ended");
			await closeDialog(SETTINGS);
		};
		await flip(true);
		await openNewWorktree();
		const first = await box(NEW_WORKTREE);
		await moveBy(NEW_WORKTREE, NEW_TITLE, 60, 20);
		await closeDialog(NEW_WORKTREE);
		await openNewWorktree();
		expect((await box(NEW_WORKTREE)).left).toBe(first.left + 60);
		await closeDialog(NEW_WORKTREE);
		await flip(false);
		await openNewWorktree();
		expect(await box(NEW_WORKTREE)).toEqual(first);
	}, 30_000);

	test("with remembering off, a dialog put aside while the window changed keeps the least size it had", async () => {
		await openNewWorktree();
		await moveBy(NEW_WORKTREE, NEW_TITLE, 20, 0);
		await page.evaluate(`document.querySelector("${NEW_WORKTREE}").close()`);
		await page.resize(1280, 480);
		await page.evaluate(`document.querySelector("${NEW_WORKTREE}").showModal()`);
		await page.clickAt(await page.middle(`${NEW_WORKTREE}[open] ${NEW_TITLE}`));
		await page.resize(1280, 820);
		await page.dragTo(edgePoint("s", await box(NEW_WORKTREE)), { x: 640, y: 0 });
		await page.release();
		expect((await box(NEW_WORKTREE)).height).toBe(493);
	}, 30_000);

	test("each kind opens again at the size and place it was left, on its own", async () => {
		await remembering();
		await openNewWorktree();
		await page.dragTo(edgePoint("se", await box(NEW_WORKTREE)), { x: 860, y: 700 });
		await page.release();
		await moveBy(NEW_WORKTREE, NEW_TITLE, 100, 50);
		const worktreeLeft = await box(NEW_WORKTREE);
		await closeDialog(NEW_WORKTREE);
		await openSettings();
		const settingsDefault = await box(SETTINGS);
		expect(Math.abs(settingsDefault.left + settingsDefault.right - 1280)).toBeLessThanOrEqual(1);
		await moveBy(SETTINGS, SETTINGS_TITLE, -30, -20);
		const settingsLeft = await box(SETTINGS);
		await closeDialog(SETTINGS);
		await openNewWorktree();
		expect(await box(NEW_WORKTREE)).toEqual(worktreeLeft);
		await closeDialog(NEW_WORKTREE);
		await openSettings();
		expect(await box(SETTINGS)).toEqual(settingsLeft);
	}, 30_000);

	test("a place remembered from a larger window opens whole inside a smaller one, and is there again once there is room", async () => {
		await remembering();
		await openNewWorktree();
		await page.dragTo(edgePoint("s", await box(NEW_WORKTREE)), { x: 640, y: 620 });
		await page.release();
		await moveBy(NEW_WORKTREE, NEW_TITLE, 300, 100);
		const left = await box(NEW_WORKTREE);
		await closeDialog(NEW_WORKTREE);
		await page.resize(700, 540);
		await openNewWorktree();
		const small = await box(NEW_WORKTREE);
		expect({ left: small.left >= 0, top: small.top >= 0, right: small.right <= 700, bottom: small.bottom <= 540 }).toEqual({ left: true, top: true, right: true, bottom: true });
		// A press that moves nothing does not make the smaller window's place the remembered one.
		await page.clickAt(await page.middle(`${NEW_WORKTREE}[open] ${NEW_TITLE}`));
		await closeDialog(NEW_WORKTREE);
		await page.resize(1280, 820);
		await openNewWorktree();
		expect(await box(NEW_WORKTREE)).toEqual(left);
	}, 30_000);

	test("a dialog left with its lower part below the window opens whole inside it", async () => {
		await remembering();
		await openNewWorktree();
		await moveBy(NEW_WORKTREE, NEW_TITLE, 0, 600);
		expect((await box(NEW_WORKTREE)).bottom).toBeGreaterThan(820);
		await closeDialog(NEW_WORKTREE);
		await openNewWorktree();
		expect((await box(NEW_WORKTREE)).bottom).toBeLessThanOrEqual(820);
	}, 30_000);

	test("a double-click on the title resets the size and place, now and for the next opening, and selects nothing", async () => {
		await remembering();
		await openNewWorktree();
		const first = await box(NEW_WORKTREE);
		await page.dragTo(edgePoint("se", first), { x: 860, y: 700 });
		await page.release();
		await moveBy(NEW_WORKTREE, NEW_TITLE, 60, 40);
		await page.clickAt(await page.middle(`${NEW_WORKTREE}[open] ${NEW_TITLE}`), 2);
		expect(await box(NEW_WORKTREE)).toEqual(first);
		expect(await page.evaluate<string>(`String(window.getSelection())`)).toBe("");
		await closeDialog(NEW_WORKTREE);
		await openNewWorktree();
		expect(await box(NEW_WORKTREE)).toEqual(first);
	}, 30_000);

	test("a double-click on a control in the title area, or in a field, resets nothing", async () => {
		await remembering();
		await openNewWorktree();
		await moveBy(NEW_WORKTREE, NEW_TITLE, 60, 40);
		const moved = await box(NEW_WORKTREE);
		for (const target of [".dialog-head label", "input[name=name]"]) {
			await page.clickAt(await page.middle(`${NEW_WORKTREE}[open] ${target}`), 2);
			expect(await box(NEW_WORKTREE)).toEqual(moved);
		}
	}, 30_000);

	test("a click and then a drag of the title moves the dialog, and is no double-click", async () => {
		await remembering();
		await openNewWorktree();
		const first = await box(NEW_WORKTREE);
		await page.clickAt(await page.middle(`${NEW_WORKTREE}[open] ${NEW_TITLE}`));
		await moveBy(NEW_WORKTREE, NEW_TITLE, 60, 20);
		await page.evaluate(`document.querySelector("${NEW_WORKTREE}[open]").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
		expect((await box(NEW_WORKTREE)).left).toBe(first.left + 60);
	}, 30_000);

	test("a dialog whose content grows after it opened is still whole inside, at the height it takes by itself", async () => {
		await remembering();
		const DIALOG = "dialog.dialog";
		const open = async () => {
			await page.evaluate(`${STORE}.openDialog({ kind: "clean-up-merged", repository: ${STORE}.getState().repositories[0].path })`);
			await page.until(OPEN(DIALOG), "Clean up merged opened");
		};
		await open();
		await moveBy(DIALOG, NEW_TITLE, 0, 150);
		await closeDialog(DIALOG);
		await open();
		await page.evaluate(`(() => { const more = document.createElement("div"); more.style.height = "900px"; more.style.flex = "none"; document.querySelector("${DIALOG}[open] .dialog-fields").append(more); })()`);
		await page.until(`document.querySelector("${DIALOG}[open]").getBoundingClientRect().height === 820 - 48 && document.querySelector("${DIALOG}[open]").getBoundingClientRect().bottom <= 820`, "it grew to its own most and moved up to stay inside");
	}, 30_000);

	test("an open dialog nobody touched since it opened follows the window, and goes back to its place once there is room", async () => {
		await remembering();
		await openNewWorktree();
		await page.dragTo(edgePoint("s", await box(NEW_WORKTREE)), { x: 640, y: 560 });
		await page.release();
		await moveBy(NEW_WORKTREE, NEW_TITLE, 300, 100);
		const left = await box(NEW_WORKTREE);
		await closeDialog(NEW_WORKTREE);
		await openNewWorktree();
		await page.resize(800, 600);
		const inside = (width: number, height: number) => `(() => { const { left, top, right, bottom } = document.querySelector("${NEW_WORKTREE}[open]").getBoundingClientRect(); return left >= 0 && top >= 0 && right <= ${width} && bottom <= ${height}; })()`;
		await page.until(inside(800, 600), "it came inside the smaller window");
		await page.resize(1280, 820);
		await page.until(`document.querySelector("${NEW_WORKTREE}[open]").getBoundingClientRect().left === ${left.left}`, "it went back");
		expect(await box(NEW_WORKTREE)).toEqual(left);
		// Put aside and shown again, as while a login runs, it is still there.
		await page.evaluate(`(async () => { const dialog = document.querySelector("${NEW_WORKTREE}"); dialog.close(); for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame); dialog.showModal(); })()`);
		expect(await box(NEW_WORKTREE)).toEqual(left);
	}, 30_000);

	test("a dialog opened before the switch was on is remembered at the size it has, not one from an earlier time", async () => {
		await remembering();
		await openSettings();
		const usual = await box(SETTINGS);
		await page.dragTo(edgePoint("e", usual), { x: usual.right + 60, y: 400 });
		await page.release();
		await closeDialog(SETTINGS);
		await page.evaluate(`${STORE}.savePreferences({ rememberDialogs: false }).then(() => null)`);
		await openSettings();
		await remembering();
		await moveBy(SETTINGS, SETTINGS_TITLE, 20, 10);
		await closeDialog(SETTINGS);
		await openSettings();
		expect((await box(SETTINGS)).width).toBe(usual.width);
	}, 30_000);

	test("a double-click on the title of a dialog over Settings leaves Settings where it is", async () => {
		await remembering();
		await page.evaluate(`${STORE}.savePreferences({ agents: [{ name: "Claude Code", command: "claude" }, { name: "Codex", command: "codex" }, { name: "Cursor CLI", command: "cursor-agent" }] })`);
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "agents" })`);
		const line = ".agent-cards > li:nth-child(3) .agent-status";
		await page.until(`document.querySelector("${line}")?.textContent.includes("Off.") === true`, "the Cursor CLI row showed its hook");
		await moveBy(SETTINGS, SETTINGS_TITLE, -30, -20);
		const moved = await box(SETTINGS);
		await page.evaluate(`document.querySelector("${line}").scrollIntoView({ block: "center" })`);
		await page.click(`${line} button`);
		await page.until(OPEN("dialog.status-hook-dialog"), "the Turn on dialog opened");
		await page.clickAt(await page.middle("dialog.status-hook-dialog[open] .dialog-title"), 2);
		expect(await box(SETTINGS)).toEqual(moved);
	}, 30_000);

	test("a small window's cut is not remembered when the dialog is moved there", async () => {
		await remembering();
		await openSettings();
		const wide = (await box(SETTINGS)).width;
		await page.dragTo(edgePoint("e", await box(SETTINGS)), { x: 1200, y: 400 });
		await page.release();
		const left = await box(SETTINGS);
		expect(left.width).toBeGreaterThan(wide);
		await closeDialog(SETTINGS);
		await page.resize(800, 700);
		await openSettings();
		expect((await box(SETTINGS)).width).toBe(800);
		await moveBy(SETTINGS, SETTINGS_TITLE, 0, 30);
		await closeDialog(SETTINGS);
		await page.resize(1280, 820);
		await openSettings();
		expect((await box(SETTINGS)).width).toBe(left.width);
	}, 30_000);

	test("a smaller window keeps an open dialog inside it", async () => {
		await openSettings();
		const start = await box(SETTINGS);
		const head = await page.middle(`${SETTINGS}[open] .settings-nav .dialog-title`);
		await page.dragTo(head, { x: head.x + 200, y: head.y + 300 });
		await page.release();
		expect((await box(SETTINGS)).right).toBeLessThanOrEqual(1280);
		await page.resize(800, 520);
		await page.until(`document.querySelector("${SETTINGS}[open]").getBoundingClientRect().right <= 800`, "the dialog came inside the window");
		const inside = await box(SETTINGS);
		expect(inside.width).toBeLessThanOrEqual(800);
		expect(inside.left).toBeGreaterThanOrEqual(0);
		expect(inside.top).toBeGreaterThanOrEqual(0);
		expect(inside.bottom).toBeLessThanOrEqual(520);
		expect(start.width).toBeGreaterThan(800);
	}, 30_000);

	test("in a narrow window, where only the section's head is a title area, Settings can be taken again wherever it was let go", async () => {
		const HEAD = `document.querySelector("${SETTINGS}[open] .settings-panel:not([hidden]) .settings-section-head")`;
		const PANEL = `document.querySelector("${SETTINGS}[open] .settings-panel:not([hidden])")`;
		for (const scrolled of [0, 40]) {
			await page.resize(700, 600);
			await openSettings();
			await page.evaluate(`${PANEL}.scrollTop = ${scrolled}`);
			// Just above the bottom of the head, which shows however far the section is scrolled here.
			const grip = await page.evaluate<{ x: number; y: number }>(`(() => { const head = ${HEAD}.getBoundingClientRect(); return { x: head.left + 60, y: head.bottom - 6 }; })()`);
			const before = await box(SETTINGS);
			await page.dragTo(grip, { x: grip.x, y: 900 });
			await page.release();
			const top = (await box(SETTINGS)).top;
			expect({ scrolled, moved: top > before.top, inside: grip.y - before.top + top <= 600 - 20 }).toEqual({ scrolled, moved: true, inside: true });
			// Taken by the same point, it comes back up.
			const again = { x: grip.x, y: grip.y - before.top + top };
			await page.dragTo(again, { x: again.x, y: again.y - 50 });
			await page.release();
			expect((await box(SETTINGS)).top).toBe(top - 50);
			await page.press("Escape");
			await page.until(CLOSED(SETTINGS), "Settings closed");
		}
	}, 30_000);

	test("a dialog capped at the window's bottom stays inside when the window gets shorter or taller", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "clean-up-merged", repository: ${STORE}.getState().repositories[0].path })`);
		const DIALOG = "dialog.dialog";
		await page.until(OPEN(DIALOG), "Clean up merged opened");
		const title = await page.middle(`${DIALOG}[open] .dialog-title`);
		await page.dragTo(title, { x: title.x, y: title.y + 100 });
		await page.release();
		await page.evaluate(`(() => { const more = document.createElement("div"); more.style.height = "900px"; more.style.flex = "none"; document.querySelector("${DIALOG}[open] .dialog-fields").append(more); })()`);
		for (const height of [780, 860]) {
			await page.resize(1280, height);
			await page.until(`innerHeight === ${height} && Math.abs(document.querySelector("${DIALOG}[open]").getBoundingClientRect().bottom - ${height}) <= 1`, `the dialog ended at the bottom of a window ${height} high`);
		}
	}, 30_000);

	test("a size the window had cut comes back up to the least once the window grows", async () => {
		await openNewWorktree();
		await page.dragTo(edgePoint("se", await box(NEW_WORKTREE)), { x: 0, y: 0 });
		await page.release();
		await page.resize(1280, 340);
		await page.until(`document.querySelector("${NEW_WORKTREE}[open]").getBoundingClientRect().height <= 340`, "the dialog was cut to the window");
		await page.resize(1280, 820);
		await page.until(`document.querySelector("${NEW_WORKTREE}[open]").getBoundingClientRect().height === 493`, "the dialog came back to its least height");
	}, 30_000);

	test("a dialog at its own height keeps it when it is moved again after its content grew", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "clean-up-merged", repository: ${STORE}.getState().repositories[0].path })`);
		const DIALOG = "dialog.dialog";
		await page.until(OPEN(DIALOG), "Clean up merged opened");
		const drag = async (dx: number, dy: number) => {
			const title = await page.middle(`${DIALOG}[open] .dialog-title`);
			await page.dragTo(title, { x: title.x + dx, y: title.y + dy });
			await page.release();
		};
		await drag(0, 100);
		await page.evaluate(`(() => { const more = document.createElement("div"); more.style.height = "900px"; more.style.flex = "none"; document.querySelector("${DIALOG}[open] .dialog-fields").append(more); })()`);
		const grown = await box(DIALOG);
		expect(grown.bottom).toBeLessThanOrEqual(821);
		await drag(20, 0);
		const again = await box(DIALOG);
		expect({ height: again.height, top: again.top }).toEqual({ height: grown.height, top: grown.top });
	}, 30_000);

	test("with its lower part hanging below the window, the page stays the window's height after a focus there", async () => {
		await openSettings();
		const head = await page.middle(`${SETTINGS}[open] .settings-nav .dialog-title`);
		await page.dragTo(head, { x: head.x, y: 800 });
		await page.release();
		expect((await box(SETTINGS)).bottom).toBeGreaterThan(820);
		await page.evaluate(`document.querySelector("${SETTINGS}[open] .settings-nav-foot .settings-nav-item").focus()`);
		const scrolled = await page.evaluate<{ height: number; top: number; left: number }>(`({ height: document.scrollingElement.scrollHeight, top: document.scrollingElement.scrollTop, left: document.scrollingElement.scrollLeft })`);
		expect(scrolled).toEqual({ height: 820, top: 0, left: 0 });
	}, 30_000);

	test("the command palette is a picker and stays where it is", async () => {
		await remembering();
		await page.evaluate(`${STORE}.openDialog({ kind: "palette" })`);
		await page.until(OPEN(PALETTE), "the palette opened");
		const before = await box(PALETTE);
		await page.dragTo(edgePoint("se", before), { x: before.right - 100, y: before.bottom - 100 });
		await page.release();
		expect(await box(PALETTE)).toEqual(before);
		expect(await page.evaluate<boolean>(`document.querySelector("${PALETTE}[open]").dataset.edge === undefined`)).toBe(true);
		expect(await page.evaluate<object>(`${STORE}.getState().preferences.dialogFrames`)).toEqual({});
	}, 30_000);
});
