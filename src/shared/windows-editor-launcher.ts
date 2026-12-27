/**
 * The editors whose Windows command on the PATH is a `.cmd` launcher in a
 * known place in their own install, and the executable that launcher runs.
 * VS Code's `bin\code.cmd` runs `..\Code.exe`, and Cursor's
 * `resources\app\bin\cursor.cmd` runs `..\..\..\Cursor.exe`, each with
 * ELECTRON_RUN_AS_NODE set so that the executable runs its command line
 * script. The executable given a folder, without that variable, opens the
 * folder itself, so the app starts it in place of the launcher and never
 * hands the folder to cmd.exe (see `isWindowsBatch`). Pure: `isFile` asks the
 * computer, so it can be tested on any system.
 */

interface KnownLauncher {
	/** The launcher's own folders up to its name, from its install's top folder, in lower case. */
	folders: readonly string[];
	/** The launcher's file name, in lower case. */
	name: string;
	/** The editor's executable in the install's top folder. */
	executable: string;
}

const KNOWN_LAUNCHERS: readonly KnownLauncher[] = [
	{ folders: ["bin"], name: "code.cmd", executable: "Code.exe" },
	{ folders: ["resources", "app", "bin"], name: "cursor.cmd", executable: "Cursor.exe" },
];

/** Variables the launchers set or clear for their script, which the editor's own executable must not get. */
const LAUNCHER_VARIABLES = ["ELECTRON_RUN_AS_NODE", "VSCODE_DEV"];

/**
 * The editor's own executable behind the launcher at `path`, a full Windows
 * path, or null when `path` is no launcher in a known layout or there is no
 * executable file where its layout puts it. Either separator is read, and the
 * one in `path` is used for the answer.
 */
export function editorBehindLauncher(path: string, isFile: (path: string) => boolean): string | null {
	const parts = path.split(/[\\/]/);
	const separator = path.includes("\\") ? "\\" : "/";
	for (const launcher of KNOWN_LAUNCHERS) {
		const tail = [...launcher.folders, launcher.name];
		if (parts.length <= tail.length) continue;
		const ending = parts.slice(-tail.length).map(part => part.toLowerCase());
		if (ending.some((part, index) => part !== tail[index])) continue;
		const executable = [...parts.slice(0, -tail.length), launcher.executable].join(separator);
		if (isFile(executable)) return executable;
	}
	return null;
}

/**
 * The environment for an editor started in place of its launcher: as it is,
 * less the variables the launcher sets for its script. Names are matched in
 * any case, as Windows reads them.
 */
export function editorEnvironmentBehindLauncher(environment: Record<string, string | undefined>): Record<string, string | undefined> {
	const left = LAUNCHER_VARIABLES.map(name => name.toUpperCase());
	return Object.fromEntries(Object.entries(environment).filter(([name]) => !left.includes(name.toUpperCase())));
}
