// Builds the app as a development build and runs the desktop tests against it (issue 926; docs/architecture.md,
// "The desktop test"). Linux only for now.
//   bun scripts/test-desktop.ts [--no-build]
// The tests run under `xvfb-run` when it is installed, so no window shows; without it they need a display (DISPLAY).
// A development build is the only kind with the test control channel (src/bun/test-control.ts).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { APP_NAME } from "../src/shared/app-info";

const root = resolve(import.meta.dir, "..");
/** Each file gets an X display of its own, one after another, so no file's window covers another's. */
const TESTS = ["tests/desktop-restart.test.ts", "tests/desktop-panes.test.ts"];

function run(command: string, args: string[], environment: Record<string, string | undefined> = process.env): number {
	console.log(`$ ${[command, ...args].join(" ")}`);
	const result = spawnSync(command, args, { cwd: root, stdio: "inherit", env: environment });
	return result.status ?? 1;
}

function runOrStop(command: string, args: string[]): void {
	const status = run(command, args);
	if (status !== 0) process.exit(status);
}

if (process.platform !== "linux") {
	console.error("The desktop tests run on Linux only so far.");
	process.exit(2);
}

const began = performance.now();
if (!process.argv.includes("--no-build")) {
	runOrStop("bun", ["scripts/fetch-timber.ts"]);
	runOrStop("bunx", ["--no-install", "electrobun", "prepare"]);
	runOrStop("bunx", ["--no-install", "vite", "build"]);
	runOrStop("bun", ["run", "build:phone"]);
	runOrStop("bun", ["run", "build:host"]);
	runOrStop("bunx", ["--no-install", "electrobun", "build", "--env=dev"]);
}
const built = performance.now();

const launcher = join(root, "build", `dev-linux-${process.arch}`, `${APP_NAME}-dev`, "bin", "launcher");
if (!existsSync(launcher)) {
	console.error(`No development build at ${launcher}. Run this without --no-build.`);
	process.exit(1);
}

const xvfb = Bun.which("xvfb-run");
if (xvfb === null && !process.env.DISPLAY) {
	console.error("Neither xvfb-run nor a display (DISPLAY): install xvfb.");
	process.exit(2);
}
// A test that moves the mouse and copies runs only on a display made for it, never on the person's (tests/desktop-panes.test.ts).
const environment = { ...process.env, TIMBER_APP_DESKTOP_LAUNCHER: launcher, TIMBER_APP_DESKTOP_OWN_DISPLAY: xvfb === null ? undefined : "1" };
if (xvfb === null) {
	console.warn("No xvfb-run: tests/desktop-panes.test.ts is skipped, as it would move your mouse and replace your clipboard.");
	// In CI a skipped file must not pass as run.
	if (process.env.CI) process.exit(2);
}
const statuses = TESTS.map(file => {
	const test = ["run", "test", file];
	return xvfb === null ? run("bun", test, environment) : run(xvfb, ["--auto-servernum", "--server-args=-screen 0 1280x800x24", "bun", ...test], environment);
});
const status = statuses.find(each => each !== 0) ?? 0;
const seconds = (since: number, until: number) => ((until - since) / 1000).toFixed(1);
console.log(`Desktop tests: build ${seconds(began, built)} s, tests ${seconds(built, performance.now())} s.`);
process.exit(status);
