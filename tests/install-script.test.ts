import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// scripts/install.sh with a PATH of its own: stand-ins for the network and for
// what the machine has, and the real tools for the rest. It never sees a
// terminal, so it cannot ask, and never the person's own HOME.
const script = fileURLToPath(new URL("../scripts/install.sh", import.meta.url));
const TOOLS = ["sh", "awk", "sed", "grep", "tar", "gzip", "sha256sum", "mktemp", "rm", "cp", "cat", "mkdir", "chmod", "touch"];
const ARCHIVE = "linux-x64-Timber-Setup.tar.gz";
const APP = ".local/share/com.codingm8s.timber-app/stable/app/bin";

let root: string;
const at = (...parts: string[]) => join(root, ...parts);

function standIn(name: string, body: string): void {
	rmSync(at("bin", name), { force: true });
	writeFileSync(at("bin", name), `#!/bin/sh\n${body}\n`);
	chmodSync(at("bin", name), 0o755);
}

/** The release's archive, holding an installer that runs `body`, and its checksum. */
function publish(body: string): void {
	writeFileSync(at("installer"), `#!/bin/sh\n${body}\n`);
	chmodSync(at("installer"), 0o755);
	expect(Bun.spawnSync(["tar", "-czf", at("files", ARCHIVE), "-C", root, "./installer"]).exitCode).toBe(0);
	const sum = new Bun.CryptoHasher("sha256").update(readFileSync(at("files", ARCHIVE))).digest("hex");
	writeFileSync(at("files/SHA256SUMS.txt"), `${"0".repeat(64)}  install.sh\n${sum}  ${ARCHIVE}\n`);
}

function install(): { exitCode: number; output: string } {
	// setsid: with no terminal to ask on, whatever runs this test.
	const run = Bun.spawnSync([Bun.which("setsid")!, "--wait", at("bin/sh"), script], {
		env: { PATH: at("bin"), HOME: at("home"), TMPDIR: at("tmp") }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
	});
	return { exitCode: run.exitCode, output: `${run.stdout}${run.stderr}` };
}

const asked = () => existsSync(at("asked")) ? readFileSync(at("asked"), "utf8") : "";

describe.skipIf(process.platform !== "linux")("scripts/install.sh", () => {
	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "install-script-"));
		for (const folder of ["bin", "home", "tmp", "files"]) mkdirSync(at(folder));
		for (const tool of TOOLS) symlinkSync(Bun.which(tool)!, at("bin", tool));
		standIn("uname", 'case "$1" in -s) echo Linux ;; -m) echo x86_64 ;; esac');
		standIn("getconf", "echo glibc 2.39");
		standIn("ldconfig", "echo libwebkit2gtk-4.1.so.0 libayatana-appindicator3.so.1");
		standIn("id", "echo 1000");
		standIn("git", "");
		standIn("curl", `out=""; url=""; head=no
while [ $# -gt 0 ]; do case "$1" in --output) out="$2"; shift ;; --write-out|--proto|--proto-redir) shift ;; --head) head=yes ;; https://*) url="$1" ;; esac; shift; done
echo "$url" >>"${at("asked")}"
if [ $head = yes ]; then printf https://github.com/Coding-M8s/timber-app/releases/tag/v1.2.3; exit 0; fi
cp "${at("files")}/\${url##*/}" "$out"`);
		publish(`echo DEBUG: noise\nmkdir -p "$HOME/${APP}"\ncp "$0" "$HOME/${APP}/launcher"`);
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	test("downloads the newest release, checks it, installs it, and leaves nothing behind", () => {
		const { exitCode, output } = install();
		expect(output).toContain("Installed Timber v1.2.3");
		expect(output).not.toContain("DEBUG");
		expect(exitCode).toBe(0);
		expect(existsSync(at("home", APP, "launcher"))).toBe(true);
		expect(asked()).toContain(`https://github.com/Coding-M8s/timber-app/releases/download/v1.2.3/${ARCHIVE}`);
		expect(readdirSync(at("tmp"))).toEqual([]);
	});

	test("installs nothing when the archive does not match, or is not listed", () => {
		for (const [sums, message] of [
			[`${"0".repeat(64)}  ${ARCHIVE}\n`, "does not match its checksum"],
			[`${"0".repeat(64)}  something-else\n`, "does not list"],
		] as const) {
			writeFileSync(at("files/SHA256SUMS.txt"), sums);
			const { exitCode, output } = install();
			expect(output).toContain(message);
			expect(exitCode).toBe(1);
			expect(readdirSync(at("home"))).toEqual([]);
		}
	});

	test("shows what the installer printed when it fails, or installs no app", () => {
		for (const body of ["echo DEBUG: disk full; exit 3", "echo DEBUG: disk full"]) {
			publish(body);
			const { exitCode, output } = install();
			expect(output).toContain("DEBUG: disk full");
			expect(output).toContain("the installer failed");
			expect(exitCode).toBe(1);
		}
	});

	test("names the command for missing libraries, for each package manager, and downloads nothing", () => {
		standIn("ldconfig", "echo libwebkitgtk-6.0.so.4");
		rmSync(at("bin/git"));
		for (const [manager, command] of [
			["apt-get", "sudo apt-get update && sudo apt-get install libwebkit2gtk-4.1-0 libayatana-appindicator3-1 git"],
			["dnf", "sudo dnf install webkit2gtk4.1 libayatana-appindicator-gtk3 git"],
			["pacman", "sudo pacman -S --needed webkit2gtk-4.1 libayatana-appindicator git"],
		] as const) {
			standIn(manager, `touch "${at("ran")}"`);
			const { exitCode, output } = install();
			expect(output).toContain(`  ${command}\n`);
			expect(exitCode).toBe(1);
			rmSync(at("bin", manager));
		}
		expect(install().output).toContain("with your package manager");
		// Without a terminal nobody said yes, so no package manager ran.
		expect(existsSync(at("ran"))).toBe(false);
		expect(asked()).toBe("");
	});

	test("refuses a machine the app cannot run on, before downloading", () => {
		standIn("getconf", "echo glibc 2.35");
		expect(install().output).toContain("needs glibc 2.38 or newer, and this system has 2.35");
		standIn("getconf", "exit 1");
		expect(install().output).toContain("does not use glibc");
		standIn("uname", 'case "$1" in -s) echo Darwin ;; -m) echo arm64 ;; esac');
		const { exitCode, output } = install();
		expect(output).toContain("no build for Darwin arm64");
		expect(exitCode).toBe(1);
		expect(asked()).toBe("");
	});
});
