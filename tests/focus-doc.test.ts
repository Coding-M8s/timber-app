import { describe, expect, test } from "bun:test";
import { focusSteppedPane } from "../src/mainview/tiling/focus-doc";

/** Where the keyboard goes after a step between files (issue 1419), over stand-ins for the page's elements. */

const body = {};
/** An element that has the keyboard, in a file or diff pane or outside one. */
const element = (inDocPane: boolean) => ({ closest: () => inDocPane ? {} : null });

/** A file tab's pane holding the elements `holds` names, and what took the keyboard. */
function paneWith(active: object | null, holds: Record<string, { contains?: (node: unknown) => boolean }> = {}) {
	const focused: string[] = [];
	const pane = {
		ownerDocument: { activeElement: active, body },
		querySelector: (selector: string) => holds[selector] ? { ...holds[selector], focus: () => focused.push(selector) } : null,
		focus: () => focused.push("pane"),
	};
	focusSteppedPane(pane as unknown as HTMLElement);
	return focused;
}

describe("the keyboard after a step", () => {
	test("goes into the tab when the clicked button took it away, or it is in another file or diff pane", () => {
		expect(paneWith(body, { ".file-viewer-rendered": {} })).toEqual([".file-viewer-rendered"]);
		expect(paneWith(null, { "button:not(:disabled)": {} })).toEqual(["button:not(:disabled)"]);
		expect(paneWith(element(true), { ".file-image": {} })).toEqual([".file-image"]);
		expect(paneWith(body)).toEqual(["pane"]);
	});

	test("stays where it is outside the file and diff panes, as in a terminal", () => {
		expect(paneWith(element(false), { ".file-viewer-rendered": {} })).toEqual([]);
	});

	test("stays in the editor that took it as it mounted", () => {
		const typing = element(true);
		expect(paneWith(typing, { ".cm-content": { contains: node => node === typing } })).toEqual([]);
	});
});
