import { describe, expect, test } from "bun:test";
import { type ManifestChunk, stylesOf } from "./support/test-pages";

/**
 * The stylesheets a prebuilt browser test page links (./support/test-pages.ts),
 * read from Vite's manifest: the page's own and those of the chunks it
 * imports, since a page's CSS usually sits in a chunk shared by every page.
 */
describe("the stylesheets of a built test page", () => {
	test("a page links the stylesheets of the chunks it imports first, then its own", () => {
		const manifest: Record<string, ManifestChunk> = {
			"page.tsx": { file: "assets/page.js", isEntry: true, imports: ["_shared.js"], css: ["assets/page.css"] },
			"_shared.js": { file: "assets/shared.js", css: ["assets/app.css"] },
		};
		expect(stylesOf(manifest, manifest["page.tsx"]!)).toEqual(["assets/app.css", "assets/page.css"]);
	});

	test("a stylesheet two chunks share is linked once, and chunks that import each other end", () => {
		const manifest: Record<string, ManifestChunk> = {
			"page.tsx": { file: "assets/page.js", isEntry: true, imports: ["_a.js", "_b.js"] },
			"_a.js": { file: "assets/a.js", imports: ["_b.js"], css: ["assets/a.css"] },
			"_b.js": { file: "assets/b.js", imports: ["_a.js"], css: ["assets/b.css"] },
		};
		expect(stylesOf(manifest, manifest["page.tsx"]!)).toEqual(["assets/b.css", "assets/a.css"]);
	});

	test("a chunk with no stylesheets, or an import missing from the manifest, adds none", () => {
		const manifest: Record<string, ManifestChunk> = {
			"page.tsx": { file: "assets/page.js", isEntry: true, imports: ["_gone.js", "_plain.js"] },
			"_plain.js": { file: "assets/plain.js" },
		};
		expect(stylesOf(manifest, manifest["page.tsx"]!)).toEqual([]);
	});
});
