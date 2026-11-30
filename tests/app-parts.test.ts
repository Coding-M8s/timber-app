import { describe, expect, test } from "bun:test";
import { bodyOrder, bodyWidths, zoomStepOf } from "../src/mainview/app-parts";
import { type AppState, initialState } from "../src/mainview/store/state";

describe("the window's body", () => {
	test("sets the side panel's width only while it shows", () => {
		expect(bodyWidths({ sidebarWidth: 240, chopsWidth: 300 }, true)).toEqual({ "--sidebar-width": "240px", "--chops-width": "300px" } as never);
		expect(bodyWidths({ sidebarWidth: 240, chopsWidth: 300 }, false)).toEqual({ "--sidebar-width": "240px" } as never);
	});

	test("puts the sidebar first, or last and reversed on the right", () => {
		expect(bodyOrder(false, ["sidebar", "resizer"], ["workspace"])).toEqual(["sidebar", "resizer", "workspace"]);
		expect(bodyOrder(true, ["sidebar", "resizer"], ["workspace"])).toEqual(["workspace", "resizer", "sidebar"]);
	});
});

describe("zoomStepOf", () => {
	const ctrl = (key: string, code: string) => ({ type: "keydown", key, code, ctrlKey: true, shiftKey: false, metaKey: false, altKey: false });
	const withShortcuts = (shortcuts: AppState["preferences"]["shortcuts"]): AppState => ({ ...initialState, preferences: { ...initialState.preferences, shortcuts } });
	const nowhere = () => false;

	test("a zoom key zooms, and any other key reads neither the state nor the field", () => {
		expect(zoomStepOf(ctrl("-", "Minus"), () => initialState, false, nowhere)).toBe("out");
		const never = () => { throw new Error("read"); };
		expect(zoomStepOf(ctrl("k", "KeyK"), never, false, never)).toBeNull();
	});

	test("a key that is a shortcut's chord as set is the shortcut's, as Ctrl and 6 typing a minus", () => {
		expect(zoomStepOf(ctrl("-", "Digit6"), () => withShortcuts({ palette: "Ctrl+6" }), false, nowhere)).toBeNull();
	});

	test("a chop shortcut takes no key while chops are off, so the key zooms", () => {
		expect(zoomStepOf(ctrl("-", "Digit6"), () => withShortcuts({ "run-chop": "Ctrl+6" }), false, nowhere)).toBe("out");
	});

	test("a zoom key typed in a shortcut field is the field's", () => {
		expect(zoomStepOf(ctrl("-", "Minus"), () => initialState, false, () => true)).toBeNull();
	});
});
