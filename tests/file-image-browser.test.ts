import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * An image in the File tab, in a real browser over the mock engine (issue
 * 440): it draws fit into the panel and never larger than it is, on a
 * checkerboard in the theme's colors, Timber Light and Timber Dark, with its
 * size in the title line. An SVG with a script and a picture from elsewhere
 * draws, and the script never runs and nothing is fetched.
 */

const STORE = "window.timberTestStore";
/** The mock's 48 by 32 PNG, as `logo.png` holds it. */
const STRIPES = "iVBORw0KGgoAAAANSUhEUgAAADAAAAAgCAYAAABU1PscAAAAX0lEQVR42u3WMQrAIBREwX8jz+ipLROwCARjkc6FCVjFYrYQXrU+rq9Tm++0+5WMn/+S8cuANPxrQCL+GZCK//24Y8bCw8PDayEtpIW0kBaCh4eH10JaSAtpIS10Ov4GgCryagpqmDAAAAAASUVORK5CYII=";
const ENGINE = "window.timberTestEngine";

/** What the picture and the panel around it look like. */
const LOOK = `(() => {
	const image = document.querySelector(".file-image img");
	const panel = document.querySelector(".file-image");
	const box = image.getBoundingClientRect();
	const around = panel.getBoundingClientRect();
	return {
		complete: image.complete,
		natural: [image.naturalWidth, image.naturalHeight],
		drawn: [box.width, box.height],
		centered: Math.abs((box.left + box.width / 2) - (around.left + around.width / 2)) < 2,
		background: getComputedStyle(panel).backgroundImage,
		size: document.querySelector(".file-image-size")?.textContent ?? null,
		buttons: [...document.querySelectorAll(".file-viewer button")].map(button => button.textContent),
		editor: document.querySelector(".file-viewer .cm-content") !== null,
	};
})()`;

interface Look {
	complete: boolean;
	natural: number[];
	drawn: number[];
	centered: boolean;
	background: string;
	size: string | null;
	buttons: string[];
	editor: boolean;
}

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("an image in the File tab, in a real browser", () => {
	let page: BrowserPage;
	let fetched = 0;
	let server: ReturnType<typeof Bun.serve>;

	beforeAll(async () => {
		server = Bun.serve({ port: 0, fetch: () => (fetched++, new Response("no", { status: 404 })) });
		page = await openSidebarPage();
		await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
		await server?.stop(true);
	});

	const open = async (path: string) => {
		await page.evaluate(`${STORE}.openFile(${STORE}.getState().selection.worktree, ${JSON.stringify(path)})`);
		await page.until(`document.querySelector(".file-image img")?.complete === true && document.querySelector(".file-image img").naturalWidth > 0`, `${path} drew`);
		await page.until(`/px/.test(document.querySelector(".file-image-size")?.textContent ?? "")`, "the picture's size showed");
	};

	test("draws the picture at its own size, centered on a checkerboard in Timber Light and in Timber Dark, view-only", async () => {
		const checkers: string[] = [];
		for (const theme of ["timber-light", "timber-dark"]) {
			await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: ${JSON.stringify(theme)} } })`);
			await open("logo.png");
			const look = await page.evaluate<Look>(LOOK);
			expect(look).toMatchObject({ complete: true, natural: [48, 32], drawn: [48, 32], centered: true, size: "48 × 32 px, 152 bytes", editor: false });
			expect(look.background).toContain("conic-gradient");
			expect(look.buttons).not.toContain("Save");
			expect(look.buttons).not.toContain("Edit");
			checkers.push(`${await page.evaluate<string>(`getComputedStyle(document.querySelector(".file-image")).backgroundColor`)} ${look.background}`);
			await page.evaluate(`${STORE}.closeFile(${STORE}.getState().shownDocs[${STORE}.getState().selection.worktree])`);
		}
		// The ground follows the theme.
		expect(checkers[0]).not.toBe(checkers[1]);
	}, 60_000);

	test("fits a picture larger than the panel into it, keeping its shape", async () => {
		// A 4000 by 1000 SVG: larger than any panel here.
		await page.evaluate(`${ENGINE}.setWorktreeFile(${STORE}.getState().repositories[0].worktrees.find(worktree => worktree.id === ${STORE}.getState().selection.worktree).path, "wide.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="1000"><rect width="4000" height="1000" fill="#2f81f7"/></svg>')`);
		await open("wide.svg");
		const look = await page.evaluate<Look>(LOOK);
		const panel = await page.evaluate<number>(`document.querySelector(".file-image").clientWidth`);
		expect(look.natural).toEqual([4000, 1000]);
		expect(look.drawn[0]!).toBeLessThanOrEqual(panel);
		expect(Math.abs(look.drawn[0]! / look.drawn[1]! - 4)).toBeLessThan(0.05);
		expect(look.size).toBe("4000 × 1000 px, 122 bytes");

		// A 500 by 4000 one: taller than the panel.
		await page.evaluate(`${ENGINE}.setWorktreeFile(${STORE}.getState().repositories[0].worktrees.find(worktree => worktree.id === ${STORE}.getState().selection.worktree).path, "tall.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="4000"><rect width="500" height="4000" fill="#2f81f7"/></svg>')`);
		await open("tall.svg");
		const tall = await page.evaluate<Look>(LOOK);
		const height = await page.evaluate<number>(`document.querySelector(".file-image").clientHeight`);
		expect(tall.drawn[1]!).toBeLessThanOrEqual(height);
		expect(Math.abs(tall.drawn[0]! / tall.drawn[1]! - 0.125)).toBeLessThan(0.01);
		if (process.env.TIMBER_SHOT) await Bun.write(process.env.TIMBER_SHOT, await page.screenshot());
	}, 60_000);

	test("a picture that cannot be drawn gets a notice, and shows once it is written whole", async () => {
		const worktree = `${STORE}.getState().repositories[0].worktrees.find(worktree => worktree.id === ${STORE}.getState().selection.worktree).path`;
		const whole = `[...atob(${JSON.stringify(STRIPES)})].map(character => character.charCodeAt(0))`;
		// The first 20 bytes: a PNG's opening bytes, so it reads as one, but cut before its size, so it cannot draw.
		// (Chrome draws as much of a PNG as is there once its size is, so a screenshot half written shows in part.)
		await page.evaluate(`${ENGINE}.setWorktreeFile(${worktree}, "half.png", { kind: "bytes", bytes: ${whole}.slice(0, 20) })`);
		await page.evaluate(`${STORE}.openFile(${STORE}.getState().selection.worktree, "half.png")`);
		await page.until(`[...document.querySelectorAll(".file-image .empty-title")].some(title => title.textContent === "Could not show the picture")`, "the notice showed");
		expect(await page.evaluate<string>(`document.querySelector(".file-image-size").textContent`)).toBe("20 bytes");
		// Written whole: the main process tells the window the file changed, and the picture draws in place of the notice.
		await page.evaluate(`${ENGINE}.setWorktreeFile(${worktree}, "half.png", { kind: "bytes", bytes: ${whole} })`);
		await page.evaluate(`(() => { const w = ${ENGINE}.watchedShownFiles(); if (w) for (const file of w.files) ${ENGINE}.tellShownFile({ ask: w.ask, file }); })()`);
		await page.until(`document.querySelector(".file-image img")?.complete === true && document.querySelector(".file-image img").naturalWidth === 48`, "the picture drew");
		await page.until(`document.querySelector(".file-image-size").textContent === "48 × 32 px, 152 bytes"`, "the picture's size showed");
	}, 60_000);

	test("an SVG with a script and a picture from elsewhere draws, and the script never runs and nothing is fetched", async () => {
		const svg = [
			`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="64" height="64">`,
			`<script>window.timberSvgScriptRan = true; fetch("http://127.0.0.1:${server.port}/script")</script>`,
			`<image href="http://127.0.0.1:${server.port}/href.png" width="8" height="8"/>`,
			`<image xlink:href="http://127.0.0.1:${server.port}/xlink.png" width="8" height="8"/>`,
			`<circle cx="32" cy="32" r="24" fill="#e5484d" onload="window.timberSvgScriptRan = true"/>`,
			`</svg>`,
		].join("\n");
		await page.evaluate(`${ENGINE}.setWorktreeFile(${STORE}.getState().repositories[0].worktrees.find(worktree => worktree.id === ${STORE}.getState().selection.worktree).path, "badge.svg", ${JSON.stringify(svg)})`);
		await open("badge.svg");
		const look = await page.evaluate<Look>(LOOK);
		expect(look.natural).toEqual([64, 64]);
		expect(await page.evaluate<number>(`document.querySelectorAll(".file-viewer svg circle").length`)).toBe(0);
		await Bun.sleep(500);
		expect(await page.evaluate<boolean>("window.timberSvgScriptRan === true")).toBe(false);
		expect(fetched).toBe(0);
	}, 60_000);
});
