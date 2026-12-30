// Electrobun's postBuild hook (electrobun.config.ts), which takes one script.
//
// On macOS it signs the app's main process again, ad hoc, under the app's own
// identifier. macOS lets a process show notifications only when the identifier
// in its signature is its bundle's, and Bun's own signature has another, so
// without this every notification is refused. It needs no certificate. See
// docs/architecture.md, "Desktop notifications and sounds".
//
// On Linux it puts scripts/linux-launcher.sh, which the build copied into the
// app, in the launcher's place, so that a missing library is said in a window.
// See docs/architecture.md, "A library missing at launch".
//
// It imports nothing of the repository: Electrobun runs a transpiled copy.
import { spawnSync } from "node:child_process";
import { chmodSync, closeSync, existsSync, openSync, readSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";

function required(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`${name} is not set. Electrobun sets it when it runs this hook.`);
	return value;
}

/** Whether the file there is a compiled program, not a script. */
function isElf(path: string): boolean {
	if (!existsSync(path)) return false;
	const file = openSync(path, "r");
	try {
		const start = Buffer.alloc(4);
		readSync(file, start, 0, 4, 0);
		return start.equals(Buffer.from("\x7fELF", "latin1"));
	} finally {
		closeSync(file);
	}
}

/**
 * A build folder may be used again, with the script already in place: only a
 * compiled launcher is moved aside, so the script never ends up starting itself.
 */
function wrapLauncher(app: string): void {
	const launcher = join(app, "bin", "launcher");
	const native = join(app, "bin", "launcher-native");
	if (isElf(launcher)) renameSync(launcher, native);
	else if (!isElf(native)) throw new Error(`No native launcher in ${join(app, "bin")}`);
	renameSync(join(app, "Resources", "app", "linux-launcher.sh"), launcher);
	chmodSync(launcher, 0o755);
}

if (process.env.ELECTROBUN_OS === "linux") {
	const folder = required("ELECTROBUN_BUILD_DIR");
	const apps = readdirSync(folder)
		.map(name => join(folder, name))
		.filter(app => existsSync(join(app, "bin", "launcher")));
	if (apps.length === 0) throw new Error(`No app with a launcher in ${folder}`);
	for (const app of apps) wrapLauncher(app);
}

if (process.env.ELECTROBUN_OS === "macos") {
	const folder = required("ELECTROBUN_BUILD_DIR");
	const identifier = required("ELECTROBUN_APP_IDENTIFIER");
	const programs = readdirSync(folder)
		.filter(name => name.endsWith(".app"))
		.map(name => join(folder, name, "Contents", "MacOS", "bun"))
		.filter(path => existsSync(path));
	if (programs.length === 0) throw new Error(`No app with a main process in ${folder}`);
	for (const program of programs) {
		const signed = spawnSync("codesign", ["--force", "--sign", "-", "--identifier", identifier, program], { encoding: "utf8" });
		if (signed.status !== 0) throw new Error(`Could not sign ${program}: ${signed.stderr || signed.error?.message}`);
		console.log(`Signed the main process as ${identifier}`);
	}
}
