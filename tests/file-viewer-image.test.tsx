import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { MOCK_SCREENSHOT } from "../src/mainview/engine/mock-worktree-files";
import { describeFileNotice, describeImageSize, fileImage, sameFileResult } from "../src/mainview/file-view-format";
import { createAppStore } from "../src/mainview/store/store";
import { MAX_IMAGE_BYTES } from "../src/shared/image-files";
import { type WorktreeFileResult, imageContentOf, readAnswer } from "../src/shared/worktree-files";
import { fileIdOf, fileTabOf } from "./support/doc-tabs";

/** Images in the File tab, over the mock engine, which serves a few (issue 440). */

const settle = () => Bun.sleep(0);
const FEATURE = sampleRepositories[0]!.worktrees[1]!;

async function started() {
	const store = createAppStore(createMockEngine(), () => () => {});
	store.start();
	await settle();
	return store;
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const viewOf = (store: ReturnType<typeof createAppStore>) => fileTabOf(store.getState(), FEATURE.id)!;
const buttons = (markup: string) => [...markup.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(match => match[1]!.replace(/<[^>]+>/g, ""));

describe("an image in the File tab", () => {
	test("shows as a picture of its bytes, with its size, and no edit mode and no Save", async () => {
		const store = await started();
		store.select(FEATURE.id);
		store.openFile(FEATURE.id, "logo.png");
		await settle();
		const view = viewOf(store);
		expect(view.result).toMatchObject({ outcome: "read", content: { kind: "image", type: "png", bytes: 152 } });
		const markup = render(store);
		expect(markup).toContain(`<img src="data:image/png;base64,iVBORw0KGgo`);
		expect(markup).toContain('alt="logo.png"');
		expect(markup).toContain('<span class="diff-area file-image-size">152 bytes</span>');
		expect(markup).not.toContain("Not a text file");
		expect(markup).not.toContain("text-editor-host");
		expect(buttons(markup)).not.toContain("Save");
		expect(buttons(markup)).not.toContain("Edit");
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		expect(viewOf(store).draft).toBeNull();
	});

	test("goes by what a file holds: a picture under a text file's name shows as one", async () => {
		const store = await started();
		store.select(FEATURE.id);
		store.openFile(FEATURE.id, "docs/shot.txt");
		await settle();
		expect(render(store)).toContain(`<img src="data:image/png;base64,`);
	});

	test("shows an SVG only as an image of its bytes, never placed in the page", async () => {
		const store = await started();
		store.select(FEATURE.id);
		store.openFile(FEATURE.id, "badge.svg");
		await settle();
		const markup = render(store);
		expect(markup).toContain(`<img src="data:image/svg+xml;base64,`);
		expect(markup).not.toContain("<svg xmlns");
		expect(markup).not.toContain("timberSvgScriptRan");
		expect(markup).not.toContain("example.invalid");
	});

	test("ignores the line of a path:line link", async () => {
		const store = await started();
		store.select(FEATURE.id);
		store.openFile(FEATURE.id, "logo.png", { line: 12 });
		await settle();
		expect(viewOf(store)).toMatchObject({ goTo: null, result: { content: { kind: "image" } } });
	});

	test("opens a screenshot outside the worktree by its complete path, read-only", async () => {
		const store = await started();
		store.select(FEATURE.id);
		store.openFile(FEATURE.id, MOCK_SCREENSHOT);
		await settle();
		expect(viewOf(store)).toMatchObject({ path: MOCK_SCREENSHOT, outside: true, result: { outcome: "read", content: { kind: "image", type: "png" } } });
		const markup = render(store);
		expect(markup).toContain(`<img src="data:image/png;base64,`);
		expect(buttons(markup)).not.toContain("Save");
	});

	test("a missing image and a folder get their plain notices", async () => {
		const store = await started();
		store.select(FEATURE.id);
		store.openFile(FEATURE.id, "gone.png");
		await settle();
		expect(render(store)).toContain("File not found");
		store.openFile(FEATURE.id, "docs");
		await settle();
		expect(render(store)).toContain("docs is a folder, not a file.");
	});
});

describe("the File tab's words for an image", () => {
	const image = (data: string | null, bytes = 152): WorktreeFileResult => ({ outcome: "read", path: "shot.png", content: { kind: "image", type: "png", bytes, data } });

	test("an image over the limit gets a plain notice, and one read whole none", () => {
		expect(describeFileNotice(image("aGk="))).toBeNull();
		expect(describeFileNotice(image(null, MAX_IMAGE_BYTES + 1))).toEqual({
			title: "Too large to show",
			text: "shot.png is too large to show here. It is 20.0 MB; the viewer shows images up to 20.0 MB. Open it in another app.",
		});
	});

	test("says the width, height, and size once the picture drew, and the size alone before or without them", () => {
		expect(describeImageSize(152, { width: 48, height: 32 })).toBe("48 × 32 px, 152 bytes");
		expect(describeImageSize(5 * 1024 * 1024, { width: 1920, height: 1080 })).toBe("1920 × 1080 px, 5.0 MB");
		expect(describeImageSize(3000, null)).toBe("3 KB");
		expect(describeImageSize(3000, { width: 0, height: 0 })).toBe("3 KB");
	});

	test("compares the bytes of two reads, so a picture written again shows, and the same one does not draw again", () => {
		expect(sameFileResult(image("aGk="), image("aGk="))).toBe(true);
		expect(sameFileResult(image("aGk="), image("aG8="))).toBe(false);
		expect(sameFileResult(image("aGk="), image("aGk=", 153))).toBe(false);
	});

	test("has a picture to show only for an image read whole", () => {
		expect(fileImage({ result: image("aGk=") })).toEqual({ address: "data:image/png;base64,aGk=", type: "png", bytes: 152 });
		expect(fileImage({ result: image(null) })).toBeNull();
		expect(fileImage({ result: null })).toBeNull();
	});
});

describe("what a read says a file's bytes are", () => {
	const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

	test("the text read names the kind of image, and keeps what the bytes are as text", () => {
		expect(readAnswer("a.png", new Uint8Array([...PNG_START, 0]), 9)).toEqual({ outcome: "read", path: "a.png", content: { kind: "binary" }, image: "png" });
		expect(readAnswer("a.txt", new TextEncoder().encode("hi\n"), 3)).toEqual({ outcome: "read", path: "a.txt", content: { kind: "text", text: "hi\n", lines: 1 } });
	});

	test("the picture read holds the bytes, none over the limit, and says what a file that is no picture is", () => {
		expect(imageContentOf(new Uint8Array(PNG_START), 8)).toEqual({ kind: "image", type: "png", bytes: 8, data: "iVBORw0KGgo=" });
		expect(imageContentOf(new Uint8Array(PNG_START), MAX_IMAGE_BYTES + 1)).toEqual({ kind: "image", type: "png", bytes: MAX_IMAGE_BYTES + 1, data: null });
		expect(imageContentOf(new TextEncoder().encode("hi\n"), 3)).toEqual({ kind: "text", text: "hi\n", lines: 1 });
	});
});
