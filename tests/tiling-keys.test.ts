import { beforeEach, expect, test } from "bun:test";
import { handleKey, host, ids, setLayout, getLayout } from "../src/mainview/tiling/layout-state";
import { tilingKeys } from "../src/mainview/tiling/keys";
import { leaf, single, splitLeaf, type Layout } from "../src/mainview/tiling/layout";

const press = (key: string, mods: { ctrl?: boolean; alt?: boolean; shift?: boolean; meta?: boolean }, code?: string) =>
	({ key, ...(code === undefined ? {} : { code }), ctrlKey: mods.ctrl ?? false, altKey: mods.alt ?? false, shiftKey: mods.shift ?? false, metaKey: mods.meta ?? false });

let started: number;
let shown: string[];
beforeEach(() => {
	started = 0;
	shown = [];
	host.worktree = "w";
	host.start = () => void started++;
	host.show = id => void shown.push(id);
	host.focusTerminal = null;
	const tree = splitLeaf(single("g1", ["a", "b", "c"]).tree, "g1", "row", "after", leaf("g2", ["d"]), "s1");
	const layout: Layout = { tree, focus: "g1" };
	setLayout("w", layout);
	void ids;
});

test("off macOS: Ctrl+Shift+D and Alt+Shift+D open a pane, Alt+digit shows a tab, Ctrl+digit is left alone", () => {
	expect(handleKey(press("D", { ctrl: true, shift: true }), false)).toBe(true);
	expect(handleKey(press("D", { alt: true, shift: true }), false)).toBe(true);
	expect(started).toBe(2);
	expect(handleKey(press("2", { alt: true }, "Digit2"), false)).toBe(true);
	expect(shown).toEqual(["b"]);
	expect(handleKey(press("2", { ctrl: true }, "Digit2"), false)).toBe(false);
	expect(handleKey(press("d", { meta: true }), false)).toBe(false);
});

test("on macOS: Cmd+D and Cmd+Shift+D open a pane, Ctrl+digit shows a tab, and the Option and Ctrl+Shift letter keys are left to the program", () => {
	expect(handleKey(press("d", { meta: true }), true)).toBe(true);
	expect(handleKey(press("D", { meta: true, shift: true }), true)).toBe(true);
	expect(started).toBe(2);
	expect(handleKey(press("3", { ctrl: true }, "Digit3"), true)).toBe(true);
	expect(shown).toEqual(["c"]);
	expect(handleKey(press("2", { alt: true }, "Digit2"), true)).toBe(false);
	expect(handleKey(press("Î", { alt: true, shift: true }, "KeyD"), true)).toBe(false);
	expect(handleKey(press("D", { ctrl: true, shift: true }), true)).toBe(false);
	expect(started).toBe(2);
});

test("the keys that are the same everywhere work on both", () => {
	for (const mac of [false, true]) {
		const tree = splitLeaf(single("g1", ["a", "b", "c"]).tree, "g1", "row", "after", leaf("g2", ["d"]), "s1");
		setLayout("w", { tree, focus: "g1" });
		expect(handleKey(press("ArrowRight", { alt: true, shift: true }), mac)).toBe(true);
		expect(handleKey(press("Enter", { ctrl: true, shift: true }), mac)).toBe(true);
		expect(handleKey(press("Tab", { ctrl: true }), mac)).toBe(true);
	}
	expect(getLayout("w")).toBeDefined();
});

test("Alt+Shift+Arrow focuses a neighbour, and is left alone when there is no pane that way", () => {
	for (const mac of [false, true]) {
		const tree = splitLeaf(single("g1", ["a", "b", "c"]).tree, "g1", "row", "after", leaf("g2", ["d"]), "s1");
		setLayout("w", { tree, focus: "g1" });
		// g1 has a pane to the right and none to the left, up, or down.
		expect(handleKey(press("ArrowLeft", { alt: true, shift: true }), mac)).toBe(false);
		expect(handleKey(press("ArrowUp", { alt: true, shift: true }), mac)).toBe(false);
		expect(handleKey(press("ArrowDown", { alt: true, shift: true }), mac)).toBe(false);
		expect(getLayout("w")!.focus).toBe("g1");
		expect(handleKey(press("ArrowRight", { alt: true, shift: true }), mac)).toBe(true);
		expect(getLayout("w")!.focus).toBe("g2");
		// g2 is the rightmost pane, so the same chord is left alone there.
		expect(handleKey(press("ArrowRight", { alt: true, shift: true }), mac)).toBe(false);
		expect(getLayout("w")!.focus).toBe("g2");
		expect(handleKey(press("ArrowLeft", { alt: true, shift: true }), mac)).toBe(true);
		expect(getLayout("w")!.focus).toBe("g1");
	}
});

test("with one pane, Alt+Shift+Arrow is left alone in every direction", () => {
	setLayout("w", { tree: single("g1", ["a"]).tree, focus: "g1" });
	for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) {
		expect(handleKey(press(key, { alt: true, shift: true }), true)).toBe(false);
	}
	expect(getLayout("w")!.focus).toBe("g1");
});

test("Settings lists the keys of this platform", () => {
	const off = tilingKeys(false).map(entry => entry.keys);
	const mac = tilingKeys(true).map(entry => entry.keys);
	expect(off).toEqual(expect.arrayContaining(["Ctrl+Shift+D", "Alt+Shift+D", "Alt+1 to Alt+9"]));
	expect(mac).toEqual(expect.arrayContaining(["Cmd+D", "Cmd+Shift+D", "Ctrl+1 to Ctrl+9"]));
	expect(mac).not.toContain("Alt+1 to Alt+9");
	expect(mac.some(keys => keys.startsWith("Alt+"))).toBe(false);
});
