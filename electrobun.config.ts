import type { ElectrobunConfig } from "electrobun";
import { fileURLToPath } from "node:url";
import { APP_DESCRIPTION, APP_IDENTIFIER, APP_NAME, APP_VERSION } from "./src/shared/app-info";
import { TIMBER_PIN } from "./src/shared/timber-pin";
import { REQUIRE_BUNDLED_TIMBER_VARIABLE, bundledTimberCopy } from "./scripts/bundled-timber-copy";
import { speechEngineCopy } from "./scripts/speech-engine-copy";

/** The repository, named outright because Electrobun reads this file from a folder of its own. */
const root = fileURLToPath(new URL(".", import.meta.url));

/** Set by the release workflow, so a release never goes out without its Timber or its speech engine. */
const release = process.env[REQUIRE_BUNDLED_TIMBER_VARIABLE] === "1";

/**
 * On Windows, node-pty and the ConPTY it ships run the terminal sessions
 * (src/bun/pseudo-terminal.ts). The main process requires it at run time, so
 * only what Windows needs is copied beside the bundle, where that require
 * finds it: its JavaScript, and the prebuilt files for this machine's
 * architecture without their debug symbols.
 */
const NODE_PTY = "node_modules/node-pty";
const PREBUILT = `prebuilds/win32-${process.arch}`;
const nodePty: Record<string, string> = process.platform !== "win32" ? {} : Object.fromEntries(
	["package.json", "lib", `${PREBUILT}/conpty.node`, `${PREBUILT}/conpty_console_list.node`, `${PREBUILT}/conpty`]
		.map(path => [`${NODE_PTY}/${path}`, `bun/${NODE_PTY}/${path}`]),
);

/**
 * The pinned Timber, with its license and notices, goes into the app as
 * `timber`, beside the main process's `bun` folder, where
 * `bundledTimberFolder` (src/bun/timber.ts) looks. `bun run build` fetches
 * and checks it first (scripts/fetch-timber.ts), and stops when a checksum
 * does not match. A development build that never fetched it has none, and
 * uses the timber on PATH; a release build sets
 * TIMBER_APP_REQUIRE_BUNDLED_TIMBER, which makes a missing one an error.
 * Only the folder of the pinned version counts, so one left from an earlier
 * pin is never copied.
 */
const timber = bundledTimberCopy(
	TIMBER_PIN,
	root,
	process.platform,
	process.arch,
	release,
);

/** On Linux, what the menu entry starts, which the postBuild hook moves into place (scripts/post-build.ts). */
const linuxLauncher: Record<string, string> = process.platform !== "linux" ? {} : { "scripts/linux-launcher.sh": "linux-launcher.sh" };

export default {
	app: {
		name: APP_NAME,
		// Final. It names the install folder and where updates look, so it must not change after a release.
		identifier: APP_IDENTIFIER,
		// Written once, in package.json.
		version: APP_VERSION,
		description: APP_DESCRIPTION,
		// timber://review links open the app on a branch's review (issue 676; src/bun/review-link-inbox.ts).
		// Electrobun registers URL schemes on macOS only, and only for an app in /Applications.
		urlSchemes: ["timber"],
	},
	build: {
		mainProcess: "bun",
		bun: {
			entrypoint: "src/bun/index.ts",
		},
		// Vite builds the interface into dist/, and Electrobun copies it into the bundle.
		copy: {
			"dist/index.html": "views/mainview/index.html",
			"dist/assets": "views/mainview/assets",
			// The phone page, which the phone bridge serves when Let phones connect is on (see docs/phone.md).
			"dist-phone": "views/phone",
			// The session host that keeps sessions running after the app quits, beside the main process's bundle, where
			// hostScriptPath (src/bun/kept-sessions.ts) looks. `bun run build:host` makes it.
			"dist-host/session-host.js": "bun/session-host.js",
			// The program that turns a recorded clip into words, and its engine (see src/bun/speech-worker.ts). The model
			// is downloaded when the person asks for it, and never comes with the app.
			"dist-host/speech-worker.js": "bun/speech-worker.js",
			// The merge of a conflicted file of a landing, run beside the main process (src/bun/landing-merge.ts).
			"dist-host/landing-merge-worker.js": "bun/landing-merge-worker.js",
			...speechEngineCopy(root, process.platform, process.arch, release),
			// The licenses of the bundled fonts, the logo, and the recorded sounds travel with every build.
			licenses: "licenses",
			// The recorded sounds that come with the app, beside the main process's bun folder, where
			// bundledSoundsFolder (src/bun/sounds.ts) looks.
			sounds: "sounds",
			...nodePty,
			...linuxLauncher,
			...timber,
		},
		// Vite output changes on every interface build. Hot reload handles the view.
		watchIgnore: ["dist/**", "dist-phone/**", "dist-host/**"],
		// Made from the logo by `bun run icons`.
		mac: { bundleCEF: false, icons: "icons/icon.iconset" },
		linux: { bundleCEF: false, icon: "icons/icon.png" },
		win: { bundleCEF: false, icon: "icons/icon.ico" },
	},
	// macOS signs the main process, without which the system refuses every notification of the app.
	// Linux puts the launcher that checks the libraries in place.
	scripts: { postBuild: "./scripts/post-build.ts" },
	release: {
		// Where an installed app looks for updates: the files of the newest published, non-prerelease GitHub release,
		// which the release workflow attaches. Drafts are not seen. See docs/releasing.md.
		baseUrl: "https://github.com/Coding-M8s/timber-app/releases/latest/download",
		// Every update downloads the whole bundle. Patches against the previous release can come later.
		generatePatch: false,
	},
} satisfies ElectrobunConfig;
