import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, openSidebarPage, testBrowser } from "./support/browser";

/**
 * A terminal's WebGL canvases are shown at their own size in device pixels at
 * a fractional scale (issue 1350), so the web view does not resample them.
 * WebKit only: Chrome reports device pixel sizes, which xterm.js corrects its
 * canvas by itself. WebKitGTK draws at 125% here by GDK_DPI_SCALE; at 150%
 * and above the test window no longer fits the screen.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const WEBGL = "window.timberTestWebgl";
const SCALE = 1.25;
/** The test's own place for the terminal, well inside the screen at this scale. */
const BOX = "#canvas-size-test";

/** One canvas of the WebGL drawing: its own size in device pixels, the size it is shown at, and the size xterm would show it at. */
interface Canvas {
	device: [number, number];
	shown: [number, number];
	whole: [number, number];
}

interface Drawing {
	canvases: Canvas[];
	/** The CSS size of all the cells, as selection, links, and the mouse count them. */
	cells: [number, number];
}

describe.skipIf(testBrowser !== "webkit")("the WebGL canvas at a fractional scale", () => {
	let page: BrowserPage;
	let id: string;
	let view: string;
	let terminal: string;

	beforeAll(async () => {
		const scale = process.env.GDK_DPI_SCALE;
		// Read by the browser as it starts, so it is set only around that.
		process.env.GDK_DPI_SCALE = String(SCALE);
		try {
			page = await openSidebarPage("webgl-contexts-page.tsx");
		} finally {
			if (scale === undefined) delete process.env.GDK_DPI_SCALE;
			else process.env.GDK_DPI_SCALE = scale;
		}
		await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
		// A session of a worktree that is not shown, so the app's own pane does not take its terminal.
		id = JSON.stringify(await page.evaluate<string>(`(async () => {
			const store = ${STORE};
			const { repository, worktree } = store.getState().selection;
			const other = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id !== worktree).path;
			const session = await store.openTerminal({ repository, worktree: other, cols: 80, rows: 24 });
			return session?.id ?? store.getState().terminals.at(-1).id;
		})()`));
		view = `${WEBGL}.terminalView(${STORE}, ${id})`;
		terminal = `${WEBGL}.sessionTerminal(${id})`;
		await page.evaluate(`(() => {
			const box = document.createElement("div");
			box.id = "canvas-size-test";
			box.style.cssText = "position: fixed; width: 500px; height: 300px; left: 0; top: 0; z-index: 1000; display: flex";
			document.body.appendChild(box);
			${view}.attach(box, true);
		})()`);
		await page.until(`document.querySelector("${BOX} .xterm-screen > canvas") !== null`, "the terminal drew with WebGL");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** How the canvases are sized, two frames after `act` ran. */
	const drawingAfter = (act: string) => page.evaluate<Drawing>(`(async () => {
		${act};
		await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
		const terminal = ${terminal};
		const { cell } = terminal._core._renderService.dimensions.css;
		const ratio = window.devicePixelRatio;
		return {
			canvases: [...document.querySelectorAll("${BOX} .xterm-screen > canvas")].map(canvas => {
				const box = canvas.getBoundingClientRect();
				return {
					device: [canvas.width, canvas.height],
					shown: [box.width * ratio, box.height * ratio],
					whole: [Math.round(canvas.width / ratio) * ratio, Math.round(canvas.height / ratio) * ratio],
				};
			}),
			cells: [cell.width * terminal.cols, cell.height * terminal.rows],
		};
	})()`);
	const resized = (width: number, height: number) => `
		Object.assign(document.querySelector("${BOX}").style, { width: "${width}px", height: "${height}px" });
		${view}.fit()`;

	/** Both canvases, the text's and the links', are shown at their device size, over the cells exactly. */
	function expectOwnSize(drawing: Drawing) {
		expect(drawing.canvases).toHaveLength(2);
		for (const canvas of drawing.canvases) {
			for (const side of [0, 1] as const) {
				expect(Math.abs(canvas.shown[side] - canvas.device[side])).toBeLessThan(0.05);
				expect(Math.abs(canvas.shown[side] / SCALE - drawing.cells[side])).toBeLessThan(0.05);
			}
		}
	}

	test("the browser draws at the scale the test asks for", async () => {
		expect(await page.evaluate<number>("window.devicePixelRatio")).toBe(SCALE);
	});

	test("the canvases are shown at their device size at every pane size", async () => {
		const sizes: [number, number][] = [[500, 300], [437, 251], [389, 233], [461, 277], [512, 309]];
		let offInWholePixels = 0;
		for (const [width, height] of sizes) {
			const drawing = await drawingAfter(resized(width, height));
			expectOwnSize(drawing);
			offInWholePixels += drawing.canvases.filter(canvas => [0, 1].some(side => Math.abs(canvas.whole[side]! - canvas.device[side]!) >= 0.5)).length;
		}
		// Some of these sizes are ones that whole CSS pixels would get wrong, so this proves something.
		expect(offInWholePixels).toBeGreaterThan(0);
	});

	test("they stay so after a text size change", async () => {
		const before = await drawingAfter(resized(437, 251));
		await page.evaluate(`${STORE}.savePreferences({ terminal: { ...${STORE}.getState().preferences.terminal, fontSize: 17 } })`);
		await page.until(`${terminal}.options.fontSize === 17`, "the terminal took the text size");
		const after = await drawingAfter("");
		expect(after.cells).not.toEqual(before.cells);
		expectOwnSize(after);
	});

	test("they stay so after a switch to elements and back to WebGL", async () => {
		await drawingAfter(`${WEBGL}.webglLender.budget = 0; ${WEBGL}.webglLender.arrange()`);
		await page.until(`document.querySelector("${BOX} .xterm-screen > canvas") === null`, "the terminal drew with elements");
		await drawingAfter(`${WEBGL}.webglLender.budget = 12; ${WEBGL}.webglLender.arrange()`);
		await page.until(`document.querySelector("${BOX} .xterm-screen > canvas") !== null`, "the terminal drew with WebGL again");
		expectOwnSize(await drawingAfter(resized(389, 233)));
	});

	test("a double click on the last word of the last row selects and copies it", async () => {
		await drawingAfter(resized(500, 300));
		const word = "corner";
		const at = await page.evaluate<{ x: number; y: number }>(`(async () => {
			const terminal = ${terminal};
			await new Promise(done => terminal.write("\\x1b[2J\\x1b[" + terminal.rows + ";" + (terminal.cols - ${word.length - 1}) + "H${word}", done));
			const { cell } = terminal._core._renderService.dimensions.css;
			const screen = document.querySelector("${BOX} .xterm-screen").getBoundingClientRect();
			return { x: screen.left + cell.width * (terminal.cols - 0.5), y: screen.top + cell.height * (terminal.rows - 0.5) };
		})()`);
		await page.evaluate(`${ENGINE}.writeClipboard("before")`);
		// WebKitGTK divides the pointer's place by GDK_DPI_SCALE, which the page's own pixels already have in them.
		await page.clickAt({ x: at.x * SCALE, y: at.y * SCALE }, 2);
		await page.until(`${terminal}.getSelection() === "${word}"`, "the word was selected");
		// Copy on select copied it. Asked again and again here, as `until` would take a promise itself for true.
		let copied = "";
		for (let round = 0; round < 100 && copied !== word; round++) {
			copied = await page.evaluate<string>(`${ENGINE}.readClipboard()`);
			if (copied !== word) await Bun.sleep(25);
		}
		expect(copied).toBe(word);
	});
});
