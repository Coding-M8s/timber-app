import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// scripts/linux-launcher.sh as it sits in an installed app, with stand-ins for
// the native launcher, for ldd, and for what a desktop can show a window with,
// and scripts/post-build.ts on a build folder. It never sees a terminal, and
// never the person's own HOME.
const script = fileURLToPath(new URL("../scripts/linux-launcher.sh", import.meta.url));
const hook = fileURLToPath(new URL("../scripts/post-build.ts", import.meta.url));
const installer = fileURLToPath(new URL("../scripts/install.sh", import.meta.url));
const TOOLS = ["sh", "awk", "sed", "grep", "readlink", "dirname", "mkdir", "mktemp", "cat", "rm"];
const PRESENT = "\tlibgtk-3.so.0 => /usr/lib/libgtk-3.so.0 (0x1)";
const WEBKIT_GONE = [
	PRESENT,
	"\tlibwebkit2gtk-4.1.so.0 => not found",
	"\tlibjavascriptcoregtk-4.1.so.0 => not found",
	"\tlibsoup-3.0.so.0 => not found",
	"\tlibsoup-3.0.so.0 => not found",
].join("\n");

let root: string;
const at = (...parts: string[]) => join(root, ...parts);
/** The app's bin folder, with a space in its path, as a home folder may have. */
const bin = () => at("my app", "bin");
const shown = () => existsSync(at("shown")) ? readFileSync(at("shown"), "utf8") : "";

function executable(path: string, body: string): void {
	rmSync(path, { force: true });
	writeFileSync(path, `#!/bin/sh\n${body}\n`);
	chmodSync(path, 0o755);
}
const standIn = (name: string, body: string) => executable(at("tools", name), body);
/** A stand-in that writes down that it was asked to show something, and exits with `status`. */
const viewer = (name: string, status = 0) => standIn(name, `echo "${name} $*" >>"${at("shown")}"\nexit ${status}`);
const ldd = (output: string) => standIn("ldd", `echo "$LD_LIBRARY_PATH" >"${at("searched")}"\nprintf '%s\\n' '${output}'`);

function launch(env: Record<string, string> = {}, path = join(bin(), "launcher"), args: string[] = []) {
	const run = Bun.spawnSync([path, ...args], {
		env: { PATH: at("tools"), HOME: at("home"), TMPDIR: at("tmp"), DISPLAY: ":0", ...env },
		stdin: "ignore", stdout: "pipe", stderr: "pipe",
	});
	return { exitCode: run.exitCode, stdout: `${run.stdout}`, stderr: `${run.stderr}` };
}

const instructions = () => readFileSync(at("home/.cache/com.codingm8s.timber-app/stable/missing-libraries.txt"), "utf8");

describe.skipIf(process.platform !== "linux")("on Linux", () => {
	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "linux-launcher-"));
		for (const folder of ["tools", "home", "tmp", "my app/bin"]) mkdirSync(at(folder), { recursive: true });
		for (const tool of TOOLS) symlinkSync(Bun.which(tool)!, at("tools", tool));
		standIn("id", "echo 1000");
		copyFileSync(script, join(bin(), "launcher"));
		chmodSync(join(bin(), "launcher"), 0o755);
		executable(join(bin(), "launcher-native"), 'printf "native"; printf " [%s]" "$@"; printf " path=%s\\n" "${LD_LIBRARY_PATH-unset}"');
		ldd(PRESENT);
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	describe("the app's launcher", () => {
		test("starts the native launcher with the same arguments and environment when nothing is missing", () => {
			const linked = at("link");
			symlinkSync(join(bin(), "launcher"), linked);
			for (const path of [join(bin(), "launcher"), linked]) {
				const run = launch({}, path, ["--flag", "two words"]);
				expect(run.stdout).toBe("native [--flag] [two words] path=unset\n");
				expect(run.exitCode).toBe(0);
			}
			expect(readFileSync(at("searched"), "utf8")).toBe(`${bin()}\n`);
			// A folder already searched stays searched, and the app gets it as it was.
			expect(launch({ LD_LIBRARY_PATH: "/opt/lib" }).stdout).toContain("path=/opt/lib");
			expect(readFileSync(at("searched"), "utf8")).toBe(`${bin()}:/opt/lib\n`);
			expect(shown()).toBe("");
		});

		test("starts the app when ldd cannot tell, or only a version is too old", () => {
			ldd("\tlauncher: /lib/libc.so.6: version `GLIBC_2.38' not found (required by libNativeWrapper.so)");
			expect(launch().stdout).toStartWith("native");
			standIn("ldd", "echo 'libx.so => not found'; exit 1");
			expect(launch().stdout).toStartWith("native");
			rmSync(at("tools/ldd"));
			expect(launch().stdout).toStartWith("native");
		});

		test("says how to repair, for each package manager, and does not start the app", () => {
			ldd(WEBKIT_GONE);
			for (const [manager, install, again] of [
				["apt-get", "sudo apt-get update && sudo apt-get install libwebkit2gtk-4.1-0", "sudo apt-get install --reinstall libwebkit2gtk-4.1-0"],
				["dnf", "sudo dnf install webkit2gtk4.1", "sudo dnf reinstall webkit2gtk4.1"],
				["pacman", "sudo pacman -S --needed webkit2gtk-4.1", "sudo pacman -S webkit2gtk-4.1"],
			] as const) {
				standIn(manager, "exit 0");
				viewer("zenity");
				const run = launch();
				expect(run.exitCode).toBe(1);
				expect(run.stdout).toBe("");
				expect(run.stderr).toContain(`  ${install}\n`);
				expect(run.stderr).toContain(`  ${again}\n`);
				expect(instructions()).toBe(run.stderr);
				rmSync(at("tools", manager));
			}
			expect(instructions()).toContain("  libwebkit2gtk-4.1.so.0\n  libjavascriptcoregtk-4.1.so.0\n  libsoup-3.0.so.0\n\n");
			const run = launch();
			expect(run.stderr).toContain("with your package manager");
			expect(run.stderr).not.toContain("sudo");
			expect(run.stderr).toContain("docs/install-linux.md");
		});

		test("names the packages for what is missing, both for a library of neither, without sudo as root", () => {
			standIn("apt-get", "exit 0");
			standIn("id", "echo 0");
			ldd("\tlibayatana-appindicator3.so.1 => not found");
			expect(launch().stderr).toContain("apt-get update && apt-get install libayatana-appindicator3-1\n");
			ldd("\tlibgtk-3.so.0 => not found");
			const run = launch();
			expect(run.stderr).toContain("  libgtk-3.so.0\n");
			expect(run.stderr).toContain("apt-get install libwebkit2gtk-4.1-0 libayatana-appindicator3-1\n");
			expect(run.stderr).not.toContain("sudo");
		});

		test("names the packages that scripts/install.sh installs", () => {
			const text = readFileSync(installer, "utf8");
			ldd("\tlibgtk-3.so.0 => not found");
			for (const manager of ["apt-get", "dnf", "pacman"]) {
				standIn(manager, "exit 0");
				const names = [...text.matchAll(new RegExp(`"${manager} lib\\w+"\\*\\) printf ' (\\S+)'`, "g"))].map(match => match[1]);
				expect(names).toHaveLength(2);
				const line = new RegExp(`${manager}\\) install="(.+)\\$packages"`).exec(text)![1]!.replaceAll("${root}", "sudo ");
				expect(launch().stderr).toContain(`  ${line} ${names.join(" ")}\n`);
				rmSync(at("tools", manager));
			}
		});

		test("shows the instructions in the first window that opens, once", () => {
			ldd(WEBKIT_GONE);
			const file = at("home/.cache/com.codingm8s.timber-app/stable/missing-libraries.txt");
			const open = () => {
				rmSync(at("shown"), { force: true });
				expect(launch().exitCode).toBe(1);
				return shown().split("\n").map(line => line.split(" ")[0]!).filter(word => ["zenity", "kdialog", "xdg-open", "notify-send"].includes(word));
			};
			// Closed with Escape, which zenity answers with 1: shown, so nothing else opens.
			for (const status of [0, 1]) {
				for (const name of ["zenity", "kdialog", "xdg-open", "notify-send"]) viewer(name, name === "zenity" ? status : 0);
				expect(open()).toEqual(["zenity"]);
			}
			expect(shown()).toContain(`--filename=${file}`);
			// Broken by the same missing library, or crashed.
			for (const status of [127, 139]) {
				viewer("zenity", status);
				expect(open()).toEqual(["zenity", "kdialog"]);
			}
			rmSync(at("tools/zenity"));
			rmSync(at("tools/kdialog"));
			expect(open()).toEqual(["xdg-open"]);
			expect(shown()).toContain(file);
			viewer("xdg-open", 3);
			expect(open()).toEqual(["xdg-open", "notify-send"]);
			expect(shown()).toContain("Timber cannot start");
		});

		test("opens no window without a display, and still shows one when the cache cannot be written", () => {
			ldd(WEBKIT_GONE);
			viewer("zenity");
			const headless = launch({ DISPLAY: "" });
			expect(headless.stderr).toContain("libwebkit2gtk-4.1.so.0");
			expect(shown()).toBe("");
			expect(launch({ DISPLAY: "", WAYLAND_DISPLAY: "wayland-0" }).exitCode).toBe(1);
			expect(shown()).toContain("zenity");
			rmSync(at("shown"));
			writeFileSync(at("file"), "");
			const run = launch({ XDG_CACHE_HOME: at("file") });
			expect(run.exitCode).toBe(1);
			const written = /--filename=(\S+)/.exec(shown())![1]!;
			expect(written).toStartWith(at("tmp"));
			expect(readFileSync(written, "utf8")).toBe(run.stderr);
		});
	});

	describe("the postBuild hook", () => {
		const app = () => at("build", "Timber-dev");
		const COMPILED = "\x7fELF the native launcher";
		const build = () => {
			mkdirSync(join(app(), "Resources/app"), { recursive: true });
			copyFileSync(script, join(app(), "Resources/app/linux-launcher.sh"));
			return Bun.spawnSync([process.execPath, hook], {
				env: { ...process.env, ELECTROBUN_OS: "linux", ELECTROBUN_BUILD_DIR: at("build") },
				stdout: "pipe", stderr: "pipe",
			});
		};
		const read = (name: string) => readFileSync(join(app(), "bin", name), "utf8");

		beforeEach(() => {
			mkdirSync(join(app(), "bin"), { recursive: true });
			writeFileSync(join(app(), "bin/launcher"), COMPILED);
		});

		test("puts the script where the launcher was, also when the build folder is used again", () => {
			for (let run = 0; run < 2; run++) {
				expect(build().exitCode).toBe(0);
				expect(read("launcher")).toBe(readFileSync(script, "utf8"));
				expect(read("launcher-native")).toBe(COMPILED);
				expect(existsSync(join(app(), "Resources/app/linux-launcher.sh"))).toBe(false);
			}
			// A new native launcher over the script replaces the one moved aside before.
			writeFileSync(join(app(), "bin/launcher"), `${COMPILED}, newer`);
			expect(build().exitCode).toBe(0);
			expect(read("launcher-native")).toBe(`${COMPILED}, newer`);
		});

		test("fails the build when there is no native launcher", () => {
			writeFileSync(join(app(), "bin/launcher"), "#!/bin/sh\n");
			const run = build();
			expect(run.exitCode).not.toBe(0);
			expect(`${run.stderr}`).toContain("No native launcher");
		});
	});
});
