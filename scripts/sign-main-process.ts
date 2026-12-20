// Electrobun's postBuild hook (electrobun.config.ts). On macOS it signs the
// app's main process again, ad hoc, under the app's own identifier. macOS
// lets a process show notifications only when the identifier in its signature
// is its bundle's, and Bun's own signature has another, so without this every
// notification is refused. It needs no certificate. See docs/architecture.md,
// "Desktop notifications and sounds".
//
// It imports nothing of the repository: Electrobun runs a transpiled copy.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

function required(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`${name} is not set. Electrobun sets it when it runs this hook.`);
	return value;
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
