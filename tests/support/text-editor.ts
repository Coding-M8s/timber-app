import { type BrowserPage, openSidebarPageForEach } from "./browser";

/**
 * What the tests of the File tab's editor in a real browser share. They are
 * three files, opening a file and moving around it, typing in it, and search
 * and Save, so no one file holds a CI shard up on its own (issue 584).
 */

export const STORE = "window.timberTestStore";
export const ENGINE = "window.timberTestEngine";
export const LONG = Array.from({ length: 10_000 }, (_, index) => `\tconst value${index + 1} = compute(${index + 1}, "a line of the long file");`).join("\n") + "\n";
export const VIEW = `document.querySelector(".cm-content").cmTile.view`;
export const DOC_LENGTH = `${VIEW}.state.doc.length`;
export const STATUS = `document.querySelector(".text-editor-status span").textContent`;
export const UNSAVED = `document.querySelector(".file-unsaved") !== null`;
export const ACTIVE = `document.activeElement?.className ?? "nothing"`;
/** The color the first "const" on screen is drawn in. */
export const KEYWORD_COLOR = `(() => {
	const word = [...document.querySelectorAll(".cm-line span")].find(span => span.textContent === "const");
	return word ? getComputedStyle(word).color : "none";
})()`;
/** The caret is drawn and the caret's line is marked. */
export const CARET_SHOWS = `(() => {
	const line = document.querySelector(".cm-activeLine");
	return document.querySelector(".cm-cursor") !== null && line !== null && getComputedStyle(line).backgroundColor !== "rgba(0, 0, 0, 0)";
})()`;

/**
 * Opens the sample page once, and before each test opens a TypeScript file of
 * 10,000 lines straight in the editor, with the caret at the start of line
 * 5,000. Hands the page over once it is open.
 */
export function openEditorPage(use: (page: BrowserPage) => void): void {
	openSidebarPageForEach(use, async page => {
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`(() => {
			const feature = ${STORE}.getState().repositories[0].worktrees[1];
			${ENGINE}.setWorktreeFile(feature.path, "src/long.ts", ${JSON.stringify(LONG)});
			${STORE}.select(feature.id);
			${STORE}.openFile(feature.id, "src/long.ts");
		})()`);
		await page.until(`${STORE}.getState().files[${STORE}.getState().shownDocs[${STORE}.getState().selection.worktree]]?.result?.outcome === "read"`, "the file was read");
		// Straight in the editor, with no Edit to click.
		await page.until(`document.querySelector(".cm-content") === document.activeElement`, "the editor took the keyboard");
		// The caret at the start of line 5,000, past its indent.
		await page.evaluate(`(() => {
			const view = ${VIEW};
			const at = view.state.doc.line(5000).from + 1;
			view.dispatch({ selection: { anchor: at }, scrollIntoView: true });
		})()`);
	});
}
