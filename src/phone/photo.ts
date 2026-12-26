/**
 * An iPhone's photo for an agent (issue 866, see docs/phone.md). Agents open a JPEG or a PNG but not a HEIC, which is
 * what an iPhone saves by default, so a HEIC is opened by the phone's own browser and drawn again as a JPEG before it
 * is sent. A browser that cannot open it says what to do instead; the file is never sent as it was.
 */

/** The longest side of the JPEG, in pixels. An iPhone's canvas holds about 16 million pixels, so a larger photo would draw blank. */
export const LONGEST_SIDE = 4096;

/** How much of the picture the JPEG keeps: high, since an agent reads the picture, and the file stays far smaller than the HEIC's limit. */
const JPEG_QUALITY = 0.9;

/**
 * The `ftyp` brands of a HEIC or HEIF photo: the HEVC ones, and `mif1` and `msf1`, which a photo may carry as its
 * main brand. AVIF is `avif` and is not here: a browser opens it itself and an agent reads it as it is.
 */
const HEIC_BRANDS: ReadonlySet<string> = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]);

/** How many bytes of the file tell its brand: four of size, `ftyp`, and four of brand. */
export const BRAND_BYTES = 12;

const ascii = (bytes: Uint8Array, from: number, to: number): string => String.fromCharCode(...bytes.slice(from, to));

/** Whether these first bytes are an ISO media file whose main brand is a HEIC's. The file's name and type are not asked: a phone may call it anything. */
export function isHeic(first: Uint8Array): boolean {
	return first.length >= BRAND_BYTES && ascii(first, 4, 8) === "ftyp" && HEIC_BRANDS.has(ascii(first, 8, 12));
}

/** The size to draw at: the photo's own when its longest side fits, else scaled down to `side`, never to nothing. */
export function fittedSize(width: number, height: number, side = LONGEST_SIDE): { width: number; height: number } {
	const longest = Math.max(width, height);
	if (longest <= side) return { width, height };
	const scale = side / longest;
	return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The name with its extension made `.jpg`, as a converted photo is called; a name with none gets one. */
export function jpegName(name: string): string {
	const dot = name.lastIndexOf(".");
	return `${dot > 0 ? name.slice(0, dot) : name}.jpg`;
}

export const CANNOT_OPEN_HEIC = "This browser cannot open HEIC photos. Attach it as a JPEG, or open Timber in Safari on an iPhone.";
export const CANNOT_MAKE_JPEG = "This phone could not turn the photo into a JPEG. Try a smaller photo, or share it as a JPEG and attach that.";

/** A picture the browser opened, with its orientation already applied to `width` and `height`. */
export interface Opened {
	width: number;
	height: number;
	/** Give back the memory the picture holds. */
	release(): void;
}

/** What the page's browser does for a photo, apart so tests can stand in for it. */
export interface PhotoBrowser {
	/** Open the file as a picture, turned upright by its orientation; null when this browser cannot read it. */
	open(file: Blob): Promise<Opened | null>;
	/** Draw the picture at `width` by `height` and encode a JPEG; null when the browser could not. Releases the canvas it used. */
	jpeg(opened: Opened, width: number, height: number, quality?: number): Promise<Blob | null>;
}

/** The file as a JPEG when it is a HEIC, else as it was. Throws a clear message when this browser cannot convert it. */
export async function preparedFile(file: File, browser: PhotoBrowser = browserPhoto()): Promise<File> {
	const first = new Uint8Array(await file.slice(0, BRAND_BYTES).arrayBuffer());
	if (!isHeic(first)) return file;
	const opened = await browser.open(file).catch(() => null);
	if (opened === null) throw new Error(CANNOT_OPEN_HEIC);
	try {
		const size = fittedSize(opened.width, opened.height);
		const blob = await browser.jpeg(opened, size.width, size.height).catch(() => null);
		if (blob === null) throw new Error(CANNOT_MAKE_JPEG);
		return new File([blob], jpegName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
	} finally {
		opened.release();
	}
}

/** A problem report's screenshot (issue 1188): read by a person, so small enough to wait on the phone and still sharp. */
const SCREENSHOT_SIDE = 1600;
const SCREENSHOT_QUALITY = 0.8;

export const CANNOT_OPEN_PICTURE = "This browser cannot open that picture. Pick a screenshot.";

/** The picture as a small JPEG, whatever it was. Throws a clear message when this browser cannot make one. */
export async function screenshotJpeg(file: Blob, browser: PhotoBrowser = browserPhoto()): Promise<Blob> {
	const opened = await browser.open(file).catch(() => null);
	if (opened === null) throw new Error(CANNOT_OPEN_PICTURE);
	try {
		const { width, height } = fittedSize(opened.width, opened.height, SCREENSHOT_SIDE);
		const blob = await browser.jpeg(opened, width, height, SCREENSHOT_QUALITY).catch(() => null);
		if (blob === null) throw new Error(CANNOT_MAKE_JPEG);
		return blob;
	} finally {
		opened.release();
	}
}

/** The browser's own: an image bitmap turned upright, else an image element, drawn on a canvas. */
export function browserPhoto(): PhotoBrowser {
	return { open: openInBrowser, jpeg: drawJpeg };
}

type Drawable = Opened & { source: CanvasImageSource };

/** Safari opens a HEIC in an image element but not always as a bitmap, so the second way follows the first. */
const openInBrowser = async (file: Blob): Promise<Opened | null> => await openBitmap(file) ?? openImage(file);

async function openBitmap(file: Blob): Promise<Drawable | null> {
	if (typeof createImageBitmap !== "function") return null;
	try {
		const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
		return { width: bitmap.width, height: bitmap.height, source: bitmap, release: () => bitmap.close() };
	} catch {
		return null;
	}
}

async function openImage(file: Blob): Promise<Drawable | null> {
	const address = URL.createObjectURL(file);
	const image = new Image();
	const release = () => {
		image.src = "";
		URL.revokeObjectURL(address);
	};
	try {
		image.src = address;
		await image.decode();
		if (image.naturalWidth > 0 && image.naturalHeight > 0) return { width: image.naturalWidth, height: image.naturalHeight, source: image, release };
	} catch {
		// This browser cannot read the file.
	}
	release();
	return null;
}

async function drawJpeg(opened: Opened, width: number, height: number, quality = JPEG_QUALITY): Promise<Blob | null> {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	try {
		const context = canvas.getContext("2d");
		if (context === null) return null;
		context.drawImage((opened as Drawable).source, 0, 0, width, height);
		return await new Promise<Blob | null>(done => canvas.toBlob(done, "image/jpeg", quality));
	} finally {
		// A canvas keeps its pixels until it is resized: iOS counts them against the page.
		canvas.width = 0;
		canvas.height = 0;
	}
}
