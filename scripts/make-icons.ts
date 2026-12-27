/**
 * Makes the app icons in icons/ from the Timber logo. Run it with
 * `bun run icons` after the logo changes, and commit what it writes.
 *
 * It needs ImageMagick 7 (`magick`) on the PATH. The logo is 256 pixels
 * square, so every larger size is scaled up from it and looks soft. Replace
 * the logo with a larger one and run this again to sharpen them.
 */
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const logo = join(root, "src/mainview/assets/logo.png");
const icons = join(root, "icons");
const iconset = join(icons, "icon.iconset");
/** The phone page's home screen icons, served with the page. Not under icons/, which is emptied first. */
const phoneIcons = join(root, "src/phone/public");
/** Timber Dark's app background (bgApp in src/shared/builtin-themes.ts), behind the phone icons that must be opaque. */
const PHONE_BACKGROUND = "#0e0e10";
/** The logo's share of a maskable icon: a phone may crop the outer fifth, so it sits inside the middle 80%. */
const MASKABLE_LOGO = 0.6;

/** The size of the Linux icon, used for the menu entry, the window, and the taskbar. */
const LINUX_SIZE = 512;
/** The sizes inside the Windows icon. 256 is the largest an ICO file holds. */
const WINDOWS_SIZES = [16, 24, 32, 48, 64, 128, 256];
/** The sizes macOS asks for in an iconset. Each also comes at twice the pixels. */
const MAC_SIZES = [16, 32, 128, 256, 512];
/**
 * The logo's share of a macOS icon. Icons beside it in the Dock leave a
 * transparent margin, and 824 of 1024 pixels is the share Notes uses
 * (issue 1055). Linux, Windows, and the phone icons stay full size.
 */
const MAC_LOGO = 824 / 1024;

async function magick(...parameters: string[]): Promise<void> {
	const child = Bun.spawn(["magick", ...parameters], { stdout: "inherit", stderr: "inherit" });
	if (await child.exited !== 0) throw new Error(`magick ${parameters.join(" ")} failed`);
}

function scaled(size: number, target: string): Promise<void> {
	return magick(logo, "-filter", "Lanczos", "-resize", `${size}x${size}`, "-strip", target);
}

/** The logo at `inner` pixels in the middle of an opaque square of `size`. */
function onBackground(size: number, inner: number, target: string): Promise<void> {
	return magick(logo, "-filter", "Lanczos", "-resize", `${inner}x${inner}`, "-background", PHONE_BACKGROUND, "-gravity", "center", "-extent", `${size}x${size}`, "-alpha", "remove", "-alpha", "off", "-strip", target);
}

/** The logo at about 80% of `size`, centered on a transparent square of `size`. */
function macIcon(size: number, target: string): Promise<void> {
	const inner = Math.round(size * MAC_LOGO);
	return magick(logo, "-filter", "Lanczos", "-resize", `${inner}x${inner}`, "-background", "none", "-gravity", "center", "-extent", `${size}x${size}`, "-strip", target);
}

await rm(icons, { recursive: true, force: true });
await mkdir(iconset, { recursive: true });

await scaled(LINUX_SIZE, join(icons, "icon.png"));
await magick(logo, "-define", `icon:auto-resize=${WINDOWS_SIZES.toReversed().join(",")}`, join(icons, "icon.ico"));
for (const size of MAC_SIZES) {
	await macIcon(size, join(iconset, `icon_${size}x${size}.png`));
	await macIcon(size * 2, join(iconset, `icon_${size}x${size}@2x.png`));
}
await mkdir(phoneIcons, { recursive: true });
await scaled(192, join(phoneIcons, "icon-192.png"));
await scaled(512, join(phoneIcons, "icon-512.png"));
await onBackground(512, Math.round(512 * MASKABLE_LOGO), join(phoneIcons, "icon-maskable-512.png"));
await onBackground(180, 180, join(phoneIcons, "apple-touch-icon.png"));
console.log(`Wrote the icons to ${icons}`);
