import { describe, expect, test } from "bun:test";
import { deflateSync } from "node:zlib";
import { png } from "./support/images";
import { type Pixels, decodePng, encodePng } from "./support/png";
import { compareImages } from "./support/screen-compare";

/** A small image whose every pixel differs from its neighbors, so each row filter has work to do. */
function sample(width: number, height: number): Pixels {
	const data = new Uint8Array(width * height * 4);
	for (let at = 0; at < data.length; at++) data[at] = (at * 37 + (at >> 3) * 11) & 0xff;
	return { width, height, data };
}

/** A PNG of `image` (RGB when `channels` is 3, RGBA when 4) whose rows use filter `filter`, as Chrome may write them. CRCs are left zero: they are not read. */
function filteredPng(image: Pixels, channels: 3 | 4, filter: number): Uint8Array {
	const stride = image.width * channels;
	const plain = (y: number, index: number) => y < 0 || index < 0 ? 0 : image.data[(y * image.width + Math.floor(index / channels)) * 4 + (index % channels)]!;
	const rows = new Uint8Array((stride + 1) * image.height);
	for (let y = 0; y < image.height; y++) {
		rows[y * (stride + 1)] = filter;
		for (let index = 0; index < stride; index++) {
			const left = index >= channels ? plain(y, index - channels) : 0;
			const up = plain(y - 1, index);
			const upLeft = index >= channels ? plain(y - 1, index - channels) : 0;
			const estimate = left + up - upLeft;
			const paeth = [left, up, upLeft].sort((a, b) => Math.abs(estimate - a) - Math.abs(estimate - b))[0]!;
			// Paeth breaks ties left, then up, then up-left; the stable sort above keeps that order.
			const predicted = [0, left, up, (left + up) >> 1, paeth][filter]!;
			rows[y * (stride + 1) + 1 + index] = (plain(y, index) - predicted) & 0xff;
		}
	}
	const chunk = (type: string, data: Uint8Array) => {
		const out = new Uint8Array(12 + data.length);
		new DataView(out.buffer).setUint32(0, data.length);
		out.set(new TextEncoder().encode(type), 4);
		out.set(data, 8);
		return out;
	};
	const header = new Uint8Array(13);
	new DataView(header.buffer).setUint32(0, image.width);
	new DataView(header.buffer).setUint32(4, image.height);
	header.set([8, channels === 4 ? 6 : 2, 0, 0, 0], 8);
	const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", new Uint8Array(deflateSync(rows))), chunk("IEND", new Uint8Array())];
	return new Uint8Array(parts.flatMap(part => [...part]));
}

describe("PNG images for the screenshot tests", () => {
	test("an RGBA image written and read back is the same image", () => {
		const image = sample(7, 5);
		expect(decodePng(encodePng(image))).toEqual(image);
	});

	for (const filter of [0, 1, 2, 3, 4]) {
		test(`rows with filter ${filter} are read, in RGB and in RGBA`, () => {
			const image = sample(6, 4);
			expect(decodePng(filteredPng(image, 4, filter))).toEqual(image);
			const opaque = { ...image, data: image.data.map((value, at) => at % 4 === 3 ? 255 : value) };
			expect(decodePng(filteredPng(opaque, 3, filter))).toEqual(opaque);
		});
	}

	test("the one-gray test image reads as that gray", () => {
		const image = decodePng(png(3, 2));
		expect({ width: image.width, height: image.height }).toEqual({ width: 3, height: 2 });
		expect([...image.data]).toEqual(Array.from({ length: 3 * 2 }, () => [128, 128, 128, 255]).flat());
	});

	test("bytes that are not a PNG, and a kind of PNG it does not read, are refused by name", () => {
		expect(() => decodePng(new Uint8Array([1, 2, 3]))).toThrow("These bytes are not a PNG.");
		const sixteenBit = encodePng(sample(2, 2));
		sixteenBit[24] = 16;
		expect(() => decodePng(sixteenBit)).toThrow("not depth 16");
	});
});

describe("comparing a screenshot with its kept image", () => {
	const kept = sample(4, 3);
	const tolerance = { channel: 8, pixels: 1 };

	test("the same image matches, and its difference is the kept image faded with nothing in magenta", () => {
		const result = compareImages(kept, kept, tolerance);
		expect(result).toMatchObject({ matches: true, changed: 0, reason: null });
		expect([...result.difference.data.slice(0, 4)]).toEqual([191 + (kept.data[0]! >> 2), 191 + (kept.data[1]! >> 2), 191 + (kept.data[2]! >> 2), 255]);
	});

	test("a channel moved by the tolerance or less does not count, one past it does", () => {
		const near = { ...kept, data: kept.data.map((value, at) => at === 0 ? (value + 8) & 0xff : value) };
		expect(compareImages(kept, near, { channel: 8, pixels: 0 }).matches).toBe(true);
		const far = { ...kept, data: kept.data.map((value, at) => at === 0 ? (value + 9) & 0xff : value) };
		expect(compareImages(kept, far, { channel: 8, pixels: 0 })).toMatchObject({ matches: false, changed: 1, reason: "1 pixel changed, more than the 0 allowed" });
	});

	test("changed pixels up to the allowed count match, and each is magenta in the difference", () => {
		const changed = (count: number) => ({ ...kept, data: kept.data.map((value, at) => at < count * 4 ? 255 - value : value) });
		expect(compareImages(kept, changed(1), tolerance)).toMatchObject({ matches: true, changed: 1 });
		const two = compareImages(kept, changed(2), tolerance);
		expect(two).toMatchObject({ matches: false, changed: 2 });
		expect([...two.difference.data.slice(0, 8)]).toEqual([255, 0, 255, 255, 255, 0, 255, 255]);
	});

	test("images of another size never match, and the difference is the current image", () => {
		const wider = sample(5, 3);
		expect(compareImages(kept, wider, tolerance)).toEqual({ matches: false, changed: 15, difference: wider, reason: "it is 5 by 3, and the kept image 4 by 3" });
	});
});
