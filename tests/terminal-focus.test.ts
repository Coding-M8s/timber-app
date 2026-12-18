import { describe, expect, test } from "bun:test";
import { type ClosingDialog, dropTerminalFocus, onTerminalFocusWish, takeTerminalFocus, wantTerminalFocus, wantTerminalFocusAfter } from "../src/mainview/terminal-focus";

/** A dialog that holds the keyboard, closed by the test. */
function fakeDialog(): ClosingDialog & { close(): void } {
	const listeners: (() => void)[] = [];
	return {
		addEventListener: (_type, listener) => void listeners.push(listener),
		close: () => {
			for (const listener of listeners.splice(0)) listener();
		},
	};
}

describe("asking for the keyboard in a worktree's terminal", () => {
	test("only that worktree's terminal takes it, and only once", () => {
		wantTerminalFocus("a");
		expect(takeTerminalFocus("b")).toBe(false);
		expect(takeTerminalFocus("a")).toBe(true);
		expect(takeTerminalFocus("a")).toBe(false);
	});

	test("a newer wish replaces an older one", () => {
		wantTerminalFocus("a");
		wantTerminalFocus("b");
		expect(takeTerminalFocus("a")).toBe(false);
		expect(takeTerminalFocus("b")).toBe(true);
	});

	test("a worktree with nothing to show drops its own wish, never another's", () => {
		wantTerminalFocus("a");
		dropTerminalFocus("b");
		dropTerminalFocus("a");
		expect(takeTerminalFocus("a")).toBe(false);
	});

	test("a terminal already on screen hears a wish as it is made", () => {
		const heard: string[] = [];
		const stop = onTerminalFocusWish(() => {
			if (takeTerminalFocus("a")) heard.push("a");
		});
		wantTerminalFocus("a");
		stop();
		wantTerminalFocus("a");
		expect(heard).toEqual(["a"]);
		dropTerminalFocus("a");
	});

	test("a wish a dialog kept from its terminal is asked again as the dialog closes (issue 1008)", () => {
		const heard: string[] = [];
		const stop = onTerminalFocusWish(() => {
			if (takeTerminalFocus("a")) heard.push("a");
		});
		const dialog = fakeDialog();
		wantTerminalFocusAfter("a", dialog);
		// Kept, not asked yet: the dialog still holds the keyboard.
		expect(heard).toEqual([]);
		dialog.close();
		expect(heard).toEqual(["a"]);
		// Only once.
		dialog.close();
		expect(heard).toEqual(["a"]);
		stop();
	});

	test("a newer wish made while the dialog was open wins, and the kept one is not asked again", () => {
		const dialog = fakeDialog();
		wantTerminalFocusAfter("a", dialog);
		wantTerminalFocus("b");
		dialog.close();
		expect(takeTerminalFocus("a")).toBe(false);
		expect(takeTerminalFocus("b")).toBe(true);
	});

	test("a kept wish its terminal takes before the dialog closes is not asked again", () => {
		const dialog = fakeDialog();
		wantTerminalFocusAfter("a", dialog);
		expect(takeTerminalFocus("a")).toBe(true);
		dialog.close();
		expect(takeTerminalFocus("a")).toBe(false);
	});
});
