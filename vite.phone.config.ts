import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { fileIcons } from "./vite.file-icons.ts";

/**
 * The phone page (src/phone, see docs/phone.md), a second build beside the
 * desktop interface's. The desktop build empties dist/, so this one writes to
 * dist-phone/, which electrobun.config.ts copies into the app as views/phone,
 * where the phone bridge serves it.
 *
 * Each build gets its own id: the version from package.json and the time of
 * the build. The page carries it as __PHONE_BUILD__ and says it in hello; the
 * bridge reads it from phone-build.json beside the page, so a phone left open
 * across a desktop update learns that its page is old and reloads.
 *
 * The service worker (src/phone/sw.ts) is built beside the page as sw.js.
 */
const projectRoot = import.meta.dirname;
const { version } = JSON.parse(readFileSync(resolve(projectRoot, "package.json"), "utf8")) as { version: string };
const build = `${version}+${Date.now().toString(36)}`;

function phoneBuild(): Plugin {
	return {
		name: "timber-phone-build",
		generateBundle() {
			this.emitFile({ type: "asset", fileName: "phone-build.json", source: `${JSON.stringify({ build })}\n` });
		},
	};
}

export default defineConfig(({ command }) => ({
	plugins: [react(), phoneBuild(), fileIcons()],
	root: resolve(projectRoot, "src/phone"),
	base: "./",
	// The dev server (`bun run dev:phone`) opens in the demo; a build never does.
	define: { __PHONE_BUILD__: JSON.stringify(build), __PHONE_DEMO__: JSON.stringify(command === "serve") },
	build: {
		outDir: resolve(projectRoot, "dist-phone"),
		emptyOutDir: true,
		// A phone loads the page over the network: what its first screen does not need is loaded later
		// (src/phone/later-screens.ts and the demo). The limit, in kB, sits a little above the largest chunk. It says
		// nothing of the first load as a whole, which is several chunks. When it trips, look at what grew before
		// raising it.
		chunkSizeWarningLimit: 700,
		rollupOptions: {
			// The service worker (issue 460) is a second entry: sw.js at the page's root, so its scope is the page's, and
			// nothing hashed, since a phone looks for it by that name. Nothing in the page imports it, so it stands alone.
			input: { index: resolve(projectRoot, "src/phone/index.html"), sw: resolve(projectRoot, "src/phone/sw.ts") },
			output: {
				entryFileNames: chunk => (chunk.name === "sw" ? "sw.js" : "assets/[name]-[hash].js"),
			},
		},
	},
}));
