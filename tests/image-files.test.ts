import { describe, expect, test } from "bun:test";
import { imageAddress, imageTypeOf } from "../src/shared/image-files";

const bytes = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap(part => typeof part === "string" ? [...new TextEncoder().encode(part)] : part));
const text = (value: string) => bytes(value);

/** A real 3 by 2 PNG. */
const PNG = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 3, 0, 0, 0, 2, 8, 6, 0, 0, 0, 157, 116, 102, 26, 0, 0, 0, 17, 73, 68, 65, 84, 120, 218, 99, 208, 111, 252, 254, 31, 134, 25, 144, 57, 0, 197, 252, 15, 229, 17, 155, 28, 178, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];

/** The start of a BMP whose own header is `size` bytes. */
const bmp = (size: number) => bytes("BM", [70, 0, 0, 0, 0, 0, 0, 0, 54, 0, 0, 0, size, 0, 0, 0], new Array(12).fill(0));

describe("the kind of image a file's opening bytes are", () => {
	test("knows PNG, JPEG, GIF, WebP, and BMP by their opening bytes", () => {
		expect(imageTypeOf(new Uint8Array(PNG))).toBe("png");
		expect(imageTypeOf(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 16]))).toBe("jpeg");
		expect(imageTypeOf(text("GIF89a\u0001\u0000"))).toBe("gif");
		expect(imageTypeOf(text("GIF87a\u0001\u0000"))).toBe("gif");
		expect(imageTypeOf(bytes("RIFF", [36, 0, 0, 0], "WEBPVP8 "))).toBe("webp");
		expect(imageTypeOf(bmp(40))).toBe("bmp");
		expect(imageTypeOf(bmp(124))).toBe("bmp");
		expect(imageTypeOf(bmp(12))).toBe("bmp");
	});

	test("knows an SVG by its first element, after a declaration, comments, and a document type", () => {
		expect(imageTypeOf(text(`<svg xmlns="http://www.w3.org/2000/svg"/>`))).toBe("svg");
		expect(imageTypeOf(text(`\uFEFF  <?xml version="1.0" encoding="UTF-8"?>\n<!-- drawn by hand -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<svg width="4" height="4">`))).toBe("svg");
		expect(imageTypeOf(text(`<!DOCTYPE svg [ <!ENTITY a "b"> ]><svg>`))).toBe("svg");
		expect(imageTypeOf(text("<svg>"))).toBe("svg");
	});

	test("is by the content, never the name: text, HTML, and other binary files are not images", () => {
		expect(imageTypeOf(text("hello\n"))).toBeNull();
		expect(imageTypeOf(text("<html><svg></svg></html>"))).toBeNull();
		expect(imageTypeOf(text("<svgs>"))).toBeNull();
		expect(imageTypeOf(text("<?xml version=\"1.0\"?><project/>"))).toBeNull();
		expect(imageTypeOf(bytes([0, 1, 2, 3]))).toBeNull();
		expect(imageTypeOf(bytes("RIFF", [36, 0, 0, 0], "WAVEfmt "))).toBeNull();
		expect(imageTypeOf(new Uint8Array())).toBeNull();
	});

	test("does not take a text that starts with BM for a BMP", () => {
		expect(imageTypeOf(text("BMW notes: the engine runs fine, nothing more to add.\n"))).toBeNull();
		expect(imageTypeOf(bmp(41))).toBeNull();
		expect(imageTypeOf(text("BM"))).toBeNull();
	});

	test("does not take an unfinished comment or declaration for an SVG", () => {
		expect(imageTypeOf(text("<!-- <svg>"))).toBeNull();
		expect(imageTypeOf(text("<?xml <svg>"))).toBeNull();
	});
});

describe("the address an image shows from", () => {
	test("holds its bytes and its media type, so nothing is fetched", () => {
		expect(imageAddress("png", "iVBO")).toBe("data:image/png;base64,iVBO");
		expect(imageAddress("svg", "PHN2Zz4=")).toBe("data:image/svg+xml;base64,PHN2Zz4=");
	});
});
