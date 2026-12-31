import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createSettingsHolder, removeSettings } from "../src/bun/settings";
import { type RunOptions, type UninstallerDependencies, createUninstaller, installRootOf, runUninstaller } from "../src/bun/uninstall";
import { emptySettings } from "../src/shared/settings";
import { UNINSTALL_ARGUMENTS, parseInstallRecord, uninstallTargets } from "../src/shared/uninstall";
import { until, windows } from "./support/runtime";

/** The record Electrobun 2.0.6 wrote for an install on Linux, with the home folder changed. */
const RECORDED = `{
  "schema_version": 2,
  "identifier": "com.codingm8s.timber-app",
  "name": "Timber",
  "channel": "stable",
  "version": "0.0.1",
  "application_entry": "/home/sam/.local/share/applications/Timber.desktop",
  "desktop_entry": "/home/sam/Desktop/Timber.desktop",
  "application_entry_sha256": "0ccc7f590fee9f9a613607b00bc08e8136e36a81c244249948a3a746a1934c7d",
  "desktop_entry_sha256": "0ccc7f590fee9f9a613607b00bc08e8136e36a81c244249948a3a746a1934c7d",
  "data_path_versions": [
    1
  ],
  "home": "/home/sam",
  "xdg_cache_home": "/home/sam/.cache",
  "xdg_state_home": "/home/sam/.local/state",
  "install_root_name": "stable"
}`;

/** The record Electrobun 2.0.8 wrote for an install on Windows, with the user name changed. */
const RECORDED_ON_WINDOWS = `{
  "schema_version": 1,
  "install_nonce": "d464011e0460e10eb2e5e35c1239ea5b",
  "identifier": "com.codingm8s.timber-app",
  "name": "Timber",
  "channel": "stable",
  "desktop_shortcut": "C:\\\\Users\\\\sam\\\\Desktop\\\\Timber.lnk",
  "start_menu_shortcut": "C:\\\\Users\\\\sam\\\\AppData\\\\Roaming\\\\Microsoft\\\\Windows\\\\Start Menu\\\\Programs\\\\Timber.lnk",
  "install_root_name": "stable",
  "data_path_versions": [
    1
  ]
}`;

describe("the install record", () => {
	test("reads what Electrobun recorded for an install", () => {
		expect(parseInstallRecord(RECORDED)).toEqual({
			identifier: "com.codingm8s.timber-app",
			installRoot: "stable",
			entries: ["/home/sam/.local/share/applications/Timber.desktop", "/home/sam/Desktop/Timber.desktop"],
			cacheHome: "/home/sam/.cache",
			stateHome: "/home/sam/.local/state",
		});
	});

	test("names every place the uninstaller removes from", () => {
		const record = parseInstallRecord(RECORDED)!;
		expect(uninstallTargets("/home/sam/.local/share/com.codingm8s.timber-app/stable", record)).toEqual([
			"/home/sam/.local/share/com.codingm8s.timber-app/stable",
			"/home/sam/.cache/com.codingm8s.timber-app/stable",
			"/home/sam/.local/state/com.codingm8s.timber-app/stable",
			"/home/sam/.local/share/applications/Timber.desktop",
			"/home/sam/Desktop/Timber.desktop",
		]);
	});

	test("an install without a desktop shortcut, or an older record, lists what it has", () => {
		const record = parseInstallRecord(JSON.stringify({ identifier: "com.example.app", channel: "canary", application_entry: "/a/App.desktop", desktop_entry: null }));
		expect(record).toEqual({ identifier: "com.example.app", installRoot: "canary", entries: ["/a/App.desktop"], cacheHome: null, stateHome: null });
		expect(uninstallTargets("/data/com.example.app/canary", record!)).toEqual(["/data/com.example.app/canary", "/a/App.desktop"]);
	});

	test("reads what Electrobun recorded for an install on Windows, where the data is in the install's folder", () => {
		const record = parseInstallRecord(RECORDED_ON_WINDOWS);
		expect(record).toEqual({
			identifier: "com.codingm8s.timber-app",
			installRoot: "stable",
			entries: ["C:\\Users\\sam\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Timber.lnk", "C:\\Users\\sam\\Desktop\\Timber.lnk"],
			cacheHome: null,
			stateHome: null,
		});
		const root = "C:\\Users\\sam\\AppData\\Local\\com.codingm8s.timber-app\\stable";
		expect(uninstallTargets(root, record!)).toEqual([root, ...record!.entries]);
	});

	test("anything else is not a record", () => {
		for (const content of ["", "not json", "[]", "null", "{}", JSON.stringify({ identifier: "com.example.app" }), JSON.stringify({ identifier: 7, channel: "stable" })]) {
			expect(parseInstallRecord(content)).toBeNull();
		}
	});

	test("the uninstaller is asked for the data too, without questions, in the only order it accepts", () => {
		expect(UNINSTALL_ARGUMENTS).toEqual(["--quiet", "--delete-data"]);
	});
});

describe("where the app runs from", () => {
	test("an install runs from app/bin under its folder", () => {
		expect(installRootOf("/home/sam/.local/share/com.codingm8s.timber-app/stable/app/bin/bun")).toBe("/home/sam/.local/share/com.codingm8s.timber-app/stable");
	});

	test("an install on Windows runs bun.exe from app\\bin under its folder", () => {
		const root = join("C:", "Users", "sam", "AppData", "Local", "com.codingm8s.timber-app", "stable");
		expect(installRootOf(join(root, "app", "bin", "bun.exe"))).toBe(root);
	});

	test("a build in a checkout is not an install", () => {
		expect(installRootOf("/home/sam/timber-app/build/dev-linux-x64/Timber-dev/bin/bun")).toBeNull();
		expect(installRootOf("/usr/bin/bun")).toBeNull();
	});
});

// The stand-in uninstaller is a shell script, so these run where there is a POSIX shell.
describe.skipIf(windows)("uninstalling, with a stand-in uninstaller in real folders", () => {
	let root: string;
	let count = 0;

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-uninstall-")));
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	/**
	 * A home folder with an install as Electrobun lays it out, and the app's
	 * settings. The stand-in uninstaller notes its arguments in the home
	 * folder, then runs `script`.
	 */
	function install(script = "exit 0", options: { record?: string | null; uninstaller?: boolean } = {}) {
		const home = join(root, `home ${++count}`);
		const installRoot = join(home, ".local/share/com.codingm8s.timber-app/stable");
		const cache = join(home, ".cache/com.codingm8s.timber-app/stable");
		const menuEntry = join(home, ".local/share/applications/Timber.desktop");
		const shortcut = join(home, "Desktop/Timber.desktop");
		const settingsFolder = join(home, ".config/timber-app");
		const settingsFile = join(settingsFolder, "settings.json");
		const notes = join(home, "uninstaller-arguments");
		for (const folder of [join(installRoot, "app/bin"), join(installRoot, "WebKit"), cache, dirname(menuEntry), dirname(shortcut), settingsFolder]) {
			mkdirSync(folder, { recursive: true });
		}
		const execPath = join(installRoot, "app/bin/bun");
		writeFileSync(execPath, "");
		writeFileSync(menuEntry, "[Desktop Entry]\n");
		writeFileSync(shortcut, "[Desktop Entry]\n");
		writeFileSync(settingsFile, "{}\n");
		const uninstaller = join(installRoot, "uninstall");
		if (options.uninstaller !== false) {
			writeFileSync(uninstaller, `#!/bin/sh\nprintf '%s\\n' "$@" > "${notes}"\n${script}\n`);
			chmodSync(uninstaller, 0o755);
		}
		const record = options.record === undefined
			? JSON.stringify({
				identifier: "com.codingm8s.timber-app",
				channel: "stable",
				install_root_name: "stable",
				application_entry: menuEntry,
				desktop_entry: shortcut,
				xdg_cache_home: join(home, ".cache"),
				xdg_state_home: join(home, ".local/state"),
			})
			: options.record;
		if (record !== null) writeFileSync(join(installRoot, ".electrobun-uninstall.json"), record);

		const quits: number[] = [];
		const forgotten: number[] = [];
		const dependencies: UninstallerDependencies = {
			settingsFolder,
			forgetSettings: async () => {
				forgotten.push(Date.now());
				await removeSettings(settingsFile);
			},
			quit: () => void quits.push(Date.now()),
			execPath,
			platform: "linux",
			quitDelayMilliseconds: 0,
		};
		return {
			home, installRoot, cache, menuEntry, shortcut, settingsFolder, settingsFile, uninstaller, execPath, quits, forgotten, dependencies,
			ranWith: () => existsSync(notes) ? readFileSync(notes, "utf8").trim().split("\n") : null,
		};
	}

	/** Every file and folder under a folder, so a read can be shown to change nothing. */
	function listing(folder: string): string[] {
		return (readdirSync(folder, { recursive: true }) as string[]).sort();
	}

	test("the plan names the uninstaller's command and what is there to remove, and changes nothing", async () => {
		const made = install();
		const before = listing(made.home);
		const plan = await createUninstaller(made.dependencies).plan();
		expect(plan).toEqual({
			available: true,
			command: [made.uninstaller, "--quiet", "--delete-data"],
			// The log folder under .local/state was never made, so it is not listed.
			removes: [made.installRoot, made.cache, made.menuEntry, made.shortcut],
			settingsFolder: made.settingsFolder,
			canForgetSettings: true,
		});
		expect(listing(made.home)).toEqual(before);
		expect(made.ranWith()).toBeNull();
	});

	test("a copy that runs from a checkout cannot be uninstalled, and says where it runs from", async () => {
		const made = install();
		const execPath = join(made.home, "checkout/build/dev-linux-x64/Timber-dev/bin/bun");
		const uninstaller = createUninstaller({ ...made.dependencies, execPath });
		const plan = await uninstaller.plan();
		expect(plan).toEqual({ available: false, reason: `This copy of the app was not installed, so there is nothing to uninstall. It runs from ${dirname(execPath)}.` });
		expect(await uninstaller.uninstall({ forgetSettings: true })).toEqual({ outcome: "unavailable", message: (plan as { reason: string }).reason });
		expect(made.ranWith()).toBeNull();
		expect(existsSync(made.settingsFile)).toBe(true);
		expect(made.quits).toEqual([]);
	});

	test("an install whose uninstaller is gone, or whose record cannot be read, cannot be uninstalled", async () => {
		const gone = install("exit 0", { uninstaller: false });
		expect((await createUninstaller(gone.dependencies).plan()).available).toBe(false);

		const noRecord = install("exit 0", { record: null });
		const missing = await createUninstaller(noRecord.dependencies).plan();
		expect(missing.available).toBe(false);
		expect((missing as { reason: string }).reason).toContain(join(noRecord.installRoot, ".electrobun-uninstall.json"));

		const damaged = install("exit 0", { record: "not json" });
		expect(await createUninstaller(damaged.dependencies).plan()).toEqual({
			available: false,
			reason: `The install record at ${join(damaged.installRoot, ".electrobun-uninstall.json")} is not one this app understands.`,
		});
		expect(await createUninstaller(damaged.dependencies).uninstall({ forgetSettings: false })).toMatchObject({ outcome: "unavailable" });
		expect(damaged.ranWith()).toBeNull();
	});

	test("only Linux and Windows are offered so far", async () => {
		const made = install();
		expect(await createUninstaller({ ...made.dependencies, platform: "darwin" }).plan()).toEqual({
			available: false,
			reason: "Uninstalling from inside the app is built for Linux and Windows only so far.",
		});
	});

	test("on Linux the uninstaller is not detached: the app waits for it and outlives it", async () => {
		const made = install();
		const runs: RunOptions[] = [];
		const uninstaller = createUninstaller({ ...made.dependencies, run: async (_command, options) => (runs.push(options), { exitCode: 0, output: "" }) });
		expect(await uninstaller.uninstall({ forgetSettings: false })).toEqual({ outcome: "uninstalled", settingsProblem: null });
		expect(runs).toEqual([{ detached: false }]);
	});

	test("uninstalling runs the uninstaller with its two arguments, keeps the settings, and quits", async () => {
		const made = install();
		const result = await createUninstaller(made.dependencies).uninstall({ forgetSettings: false });
		expect(result).toEqual({ outcome: "uninstalled", settingsProblem: null });
		expect(made.ranWith()).toEqual(["--quiet", "--delete-data"]);
		expect(readFileSync(made.settingsFile, "utf8")).toBe("{}\n");
		expect(made.forgotten).toEqual([]);
		await Bun.sleep(20);
		expect(made.quits).toHaveLength(1);
	});

	test("with the settings forgotten, they go after the uninstaller ended, and then the app quits", async () => {
		// The uninstaller fails when the settings are already gone, so the order shows. It finds them from where it is.
		const made = install(`test -f "$(dirname "$0")/../../../../.config/timber-app/settings.json" || exit 9`);
		writeFileSync(`${made.settingsFile}.damaged`, "{");
		const result = await createUninstaller(made.dependencies).uninstall({ forgetSettings: true });
		expect(result).toEqual({ outcome: "uninstalled", settingsProblem: null });
		expect(made.forgotten).toHaveLength(1);
		expect(existsSync(made.settingsFolder)).toBe(false);
		await Bun.sleep(20);
		expect(made.quits).toHaveLength(1);
	});

	test("a failing uninstaller is reported with what it printed, and nothing else happens", async () => {
		const made = install("echo 'error: InvalidUninstallManifest' >&2\nexit 1");
		const result = await createUninstaller(made.dependencies).uninstall({ forgetSettings: true });
		expect(result).toEqual({ outcome: "failed", message: "The uninstaller ended with exit code 1: error: InvalidUninstallManifest" });
		expect(existsSync(made.settingsFile)).toBe(true);
		expect(made.forgotten).toEqual([]);
		await Bun.sleep(20);
		expect(made.quits).toEqual([]);
	});

	test("an uninstaller that cannot be started is a failure, not a crash", async () => {
		const made = install();
		const uninstaller = createUninstaller({ ...made.dependencies, run: () => Promise.reject(new Error("spawn failed")) });
		expect(await uninstaller.uninstall({ forgetSettings: true })).toEqual({ outcome: "failed", message: "The uninstaller could not be started: spawn failed" });
		expect(existsSync(made.settingsFile)).toBe(true);
		expect(made.quits).toEqual([]);
	});

	test("an uninstaller stopped for taking too long is a failure that says so", async () => {
		const made = install();
		const uninstaller = createUninstaller({ ...made.dependencies, run: async () => ({ exitCode: null, output: "" }) });
		expect(await uninstaller.uninstall({ forgetSettings: false })).toEqual({ outcome: "failed", message: "The uninstaller was stopped after 60 seconds." });
	});

	test("settings that cannot be deleted are told, and the app stays open to say so", async () => {
		const made = install();
		const uninstaller = createUninstaller({ ...made.dependencies, forgetSettings: () => Promise.reject(new Error("EACCES: permission denied")) });
		expect(await uninstaller.uninstall({ forgetSettings: true })).toEqual({ outcome: "uninstalled", settingsProblem: "EACCES: permission denied" });
		await Bun.sleep(20);
		expect(made.quits).toEqual([]);
	});

	test("a second request while the uninstaller runs starts nothing", async () => {
		const made = install();
		let release = () => {};
		let runs = 0;
		const uninstaller = createUninstaller({
			...made.dependencies,
			run: () => new Promise(resolve => {
				runs += 1;
				release = () => resolve({ exitCode: 0, output: "" });
			}),
		});
		const first = uninstaller.uninstall({ forgetSettings: false });
		// Wait until the uninstaller is running, not a fixed time: a busy machine may take longer to get there.
		expect(await until(() => runs === 1)).toBe(true);
		expect(await uninstaller.uninstall({ forgetSettings: true })).toEqual({ outcome: "failed", message: "The uninstaller is already running." });
		release();
		expect(await first).toEqual({ outcome: "uninstalled", settingsProblem: null });
		expect(runs).toBe(1);
		expect(made.forgotten).toEqual([]);
	});
});

// Real folders laid out as Electrobun installs on Windows. The uninstaller is never run, so these run everywhere.
describe("uninstalling on Windows", () => {
	let root: string;
	let count = 0;

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-uninstall-windows-")));
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	function install() {
		const home = join(root, `user ${++count}`);
		const installRoot = join(home, "AppData", "Local", "com.codingm8s.timber-app", "stable");
		const startMenu = join(home, "AppData", "Roaming", "Microsoft", "Windows", "Start Menu", "Programs", "Timber.lnk");
		const desktop = join(home, "Desktop", "Timber.lnk");
		const settingsFolder = join(home, "AppData", "Roaming", "timber-app");
		for (const folder of [join(installRoot, "app", "bin"), join(installRoot, "WebView2"), dirname(startMenu), dirname(desktop), settingsFolder]) mkdirSync(folder, { recursive: true });
		const execPath = join(installRoot, "app", "bin", "bun.exe");
		const uninstaller = join(installRoot, "uninstall.exe");
		for (const file of [execPath, uninstaller, startMenu, desktop]) writeFileSync(file, "");
		writeFileSync(join(settingsFolder, "settings.json"), "{}\n");
		writeFileSync(join(installRoot, ".electrobun-uninstall.json"), JSON.stringify({
			identifier: "com.codingm8s.timber-app",
			channel: "stable",
			install_root_name: "stable",
			desktop_shortcut: desktop,
			start_menu_shortcut: startMenu,
		}));
		const runs: { command: readonly string[]; options: RunOptions }[] = [];
		const quits: number[] = [];
		const forgotten: number[] = [];
		let ending: { exitCode: number | null; output: string } = { exitCode: 0, output: "" };
		const dependencies: UninstallerDependencies = {
			settingsFolder,
			forgetSettings: async () => void forgotten.push(Date.now()),
			quit: () => void quits.push(Date.now()),
			execPath,
			platform: "win32",
			run: async (command, options) => (runs.push({ command, options }), ending),
			quitDelayMilliseconds: 0,
		};
		return { home, installRoot, startMenu, desktop, settingsFolder, uninstaller, runs, quits, forgotten, dependencies, endWith: (next: typeof ending) => void (ending = next) };
	}

	test("the plan names uninstall.exe, the install's folder and both shortcuts, and keeps the settings", async () => {
		const made = install();
		const before = (readdirSync(made.home, { recursive: true }) as string[]).sort();
		expect(await createUninstaller(made.dependencies).plan()).toEqual({
			available: true,
			command: [made.uninstaller, "--quiet", "--delete-data"],
			removes: [made.installRoot, made.startMenu, made.desktop],
			settingsFolder: made.settingsFolder,
			canForgetSettings: false,
		});
		expect((readdirSync(made.home, { recursive: true }) as string[]).sort()).toEqual(before);
		expect(made.runs).toEqual([]);
	});

	test("the uninstaller is started detached, since it stops the app it was started from", async () => {
		const made = install();
		expect(await createUninstaller(made.dependencies).uninstall({ forgetSettings: false })).toEqual({ outcome: "uninstalled", settingsProblem: null });
		expect(made.runs).toEqual([{ command: [made.uninstaller, "--quiet", "--delete-data"], options: { detached: true } }]);
		expect(made.forgotten).toEqual([]);
		// Should the app outlive the uninstaller, it quits as on Linux.
		await Bun.sleep(20);
		expect(made.quits).toHaveLength(1);
	});

	test("asked to forget the settings too, it runs nothing, since it could not", async () => {
		const made = install();
		expect(await createUninstaller(made.dependencies).uninstall({ forgetSettings: true })).toEqual({
			outcome: "failed",
			message: `The app cannot forget its settings here, so nothing was removed. Uninstall it, then delete ${made.settingsFolder} yourself.`,
		});
		expect(made.runs).toEqual([]);
		expect(made.forgotten).toEqual([]);
		expect(existsSync(join(made.settingsFolder, "settings.json"))).toBe(true);
		await Bun.sleep(20);
		expect(made.quits).toEqual([]);
	});

	test("a failure the uninstaller found before it stopped the app is reported", async () => {
		const made = install();
		made.endWith({ exitCode: 1, output: "error: WindowsCommandFailed" });
		expect(await createUninstaller(made.dependencies).uninstall({ forgetSettings: false })).toEqual({
			outcome: "failed",
			message: "The uninstaller ended with exit code 1: error: WindowsCommandFailed",
		});
		await Bun.sleep(20);
		expect(made.quits).toEqual([]);
	});
});

describe("running the uninstaller", () => {
	const script = "console.log('removed'); console.error('a warning'); process.exit(3)";

	test("detached or not, what it printed and its exit code come back", async () => {
		for (const detached of [false, true]) {
			expect(await runUninstaller([process.execPath, "-e", script], { detached })).toEqual({ exitCode: 3, output: "removed\na warning" });
		}
	});
});

describe("deleting the app's settings", () => {
	let root: string;
	let count = 0;

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-forget-")));
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	const folderOf = () => join(root, `config ${++count}`, "timber-app");

	test("the file, a kept damaged copy, a leftover temporary file, and the status hook script go, and then the folder", async () => {
		const folder = folderOf();
		mkdirSync(folder, { recursive: true });
		// The status hook script is the app's too (issue 350), in its Windows form as well (issue 1595).
		for (const name of ["settings.json", "settings.json.damaged", "settings.json.4242.0b9a.tmp", "status-hook", "status-hook.ps1"]) writeFileSync(join(folder, name), "{}");
		await removeSettings(join(folder, "settings.json"));
		expect(existsSync(folder)).toBe(false);
		// The folder above is not the app's.
		expect(existsSync(dirname(folder))).toBe(true);
	});

	test("anything else in the folder is not the app's and stays, with the folder", async () => {
		const folder = folderOf();
		mkdirSync(join(folder, "notes"), { recursive: true });
		writeFileSync(join(folder, "settings.json"), "{}");
		writeFileSync(join(folder, "mine.txt"), "keep");
		await removeSettings(join(folder, "settings.json"));
		expect(readdirSync(folder).sort()).toEqual(["mine.txt", "notes"]);
	});

	test("nothing to delete is not a failure", async () => {
		await removeSettings(join(folderOf(), "settings.json"));
	});

	test("after the holder discarded the settings, nothing writes them back", async () => {
		const folder = folderOf();
		const file = join(folder, "settings.json");
		const holder = createSettingsHolder(file);
		// A save asked for before the discard still finishes first, so it cannot land after it.
		const earlier = holder.inTurn(() => holder.save(emptySettings()));
		await holder.discard();
		await earlier;
		expect(existsSync(folder)).toBe(false);
		await expect(holder.save(emptySettings())).rejects.toThrow("The settings were deleted with the app, so nothing is saved any more.");
		await expect(holder.inTurn(() => holder.save(emptySettings()))).rejects.toThrow("deleted with the app");
		await Bun.sleep(20);
		expect(existsSync(folder)).toBe(false);
	});
});
