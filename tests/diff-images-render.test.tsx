import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { DiffPictureSide } from "../src/mainview/components/DiffImages";
import { browserSampleRepositories, createMockEngine } from "../src/mainview/engine/mock";
import { STRIPES_PNG } from "../src/mainview/engine/mock-images";
import { createAppStore } from "../src/mainview/store/store";
import { phonePictureTooLarge } from "../src/phone/files-format";
import { DiffPictures } from "../src/phone/screens/DiffPictures";
import type { DiffImageResult } from "../src/shared/diff-images";
import type { FileChange } from "../src/shared/file-changes";
import type { PhoneEngine } from "../src/shared/phone/methods";

/**
 * A diff's pictures as they first draw, in Bun, so the functions the browser
 * tests run in Chrome are measured too (see docs/architecture.md, "Test
 * coverage for Fallow"). Loading and clicking are in
 * ./diff-images-browser.test.ts and ./phone-diff-browser.test.ts.
 */

const side = (result: Exclude<DiffImageResult, { outcome: "absent" }>, label: string | null = "After") =>
	renderToStaticMarkup(<DiffPictureSide path="a.png" label={label} result={result} tooLarge={phonePictureTooLarge} again={() => {}} />);

describe("one side of a diff's picture as it first draws", () => {
	test("a picture is drawn from its bytes, under its label, with its size on disk", () => {
		const markup = side({ outcome: "image", type: "png", bytes: 152, data: STRIPES_PNG });
		expect(markup).toContain(`aria-label="a.png, after"`);
		expect(markup).toContain(`src="data:image/png;base64,${STRIPES_PNG}"`);
		expect(markup).toContain("152 bytes");
		expect(side({ outcome: "image", type: "png", bytes: 152, data: STRIPES_PNG }, null)).not.toContain("figcaption");
	});

	test("one over the limit, one that is no picture, and one not read each say why, and only a failed read offers another try", () => {
		const large = side({ outcome: "image", type: "png", bytes: 6 * 1024 * 1024, data: null });
		expect(large).toContain("The phone shows pictures up to");
		expect(large).not.toContain("<img");
		expect(large).not.toContain("Try again");
		expect(side({ outcome: "not-image" })).toContain("not a picture that can be shown");
		for (const outcome of ["failed", "not-listed"] as const) {
			const markup = side({ outcome, message: "Git was busy." });
			expect(markup).toContain("Git was busy.");
			expect(markup).toContain("Try again");
		}
	});
});

describe("a phone's diff pictures as they first draw", () => {
	test("says the picture is being read, for a listed file and for one not on the list", () => {
		const file: FileChange = { area: "unstaged", kind: "modified", path: "a.png", previousPath: null, added: null, removed: null, version: "1" };
		for (const listed of [[file], null]) {
			const markup = renderToStaticMarkup(<DiffPictures engine={createMockEngine() as unknown as PhoneEngine} request={{ repository: "/r", worktree: "/w", compare: "uncommitted" }} target={file} listed={listed} result={null} reloadTick={0} fallback="none" />);
			expect(markup).toContain("Reading the picture");
		}
	});
});

describe("a commit's diff tab of a picture as it first draws", () => {
	test("reads the picture, and offers Unified and Split only when there are two sides", async () => {
		const engine = createMockEngine(browserSampleRepositories);
		const store = createAppStore(engine, () => () => {});
		store.start();
		await Bun.sleep(20);
		const repository = store.getState().repositories[0]!;
		const worktree = repository.worktrees[1]!;
		const file = (kind: "added" | "modified") => ({ kind, path: `${kind}.png`, previousPath: null, added: null, removed: null });
		const files = [file("modified"), file("added")];
		const commit = { hash: "a".repeat(40), parents: [], author: "Ann", at: 0, subject: "Pictures" };
		engine.setHistory(repository.path, { commits: [{ ...commit, files, images: { "modified.png": { before: STRIPES_PNG, after: STRIPES_PNG }, "added.png": { after: STRIPES_PNG } } }] });
		store.select(worktree.id);
		const shown = async (at: number) => {
			await store.openCommitFile(worktree.id, commit, files, files[at]!);
			return renderToStaticMarkup(<App store={store} />);
		};
		const two = await shown(0);
		expect(two).toContain("Reading the picture");
		expect(two).toContain("diff-layout");
		const one = await shown(1);
		expect(one).toContain("Reading the picture");
		expect(one).not.toContain("diff-layout");
	});
});
