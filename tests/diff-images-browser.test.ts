import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type MockFileChange, sampleImageChange, samplePatch } from "../src/mainview/engine/mock-file-changes";
import { STRIPES_PNG, base64Bytes } from "../src/mainview/engine/mock-images";
import { SAMPLE_AVATAR_PNG } from "../src/mainview/engine/mock-sidebar-icons";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The pictures of a changed image in its diff (issue 1528), in a real browser
 * over the mock engine: clicking one shows it, before and after side by side
 * in Split and one above the other in Unified, with their sizes. Which version
 * each side is, is tested on real repositories in ./diff-images.test.ts.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const SVG = "assets/drawing.svg";
/** The stripes are 48 by 32, the avatar 16 by 16. */
const SMALL = SAMPLE_AVATAR_PNG;
const BIG = STRIPES_PNG;

const FILES: MockFileChange[] = [
	sampleImageChange("unstaged", "modified", "assets/logo.png", { before: SMALL, after: BIG }),
	sampleImageChange("unstaged", "deleted", "assets/old.png", { before: SMALL }),
	sampleImageChange("unstaged", "modified", "assets/broken.png", { before: SMALL, after: btoa(atob(BIG).slice(0, 20)) }),
	sampleImageChange("untracked", "untracked", "assets/new.png", { after: BIG }),
	sampleImageChange("untracked", "untracked", "assets/data.bin", { after: btoa("\0\x01\x02") }),
	{ change: { area: "unstaged", kind: "modified", path: SVG, previousPath: null, added: null, removed: null, version: "" }, patch: samplePatch(SVG) },
];

/** What each picture of the diff looks like, in the order drawn. */
const PICTURES = `[...document.querySelectorAll(".diff-picture")].map(figure => {
	const image = figure.querySelector("img");
	const box = image?.getBoundingClientRect();
	const at = figure.getBoundingClientRect();
	return {
		label: figure.querySelector(".diff-picture-label")?.textContent ?? null,
		natural: image ? [image.naturalWidth, image.naturalHeight] : null,
		drawn: box ? [box.width, box.height] : null,
		size: figure.querySelector(".diff-picture-size")?.textContent ?? null,
		notice: figure.querySelector(".diff-picture-notice")?.textContent ?? null,
		left: at.left, right: at.right, top: at.top, bottom: at.bottom,
	};
})`;

interface Shown {
	label: string | null;
	natural: number[] | null;
	drawn: number[] | null;
	size: string | null;
	notice: string | null;
	left: number;
	right: number;
	top: number;
	bottom: number;
}

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("a changed image's diff in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.resize(1500, 800);
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const feature = repository.worktrees[1];
			${ENGINE}.setFileChanges(feature.path, ${JSON.stringify(FILES)});
			${STORE}.select(feature.id);
			${STORE}.showSidePanel("changes");
			${STORE}.chooseDiffLayout("unified");
			await ${STORE}.readChanges(repository.path, feature.id);
			await ${STORE}.compareChanges("uncommitted");
		})()`);
		await page.until(`document.querySelectorAll(".change-file").length === ${FILES.length}`, "the files were listed");
	}, 30_000);

	const read = () => page.evaluate<Shown[]>(PICTURES);
	/** Every picture there has drawn, or said why it cannot, and `count` sides show. */
	const drawn = (count: number) => page.until(`(() => { const figures = [...document.querySelectorAll(".diff-picture")]; return figures.length === ${count} && figures.every(figure => figure.querySelector(".diff-picture-notice") || /px/.test(figure.querySelector(".diff-picture-size")?.textContent ?? "")); })()`, `${count} pictures drew`);
	const click = (path: string) => page.click(`.change-file[title="${path}"]`);

	test("clicking an untracked picture shows it at its own size, with no label and no binary notice", async () => {
		await click("assets/new.png");
		await drawn(1);
		expect(await read()).toMatchObject([{ label: null, natural: [48, 32], drawn: [48, 32], size: "48 × 32 px, 152 bytes", notice: null }]);
		expect(await page.evaluate<boolean>(`document.querySelector(".changes-diff").textContent.includes("Binary file")`)).toBe(false);
	});

	test("a modified picture shows Before and After, one above the other in Unified and side by side in Split", async () => {
		await click("assets/logo.png");
		await drawn(2);
		let [before, after] = await read() as [Shown, Shown];
		expect(before).toMatchObject({ label: "Before", natural: [16, 16], drawn: [16, 16] });
		expect(after).toMatchObject({ label: "After", natural: [48, 32], drawn: [48, 32], size: "48 × 32 px, 152 bytes" });
		expect(after.top).toBeGreaterThanOrEqual(before.bottom);
		await page.evaluate(`${STORE}.chooseDiffLayout("split")`);
		await page.until(`document.querySelector(".diff-images")?.dataset.layout === "split"`, "Split showed");
		[before, after] = await read() as [Shown, Shown];
		expect(after.left).toBeGreaterThanOrEqual(before.right);
		expect(after.top).toBe(before.top);
		expect(await page.evaluate<boolean>("document.scrollingElement.scrollHeight <= innerHeight")).toBe(true);
	});

	test("a deleted picture shows the old one, another binary keeps the notice, and an SVG its text diff", async () => {
		await click("assets/old.png");
		await drawn(1);
		expect(await read()).toMatchObject([{ label: null, natural: [16, 16] }]);
		await click("assets/data.bin");
		await page.until(`document.querySelector(".changes-diff .diff-notice")?.textContent.includes("Binary file")`, "the notice showed");
		expect(await read()).toEqual([]);
		await click(SVG);
		await page.until(`document.querySelectorAll(".changes-diff .diff-line").length > 0`, "the text diff showed");
		expect(await read()).toEqual([]);
	});

	test("a damaged side gets a plain notice, and the other still shows", async () => {
		await click("assets/broken.png");
		await page.until(`document.querySelector(".diff-picture-notice") !== null`, "the notice showed");
		await drawn(2);
		expect(await read()).toMatchObject([{ natural: [16, 16], notice: null }, { natural: null, notice: "Could not show the picture. It may be damaged, or still being written." }]);
	});

	test("a picture written over on disk updates in the open diff", async () => {
		await click("assets/logo.png");
		await drawn(2);
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const feature = repository.worktrees[1];
			${ENGINE}.setWorktreeFile(feature.path, "assets/logo.png", { kind: "bytes", bytes: ${JSON.stringify(base64Bytes(SMALL))} });
			await ${STORE}.readChanges(repository.path, feature.id);
		})()`);
		await page.until(`[...document.querySelectorAll(".diff-picture img")].map(image => image.naturalWidth).join() === "16,16"`, "the new picture showed");
	});

	test("a commit's diff tab shows its pictures, with the Unified and Split switch", async () => {
		const file = { kind: "modified", path: "assets/logo.png", previousPath: null, added: null, removed: null };
		const commit = { hash: "a".repeat(40), parents: [], author: "Ann", at: 0, subject: "New logo", files: [file], images: { "assets/logo.png": { before: SMALL, after: BIG } } };
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			${ENGINE}.setHistory(repository.path, { commits: [${JSON.stringify(commit)}] });
			await ${STORE}.openCommitFile(repository.worktrees[1].id, ${JSON.stringify({ hash: commit.hash, subject: commit.subject })}, [${JSON.stringify(file)}], ${JSON.stringify(file)});
		})()`);
		await drawn(2);
		expect((await read()).map(side => [side.label, side.natural])).toEqual([["Before", [16, 16]], ["After", [48, 32]]]);
		await page.click(`.commit-diff .diff-layout .mode-option:nth-child(2)`);
		await page.until(`document.querySelector(".commit-diff .diff-images")?.dataset.layout === "split"`, "Split showed");
	});
});
