import { describe, expect, test } from "bun:test";
import { browserPath } from "./support/browser";
import { NEW_TITLE, NEW_WORKTREE, OPEN, PALETTE, SETTINGS, SETTINGS_TITLE, STORE, box, closeDialog, edgePoint, moveBy, openNewWorktree, openSettings, page, remembering, useDialogPage } from "./support/dialog-window";

/**
 * Remembering each dialog's size and place (issue 838), in a real browser over
 * the mock engine: with the switch on in Settings, a dialog opens where its
 * kind was left, until a double-click on its title resets it, and with it off
 * it does not. Moving and resizing are dialog-window-browser.test.ts's. The
 * rules are tested without a window in dialog-frame.test.ts. Skipped where no
 * browser is installed.
 */

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("remembering a dialog's size and place in a real browser", () => {
	useDialogPage();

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
