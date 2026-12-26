// Runs the browser tests listed in tests/support/webkit-tests.ts on WebKitGTK, the engine the desktop app draws
// with on Linux, through WebKitWebDriver (issue 930; docs/decisions/0003-webkit-browser-tests.md). Linux only.
//   bun scripts/test-webkit.ts [--shard=N/M] [test files...]
// With no files, every listed one; any browser test file can be named. Options go to `bun test`: CI splits the
// listed files across three runners with --shard.
// Needs the webkit2gtk-driver package. The tests run under `xvfb-run` when it is installed, so no window shows;
// without it they need an X display (DISPLAY). One file at a time: the WebKit windows share one display, which
// has a single keyboard focus, and four files at once failed focus and drag tests that pass one at a time.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { WEBKIT_TESTS } from "../tests/support/webkit-tests";

const root = resolve(import.meta.dir, "..");

if (process.platform !== "linux") {
	console.error("The WebKit browser tests run on Linux only.");
	process.exit(2);
}

const xvfb = Bun.which("xvfb-run");
if (xvfb === null && !process.env.DISPLAY) {
	console.error("Neither xvfb-run nor a display (DISPLAY): install xvfb.");
	process.exit(2);
}

const given = process.argv.slice(2);
const options = given.filter(arg => arg.startsWith("--"));
const named = given.filter(arg => !arg.startsWith("--"));
const files = named.length > 0 ? named : WEBKIT_TESTS;
// The durations are Chrome's, close enough to balance --shard by. Never --update-timings here: WebKit's would replace them.
const test = ["bun", "scripts/test.ts", "--timeout=30000", "--timings", "tests/timings.json", ...options, ...files];
// WebKitGTK picks Wayland when it can; the display here is X.
const { WAYLAND_DISPLAY: _wayland, ...environment } = { ...process.env, TIMBER_APP_TEST_BROWSER: "webkit" };
// The screen fits the largest page the tests lay out, 1300 by 900, and the window around it.
const command = xvfb === null ? test : [xvfb, "--auto-servernum", "--server-args=-screen 0 1600x1200x24", ...test];
console.log(`$ ${command.join(" ")}`);
const result = spawnSync(command[0]!, command.slice(1), { cwd: root, stdio: "inherit", env: environment });
process.exit(result.status ?? 1);
