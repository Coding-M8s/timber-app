import { afterEach, describe, expect, test } from "bun:test";
import { CANNOT_MAKE_JPEG, CANNOT_OPEN_HEIC, LONGEST_SIDE, type Opened, type PhotoBrowser, browserPhoto, fittedSize, isHeic, jpegName, preparedFile } from "../src/phone/photo";

/** An iPhone's HEIC photo for an agent (issue 866): found by its brand, drawn again as a JPEG by the phone's browser. */

/** The first bytes of an ISO media file: a box size, `ftyp`, and the major brand. */
const header = (brand: string): Uint8Array<ArrayBuffer> => Uint8Array.from([0, 0, 0, 24, ...Buffer.from("ftyp"), ...Buffer.from(brand), 0, 0, 0, 0, 0, 0, 0, 0]);

describe("telling a HEIC by its brand", () => {
	test("every HEIC and HEIF brand counts, whatever the file is called", () => {
		for (const brand of ["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]) expect(isHeic(header(brand))).toBe(true);
	});

	test("AVIF, a JPEG, a PNG, a short file, and an ftyp of another brand do not", () => {
		expect(isHeic(header("avif"))).toBe(false);
		expect(isHeic(header("isom"))).toBe(false);
		expect(isHeic(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]))).toBe(false);
		expect(isHeic(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13]))).toBe(false);
		expect(isHeic(header("heic").slice(0, 11))).toBe(false);
		expect(isHeic(new Uint8Array())).toBe(false);
	});
});

describe("the JPEG's size and name", () => {
	test("a photo that fits keeps its size; a larger one is scaled so its longest side is 4096", () => {
		expect(fittedSize(3000, 4000)).toEqual({ width: 3000, height: 4000 });
		expect(fittedSize(4096, 100)).toEqual({ width: 4096, height: 100 });
		expect(fittedSize(8192, 6144)).toEqual({ width: LONGEST_SIDE, height: 3072 });
		expect(fittedSize(3024, 12000)).toEqual({ width: 1032, height: LONGEST_SIDE });
		expect(fittedSize(20000, 1)).toEqual({ width: LONGEST_SIDE, height: 1 });
	});

	test("the name ends in .jpg, in place of the old extension", () => {
		expect(jpegName("IMG_0001.HEIC")).toBe("IMG_0001.jpg");
		expect(jpegName("a.b.heic")).toBe("a.b.jpg");
		expect(jpegName("photo")).toBe("photo.jpg");
		expect(jpegName(".heic")).toBe(".heic.jpg");
	});
});

/** A browser that opens a picture of the given size, and counts what it was asked. */
function fakeBrowser(options: { opens?: boolean; width?: number; height?: number; jpeg?: Blob | null } = {}) {
	const seen = { drew: [] as number[][], released: 0, opened: 0 };
	const browser: PhotoBrowser = {
		async open() {
			seen.opened += 1;
			if (options.opens === false) return null;
			const opened: Opened = { width: options.width ?? 4000, height: options.height ?? 3000, release: () => void (seen.released += 1) };
			return opened;
		},
		async jpeg(_opened, width, height) {
			seen.drew.push([width, height]);
			return options.jpeg === undefined ? new Blob([Uint8Array.from([0xff, 0xd8, 0xff])]) : options.jpeg;
		},
	};
	return { browser, seen };
}

const heic = () => new File([header("heic")], "IMG_0001.HEIC", { type: "image/heic", lastModified: 5 });

describe("preparing a file for upload", () => {
	test("a file that is not a HEIC goes as it is, and the browser is not asked", async () => {
		const fake = fakeBrowser();
		const png = new File([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13])], "a.png", { type: "image/png" });
		expect(await preparedFile(png, fake.browser)).toBe(png);
		expect(fake.seen.opened).toBe(0);
	});

	test("a HEIC by its bytes, even when called .jpg, becomes a .jpg of image/jpeg at the size to draw, and the picture is released", async () => {
		const fake = fakeBrowser({ width: 8192, height: 4096 });
		const disguised = new File([header("mif1")], "photo.jpg", { type: "image/jpeg" });
		const converted = await preparedFile(disguised, fake.browser);
		expect(converted.name).toBe("photo.jpg");
		expect(converted.type).toBe("image/jpeg");
		expect(converted).not.toBe(disguised);
		expect(fake.seen.drew).toEqual([[4096, 2048]]);
		expect(fake.seen.released).toBe(1);
		const named = await preparedFile(heic(), fake.browser);
		expect(named.name).toBe("IMG_0001.jpg");
		expect(named.lastModified).toBe(5);
	});

	test("a browser that cannot open it throws what to do, and a canvas that gives nothing throws its own message and still releases", async () => {
		await expect(preparedFile(heic(), fakeBrowser({ opens: false }).browser)).rejects.toThrow(CANNOT_OPEN_HEIC);
		expect(CANNOT_OPEN_HEIC).toContain("Safari");
		const empty = fakeBrowser({ jpeg: null });
		await expect(preparedFile(heic(), empty.browser)).rejects.toThrow(CANNOT_MAKE_JPEG);
		expect(empty.seen.released).toBe(1);
	});

	test("a browser that throws while opening is the same as one that cannot", async () => {
		const throwing: PhotoBrowser = { open: () => Promise.reject(new Error("decode")), jpeg: async () => null };
		await expect(preparedFile(heic(), throwing)).rejects.toThrow(CANNOT_OPEN_HEIC);
	});
});

/** The page's own opening and drawing, with stand-ins for the browser's parts. The real ones run in ./phone-attachments-browser.test.ts. */
describe("the browser's own opening and drawing", () => {
	const names = ["createImageBitmap", "Image", "document"] as const;
	const before = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
	afterEach(() => {
		for (const [name, had] of before) {
			if (had === undefined) Reflect.deleteProperty(globalThis, name);
			else Object.defineProperty(globalThis, name, had);
		}
	});
	const stand = (name: (typeof names)[number], value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

	/** An image element that decodes to this size, or fails with none. Answers the addresses it was given. */
	function image(size: { width: number; height: number } | null): string[] {
		const sources: string[] = [];
		stand("Image", class {
			naturalWidth = size?.width ?? 0;
			naturalHeight = size?.height ?? 0;
			set src(address: string) {
				sources.push(address);
			}
			async decode() {
				if (size === null) throw new Error("cannot decode");
			}
		});
		return sources;
	}

	/** A canvas that encodes to `blob`, or has no context to draw with. */
	function canvas(blob: Blob | null, context = true) {
		const drew: unknown[][] = [];
		const made = { width: 0, height: 0, getContext: () => context ? { drawImage: (...given: unknown[]) => drew.push(given) } : null, toBlob: (done: (blob: Blob | null) => void, ...how: unknown[]) => { drew.push(how); done(blob); } };
		stand("document", { createElement: () => made });
		return { made, drew };
	}

	test("a bitmap turned upright is used when the browser makes one, and closed when done", async () => {
		const asked: unknown[] = [];
		let closed = 0;
		stand("createImageBitmap", async (_: Blob, options: unknown) => {
			asked.push(options);
			return { width: 30, height: 40, close: () => { closed += 1; } };
		});
		const opened = await browserPhoto().open(heic());
		expect(opened).toMatchObject({ width: 30, height: 40 });
		expect(asked).toEqual([{ imageOrientation: "from-image" }]);
		opened!.release();
		expect(closed).toBe(1);
	});

	test("with no bitmap, or one that fails, an image element opens it and lets its address go", async () => {
		for (const bitmap of [undefined, async () => { throw new Error("no HEIC"); }]) {
			stand("createImageBitmap", bitmap);
			const sources = image({ width: 50, height: 60 });
			const opened = await browserPhoto().open(heic());
			expect(opened).toMatchObject({ width: 50, height: 60 });
			expect(sources).toEqual([expect.stringContaining("blob:")]);
			opened!.release();
			expect(sources.at(-1)).toBe("");
		}
	});

	test("an image that fails, or has no size, is one this browser cannot open, and its address is let go", async () => {
		stand("createImageBitmap", undefined);
		for (const size of [null, { width: 0, height: 0 }, { width: 5, height: 0 }]) {
			const sources = image(size);
			expect(await browserPhoto().open(heic())).toBeNull();
			expect(sources.at(-1)).toBe("");
		}
	});

	test("the canvas draws the picture at the size asked as a JPEG, and gives its pixels back, drawn or not", async () => {
		const jpeg = new Blob(["jpeg"]);
		const picture = { width: 8, height: 4, source: "the picture", release: () => undefined };
		const { made, drew } = canvas(jpeg);
		expect(await browserPhoto().jpeg(picture, 4, 2)).toBe(jpeg);
		expect(drew).toEqual([["the picture", 0, 0, 4, 2], ["image/jpeg", 0.9]]);
		expect([made.width, made.height]).toEqual([0, 0]);
		const bare = canvas(jpeg, false);
		expect(await browserPhoto().jpeg(picture, 4, 2)).toBeNull();
		expect([bare.made.width, bare.made.height]).toEqual([0, 0]);
	});
});
