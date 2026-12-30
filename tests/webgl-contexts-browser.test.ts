import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage, testBrowser } from "./support/browser";

/**
 * The window hands out its WebGL contexts to the terminals on screen, the
 * most recently focused first (issue 841), in a real browser over the mock
 * engine. Three terminals are shown in places of the test's own with a
 * budget of two, so one always draws with elements. On WebKit, WebGL 2 is
 * required so CI never passes with nothing checked; on Chrome, skipped where
 * the browser has no WebGL 2.
 */

const STORE = "window.timberTestStore";
const WEBGL = "window.timberTestWebgl";

interface Drawing {
	/** Draws with a live WebGL context. */
	webgl: boolean;
	/** The text xterm's elements show, empty while WebGL draws. */
	rows: string;
}

describe.skipIf(browserPath === null || process.platform === "win32")("WebGL contexts go to the focused terminals first", () => {
	let page: BrowserPage;
	let ids: string[] = [];
	let hasWebgl = false;

	beforeAll(async () => {
		page = await openSidebarPage("webgl-contexts-page.tsx");
		await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
		hasWebgl = await page.evaluate<boolean>(`document.createElement("canvas").getContext("webgl2") !== null`);
		if (!hasWebgl) {
			if (testBrowser === "webkit") throw new Error("WebKit has no WebGL 2, so these tests would check nothing.");
			return;
		}
		// Sessions of a worktree that is not shown, so the app's own pane does not take any of their terminals.
		ids = await page.evaluate<string[]>(`(async () => {
			const store = ${STORE};
			const { repository, worktree } = store.getState().selection;
			const other = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id !== worktree).path;
			const ids = [];
			for (let i = 0; i < 3; i++) {
				const session = await store.openTerminal({ repository, worktree: other, cols: 80, rows: 24 });
				ids.push(session?.id ?? store.getState().terminals.at(-1).id);
			}
			${WEBGL}.webglLender.budget = 2;
			for (const [place, id] of ids.entries()) {
				const box = document.createElement("div");
				box.id = "webgl-test-" + place;
				box.style.cssText = "position: fixed; width: 300px; height: 120px; left: 0; top: " + (place * 130) + "px; z-index: 1000; display: flex";
				document.body.appendChild(box);
				${WEBGL}.terminalView(store, id).attach(box, place === 2);
				${WEBGL}.sessionTerminal(id).write("terminal " + place);
			}
			return ids;
		})()`);
		await page.until(`[0, 1, 2].every(place => document.querySelector("#webgl-test-" + place + " .xterm-screen") !== null)`, "the terminals showed");
		// A real click puts the window's keyboard on the page, as a person's would, so focusing a terminal is heard later.
		await page.click("#webgl-test-2 .xterm-screen");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** How each terminal draws, read in the animation frame after `act` ran and the lender handed out. */
	const drawingAfter = (act: string) => page.evaluate<Drawing[]>(`(async () => {
		${act};
		await Promise.resolve();
		return await new Promise(done => requestAnimationFrame(() => done([0, 1, 2].map(place => {
			const box = document.getElementById("webgl-test-" + place);
			const canvas = box.querySelector(".xterm-screen > canvas:not(.xterm-link-layer)");
			const webgl = canvas !== null && canvas.getContext("webgl2") !== null && !canvas.getContext("webgl2").isContextLost();
			return { webgl, rows: box.querySelector(".xterm-rows")?.textContent.trim() ?? "" };
		}))));
	})()`);
	const webglOf = (drawing: Drawing[]) => drawing.map(one => one.webgl);
	const focus = (place: number) => `${WEBGL}.terminalView(${STORE}, ${JSON.stringify(ids[place])}).focus()`;

	test("the focused pane and the earlier shown hold the two contexts", async () => {
		if (!hasWebgl) return;
		const drawing = await drawingAfter("");
		expect(webglOf(drawing)).toEqual([true, false, true]);
		expect(drawing[1]!.rows).toContain("terminal 1");
	});

	test("focusing a terminal on elements gives it a context, and the least recently focused draws its text in the same frame", async () => {
		if (!hasWebgl) return;
		const drawing = await drawingAfter(focus(1));
		expect(webglOf(drawing)).toEqual([false, true, true]);
		// No blank frame: xterm's elements drew the text before the frame was painted.
		expect(drawing[0]!.rows).toContain("terminal 0");
	});

	test("a terminal whose context the web view took draws with elements at once, and takes one back when focused", async () => {
		if (!hasWebgl) return;
		await drawingAfter(focus(2));
		await page.evaluate(`document.querySelector("#webgl-test-2 .xterm-screen > canvas:not(.xterm-link-layer)").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext()`);
		// The web view says so in a later task; elements draw then, without the addon's 3 second wait.
		await page.until(`document.querySelector("#webgl-test-2 .xterm-screen > canvas:not(.xterm-link-layer)") === null && document.querySelector("#webgl-test-2 .xterm-rows")?.textContent.includes("terminal 2")`, "terminal 2 drew with elements", false);
		// It just took that one, so it asks again only once the keyboard comes back, or after a while.
		const back = await drawingAfter(`document.activeElement.blur(); ${focus(2)}`);
		expect(back[2]!.webgl).toBe(true);
		expect(back.filter(one => one.webgl)).toHaveLength(2);
	});

	test("a terminal off screen holds no context, and its place goes to one on screen", async () => {
		if (!hasWebgl) return;
		const hidden = await page.evaluate<{ canvases: number }>(`(async () => {
			const host = document.querySelector("#webgl-test-1 .terminal-host");
			${WEBGL}.terminalView(${STORE}, ${JSON.stringify(ids[1])}).detach();
			await Promise.resolve();
			return { canvases: host.querySelectorAll(".xterm-screen > canvas:not(.xterm-link-layer)").length };
		})()`);
		expect(hidden.canvases).toBe(0);
		const drawing = await drawingAfter(focus(0));
		expect(drawing[0]!.webgl).toBe(true);
		expect(drawing[2]!.webgl).toBe(true);
	});
});
