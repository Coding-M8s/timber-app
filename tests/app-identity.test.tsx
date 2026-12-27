import type { TimberSource } from "../src/shared/model";
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { ABOUT_LICENSES, ABOUT_LICENSES_TEXT, aboutRows } from "../src/mainview/about-format";
import { BUNDLED_SOUND_FILES } from "../src/bun/sounds";
import { UNSUPPORTED_REVIEW_MESSAGE } from "../src/shared/review-artifact";
import { AboutSectionView } from "../src/mainview/components/settings/AboutSection";
import { KeyPlacesView } from "../src/mainview/components/settings/KeyPlacesPanel";
import { createMockEngine, sampleTimberStatuses } from "../src/mainview/engine/mock";
import { SETTINGS_SECTION_LABELS, TIMBER_SETTINGS_SECTIONS } from "../src/mainview/shell";
import { SETTINGS_SECTIONS } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { APP_DESCRIPTION, APP_IDENTIFIER, APP_NAME, APP_VERSION } from "../src/shared/app-info";
import { desktopStyles } from "./support/desktop-styles";

const root = resolve(import.meta.dirname, "..");
const at = (...parts: string[]) => resolve(root, ...parts);
const text = (...parts: string[]) => readFileSync(at(...parts), "utf8");

/** The width and height a PNG file states in its header. */
function pngSize(file: string): { width: number; height: number } {
	const bytes = readFileSync(file);
	expect(bytes.subarray(1, 4).toString("latin1")).toBe("PNG");
	return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** A PNG's pixels as alpha, for the one check that the macOS icons leave a margin. Handles the RGBA and palette files the icon script writes. */
function pngAlpha(file: string): { width: number; height: number; alpha: (x: number, y: number) => number } {
	const bytes = readFileSync(file);
	expect(bytes.subarray(1, 4).toString("latin1")).toBe("PNG");
	const width = bytes.readUInt32BE(16);
	const height = bytes.readUInt32BE(20);
	const depth = bytes[24]!;
	const color = bytes[25]!;
	expect(depth).toBe(8);
	expect(bytes[28]).toBe(0);
	let transparency: Buffer | null = null;
	const parts: Buffer[] = [];
	for (let at = 8; at < bytes.length; ) {
		const length = bytes.readUInt32BE(at);
		const type = bytes.subarray(at + 4, at + 8).toString("latin1");
		const chunk = bytes.subarray(at + 8, at + 8 + length);
		if (type === "tRNS") transparency = chunk;
		if (type === "IDAT") parts.push(chunk);
		if (type === "IEND") break;
		at += 12 + length;
	}
	const channels = color === 6 ? 4 : color === 3 ? 1 : 0;
	expect(channels).toBeGreaterThan(0);
	const raw = inflateSync(Buffer.concat(parts));
	const stride = width * channels;
	const pixels = Buffer.alloc(height * stride);
	for (let y = 0; y < height; y++) {
		const filter = raw[y * (stride + 1)]!;
		const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
		for (let x = 0; x < stride; x++) {
			const left = x >= channels ? pixels[y * stride + x - channels]! : 0;
			const up = y > 0 ? pixels[(y - 1) * stride + x]! : 0;
			const upLeft = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels]! : 0;
			const value = row[x]!;
			const restored = filter === 0 ? value
				: filter === 1 ? value + left
				: filter === 2 ? value + up
				: filter === 3 ? value + Math.floor((left + up) / 2)
				: value + paeth(left, up, upLeft);
			pixels[y * stride + x] = restored & 255;
		}
	}
	return {
		width,
		height,
		alpha: (x, y) => {
			if (color === 6) return pixels[(y * width + x) * 4 + 3]!;
			const index = pixels[y * width + x]!;
			return transparency !== null && index < transparency.length ? transparency[index]! : 255;
		},
	};
}

function paeth(left: number, up: number, upLeft: number): number {
	const estimate = left + up - upLeft;
	const fromLeft = Math.abs(estimate - left);
	const fromUp = Math.abs(estimate - up);
	const fromUpLeft = Math.abs(estimate - upLeft);
	return fromLeft <= fromUp && fromLeft <= fromUpLeft ? left : fromUp <= fromUpLeft ? up : upLeft;
}

/** The width and height of the pixels that are not transparent, and where that box starts. */
function opaqueBox(file: string): { width: number; height: number; left: number; top: number; canvas: number } {
	const image = pngAlpha(file);
	let left = image.width;
	let top = image.height;
	let right = -1;
	let bottom = -1;
	for (let y = 0; y < image.height; y++) {
		for (let x = 0; x < image.width; x++) {
			if (image.alpha(x, y) < 128) continue;
			if (x < left) left = x;
			if (y < top) top = y;
			if (x > right) right = x;
			if (y > bottom) bottom = y;
		}
	}
	return { width: right - left + 1, height: bottom - top + 1, left, top, canvas: image.width };
}

/** The sizes of the pictures inside an ICO file. A zero stands for 256. */
function icoSizes(file: string): number[] {
	const bytes = readFileSync(file);
	expect([bytes.readUInt16LE(0), bytes.readUInt16LE(2)]).toEqual([0, 1]);
	const count = bytes.readUInt16LE(4);
	return Array.from({ length: count }, (_, index) => bytes.readUInt8(6 + index * 16) || 256).sort((left, right) => left - right);
}

interface BuildConfig {
	app: { name: string; identifier: string; version: string; description?: string };
	build: {
		copy: Record<string, string>;
		mac: { icons?: string };
		linux: { icon?: string };
		win: { icon?: string };
	};
}

// A path made at run time, so the default type check does not need the Electrobun SDK that the file names.
const config = (await import(at("electrobun.config.ts")) as { default: BuildConfig }).default;

describe("the app's identity", () => {
	test("the identifier is the final one, and the build uses it", () => {
		expect(APP_IDENTIFIER).toBe("com.codingm8s.timber-app");
		expect(config.app.identifier).toBe(APP_IDENTIFIER);
	});

	test("the window, the taskbar, and the installer are all named Timber", () => {
		expect(APP_NAME).toBe("Timber");
		expect(config.app.name).toBe("Timber");
		expect(text("src/mainview/index.html")).toContain("<title>Timber</title>");
		expect(text("src/bun/index.ts")).toContain("title: APP_NAME,");
	});

	test("the version is written once, in package.json", () => {
		const manifest = JSON.parse(text("package.json")) as { version: string };
		expect(APP_VERSION).toBe(manifest.version);
		expect(config.app.version).toBe(manifest.version);
		expect(text("electrobun.config.ts")).not.toContain(`"${manifest.version}"`);
	});

	test("menus get a description that differs from the name", () => {
		expect(config.app.description).toBe(APP_DESCRIPTION);
		expect(APP_DESCRIPTION).not.toBe(APP_NAME);
	});
});

describe("the app icons", () => {
	test("Linux gets a 512 pixel PNG", () => {
		expect(config.build.linux.icon).toBe("icons/icon.png");
		expect(pngSize(at("icons/icon.png"))).toEqual({ width: 512, height: 512 });
	});

	test("Windows gets an ICO with every size from 16 to 256", () => {
		expect(config.build.win.icon).toBe("icons/icon.ico");
		expect(icoSizes(at("icons/icon.ico"))).toEqual([16, 24, 32, 48, 64, 128, 256]);
	});

	test("macOS has a full iconset prepared, each picture at the size its name says", () => {
		expect(config.build.mac.icons).toBe("icons/icon.iconset");
		const files = readdirSync(at("icons/icon.iconset")).sort();
		const expected = [16, 32, 128, 256, 512].flatMap(size => [`icon_${size}x${size}.png`, `icon_${size}x${size}@2x.png`]).sort();
		expect(files).toEqual(expected);
		for (const file of files) {
			const [, size, twice] = /^icon_(\d+)x\d+(@2x)?\.png$/.exec(file)!;
			const pixels = Number(size) * (twice ? 2 : 1);
			expect(pngSize(at("icons/icon.iconset", file))).toEqual({ width: pixels, height: pixels });
		}
	});

	test("each macOS icon leaves a transparent margin, so the logo takes about 80% of the canvas (issue 1055)", () => {
		const files = readdirSync(at("icons/icon.iconset")).sort();
		for (const file of files) {
			const box = opaqueBox(at("icons/icon.iconset", file));
			const share = box.width / box.canvas;
			expect(share).toBeGreaterThan(0.75);
			expect(share).toBeLessThan(0.86);
			// An odd leftover margin cannot split evenly, so the box may sit one and a half pixels off center.
			expect(Math.abs(box.left - (box.canvas - box.width) / 2)).toBeLessThanOrEqual(2);
			expect(Math.abs(box.top - (box.canvas - box.height) / 2)).toBeLessThanOrEqual(2);
		}
		// The Linux icon stays full size. The Dock margin is only for macOS.
		const linux = opaqueBox(at("icons/icon.png"));
		expect(linux.width).toBeGreaterThan(500);
	});
});

describe("the bundled fonts", () => {
	// Every file styles.css imports is a local one, inlined here, so an @import left over would be one from elsewhere.
	const styles = desktopStyles();
	const faces = [...styles.matchAll(/@font-face\s*\{[^}]*\}/g)].map(match => match[0]);

	test("Geist and Geist Mono each come from a file in the repository", () => {
		const families = faces.map(face => /font-family:\s*"([^"]+)"/.exec(face)?.[1]);
		expect(families).toEqual(["Geist", "Geist Mono"]);
		for (const face of faces) {
			const file = /url\("([^"]+)"\)/.exec(face)![1]!;
			const bytes = readFileSync(at("src/mainview", file));
			// Every WOFF2 file starts with these four letters.
			expect(bytes.subarray(0, 4).toString("latin1")).toBe("wOF2");
		}
	});

	test("the interface asks for the bundled faces first", () => {
		expect(styles).toMatch(/--font-ui:\s*"Geist",/);
		expect(styles).toMatch(/--font-mono:\s*"Geist Mono",/);
	});

	test("nothing in the interface is fetched from the network", () => {
		expect(styles).not.toMatch(/url\(\s*["']?(https?:)?\/\//);
		expect(styles).not.toContain("@import");
		const page = text("src/mainview/index.html");
		expect(page).not.toMatch(/<link\b/);
		expect(page).not.toMatch(/https?:\/\//);
	});
});

describe("the licenses", () => {
	test("the font license, the logo notice, and the icons' notices are in the repository and copied into every build", () => {
		expect(config.build.copy.licenses).toBe("licenses");
		expect(text("licenses/geist-fonts-OFL.txt")).toContain("SIL OPEN FONT LICENSE Version 1.1");
		expect(text("licenses/geist-fonts-OFL.txt")).toContain("Vercel");
		expect(text("licenses/timber-logo.txt")).toContain("All rights reserved.");
		expect(text("licenses/material-icon-theme.txt")).toContain("Copyright (c) 2025 Material Extensions");
		expect(text("licenses/material-icon-theme.txt")).toContain(`material-icon-theme package ${JSON.parse(text("package.json")).dependencies["material-icon-theme"]} on npm`);
		expect(text("licenses/lucide.txt")).toContain("ISC License");
		expect(text("licenses/lucide.txt")).toContain("Copyright (c) 2026 Lucide Icons and Contributors");
		expect(existsSync(at("LICENSE"))).toBe(true);
	});

	test("the recorded sounds are copied into every build, and the source and license of each are in the licenses folder", () => {
		expect(config.build.copy.sounds).toBe("sounds");
		const notice = text("licenses/sounds.txt");
		for (const file of Object.values(BUNDLED_SOUND_FILES)) expect(notice).toContain(file);
		expect(notice).toContain("https://creativecommons.org/publicdomain/zero/1.0/");
		expect(notice).toContain("https://pixabay.com/service/license-summary/");
	});
});

describe("About", () => {
	test("lists the app's version and the Timber in use, with where it was found", () => {
		expect(aboutRows("0.4.0", { known: true, status: { state: "ready", source: "path", path: "/usr/bin/timber", version: "0.1.2" } })).toEqual([
			{ label: "Timber app", value: "0.4.0", mono: true, note: null },
			{ label: "Timber", value: "0.1.2", mono: true, note: "Found on PATH: /usr/bin/timber" },
		]);
	});

	test("says when the Timber in use has no reviews, as one older than the Review tab needs", () => {
		const status = { known: true, status: { state: "ready", source: "path", path: "/usr/bin/timber", version: "0.4.0" } } as const;
		expect(aboutRows("0.4.0", status).map(row => row.label)).toEqual(["Timber app", "Timber"]);
		expect(aboutRows("0.4.0", status, true)[2]).toEqual({ label: "Reviews", value: "Not available", mono: false, note: UNSUPPORTED_REVIEW_MESSAGE });
	});

	test("says whether the Timber in use is the bundled one, the chosen one, or the override", () => {
		const note = (source: TimberSource) => aboutRows(null, { known: true, status: { state: "ready", source, path: "/t", version: "0.1.4" } })[1]!.note;
		expect(note("bundled")).toBe("Bundled with the app: /t");
		expect(note("setting")).toBe("Chosen in Settings: /t");
		expect(note("override")).toBe("From TIMBER_APP_TIMBER_PATH: /t");
		expect(aboutRows(null, { known: true, status: { state: "not-found", source: "setting", path: "/t" } })[1]).toEqual({
			label: "Timber", value: "Did not answer", mono: false, note: "Chosen in Settings: /t",
		});
	});

	test("says so when a version is not known yet, or Timber is missing, too old, or could not be looked for", () => {
		const timberRow = (...parameters: Parameters<typeof aboutRows>) => aboutRows(...parameters)[1]!;
		expect(aboutRows(null, null)[0]).toEqual({ label: "Timber app", value: "Version not known", mono: false, note: null });
		expect(timberRow(null, null).value).toBe("Looking for Timber");
		expect(timberRow(null, { known: true, status: { state: "not-found", source: "path", path: null } }).value).toBe("Not installed");
		expect(timberRow(null, { known: true, status: { state: "too-old", source: "path", path: "/usr/bin/timber", found: "0.1.0", required: "0.1.2" } })).toEqual({
			label: "Timber",
			value: "0.1.0",
			mono: true,
			note: "Too old: the app needs 0.1.2 or newer. Found on PATH: /usr/bin/timber",
		});
		expect(timberRow(null, { known: false, message: "spawn failed" })).toEqual({ label: "Timber", value: "Could not look for Timber", mono: false, note: "spawn failed" });
	});

	test("draws both versions and names the licenses of the fonts and the logo", () => {
		const markup = renderToStaticMarkup(<AboutSectionView rows={aboutRows("0.4.0", { known: true, status: sampleTimberStatuses.ready })} />);
		expect(markup).toContain(">About</h3>");
		expect(markup).toContain('<dt class="about-label">Timber app</dt>');
		expect(markup).toContain('<span class="mono">0.4.0</span>');
		expect(markup).toContain('<dt class="about-label">Timber</dt>');
		expect(markup).toContain("SIL Open Font License 1.1");
		expect(markup).toContain("all rights reserved");
	});

	test("shows Saved keys after Updates, with where each key is (issue 1154)", () => {
		const places = { folder: "/home/sam/.config/timber-app", phone: "keyring", agents: "file", slack: "unreadable" } as const;
		const markup = renderToStaticMarkup(<AboutSectionView rows={aboutRows("0.4.0", null)} updates={<p>updates</p>} keys={<KeyPlacesView places={places} />} uninstall={<p>uninstall</p>} />);
		expect([...markup.matchAll(/class="settings-group-title">([^<]+)</g)].map(match => match[1])).toEqual(["Version", "Updates", "Saved keys", "Licenses", "Uninstall"]);
		expect([...markup.matchAll(/<dt class="about-label">(Phone|Agent keys|Slack)<\/dt><dd class="about-value">([^<]+)<\/dd>/g)].map(match => [match[1], match[2]])).toEqual([
			["Phone", "In the system keyring."],
			["Agent keys", "In agent-keys.json in /home/sam/.config/timber-app, readable only by you on Linux and macOS. There is no usable system keyring, it is locked, or it did not take every key."],
			["Slack", "In the system keyring, which did not give them."],
		]);
		expect(renderToStaticMarkup(<KeyPlacesView places={null} />)).toContain("Reading where the keys are.");
		expect(renderToStaticMarkup(<KeyPlacesView places={{ ...places, phone: "none" }} />)).toContain("None saved.");
		expect(renderToStaticMarkup(<KeyPlacesView places={{ ...places, phone: "invalid" }} />)).toContain("phone.json in /home/sam/.config/timber-app cannot be read, so no key in it is used.");
		expect(renderToStaticMarkup(<KeyPlacesView places="failed" />)).toContain("Where the keys are could not be read.");
	});

	test("opens with the shared header, with no Save, then Version, Updates, Licenses, and Uninstall in that order", () => {
		const markup = renderToStaticMarkup(<AboutSectionView rows={aboutRows("0.4.0", null)} updates={<p>updates</p>} uninstall={<p>uninstall</p>} />);
		expect(markup).toMatch(/<section class="settings-section" aria-labelledby="[^"]+"><header class="settings-section-head"><h3 id="[^"]+" class="settings-section-title">About<\/h3><p class="settings-section-text">The app&#x27;s version, the Timber in use, updates, where the app keeps its keys, the licenses of what the app bundles, and uninstalling. Nothing here is saved.<\/p><\/header><div class="dialog-fields">/);
		expect([...markup.matchAll(/class="settings-group-title">([^<]+)</g)].map(match => match[1])).toEqual(["Version", "Updates", "Licenses", "Uninstall"]);
		expect(markup).toContain('<div class="settings-rows"><p>updates</p></div>');
		expect(markup).not.toContain("<form");
		expect(markup).not.toContain("Save");
	});

	test("leaves out Updates and Uninstall when there is nothing to show in them", () => {
		const markup = renderToStaticMarkup(<AboutSectionView rows={aboutRows("0.4.0", null)} />);
		expect([...markup.matchAll(/class="settings-group-title">([^<]+)</g)].map(match => match[1])).toEqual(["Version", "Licenses"]);
	});

	test("lists the licenses as a card each, with where the full texts are as the group's description", () => {
		const markup = renderToStaticMarkup(<AboutSectionView rows={aboutRows("0.4.0", null)} />);
		expect(ABOUT_LICENSES.map(license => license.name)).toEqual(["Fonts", "Themes", "Logo", "Sounds", "Bundled Timber", "Speech engine", "Speech model"]);
		expect(markup).toContain('<ul class="settings-cards" aria-label="Licenses">');
		expect(markup.match(/<li class="settings-card">/g)?.length).toBe(7);
		for (const license of ABOUT_LICENSES) {
			expect(markup).toContain(`<li class="settings-card"><div class="settings-card-fields"><div class="about-license"><p class="about-license-name">${license.name}</p><p class="about-text">${license.text.replaceAll("'", "&#x27;")}</p></div></div></li>`);
		}
		expect(markup).toContain(`class="settings-group-text">${ABOUT_LICENSES_TEXT.replaceAll("'", "&#x27;")}</p>`);
		expect(markup).not.toContain('<p class="about-text">The full texts');
	});

	test("has no subtitle of its own and no negative margin on its text", () => {
		const styles = desktopStyles();
		expect(styles).not.toContain("about-subtitle");
		const rule = /\n\.about-text \{([^}]*)\}/.exec(styles)![1]!;
		expect(rule).toContain("margin: 0;");
		expect(rule).not.toMatch(/margin:[^;]*-/);
	});

	test("is a section of Settings, among the app's own and not under Timber's", () => {
		expect(SETTINGS_SECTIONS).toContain("about");
		expect(SETTINGS_SECTION_LABELS.about).toBe("About");
		expect(TIMBER_SETTINGS_SECTIONS).not.toContain("about");
		expect(SETTINGS_SECTIONS.indexOf("about")).toBeLessThan(SETTINGS_SECTIONS.indexOf(TIMBER_SETTINGS_SECTIONS[0]!));
	});

	test("the store asks the engine for the app's version on start", async () => {
		const engine = createMockEngine();
		expect((await engine.appInfo()).version).toBe(APP_VERSION);
		const store = createAppStore(engine);
		expect(store.getState().appVersion).toBeNull();
		expect(store.getState().rendering).toBeNull();
		const stop = store.start();
		await engine.appInfo();
		await Promise.resolve();
		expect(store.getState().appVersion).toBe(APP_VERSION);
		expect(store.getState().rendering).toEqual((await engine.appInfo()).rendering);
		stop();
	});

	test("a failed answer leaves the version unknown and the app running", async () => {
		const engine = { ...createMockEngine(), appInfo: () => Promise.reject(new Error("no answer")) };
		const store = createAppStore(engine);
		const stop = store.start();
		await new Promise(resolve => setTimeout(resolve, 0));
		expect(store.getState().appVersion).toBeNull();
		stop();
	});
});
