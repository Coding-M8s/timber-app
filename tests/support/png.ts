import { deflateSync, inflateSync } from "node:zlib";

/**
 * PNG images as the screenshot tests need them (issue 928): read what Chrome
 * captures, and write the kept, current, and difference images. Only what
 * Chrome writes is read: 8 bits a channel, RGB or RGBA, not interlaced, with
 * any of the five row filters. Plain functions over bytes, so they are tested
 * without a window.
 */

/** An image as rows of RGBA bytes, four to a pixel, left to right and top to bottom. */
export interface Pixels {
	width: number;
	height: number;
	data: Uint8Array;
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});

function crc(bytes: Uint8Array): number {
	let c = 0xffffffff;
	for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
	const out = new Uint8Array(12 + data.length);
	const view = new DataView(out.buffer);
	view.setUint32(0, data.length);
	out.set(new TextEncoder().encode(type), 4);
	out.set(data, 8);
	view.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
	return out;
}

/**
 * A PNG of these pixels. `channels` 4 keeps each pixel's alpha (color type
 * 6); 1 writes the red channel alone as gray (color type 0), for an image of
 * one gray. Every row is written unfiltered.
 */
export function encodePng({ width, height, data }: Pixels, channels: 1 | 4 = 4): Uint8Array {
	const header = new Uint8Array(13);
	const view = new DataView(header.buffer);
	view.setUint32(0, width);
	view.setUint32(4, height);
	header.set([8, channels === 4 ? 6 : 0, 0, 0, 0], 8);
	const stride = width * channels;
	const rows = new Uint8Array((stride + 1) * height);
	for (let row = 0; row < height; row++) {
		for (let x = 0; x < width; x++) {
			for (let channel = 0; channel < channels; channel++) rows[row * (stride + 1) + 1 + x * channels + channel] = data[(row * width + x) * 4 + channel]!;
		}
	}
	const parts = [new Uint8Array(SIGNATURE), chunk("IHDR", header), chunk("IDAT", new Uint8Array(deflateSync(rows))), chunk("IEND", new Uint8Array())];
	const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

/** The Paeth predictor of the PNG specification. */
function paeth(left: number, up: number, upLeft: number): number {
	const estimate = left + up - upLeft;
	const fromLeft = Math.abs(estimate - left);
	const fromUp = Math.abs(estimate - up);
	const fromUpLeft = Math.abs(estimate - upLeft);
	if (fromLeft <= fromUp && fromLeft <= fromUpLeft) return left;
	return fromUp <= fromUpLeft ? up : upLeft;
}

/** What each of PNG's five row filters predicts a byte from: the byte to its left, the one above, and the one above that left one. */
const PREDICTORS: readonly ((left: number, up: number, upLeft: number) => number)[] = [
	() => 0,
	left => left,
	(_left, up) => up,
	(left, up) => (left + up) >> 1,
	paeth,
];

/** Undo one row's filter in place, given the row above it already unfiltered (zeros for the first). */
function unfilter(filter: number, row: Uint8Array, above: Uint8Array, bytesPerPixel: number): void {
	const predict = PREDICTORS[filter];
	if (predict === undefined) throw new Error(`A PNG row has filter ${filter}, which PNG does not have.`);
	for (let index = 0; index < row.length; index++) {
		const back = index - bytesPerPixel;
		row[index] = (row[index]! + predict(back >= 0 ? row[back]! : 0, above[index]!, back >= 0 ? above[back]! : 0)) & 0xff;
	}
}

/** The chunks of a PNG, by type, with the image data's chunks joined. Throws for bytes that are not a PNG. */
function readChunks(bytes: Uint8Array): { header: DataView; data: Uint8Array } {
	if (bytes.length < 8 || SIGNATURE.some((byte, index) => bytes[index] !== byte)) throw new Error("These bytes are not a PNG.");
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let header: DataView | null = null;
	const data: Uint8Array[] = [];
	for (let at = 8; at + 8 <= bytes.length;) {
		const length = view.getUint32(at);
		const type = new TextDecoder().decode(bytes.subarray(at + 4, at + 8));
		const body = bytes.subarray(at + 8, at + 8 + length);
		if (type === "IHDR") header = new DataView(body.buffer, body.byteOffset, body.byteLength);
		if (type === "IDAT") data.push(body);
		if (type === "IEND") break;
		at += 12 + length;
	}
	if (header === null) throw new Error("The PNG has no header.");
	const joined = new Uint8Array(data.reduce((total, part) => total + part.length, 0));
	let at = 0;
	for (const part of data) {
		joined.set(part, at);
		at += part.length;
	}
	return { header, data: joined };
}

/** The channels of a pixel for each color type read: gray, RGB, and RGBA. */
const CHANNELS: Record<number, 1 | 3 | 4> = { 0: 1, 2: 3, 6: 4 };

/** The channels of a pixel the header gives, or a throw for a kind of PNG this does not read. */
function channelsOf(header: DataView): 1 | 3 | 4 {
	const [depth, colorType, interlace] = [header.getUint8(8), header.getUint8(9), header.getUint8(12)];
	const channels = CHANNELS[colorType];
	if (depth !== 8 || channels === undefined || interlace !== 0) throw new Error(`Only 8-bit gray, RGB, or RGBA PNGs without interlacing are read, not depth ${depth}, color type ${colorType}, interlace ${interlace}.`);
	return channels;
}

/** Copy one unfiltered row into `pixels` as RGBA, at row `y`. */
function putRow(pixels: Uint8Array, row: Uint8Array, y: number, width: number, channels: 1 | 3 | 4): void {
	for (let x = 0; x < width; x++) {
		const from = x * channels;
		const gray = channels === 1;
		pixels.set([row[from]!, row[gray ? from : from + 1]!, row[gray ? from : from + 2]!, channels === 4 ? row[from + 3]! : 255], (y * width + x) * 4);
	}
}

/** The pixels of a PNG with 8 bits a channel, gray, RGB, or RGBA, not interlaced. Throws for any other kind. */
export function decodePng(bytes: Uint8Array): Pixels {
	const { header, data } = readChunks(bytes);
	const width = header.getUint32(0);
	const height = header.getUint32(4);
	const channels = channelsOf(header);
	const raw = new Uint8Array(inflateSync(data));
	const stride = width * channels;
	if (raw.length < (stride + 1) * height) throw new Error("The PNG's image data is shorter than its size says.");
	const pixels = new Uint8Array(width * height * 4);
	let above = new Uint8Array(stride);
	for (let y = 0; y < height; y++) {
		const start = y * (stride + 1);
		const row = raw.slice(start + 1, start + 1 + stride);
		unfilter(raw[start]!, row, above, channels);
		putRow(pixels, row, y, width, channels);
		above = row;
	}
	return { width, height, data: pixels };
}
