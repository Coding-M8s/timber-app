// A Claude Code PreToolUse hook (.claude/settings.json) that refuses a tool call reading the person's own files of
// the app or of Timber. Those folders hold secrets, such as the phone bridge's key, API keys, and tokens, and what a
// tool reads goes into the agent's conversation. A sandbox's folders are not the person's and are left alone. Only the
// Linux and macOS places are known, and macOS is not tried. On Windows, nothing below the home folder is refused.
//
// This stops a careless read, not a determined one. A shell command is matched by its words, not run or parsed:
// - A command that only mentions a protected path, in a search pattern or a message, is refused too.
// - A relative path is not followed, and nor is a search by another program, such as `find -exec`.
//   bun scripts/guard-app-files.ts < hook-input.json      exit 2 refuses the call, with the reason on stderr
import { homedir } from "node:os";
import { posix } from "node:path";

/** What Claude Code gives a PreToolUse hook, in the part read here. */
export interface HookInput {
	tool_name?: string;
	tool_input?: { file_path?: string; path?: string; command?: string } | undefined;
	cwd?: string;
}

type Environment = Record<string, string | undefined>;

const REFUSAL = "Refused: this names, or searches above, the person's own folders of the Timber app or of Timber, which hold keys and tokens. For a test or a repro, use a scratch HOME (tests/support/desktop-app.ts). If you need one setting, ask the person for it. If the path is only text, search the repository with the Grep tool, or put the text in a file (git commit -F, gh --body-file).";

/** The folder each XDG variable names, below the home folder when it is not set. */
const XDG_DEFAULTS = { CONFIG: ".config", DATA: ".local/share", STATE: ".local/state", CACHE: ".cache" } as const;

/** Every folder that holds the app's or Timber's files, on Linux and macOS. */
function protectedFolders(home: string, environment: Environment): string[] {
	const bases = [
		...Object.keys(XDG_DEFAULTS).map(kind => environment[`XDG_${kind}_HOME`] ?? ""),
		...[...Object.values(XDG_DEFAULTS), "Library/Application Support"].map(base => posix.join(home, base)),
	];
	return bases.filter(base => posix.isAbsolute(base)).flatMap(base => ["timber", "timber-app"].map(name => posix.join(base, name)));
}

const within = (path: string, folder: string) => path === folder || path.startsWith(folder.endsWith("/") ? folder : `${folder}/`);

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A command with its quotes gone and the home folder and the XDG variables written out. */
function writtenOut(command: string, home: string, environment: Environment): string {
	const plain = command.replace(/["']/g, "").replace(/\\ /g, " ").replace(/(?<![\w.])~(?=\/|\s|$)|\$\{HOME\}|\$HOME\b/g, home);
	return plain.replace(/\$\{XDG_(CONFIG|DATA|STATE|CACHE)_HOME(?::-[^}]*)?\}|\$XDG_(CONFIG|DATA|STATE|CACHE)_HOME\b/g, (_, braced, bare) => {
		const kind = (braced ?? bare) as keyof typeof XDG_DEFAULTS;
		return environment[`XDG_${kind}_HOME`] || posix.join(home, XDG_DEFAULTS[kind]);
	});
}

/** Whether a shell command names a protected folder, or goes into the folder above one and names it from there. */
function commandReaches(command: string, folder: string): boolean {
	if (new RegExp(`${literal(folder)}(?![\\w-])`).test(command)) return true;
	const goesAbove = new RegExp(`\\bcd\\s+${literal(posix.dirname(folder))}/?(?=\\s|;|&|$)`).test(command);
	return goesAbove && new RegExp(`(?<![\\w./-])${literal(posix.basename(folder))}(?![\\w-])`).test(command);
}

/** A shell word, with its quoted parts, or a mark that ends a command. */
const WORDS = /(?:"(?:\\.|[^"\\])*"|'[^']*'|\\.|[^\s;&|()<>"'\\])+|[;&|()\n]/g;

/** The words of each command in a line of shell. */
function commandsIn(line: string): string[][] {
	const commands: string[][] = [[]];
	for (const [word] of line.matchAll(WORDS)) {
		if (/^[;&|()\n]$/.test(word)) commands.push([]);
		else commands.at(-1)!.push(word);
	}
	return commands;
}

/** Whether a recursive `grep`, or `rg`, in these words starts above a protected folder, so it would read what is in it. */
function searchesAbove(words: string[], folders: string[], cwd: string): boolean {
	const at = words.findIndex(word => /(^|\/)([ef]?grep|rg)$/.test(word));
	if (at < 0) return false;
	const rest = words.slice(at + 1);
	const recursive = words[at]!.endsWith("rg") || rest.some(word => /^(--recursive|--dereference-recursive|-[a-zA-Z]*[rR][a-zA-Z]*)$/.test(word));
	if (!recursive) return false;
	const plain = rest.filter(word => !word.startsWith("-"));
	// The first is the pattern, unless an option gave one.
	const paths = rest.some(word => /^(-[a-zA-Z]*[ef]$|--regexp|--file=)/.test(word)) ? plain : plain.slice(1);
	return paths.some(path => folders.some(folder => within(folder, posix.resolve(cwd, path))));
}

/** Why the call is refused, or null to let it run. */
export function refusal({ tool_name: tool, tool_input: input = {}, cwd = "/" }: HookInput, home: string, environment: Environment): string | null {
	const folders = protectedFolders(home, environment);
	const full = (path: string) => posix.resolve(cwd, path.replace(/^(~|\$\{?HOME\}?)(?=\/|$)/, home));
	const refused = () => {
		if (tool === "Bash") {
			const command = writtenOut(input.command ?? "", home, environment);
			return folders.some(folder => commandReaches(command, folder))
				|| commandsIn(input.command ?? "").some(words => searchesAbove(words.map(word => writtenOut(word, home, environment)), folders, cwd));
		}
		if (tool === "Read") return folders.some(folder => within(full(input.file_path ?? ""), folder));
		// A search reads every file below where it starts.
		if (tool === "Grep") return folders.some(folder => within(full(input.path ?? cwd), folder) || within(folder, full(input.path ?? cwd)));
		return false;
	};
	return refused() ? REFUSAL : null;
}

if (import.meta.main) {
	const reason = refusal((await Bun.stdin.json()) as HookInput, homedir(), process.env);
	if (reason !== null) {
		console.error(reason);
		process.exit(2);
	}
}
