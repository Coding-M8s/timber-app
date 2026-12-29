// What of this machine a test's result depends on, apart from the project's files (docs/test-change.md):
// programs and their versions, the environment, and settings kept outside the project.
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { machineConfigPath } from "../../src/shared/timber-config";
import { programs } from "../record/programs";
import { hashOf, namesUnder, stateOf } from "./files";

export interface Machine {
	platform: string;
	arch: string;
	env: Record<string, string | undefined>;
	home: string;
	/** The programs tests are recorded with, by name, and the version of each that is here. */
	versions: () => Record<string, string>;
	/** Where a program is, or null. */
	which: (name: string) => string | null;
}

export const thisMachine = (): Machine => ({
	platform: process.platform,
	arch: process.arch,
	env: process.env,
	home: homedir(),
	versions: () => ({ ...programs().versions, "bun-revision": Bun.revision }),
	which: name => Bun.which(name),
});

/**
 * Variables that differ from one terminal or agent session to the next and say nothing to a test, each by its
 * name: one that is not here is in the key, and at worst costs a run.
 */
const SESSION = new Set([
	"PWD", "OLDPWD", "SHLVL", "_", "INIT_CWD", "COLUMNS", "LINES", "WINDOWID", "SSH_AUTH_SOCK", "INVOCATION_ID", "JOURNAL_STREAM", "MANAGERPID", "SYSTEMD_EXEC_PID",
	"MEMORY_PRESSURE_WATCH", "MEMORY_PRESSURE_WRITE", "PANEL_NOTIFICATIONS_FD", "X_PRIVILEGED_WAYLAND_SOCKET", "XDG_SESSION_ID", "XDG_VTNR",
	// What `bun run` sets of the script it runs.
	"npm_command", "npm_config_local_prefix", "npm_lifecycle_event", "npm_lifecycle_script", "npm_package_json", "npm_package_name", "npm_package_version",
	// What an agent sets of its own session.
	"AI_AGENT", "CLAUDECODE", "CLAUDE_PID", "CLAUDE_EFFORT", "CLAUDE_PLUGIN_DATA", "CLAUDE_CODE_CHILD_NOTES_DIR", "CLAUDE_CODE_CHILD_SESSION", "CLAUDE_CODE_ENTRYPOINT",
	"CLAUDE_CODE_EXECPATH", "CLAUDE_CODE_MESSAGING_SOCKET", "CLAUDE_CODE_MESSAGING_TOKEN", "CLAUDE_CODE_SESSION_ATTENDED", "CLAUDE_CODE_SESSION_ID",
	"CODEX_COMPANION_SESSION_ID", "CODEX_COMPANION_TRANSCRIPT_PATH", "CODEX_SESSION_ID", "CODEX_THREAD_ID", "CODEX_TOOL_CALL_ID",
	// The reuse's own.
	"TIMBER_TEST_MAP", "TIMBER_TEST_RESULTS",
]);
/** Variables the app and its terminals get, with values of that one: only that they are set matters. */
const OF_A_TERMINAL = /^(TIMBER_APP_(CREW|STATUS|HANDOFF.*)|TIMBER_AGENT_REVIEWS|TIMBER_REVIEW_PUBLISH|ELECTROBUN_LAUNCHER_PID)$/;

/**
 * A folder made for one session: named by a long id, as an agent's guard folder is, or Codex's folder of its
 * own programs, which is in `tmp/arg0` or `tmp/arg0-linux`.
 */
const OF_A_SESSION = /[0-9a-f]{16,}|\/tmp\/arg0[^/]*\/codex-arg0[^/]+$/;

const contentOf = (folder: string): string => hashOf(JSON.stringify(namesUnder(folder).map(name => [name, stateOf(join(folder, name))])));

/**
 * A PATH as what is searched: without what `bun run` adds to it (this project's own packages, which are hashed
 * apart, and the `node_modules/.bin` of each folder above, where there is none), and with a session's own
 * folder standing for what it holds.
 */
const searched = (path: string, root: string): string =>
	path.split(":")
		.filter(folder => !/\/node_modules\/\.bin$/.test(folder) || (folder !== join(root, "node_modules/.bin") && existsSync(folder)))
		.map(folder => (OF_A_SESSION.test(folder) ? `<${contentOf(folder)}>` : folder))
		.join(":");

/** The environment as a key holds it: every variable but a session's own, with this worktree's path taken out. */
export function environment(env: Machine["env"], root: string): [string, string][] {
	return Object.entries(env)
		.filter((entry): entry is [string, string] => entry[1] !== undefined && !SESSION.has(entry[0]))
		.map(([name, value]): [string, string] => {
			if (OF_A_TERMINAL.test(name)) return [name, "set"];
			return [name, (name === "PATH" ? searched(value, root) : value).replaceAll(root, "<root>")];
		})
		.sort(([a], [b]) => (a < b ? -1 : 1));
}

/** Settings that name a file or a folder of its own, which Git reads for a test too. */
const NAMES_A_PATH = /^file:([^\t]+)\t(?:core\.excludesfile|core\.attributesfile|core\.hookspath|include\.path|includeif\..*\.path)=(.+)$/gm;

/**
 * Git's settings as it reads them outside any repository, and what the files they name hold. Fails when Git
 * does, so that no key is made of settings that were not read.
 */
function gitSettings(machine: Machine): unknown {
	const run = spawnSync("git", ["config", "--list", "--show-origin", "--includes"], { cwd: tmpdir(), encoding: "utf8", env: machine.env as NodeJS.ProcessEnv });
	if (run.status !== 0) throw new Error(`Git's settings could not be read: ${run.error?.message ?? run.stderr.trim()}`);
	const named = [...run.stdout.matchAll(NAMES_A_PATH)].map(([, from, value]) => {
		const path = resolve(dirname(from!), value!.replace(/^~(?=\/|$)/, machine.home));
		const state = stateOf(path);
		return [path, state === "folder" ? namesUnder(path).map(name => [name, stateOf(join(path, name))]) : state];
	});
	return [run.stdout, named];
}

/** A file's size and when it last changed: what is in it is its program's to read. */
function touched(path: string): string {
	const found = statSync(path, { throwIfNoEntry: false });
	return found ? `${found.size}:${found.mtimeMs}` : "missing";
}

const configFolder = (machine: Machine): string => machine.env.XDG_CONFIG_HOME || join(machine.home, ".config");

/** Files a test run reads that no recording on another machine can name. */
function outsideFiles(root: string, machine: Machine): [string, string][] {
	const git = join(configFolder(machine), "git");
	const timber = machineConfigPath(machine.env, machine.platform, machine.home);
	const paths = [
		...[".env", ".env.local", ".env.test", ".env.test.local"].map(name => join(root, name)),
		join(machine.home, ".bunfig.toml"),
		...namesUnder(git).map(name => join(git, name)),
	];
	return [
		...paths.map((path): [string, string] => [path.replaceAll(root, "<root>"), stateOf(path)]),
		["timber's settings", timber ? touched(timber) : "missing"],
	];
}

/** The programs that are hashed themselves: the Timber on PATH and the one fetched into vendor/. */
function timbers(root: string, machine: Machine): string[] {
	const vendor = join(root, "vendor");
	const onPath = machine.which("timber");
	return [
		onPath ? stateOf(onPath) : "missing",
		...(existsSync(vendor) ? namesUnder(vendor).map(name => `${name} ${stateOf(join(vendor, name))}`) : []),
	];
}

/** Everything about the machine that is the same for every test. */
export function machineState(root: string, machine: Machine): unknown {
	return {
		platform: machine.platform,
		arch: machine.arch,
		versions: Object.entries(machine.versions()).sort(([a], [b]) => (a < b ? -1 : 1)),
		timber: timbers(root, machine),
		env: environment(machine.env, root),
		git: gitSettings(machine),
		outside: outsideFiles(root, machine),
	};
}
