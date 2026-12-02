/**
 * Images the File tab shows as pictures. Pure: the main process and the
 * mock engine decide with these functions whether a file's bytes are an
 * image, and of which type, from its opening bytes, never from its name.
 */

/** The kinds of image the File tab shows. */
export type ImageType = "png" | "jpeg" | "gif" | "webp" | "bmp" | "svg";

/** The media type each kind of image is shown as. */
export const IMAGE_MEDIA_TYPES: Readonly<Record<ImageType, string>> = {
	png: "image/png",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	bmp: "image/bmp",
	svg: "image/svg+xml",
};

/** An image larger than this is not shown. It is read up to one byte past it, so a growing file cannot slip by. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

/** How many opening bytes of a file are looked at for the start of an SVG. */
const SVG_LOOK = 4096;

const startsWith = (bytes: Uint8Array, expected: readonly number[], at = 0) =>
	bytes.length >= at + expected.length && expected.every((byte, index) => bytes[at + index] === byte);

const ascii = (text: string) => [...text].map(character => character.charCodeAt(0));

/** The sizes of the headers a BMP file can have after its own: the ones Windows and OS/2 write. */
const BMP_HEADER_SIZES = new Set([12, 16, 40, 52, 56, 64, 108, 124]);

/** A BMP: `BM`, then a header size that BMP files have, so a text that starts with "BM" is not one. */
function isBmp(bytes: Uint8Array): boolean {
	if (bytes.length < 26 || !startsWith(bytes, ascii("BM"))) return false;
	const header = bytes[14]! | (bytes[15]! << 8) | (bytes[16]! << 16) | (bytes[17]! << 24);
	return BMP_HEADER_SIZES.has(header);
}

/**
 * An SVG: after a byte order mark, white space, an XML declaration,
 * comments, and a document type, the first element is `<svg`.
 */
function isSvg(bytes: Uint8Array): boolean {
	if (bytes.includes(0)) return false;
	// The decoder drops a byte order mark.
	let text = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, SVG_LOOK));
	for (;;) {
		const trimmed = text.replace(/^\s+/, "");
		const skipped = /^<\?[\s\S]*?\?>/.exec(trimmed) ?? /^<!--[\s\S]*?-->/.exec(trimmed) ?? /^<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?\s*>/i.exec(trimmed);
		if (skipped === null) return /^<svg[\s>/]/.test(trimmed);
		text = trimmed.slice(skipped[0].length);
	}
}

/** The kind of image a file's opening bytes are, or null when they are not one the File tab shows. */
export function imageTypeOf(bytes: Uint8Array): ImageType | null {
	if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
	if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
	if (startsWith(bytes, ascii("GIF87a")) || startsWith(bytes, ascii("GIF89a"))) return "gif";
	if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return "webp";
	if (isBmp(bytes)) return "bmp";
	return isSvg(bytes) ? "svg" : null;
}

/** The address an image is shown from: its bytes in the page itself, so nothing is fetched. */
export function imageAddress(type: ImageType, base64: string): string {
	return `data:${IMAGE_MEDIA_TYPES[type]};base64,${base64}`;
}
