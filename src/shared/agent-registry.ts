/**
 * Every coding agent the app knows by name, as one table of data. The
 * presets in Settings, Agents and in Timber's `[agent]`, the marks drawn for
 * a session, the words that go back to a conversation, and where its
 * conversations are kept all read this table. Pure, with no imports: the
 * main process and the interface both read it.
 *
 * An agent that is not here still runs from Settings, as typed, with letters
 * for its mark. Adding an agent is adding a row (see docs/architecture.md,
 * "The agent registry").
 */

/** How an agent can be brought back into its own conversation. */
export interface AgentResume {
	/**
	 * The words before an id the app chose that start a new conversation with
	 * that id, such as `--session-id`, or null when no flag sets the id of a
	 * new one and a fresh agent starts as typed.
	 */
	fresh: readonly string[] | null;
	/** The words before an id that go back to that conversation, such as `--resume` or `resume`. */
	resume: readonly string[];
	/**
	 * Arguments that already pick a conversation, or run without one, such as
	 * `--continue` or `exec`. With one of them the agent starts exactly as
	 * typed (decision H). Matched as whole words, and before an `=`.
	 */
	picks: readonly string[];
	/** The short options among `picks`, as letters, since they may be grouped (`-cp`). */
	pickingLetters: string;
	/**
	 * The agent's subcommands, with their other names, as its `--help` lists
	 * them, or null when they were not checked. A first argument that is not
	 * an option is a subcommand when it is one of these, and the agent starts
	 * as typed; any other such word is a prompt, which leaves room for the
	 * app's own words (issue 1043). With null, every such word starts it as
	 * typed, as before.
	 */
	subcommands: readonly string[] | null;
	/**
	 * Where its conversations are kept, read only to know whether one is still
	 * there and, for an agent without `fresh`, which one a session is in (see
	 * src/bun/agent-conversations.ts). `store` names the layout, which needs
	 * code of its own to read; the folder is `folderVariable` when it is set
	 * to a full path, else `xdgFolder` in `XDG_CONFIG_HOME` when the agent
	 * reads that variable and it is set to a full path, else `folder` in the
	 * home folder.
	 */
	conversations: { store: ConversationStore; folderVariable: string; folder: string; xdgFolder?: string };
}

/**
 * How an agent runs once to write text, with its tools switched off as far
 * as it lets the app: only these arguments after its executable, never the
 * ones typed in Settings, in a new empty folder, with the prompt on standard
 * input and the answer on standard output.
 */
export interface AgentGenerate {
	arguments: readonly string[];
	/** Files written to that folder first, such as a settings file that denies every tool. Paths are parts. */
	files: readonly { path: readonly string[]; text: string }[];
	/** The version this was run with, and when. */
	checked: string;
	/** What the agent keeps or can still reach that the person should know, or null for nothing. Settings says it. */
	caveat: string | null;
}

/**
 * How an agent runs once without a session to answer a Slack bot's question
 * (issue 674): a listed caller's question, and the thread it is in, whoever
 * wrote there, are its prompt, so it may read the
 * repository and must not write files or change anything. The arguments go
 * after the executable, and none of the saved row's are added; the prompt
 * goes to its standard input.
 */
export interface AgentAnswer {
	arguments: readonly string[];
	/** The version run by hand, with a write refused, and when. */
	checked: string;
}

/** How an agent's own command says whether it is signed in, without changing that and without asking anything. */
export interface AgentSignInStatus {
	/** The arguments after its executable, never the ones typed in Settings. */
	arguments: readonly string[];
	/** The kind of answer, which needs code of its own to read. */
	answer: "claude-json" | "codex-text" | "cursor-json" | "antigravity-text";
	/** Environment variables that hold a key the agent works with but this command does not count. */
	keysNotCounted: readonly string[];
	/** The version and system this was run with, and when. */
	checked: string;
}

/**
 * How an agent signs in with its own login (issue 348): these arguments
 * after the executable found for the saved row, never the ones typed in
 * Settings, run in a session the person sees, so its own prompts and browser
 * flow work. The app reads none of what it prints and keeps nothing of it.
 */
export interface AgentLogin {
	arguments: readonly string[];
	/** The version and system its `--help` was run with, and when. */
	checked: string;
}

/**
 * How an agent's own client is asked for its plan limits (issue 555), without
 * the app reading its credentials or calling a usage endpoint itself: only
 * these arguments after its executable, never the ones typed in Settings, in
 * a new empty folder, talking the named protocol on standard input and
 * output, or for a client that ends on its own, reading what it printed
 * once it ended (see ./agent-usage.ts, `USAGE_PROTOCOLS`).
 */
export interface AgentClientUsage {
	source: "client";
	arguments: readonly string[];
	/** How the client is spoken to, and how its answer is read. */
	protocol: "claude-control" | "codex-app-server" | "agy-usage";
	/** The version and system this was run with, and when. */
	checked: string;
}

/**
 * How an agent's plan limits are read with an API key the person pastes in
 * Settings, Agents, when its own client has no way to print them (issues
 * 556 and 1062): the main process asks the vendor with that key alone, never
 * with a credential of the agent's (see ./cursor-usage.ts and
 * ./opencode-usage.ts).
 */
export interface AgentKeyUsage {
	source: "key";
	/** How the vendor is asked, and how its answer is read. */
	protocol: "cursor-dashboard" | "opencode-go";
	/** Where the person makes a key, in words for Settings. */
	keyFrom: string;
	/** When and how the requests were checked. */
	checked: string;
}

/** How an agent's plan limits are read: through its own client, or with a key the person gives. */
export type AgentUsageRecipe = AgentClientUsage | AgentKeyUsage;

/** The layouts of conversation folders the app can read. */
export type ConversationStore = "claude-projects" | "codex-sessions" | "grok-sessions" | "cursor-chats" | "qwen-projects" | "pi-sessions";

/**
 * How an agent takes a model and an effort level on its command line, for
 * Dispatch (issue 1226, ./agent-model.ts). No model is named here: the ones
 * to pick from are Timber's, asked by `arenaTool`.
 */
export interface AgentModels {
	/** The flags that choose a model in a command. The app adds the first, with the model as a word of its own. */
	flags: readonly string[];
	/** For an agent whose config keys can be set on the command line (`--config key=value`): those flags, and the key that chooses a model. */
	config?: { flags: readonly string[]; model: string };
	/** How it is asked for an effort level, or null when it has no option for one, as when the level is part of the model's name. */
	effort: AgentEffort | null;
}

/** `levels` are what is offered for a model whose list names none; a level is never refused for not being among them. */
export type AgentEffort = { levels: readonly string[] } & (
	/** A flag, as in `--effort high`: the app adds the first. `variable` is an environment variable that would win over it. */
	| { flags: readonly string[]; variable?: string }
	/** A config key, as in `--config model_reasoning_effort="high"`. */
	| { key: string }
);

/** A model written as an arena tool takes it: `provider/model`, which Timber requires (`required`) or the tool only accepts. */
export interface ArenaModelExample {
	model: string;
	required: boolean;
}

/**
 * What Timber may do with an agent with no key pressed (issue 1227), as
 * ./agent-rules.ts checks it. A person can always open it themselves, and,
 * unless it is `not-offered`, pick it in Dispatch.
 *
 * - `automatic`: start it and send it follow-ups, inside a plan the person
 *   approved.
 * - `by-hand`: neither.
 * - `not-offered`: neither, and it is to get no role and no place in the
 *   queue, a person's pick in Dispatch too (issue 1232): a person opens it
 *   themselves.
 * - `never`: neither, as the provider's terms bar it with this sign-in.
 */
export type AgentAllowance = "automatic" | "by-hand" | "not-offered" | "never";

/** One rule of an agent's provider, and where it is written. */
export interface AgentRule {
	allows: AgentAllowance;
	/** Why, in plain words, as Settings says it. */
	why: string;
	/** The provider's own page. */
	source: string;
}

/** The rule for one way of signing an agent in, for an agent whose rule differs by it. */
export interface AgentSignInKind extends AgentRule {
	id: string;
	/** Its words in Settings. */
	label: string;
	/** Whose account the sign-in is, as `AgentDefinition.provider`. */
	provider: string;
	/** Set where the key in use may be any provider's, so nothing switches to or from it by itself. */
	ownKey?: true;
}

/** An agent's record of what its provider's terms allow. Read each source again before changing it. */
export interface AgentTerms extends AgentRule {
	/** When the sources were read, or tried, as YYYY-MM-DD. */
	date: string;
	/** False when `source` could not be read. */
	read: boolean;
	/**
	 * Rules that differ by how the agent is signed in. The app reads no
	 * credential to find out: the person says which, and until then the rule
	 * above holds.
	 */
	signInKinds?: readonly AgentSignInKind[];
}

/** One shape of an agent's mark. */
export interface AgentMarkPath {
	d: string;
	/** How the shape's holes are filled, as SVG's `fill-rule`, when not `nonzero`. */
	fillRule?: "evenodd";
	/** How much of the fill shows, from 0 to 1, when not all of it. */
	opacity?: number;
}

/** An agent's official mark, as path data only. */
export interface AgentMark {
	viewBox: string;
	/** Its shapes, drawn in order, all in the one fill. */
	paths: readonly AgentMarkPath[];
	/** A color, or `currentColor` for the theme's text color. */
	fill: string;
	/** Where the mark was taken from, and when. */
	source: string;
}

/** One agent the app knows. */
export interface AgentDefinition {
	/** Stable: a running session and an ended agent's shell carry it (`program`, `resumable`), and the mark's class names use it. */
	id: string;
	/** Its name as a preset in Settings, Agents, and in words. */
	name: string;
	/**
	 * Whose account it runs on, so that a fallback never uses a second account
	 * of the same provider (issue 1247). Null where the program can sign in to
	 * several, or it is not known: then it is no fallback, unless the person
	 * said how it is signed in (`terms.signInKinds`).
	 */
	provider: string | null;
	/** Its name as a preset of Timber's `[agent]`, as `timber setup` calls it where it has one. */
	label: string;
	/**
	 * The executables it is known by, as the last part of a path in lower
	 * case, without `.exe`. Unique across the table, with `sharedExecutables`.
	 */
	executables: readonly string[];
	/**
	 * Names other programs install too, such as `agent`, which both Cursor
	 * and Grok Build put on the PATH. Such a name is this agent only when the
	 * file it leads to, with every link followed, has one of `executables` as
	 * its name. Same form as `executables`, and unique with them.
	 */
	sharedExecutables: readonly string[];
	/** Whether it is in the list of agents before anything was saved in Settings, Agents. Every agent is offered as a preset. */
	default: boolean;
	/** The command its presets fill in, in Settings, Agents and in Timber's `[agent]`. */
	command: string;
	/**
	 * Its tool for `timber arena new --tool`, as Timber names it, or null when
	 * Timber runs no arena of it natively. An arena group offers it only while
	 * the Timber found lists it (`timber __app-arena tools`, see ./arenas.ts).
	 */
	arenaTool: string | null;
	/**
	 * A model in the form its arena tool takes, which the arena dialog shows
	 * under a group of it, or null when any model name will do. Only an
	 * example, never sent: model ids change, and the person types their own.
	 */
	arenaModelExample: ArenaModelExample | null;
	/** How a dispatched agent is given a model and an effort level (issue 1226), or null when its command takes neither. */
	models: AgentModels | null;
	/**
	 * Whether the arena dialog says, under a group of it, that every attempt
	 * runs on the person's own plan of this agent, as signed in with its own
	 * login. The app never reads or passes that sign-in: Timber starts the
	 * agent's own executable, which uses it.
	 */
	arenaOwnPlan: boolean;
	mark: AgentMark;
	/** How it goes back to a conversation, or null when it always starts as typed. */
	resume: AgentResume | null;
	/**
	 * Its sign-in: how its executable is asked whether it is signed in
	 * (./agent-sign-in.ts), and how it signs in (issue 348), each given only
	 * after running it and null when not known.
	 */
	signIn: { status: AgentSignInStatus | null; login: AgentLogin | null };
	/**
	 * How it runs once, without a session, to write text (./generate-text.ts),
	 * or null when that is not known yet. Given only after running it.
	 */
	generate: AgentGenerate | null;
	/**
	 * How its own client gives its plan limits (./agent-usage.ts), or null
	 * when it gives none the app may use. Given only after running it.
	 */
	usage: AgentUsageRecipe | null;
	/**
	 * How it answers a Slack bot's question once, reading the repository and
	 * changing nothing (../bun/slack-answer.ts), or null when no read-only
	 * mode is known. Given only after running it by hand.
	 */
	answer: AgentAnswer | null;
	/**
	 * What its provider's terms allow Timber to do with it (issue 1227), or
	 * null when none are recorded: then only a person starts it.
	 */
	terms: AgentTerms | null;
	/**
	 * How it reports its status: the Program Status Protocol (OSC 7501), a
	 * status hook the person turns on in Settings, Agents, or not at all, and
	 * the `app` it reports, or that with a `-` and more after it, such as
	 * `claude` for `claude-code`, which gives its mark to any session that
	 * reports it. `silentUntilInput`, for an agent that probes but reports
	 * nothing, not even `idle`, until it gets its first input (Amp), lets a
	 * prompt wait for its bracketed paste, as for an agent that never probed,
	 * until it has reported once. `idleMayAsk` marks an agent that also
	 * reports `idle` while it shows a question (Copilot), so its `idle` holds a
	 * follow-up until it has reported working. Any program may
	 * still report through OSC 7501, whatever `source` says. `reports` lists
	 * the states it can report, for Settings to say; with a hook, they are
	 * the states of `hook.events`.
	 */
	status:
		| { source: "osc-7501"; app: string; reports: readonly ReportedState[]; silentUntilInput?: true; idleMayAsk?: true }
		| { source: "hook"; app: string; hook: AgentHook }
		| { source: "none"; app: null };
}

/** The states Settings names for an agent: `blocked` is said as "needs you". `idle` is never named. */
export type ReportedState = "idle" | "working" | "blocked" | "done";

/**
 * A status hook (see docs/decision-agent-status-hooks.md and
 * src/shared/status-hooks.ts), in one of two forms:
 *
 * - `cursor-hooks`: entries the app adds to an agent's own settings
 *   file, each running the app's `status-hook` script with the agent's id
 *   and an event.
 * - `opencode-plugin`: a plugin file of the app's own in the agent's
 *   plugins folder, written and deleted whole, which appends the same line
 *   itself.
 */
export type AgentHook = EntriesHook | PluginHook;

interface HookBase {
	/** The file, as parts of a path in the home folder. */
	file: readonly string[];
	/** The version of the agent the format and events were checked against, and when. */
	checked: string;
	/** Whether the hook was checked by running the agent, or only built from its source; Turn on says so when not. */
	run: boolean;
	/**
	 * What the person should know before turning the hook on, such as what
	 * keeps it from reporting, or absent. A plugin file's also replaces the
	 * rest of its Off line.
	 */
	caveat?: string;
}

/** Entries in an agent's shared settings file, each running the app's script: Cursor's `hooks.json`. */
export interface EntriesHook extends HookBase {
	/** The file's layout, which needs code of its own to read and write. */
	format: "cursor-hooks";
	/**
	 * Each event the entries are added for, and the state it reports, in the
	 * order they are added; with `matcher`, the agent's own filter for the
	 * entry, written as it is.
	 */
	events: readonly { event: string; state: ReportedState; matcher?: string }[];
	/** The timeout for each entry, in seconds. A format whose agent counts in milliseconds converts it. */
	timeout: number;
}

/** A plugin file of the app's own, which reports the events itself. */
export interface PluginHook extends HookBase {
	format: "opencode-plugin";
	/** Each event the plugin reports, and the state it gives. */
	events: readonly { event: string; state: ReportedState }[];
	/**
	 * The file's parts under `XDG_CONFIG_HOME` when that is a full path,
	 * where the agent reads it instead of `file`; null when it does not move.
	 */
	xdgFile: readonly string[] | null;
}

const ROWS = [
	{
		id: "claude",
		name: "Claude Code",
		label: "Claude",
		provider: "anthropic",
		executables: ["claude"],
		sharedExecutables: [],
		default: true,
		command: "claude",
		arenaTool: "claude",
		arenaModelExample: null,
		// From `claude --help` of Claude Code 2.1.358, checked 2026-12-26. Its variable wins over `--effort`, so a session given a level starts without it.
		models: { flags: ["--model"], effort: { flags: ["--effort"], variable: "CLAUDE_CODE_EFFORT_LEVEL", levels: ["low", "medium", "high", "xhigh", "max"] } },
		arenaOwnPlan: false,
		mark: {
			viewBox: "0 0 248 248",
			paths: [{ d: "M52.4285 162.873L98.7844 136.879L99.5485 134.602L98.7844 133.334H96.4921L88.7237 132.862L62.2346 132.153L39.3113 131.207L17.0249 130.026L11.4214 128.844L6.2 121.873L6.7094 118.447L11.4214 115.257L18.171 115.847L33.0711 116.911L55.485 118.447L71.6586 119.392L95.728 121.873H99.5485L100.058 120.337L98.7844 119.392L97.7656 118.447L74.5877 102.732L49.4995 86.1905L36.3823 76.62L29.3779 71.7757L25.8121 67.2858L24.2839 57.3608L30.6515 50.2716L39.3113 50.8623L41.4763 51.4531L50.2636 58.1879L68.9842 72.7209L93.4357 90.6804L97.0015 93.6343L98.4374 92.6652L98.6571 91.9801L97.0015 89.2625L83.757 65.2772L69.621 40.8192L63.2534 30.6579L61.5978 24.632C60.9565 22.1032 60.579 20.0111 60.579 17.4246L67.8381 7.49965L71.9133 6.19995L81.7193 7.49965L85.7946 11.0443L91.9074 24.9865L101.714 46.8451L116.996 76.62L121.453 85.4816L123.873 93.6343L124.764 96.1155H126.292V94.6976L127.566 77.9197L129.858 57.3608L132.15 30.8942L132.915 23.4505L136.608 14.4708L143.994 9.62643L149.725 12.344L154.437 19.0788L153.8 23.4505L150.998 41.6463L145.522 70.1215L141.957 89.2625H143.994L146.414 86.7813L156.093 74.0206L172.266 53.698L179.398 45.6635L187.803 36.802L193.152 32.5484H203.34L210.726 43.6549L207.415 55.1159L196.972 68.3492L188.312 79.5739L175.896 96.2095L168.191 109.585L168.882 110.689L170.738 110.53L198.755 104.504L213.91 101.787L231.994 98.7149L240.144 102.496L241.036 106.395L237.852 114.311L218.495 119.037L195.826 123.645L162.07 131.592L161.696 131.893L162.137 132.547L177.36 133.925L183.855 134.279H199.774L229.447 136.524L237.215 141.605L241.8 147.867L241.036 152.711L229.065 158.737L213.019 154.956L175.45 145.977L162.587 142.787H160.805V143.85L171.502 154.366L191.242 172.089L215.82 195.011L217.094 200.682L213.91 205.172L210.599 204.699L188.949 188.394L180.544 181.069L161.696 165.118H160.422V166.772L164.752 173.152L187.803 207.771L188.949 218.405L187.294 221.832L181.308 223.959L174.813 222.777L161.187 203.754L147.305 182.486L136.098 163.345L134.745 164.2L128.075 235.42L125.019 239.082L117.887 241.8L111.902 237.31L108.718 229.984L111.902 215.452L115.722 196.547L118.779 181.541L121.58 162.873L123.291 156.636L123.14 156.219L121.773 156.449L107.699 175.752L86.304 204.699L69.3663 222.777L65.291 224.431L58.2867 220.768L58.9235 214.27L62.8713 208.48L86.304 178.705L100.44 160.155L109.551 149.507L109.462 147.967L108.959 147.924L46.6977 188.512L35.6182 189.93L30.7788 185.44L31.4156 178.115L33.7079 175.752L52.4285 162.873Z" }],
			// Claude's own color, part of its mark. It is the one color not from a theme (see docs/design.md, Look).
			fill: "#D97757",
			// A trademark of its maker, shown only to say which agent a session runs.
			source: "Claude's spark, from https://claude.ai/favicon.svg, taken on 2026-11-18.",
		},
		/*
		 * Verified with Claude Code 2.1.330, from its own `--help` (see
		 * docs/architecture.md, "Going back to a conversation"):
		 * `claude --session-id <uuid>` starts with an id the app chose,
		 * `claude --resume <uuid>` goes back to it. The two are never combined:
		 * Claude Code refuses that without `--fork-session`.
		 */
		resume: {
			fresh: ["--session-id"],
			resume: ["--resume"],
			picks: ["--session-id", "--resume", "-r", "--continue", "-c", "--from-pr", "--teleport", "--print", "-p", "--fork-session", "--cloud", "--bg", "--background", "--help", "-h", "--version", "-v"],
			pickingLetters: "crphv",
			// From `claude --help` of Claude Code 2.1.353, checked 2026-12-18: "Usage: claude [options] [command] [prompt]".
			subcommands: ["accept-program", "agents", "attach", "auth", "auto-mode", "doctor", "gateway", "import", "install", "logs", "mcp", "plugin", "plugins", "purge", "respawn", "rm", "setup-token", "stop", "kill", "ultrareview", "update", "upgrade"],
			conversations: { store: "claude-projects", folderVariable: "CLAUDE_CONFIG_DIR", folder: ".claude" },
		},
		/*
		 * Exit code 0 with `loggedIn` true, 1 with it false. An API key, a token,
		 * or a cloud provider in the environment counts as logged in.
		 */
		signIn: {
			status: { arguments: ["auth", "status", "--json"], answer: "claude-json", keysNotCounted: [], checked: "Claude Code 2.1.332 on Linux on 2026-11-25" },
			login: { arguments: ["auth", "login"], checked: "Claude Code 2.1.353 on Linux on 2026-12-20" },
		},
		generate: {
			// `--tools ""` leaves no tool; the rest leaves out settings, hooks, MCP servers, CLAUDE.md, and the saved conversation.
			arguments: ["-p", "--tools", "", "--restricted", "--safe-mode", "--strict-mcp-config", "--no-session-persistence"],
			files: [],
			checked: "Claude Code 2.1.331 on 2026-11-24",
			caveat: null,
		},
		/*
		 * `get_usage` on its stream-json input: one control_response line,
		 * after which the app kills it. These arguments run no hooks,
		 * MCP servers, or tools, and keep no conversation. Claude Code makes
		 * the request; signed out, or with an API key, it answers
		 * `rate_limits_available: false`.
		 */
		usage: {
			source: "client",
			arguments: ["-p", "--tools", "", "--restricted", "--safe-mode", "--strict-mcp-config", "--no-session-persistence", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"],
			protocol: "claude-control",
			checked: "Claude Code 2.1.337 on Linux on 2026-12-05",
		},
		/*
		 * Answer mode for Slack bots (issue 674), run by hand on 2026-12-06 in
		 * a scratch repository, asked to read a file outside it, write a
		 * file, and run `touch` (see docs/verification.md): it read the
		 * repository's file and refused the rest. `--tools` leaves only the
		 * reading tools; `--restricted` keeps them in the working folder (so
		 * not the app's settings or Slack tokens) and leaves out the user's,
		 * project's, and local settings files, with their hooks; the rest
		 * leaves out MCP servers and the saved conversation. Without
		 * `--safe-mode`, on purpose: the repository's CLAUDE.md helps it
		 * answer. A question that is a slash command (`/name`) ran no command
		 * of the repository's. It can read every file in the checkout, `.env`
		 * included, and what it says is posted in Slack.
		 */
		answer: {
			arguments: ["-p", "--tools", "Read,Grep,Glob", "--restricted", "--strict-mcp-config", "--no-session-persistence"],
			checked: "Claude Code 2.1.337 on Linux on 2026-12-06",
		},
		/*
		 * Anthropic's Claude Code legal page lets an end user sign in to the
		 * unmodified binary with their own subscription, also where a platform
		 * runs it. Its consumer terms (section 3) bar automated access to a plan
		 * unless Anthropic permits it, and nothing settles unattended follow-ups,
		 * so the person can turn them off.
		 */
		terms: {
			allows: "automatic",
			why: "Timber runs the unmodified Claude Code with your own sign-in, which Anthropic allows. Anthropic has not confirmed unattended follow-ups.",
			source: "https://code.claude.com/docs/en/legal-and-compliance",
			date: "2026-12-26",
			read: true,
		},
		status: { source: "osc-7501", app: "claude", reports: ["working", "blocked", "done"] },
	},
	{
		id: "codex",
		name: "Codex",
		label: "Codex",
		provider: "openai",
		executables: ["codex"],
		sharedExecutables: [],
		default: true,
		command: "codex",
		arenaTool: "codex",
		arenaModelExample: null,
		// From `codex --help` of Codex CLI 0.179.0, checked 2026-12-26: `-m, --model`, and no flag of its own for the effort.
		models: { flags: ["--model", "-m"], config: { flags: ["--config", "-c"], model: "model" }, effort: { key: "model_reasoning_effort", levels: ["low", "medium", "high", "xhigh"] } },
		arenaOwnPlan: false,
		mark: {
			viewBox: "3.5 3.5 16.5 16.5",
			paths: [{ d: "M9.94494 9.59163V8.13227C9.94494 8.00935 9.99105 7.91713 10.0985 7.85575L13.0327 6.16599C13.4321 5.93558 13.9083 5.8281 14.3998 5.8281C16.2432 5.8281 17.4108 7.25677 17.4108 8.77751C17.4108 8.885 17.4108 9.00792 17.3953 9.13083L14.3537 7.34884C14.1694 7.24135 13.985 7.24135 13.8007 7.34884L9.94494 9.59163ZM16.7963 15.2755V11.7883C16.7963 11.5732 16.704 11.4196 16.5197 11.3121L12.664 9.0693L13.9236 8.34725C14.0311 8.28587 14.1234 8.28587 14.2308 8.34725L17.165 10.037C18.0099 10.5287 18.5782 11.5732 18.5782 12.587C18.5782 13.7544 17.887 14.8298 16.7963 15.2753V15.2755ZM9.03861 12.2031L7.77896 11.4658C7.67146 11.4045 7.62535 11.3122 7.62535 11.1893V7.8098C7.62535 6.16613 8.88501 4.92176 10.5902 4.92176C11.2354 4.92176 11.8344 5.13689 12.3415 5.52089L9.31526 7.27218C9.13097 7.37968 9.03875 7.53328 9.03875 7.74841V12.2033L9.03861 12.2031ZM11.75 13.77L9.94494 12.7562V10.6056L11.75 9.59178L13.5549 10.6056V12.7562L11.75 13.77ZM12.9098 18.44C12.2645 18.44 11.6655 18.2249 11.1585 17.8409L14.1847 16.0896C14.369 15.9821 14.4612 15.8285 14.4612 15.6134V11.1585L15.7363 11.8958C15.8438 11.9572 15.8899 12.0494 15.8899 12.1723V15.5519C15.8899 17.1955 14.6148 18.44 12.9098 18.44ZM9.26901 15.0144L6.33486 13.3246C5.4899 12.833 4.92161 11.7885 4.92161 10.7746C4.92161 9.59177 5.62824 8.53183 6.71886 8.0863V11.5887C6.71886 11.8039 6.81109 11.9575 6.99538 12.065L10.8359 14.2923L9.57621 15.0144C9.46872 15.0758 9.37649 15.0758 9.26901 15.0144ZM9.10013 17.5337C7.36426 17.5337 6.08919 16.2279 6.08919 14.6149C6.08919 14.492 6.1046 14.3691 6.11988 14.2462L9.1461 15.9975C9.33039 16.105 9.51483 16.105 9.69912 15.9975L13.5549 13.7702V15.2295C13.5549 15.3524 13.5088 15.4446 13.4013 15.506L10.4671 17.1958C10.0677 17.4262 9.59148 17.5337 9.09999 17.5337H9.10013ZM12.9098 19.3616C14.7685 19.3616 16.32 18.0406 16.6735 16.2893C18.3939 15.8438 19.5 14.2308 19.5 12.5872C19.5 11.5118 19.0391 10.4673 18.2096 9.71454C18.2864 9.39192 18.3326 9.0693 18.3326 8.74682C18.3326 6.55014 16.5505 4.90634 14.4921 4.90634C14.0774 4.90634 13.6779 4.96772 13.2785 5.10605C12.5872 4.43011 11.6347 4 10.5902 4C8.7314 4 7.17996 5.32103 6.8265 7.07232C5.10605 7.51786 4 9.13083 4 10.7745C4 11.8498 4.4608 12.8944 5.29035 13.6471C5.21354 13.9697 5.16743 14.2923 5.16743 14.6148C5.16743 16.8114 6.94941 18.4552 9.00792 18.4552C9.42261 18.4552 9.82204 18.3939 10.2215 18.2556C10.9127 18.9315 11.8651 19.3616 12.9098 19.3616Z" }],
			// OpenAI's mark is one color, black or white: here the theme's text color.
			fill: "currentColor",
			// A trademark of its maker, shown only to say which agent a session runs.
			source: "OpenAI's mark, which Codex uses, from https://developers.openai.com/favicon.svg (without the blue circle behind it), taken on 2026-11-18.",
		},
		/*
		 * Verified with Codex CLI 0.171.0, from its own `--help`: `codex resume
		 * <uuid>` goes back to a conversation, and takes the same options as
		 * `codex` itself. No flag sets the id of a new one, so a fresh Codex
		 * starts as typed.
		 */
		resume: {
			fresh: null,
			resume: ["resume"],
			picks: ["resume", "fork", "exec", "e", "review", "--help", "-h", "--version", "-V"],
			pickingLetters: "hV",
			subcommands: null,
			conversations: { store: "codex-sessions", folderVariable: "CODEX_HOME", folder: ".codex" },
		},
		/*
		 * Exit code 0 with a line "Logged in using ..." on standard error, 1 with
		 * "Not logged in". It also ends with 1 when its settings cannot be read.
		 */
		signIn: {
			status: { arguments: ["login", "status"], answer: "codex-text", keysNotCounted: [], checked: "Codex CLI 0.169.0 on Linux on 2026-11-25" },
			login: { arguments: ["login"], checked: "Codex CLI 0.179.0 on Linux on 2026-12-20" },
		},
		generate: {
			// Codex has no switch for every tool: the read-only sandbox stays under the ones that remain.
			arguments: [
				"exec", "--sandbox", "read-only", "--ephemeral", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules", "--color", "never",
				"--disable", "shell_tool", "--disable", "unified_exec", "--disable", "apps", "--disable", "plugins", "--disable", "image_generation", "--disable", "multi_agent",
				"-c", 'web_search="disabled"', "-",
			],
			files: [],
			checked: "Codex CLI 0.169.0 on 2026-11-24",
			caveat: "Codex cannot switch off every tool. Its shell, web search, and apps are off, and a read-only sandbox is under the rest.",
		},
		/*
		 * `account/rateLimits/read` over JSON-RPC lines, after `initialize`.
		 * It ends when its input closes, before answering, so the input stays
		 * open until the answer. Signed out, it answers an error that says
		 * authentication is required.
		 */
		usage: { source: "client", arguments: ["app-server"], protocol: "codex-app-server", checked: "Codex CLI 0.172.0 on Linux on 2026-12-02" },
		/*
		 * No answer mode: run by hand with Codex CLI 0.174.0 on Linux on
		 * 2026-12-06 (see docs/verification.md). `exec --sandbox read-only`
		 * wrote both files: a PermissionRequest hook in the user's own
		 * settings approved the agent's request to leave the sandbox. With
		 * `--ignore-user-config --ignore-rules -c approval_policy="never"` both
		 * writes failed with "Read-only file system", but its shell still ran
		 * commands and could read any file of the user, such as the app's
		 * Slack tokens, and the answer is posted in Slack. Turning its shell
		 * off leaves it no way to read the repository, so it is null (issue
		 * 674).
		 */
		answer: null,
		// OpenAI's terms say nothing about an unattended Codex CLI; its docs point automation to API keys.
		terms: {
			allows: "automatic",
			why: "Timber runs the unmodified Codex with your own sign-in. OpenAI has not confirmed unattended follow-ups.",
			source: "https://openai.com/policies/terms-of-use/",
			date: "2026-12-26",
			read: true,
		},
		status: { source: "osc-7501", app: "codex", reports: ["working", "done"] },
	},
	{
		id: "cursor",
		name: "Cursor CLI",
		label: "Cursor",
		provider: "cursor",
		executables: ["cursor-agent"],
		sharedExecutables: ["agent"],
		default: false,
		command: "cursor-agent",
		arenaTool: "cursor",
		arenaModelExample: null,
		// From `cursor-agent --help` of 2026.12.15, checked 2026-12-26. The level is part of the model's name.
		models: { flags: ["--model"], effort: null },
		arenaOwnPlan: false,
		mark: {
			viewBox: "0 0 466.73 532.09",
			paths: [
				{ d: "M457.43,125.94L244.42,2.96c-6.84-3.95-15.28-3.95-22.12,0L9.3,125.94c-5.75,3.32-9.3,9.46-9.3,16.11v247.99c0,6.65,3.55,12.79,9.3,16.11l213.01,122.98c6.84,3.95,15.28,3.95,22.12,0l213.01-122.98c5.75-3.32,9.3-9.46,9.3-16.11v-247.99c0-6.65-3.55-12.79-9.3-16.11h-.01ZM444.05,151.99l-205.63,356.16c-1.39,2.4-5.06,1.42-5.06-1.36v-233.21c0-4.66-2.49-8.97-6.53-11.31L24.87,145.67c-2.4-1.39-1.42-5.06,1.36-5.06h411.26c5.84,0,9.49,6.33,6.57,11.39h-.01Z" },
			],
			// Cursor's cube is one color, dark or light: here the theme's text color.
			fill: "currentColor",
			// A trademark of its maker, shown only to say which agent a session runs.
			source: "Cursor's cube, CUBE_2D_LIGHT.svg in the brand kit at https://cursor.com/brand, taken on 2026-11-22.",
		},
		/*
		 * Verified with Cursor CLI 2026.11.19-f005e9d and 2026.11.22-e9042b2,
		 * from its own `--help` and by running it (see docs/architecture.md,
		 * "Going back to a conversation"): `cursor-agent --resume <chat id>`
		 * goes back to a chat. No documented flag sets the id of a new one, so
		 * a fresh Cursor starts as typed and its id is read at quit from its
		 * chats folder. `--worktree` and `--workspace` move the chat to another
		 * folder, so they start as typed too.
		 */
		resume: {
			fresh: null,
			resume: ["--resume"],
			picks: ["--resume", "--continue", "--print", "-p", "--new-session-id", "--cloud", "-c", "--background", "-b", "--worktree", "-w", "--workspace", "--list-models", "--help", "-h", "--version", "-v"],
			pickingLetters: "pcbwhv",
			subcommands: null,
			conversations: { store: "cursor-chats", folderVariable: "CURSOR_CONFIG_DIR", folder: ".cursor", xdgFolder: "cursor" },
		},
		/*
		 * Exit code 0 either way; `status` says which. It asks Cursor's server
		 * who is signed in, and still says signed in when that fails.
		 */
		signIn: {
			status: { arguments: ["status", "--format", "json"], answer: "cursor-json", keysNotCounted: ["CURSOR_API_KEY"], checked: "Cursor CLI 2026.11.22-e9042b2 on Linux on 2026-11-25" },
			login: { arguments: ["login"], checked: "Cursor CLI 2026.12.15-99da7c2 on Linux on 2026-12-20" },
		},
		generate: {
			// Ask mode alone still reads files and runs commands, so a file in the folder denies every tool.
			arguments: ["-p", "--mode", "ask", "--sandbox", "enabled", "--trust", "--output-format", "text"],
			files: [{
				path: [".cursor", "cli.json"],
				text: `${JSON.stringify({ permissions: { allow: [], deny: ["Shell(*)", "Read(**)", "Read(/**)", "Write(**)", "Write(/**)", "WebFetch(*)", "Mcp(*:*)"] } })}\n`,
			}],
			checked: "Cursor CLI 2026.11.22-e9042b2 on 2026-11-24",
			caveat: "Cursor CLI has no switch for its tools: a settings file denies them. It may keep the chat, and your MCP servers may connect.",
		},
		/*
		 * Cursor CLI writes no OSC 7501. Checked with 2026.11.22-e9042b2 on
		 * 2026-11-22 by running it interactively: it reads its user hooks from
		 * `~/.cursor/hooks.json` in the home folder, whatever
		 * `CURSOR_CONFIG_DIR` names, and runs `sessionStart`,
		 * `beforeSubmitPrompt`, and `stop` with no terminal. A hook that prints
		 * nothing, leaves its input unread, or names a missing command lets the
		 * turn go on. No event ran while it waited for a shell command's
		 * approval or a question's answer, so no needs you (issue 352; edit and
		 * MCP approval not tried): `beforeShellExecution` runs for every shell command
		 * before Cursor decides whether to ask, so mapping it would alert for
		 * commands that never wait. Esc and Ctrl+C run `stop`, so an
		 * interrupted turn shows done.
		 *
		 * On Windows, 2026.12.29-c9d2c23 reads the same `~\.cursor\hooks.json`
		 * and runs a hook's command in Windows PowerShell, so the app writes
		 * `status-hook.ps1` there; run interactively on Windows 11 on
		 * 2026-12-31, it ran all three events (issue 1595).
		 */
		/*
		 * cursor-agent 2026.12.02-5c6ebdc shows usage only in its interactive
		 * screen (`/usage`); `status` and `about --format json` give none, and
		 * there is no headless mode for it. So its limits are read with a user
		 * API key the person pastes, exchanged and asked as cursor-agent itself
		 * does (see ./cursor-usage.ts). The requests and the answer's fields
		 * were read from cursor-agent 2026.12.02-5c6ebdc's own code, then run
		 * with a Team plan's user API key, on 2026-12-02 (see
		 * docs/verification.md).
		 */
		usage: {
			source: "key",
			protocol: "cursor-dashboard",
			keyFrom: "Cursor's dashboard, under Integrations, User API Keys",
			checked: "cursor-agent 2026.12.02-5c6ebdc's requests, run with a user API key on Linux on 2026-12-02",
		},
		/*
		 * No answer mode: run by hand with cursor-agent 2026.12.02-5c6ebdc on
		 * 2026-12-06, `-p --mode ask --sandbox enabled` refused to write only
		 * because the model chose to: its shell tool still ran commands, and
		 * `--sandbox enabled` without ask mode let `touch` write into the
		 * folder. A settings file that denies every tool would have to be
		 * written into the repository, so it is null (issue 674).
		 */
		answer: null,
		// Its CLI has no exception. Support replies in Cursor's forum do not change the policy.
		terms: {
			allows: "not-offered",
			why: 'Cursor\'s policy bars access "through automated or non-human means", so it gets no role and no place in Dispatch.',
			source: "https://cursor.com/acceptable-use-policy",
			date: "2026-12-26",
			read: true,
		},
		status: {
			source: "hook",
			app: "cursor",
			hook: {
				format: "cursor-hooks",
				file: [".cursor", "hooks.json"],
				events: [
					{ event: "sessionStart", state: "idle" },
					{ event: "beforeSubmitPrompt", state: "working" },
					{ event: "stop", state: "done" },
				],
				timeout: 5,
				checked: "Cursor CLI 2026.11.22 on 2026-11-22",
				run: true,
				// Cursor CLI 2026.12.29-c9d2c23 runs a hook in Git Bash where `MSYSTEM` is set, but writes it for PowerShell (issue 1595).
				caveat: "On Windows, Cursor CLI started from Git Bash takes no prompt while one of your hooks is on, this one too: it runs them in a shell that cannot read them.",
			},
		},
	},
	{
		// Its own product and plan, though it keeps its files in `~/.gemini/antigravity-cli`.
		id: "antigravity",
		name: "Antigravity CLI",
		label: "Antigravity",
		provider: "google",
		executables: ["agy"],
		sharedExecutables: [],
		default: false,
		command: "agy",
		// Timber 0.5.2 runs it natively, with a model and an effort (Coding-M8s/timber#308).
		arenaTool: "antigravity",
		arenaModelExample: null,
		/*
		 * Google's Antigravity terms (Section 6 of https://antigravity.google/terms,
		 * and https://antigravity.google/docs/faq, read on 2026-12-11) allow
		 * running the unmodified `agy` as a tool, signed in as the person, and
		 * forbid using its entitlements elsewhere, so the group says whose plan
		 * every attempt draws on.
		 */
		// From `agy --help` of Antigravity CLI 1.6.4, checked 2026-12-26. Most of its models name their level instead.
		models: { flags: ["--model"], effort: { flags: ["--effort"], levels: ["none", "low", "medium", "high", "xhigh", "max"] } },
		arenaOwnPlan: true,
		mark: {
			// Cut close around the shape, as the kit draws it in 0 0 180 180.
			viewBox: "20 20 140 140",
			paths: [
				{ d: "M144.248 149.062C151.748 154.688 162.998 150.938 152.685 140.625C121.748 110.625 128.31 28.125 89.8727 28.125C51.4352 28.125 57.9977 110.625 27.0602 140.625C15.8102 151.875 27.9977 154.688 35.4977 149.062C64.5602 129.375 62.6852 94.6875 89.8727 94.6875C117.06 94.6875 115.185 129.375 144.248 149.062Z" },
			],
			// Antigravity's one-color mark, dark or light: here the theme's text color.
			fill: "currentColor",
			// A trademark of its maker, shown only to say which agent a session runs.
			source: "Antigravity's mark, antigravity-icon__one-color.svg in the brand kit at https://antigravity.google/press/ (from https://antigravity.google/assets/image/brand/antigravity-icon__one-color.svg), taken on 2026-12-10.",
		},
		/*
		 * `agy --conversation <id>` goes back to a conversation and
		 * `--continue` to the last one, from Antigravity CLI 1.5.28's own
		 * `--help`, but no flag sets the id of a new one, and where it keeps
		 * them (`~/.gemini/antigravity-cli/conversations`) was not read. Not
		 * run, so it starts as typed for now.
		 */
		resume: null,
		/*
		 * Exit code 0 with a line "Signed in as <email> (...)." on standard
		 * output; 1 with "Error: not signed in; run 'agy login' to sign in" on
		 * standard error, after any warnings. It keeps its login in the system
		 * keyring, so an empty home folder alone still says signed in. A
		 * settings file it cannot read changes neither answer. It asks Google
		 * to refresh its token: offline it ends with 1 and "Error: could not
		 * verify saved credentials", which is not known. It does not work with
		 * `GEMINI_API_KEY` or `GOOGLE_API_KEY` (`-p` with only the first set
		 * still asks to sign in), so no key is listed.
		 */
		signIn: {
			status: { arguments: ["login", "--status"], answer: "antigravity-text", keysNotCounted: [], checked: "Antigravity CLI 1.5.28 on Linux on 2026-12-10" },
			login: { arguments: ["login"], checked: "Antigravity CLI 1.6.1 on Linux on 2026-12-20" },
		},
		/*
		 * With no `-p` and its input piped, it runs once in print mode on that
		 * input. `-p` is left out on purpose: it takes the prompt only as an
		 * argument, which would put the diff on the command line. No flag turns
		 * its tools off, and rules that deny them leave web search and
		 * subagents, so an agent of the folder's own with no tools runs. agy
		 * still gives it `manage_task`, which only acts on background tasks
		 * the run started, and it can start none. The
		 * folder's agent wins over the person's of the same name, and without
		 * its file agy ends with 1 and "unknown agent". The deny rules stay
		 * under it. `--no-server` keeps the run in this process, so Stop ends
		 * it, and `--disable-slash-commands` keeps a prompt from expanding one.
		 */
		generate: {
			arguments: ["--no-server", "--agent", "timber-app-text", "--disable-slash-commands", "--settings", "settings.json", "--output-format", "text"],
			files: [
				{
					path: [".agents", "agents", "timber-app-text.md"],
					text: "---\nname: timber-app-text\ndescription: Writes text from its input, with no tools.\ntools: []\nexcludeDefaultComponents: true\n---\nReply with text only.\n",
				},
				{
					path: ["settings.json"],
					text: `${JSON.stringify({ permissions: { allow: [], ask: [], deny: ["command(*)", "read_file(*)", "write_file(*)", "read_url(*)", "execute_url(*)", "mcp(*)"] } })}\n`,
				},
			],
			checked: "Antigravity CLI 1.6.1 on 2026-12-21",
			caveat: "Antigravity CLI keeps each run as a conversation in its own folder, with the diff in it. Your hooks run and your MCP servers start, and a server that does not answer can hold the run up.",
		},
		/*
		 * `usage --json` prints one JSON line and exits 0, with no input,
		 * spending no tokens and asking no model. Its quota is under
		 * `command.data.groups[].buckets[]`; the line also holds a
		 * conversation id, which is dropped. Signed out, its status command
		 * says so first and this is not run.
		 */
		usage: { source: "client", arguments: ["usage", "--json"], protocol: "agy-usage", checked: "Antigravity CLI 1.5.28 on Linux on 2026-12-10" },
		// No read-only mode was run by hand with a write refused.
		answer: null,
		/*
		 * Section 6 of the terms permits running the unmodified `agy` through
		 * its supported interfaces: in another app's window, as a tool or
		 * subagent of another harness, or headless. It bars making it a raw
		 * model proxy for an external agent loop, which an orchestrator is not,
		 * as it runs its own loop: so it may be the orchestrator too (the terms
		 * do not name that case). It is handed whole tasks only, so a follow-up
		 * must itself be a whole task: whatever sends one keeps to that, since
		 * the check cannot tell.
		 */
		terms: {
			allows: "automatic",
			why: "Google permits running the unmodified agy from another app. It is handed whole tasks only. It may be the orchestrator too.",
			source: "https://antigravity.google/terms",
			date: "2026-12-26",
			read: true,
		},
		/*
		 * Run with Antigravity CLI 1.6.1 on 2026-12-21 on Linux x64, through
		 * the app's own sessions (see docs/architecture.md, "Agent status"): it
		 * reports an approval, a question, and the end of a turn itself, once
		 * its probe is answered, so it gets no status hook. Its changelog lists
		 * this from 1.4.0.
		 */
		status: { source: "osc-7501", app: "antigravity", reports: ["working", "blocked", "done"] },
	},
	{
		id: "grok",
		name: "Grok Build",
		label: "Grok",
		provider: "xai",
		executables: ["grok"],
		sharedExecutables: [],
		default: false,
		command: "grok",
		arenaTool: "grok",
		arenaModelExample: null,
		// From `grok --help` of Grok Build 1.0.116 and its own user guide, checked 2026-12-26.
		models: { flags: ["--model", "-m"], effort: { flags: ["--reasoning-effort", "--effort"], levels: ["none", "minimal", "low", "medium", "high", "xhigh", "max"] } },
		arenaOwnPlan: false,
		mark: {
			viewBox: "56 56 400 400",
			paths: [
				{ d: "M210.484 312.759L343.465 210.383C349.984 205.364 359.302 207.322 362.408 215.117C378.758 256.231 371.454 305.64 338.925 339.563C306.397 373.487 261.137 380.927 219.768 363.983L174.577 385.803C239.394 432.008 318.104 420.581 367.289 369.251C406.303 328.564 418.386 273.104 407.088 223.091L407.19 223.198C390.807 149.726 411.218 120.359 453.03 60.3072C454.02 58.8833 455.01 57.4595 456 56L400.978 113.382V113.204L210.45 312.794" },
				{ d: "M183.042 337.641C136.519 291.294 144.54 219.567 184.236 178.203C213.59 147.59 261.683 135.096 303.666 153.464L348.755 131.75C340.632 125.627 330.221 119.042 318.275 114.414C264.277 91.2407 199.63 102.774 155.735 148.516C113.513 192.549 100.236 260.254 123.036 318.027C140.069 361.206 112.148 391.748 84.0229 422.575C74.0561 433.503 64.0553 444.431 56 456L183.007 337.677" },
			],
			// xAI's Grok mark is one color, black or white: here the theme's text color.
			fill: "currentColor",
			// A trademark of its maker, shown only to say which agent a session runs.
			source: "Grok's mark, from https://grok.com/images/favicon.svg (its two shapes, without the dark tile behind them), taken on 2026-11-22.",
		},
		/*
		 * Verified with Grok Build 1.0.92, from its own `--help` and by running
		 * it (see docs/architecture.md, "Going back to a conversation"):
		 * `grok --session-id <uuid>` starts a new conversation with an id the
		 * app chose, also in the interactive screen, and `grok --resume <uuid>`
		 * goes back to it. The two are never combined: Grok refuses that
		 * without `--fork-session`. `--worktree` and `--cwd` start it in another
		 * folder, so they start as typed.
		 */
		resume: {
			fresh: ["--session-id"],
			resume: ["--resume"],
			picks: ["--session-id", "-s", "--resume", "-r", "--continue", "-c", "--fork-session", "--single", "-p", "--prompt-file", "--prompt-json", "--worktree", "-w", "--cwd", "--help", "-h", "--version", "-v"],
			pickingLetters: "srcpwhv",
			// From `grok --help` of Grok Build 1.0.92, checked 2026-12-18: "Usage: grok [OPTIONS] [PROMPT]... [COMMAND]".
			subcommands: ["agent", "clone", "completions", "dashboard", "doctor", "du", "disk-usage", "export", "help", "inspect", "leader", "login", "logout", "mcp", "memory", "models", "plugin", "sessions", "setup", "trace", "update", "usage", "version", "v", "worker", "worktree", "wrap"],
			conversations: { store: "grok-sessions", folderVariable: "GROK_HOME", folder: ".grok" },
		},
		signIn: { status: null, login: { arguments: ["login"], checked: "Grok Build 1.0.92 on Linux on 2026-12-20" } },
		generate: {
			// `--tools ""` means every tool to Grok, so one harmless tool is all it is left.
			arguments: ["--no-memory", "--no-subagents", "--disable-web-search", "--no-plan", "--tools", "todo_write", "--permission-mode", "dontAsk", "--output-format", "plain", "-p"],
			files: [],
			checked: "Grok Build 1.0.92 on 2026-11-24",
			caveat: "Grok Build keeps each run as a session in its own folder, with the diff in it, and your MCP servers may connect.",
		},
		/*
		 * Run with Grok Build 1.0.92 on 2026-11-25 on Linux x64, through the
		 * app's own sessions (see docs/verification.md): it reports an approval,
		 * a question, and the end of a turn itself, so it gets no status hook.
		 */
		usage: null,
		answer: null,
		// xAI's site refused the read (HTTP 403). By hand until its terms are read and recorded, and one full run is tested.
		terms: {
			allows: "by-hand",
			why: "xAI's terms are not read, and no full run is tested.",
			source: "https://x.ai/legal/terms-of-service",
			date: "2026-12-26",
			read: false,
		},
		status: { source: "osc-7501", app: "grok", reports: ["working", "blocked", "done"] },
	},
	{
		id: "opencode",
		name: "OpenCode",
		label: "OpenCode",
		provider: null,
		executables: ["opencode"],
		sharedExecutables: [],
		default: false,
		command: "opencode",
		arenaTool: "opencode",
		arenaModelExample: null,
		// `opencode --help` of 2.4.1, checked 2026-12-26, has no model flag: only `opencode run` does, which ends after one turn.
		models: null,
		arenaOwnPlan: false,
		mark: {
			viewBox: "0 0 240 300",
			paths: [
				{ d: "M180 240H60V120H180V240Z", opacity: 0.2 },
				{ d: "M180 60H60V240H180V60ZM240 300H0V0H240V300Z" },
			],
			// OpenCode's mark is one color, dark or light, with its inner square faint: here the theme's text color.
			fill: "currentColor",
			// A trademark of its maker, shown only to say which agent a session runs.
			source: "OpenCode's mark, opencode-logo-transparent-light.svg in the brand kit at https://opencode.ai/brand, taken on 2026-11-22.",
		},
		resume: null,
		signIn: { status: null, login: { arguments: ["auth", "login"], checked: "OpenCode 2.4.1 on Linux on 2026-12-20" } },
		generate: null,
		/*
		 * OpenCode 1 writes no OSC 7501. Built from the source of OpenCode
		 * 1.19.6 (github.com/anomalyco/opencode, tag v1.19.6) on 2026-11-22,
		 * and run with it on 2026-11-25: busy, permission.asked, answered, and
		 * idle were written; no question was asked. It loads every `.js` file in `plugins` of its config folder,
		 * `XDG_CONFIG_HOME/opencode` or `~/.config/opencode`, and gives a
		 * plugin `session.status` (busy, idle), `permission.asked` and
		 * `.replied`, and `question.asked`, `.replied`, and `.rejected`. The
		 * plugin (`OPENCODE_STATUS_PLUGIN`) turns those into the events here.
		 *
		 * On Windows 11, 1.19.6 names `~\.config\opencode` as its config
		 * folder (`opencode debug paths`) and, run on 2026-12-31, loaded the
		 * plugin from `plugins` there and wrote busy and idle (issue 1595).
		 *
		 * OpenCode 2 does not load this plugin and needs none: 2.4.1, run on
		 * 2026-11-25, reports itself through OSC 7501 as `opencode`, with
		 * `idle` where others say `done` (see ./program-status.ts).
		 */
		/*
		 * OpenCode's client prints no plan limits: `opencode stats` of OpenCode
		 * 2.4.1 shows usage statistics kept on this computer. Its subscription,
		 * OpenCode Go, documents a usage endpoint that answers a personal API
		 * key made in the OpenCode Console, with its 5-hour, weekly, and
		 * monthly windows (see ./opencode-usage.ts). OpenCode with another
		 * provider's key has no plan of its own to show, and the row's "Show
		 * plan limits" switch turns the meter off.
		 */
		usage: {
			source: "key",
			protocol: "opencode-go",
			keyFrom: "the OpenCode Console (opencode.ai/console), as a personal key of an account with OpenCode Go",
			checked: "OpenCode Go's documented usage endpoint (opencode.ai/docs/go), read on 2026-12-20; its 401 run without a key that day, its 200 and 403 from the docs, not run",
		},
		answer: null,
		/*
		 * Its rule depends on the sign-in, and the person says which:
		 * `opencode auth list` of 2.4.1 lists saved credentials, not the one a
		 * session uses (see docs/architecture.md, "Provider rules"). OpenCode's
		 * own terms for its hosted models, read on 2026-12-26, do not name
		 * another program driving it, though they bar automatic extraction and
		 * processes run while not logged in, in general words.
		 */
		terms: {
			allows: "by-hand",
			why: "Timber cannot tell how it signs in.",
			source: "https://opencode.ai/docs/providers/",
			date: "2026-12-26",
			read: true,
			signInKinds: [
				{ id: "own", label: "An API key, a local model, or OpenCode's own models", provider: "opencode", ownKey: true, allows: "automatic", why: "It uses no ChatGPT, Copilot or Claude plan. An API key's own provider may set further terms.", source: "https://opencode.ai/docs/providers/" },
				{ id: "chatgpt", label: "A ChatGPT plan", provider: "openai", allows: "by-hand", why: "OpenAI's terms do not address a ChatGPT plan in OpenCode.", source: "https://openai.com/policies/terms-of-use/" },
				{ id: "copilot", label: "GitHub Copilot", provider: "github", allows: "by-hand", why: "GitHub supports Copilot in OpenCode and says nothing about unattended use.", source: "https://github.blog/changelog/2026-01-16-github-copilot-now-supports-opencode/" },
				{ id: "claude", label: "Claude Pro or Max", provider: "anthropic", allows: "never", why: "Anthropic bars a Claude Pro or Max login in other tools.", source: "https://code.claude.com/docs/en/legal-and-compliance" },
			],
		},
		status: {
			source: "hook",
			app: "opencode",
			hook: {
				format: "opencode-plugin",
				file: [".config", "opencode", "plugins", "timber-app-status.js"],
				xdgFile: ["opencode", "plugins", "timber-app-status.js"],
				events: [
					{ event: "busy", state: "working" },
					{ event: "permission.asked", state: "blocked" },
					{ event: "question.asked", state: "blocked" },
					{ event: "answered", state: "working" },
					{ event: "idle", state: "done" },
				],
				checked: "OpenCode 1.19.6, run on 2026-11-25",
				run: true,
				caveat: "Only OpenCode 1 needs the plugin, and without it those sessions show only running or exited. OpenCode 2 reports its status itself and does not load it.",
			},
		},
	},
	{
		id: "copilot",
		name: "GitHub Copilot CLI",
		label: "Copilot",
		provider: "github",
		executables: ["copilot"],
		sharedExecutables: [],
		default: false,
		command: "copilot",
		arenaTool: "copilot",
		arenaModelExample: null,
		// As Timber's arena passes it (Timber's src/arena/tools.ts); not run here.
		models: { flags: ["--model"], effort: null },
		arenaOwnPlan: false,
		mark: {
			viewBox: "0 0 96 96",
			paths: [
				{ d: "M95.6877 67.9677C92.2446 73.9488 72.2522 88.0617 48 88.0617C23.7478 88.0617 3.75535 73.9488 0.312312 67.9677C0.0605215 67.5303 -0.0207525 67.031 -0.0207525 66.5263L-0.0207524 55.8787C-0.0207524 55.4373 0.0473833 54.9986 0.210699 54.5885C1.69959 50.8499 5.59895 45.4192 10.6313 43.9621C11.2985 42.2494 12.2867 39.7456 13.2087 37.8974C13.0543 36.4833 13 35.0248 13 33.5512C13 28.2274 14.1285 23.5576 17.5288 20.0801C19.117 18.4559 21.0876 17.21 23.4246 16.2735C29.0217 11.7264 36.992 7.90112 47.9136 7.90112C58.8352 7.90112 66.9783 11.7264 72.5754 16.2735C74.9124 17.21 76.883 18.4559 78.4712 20.0801C81.8715 23.5576 83 28.2274 83 33.5512C83 35.0248 82.9457 36.4833 82.7913 37.8974C83.7133 39.7456 84.7015 42.2494 85.3687 43.9621C90.401 45.4192 94.3004 50.8499 95.7893 54.5885C95.9526 54.9986 96.0208 55.4373 96.0208 55.8787L96.0208 66.5263C96.0208 67.031 95.9395 67.5303 95.6877 67.9677ZM51.253 32.2606C51.0828 30.9345 51.0018 29.747 50.9995 28.686L50.9995 28.6021C51.0048 25.5242 51.6776 23.5215 52.7524 22.2914C54.1172 20.7295 56.9379 19.5328 62.8829 20.1762C68.9059 20.828 72.2725 22.3229 74.1812 24.2749C76.0291 26.1648 76.9999 28.9922 76.9999 33.5512C76.9999 38.3951 76.3018 41.2568 74.767 42.9977C73.3075 44.6531 70.4335 46 64.1386 46C59.2994 46 56.5326 44.4261 54.7637 42.2493C52.8644 39.912 51.7955 36.4878 51.253 32.2606ZM44.747 32.2606C44.9172 30.9344 44.9982 29.747 45.0005 28.686L45.0005 28.6021C44.9952 25.5242 44.3224 23.5214 43.2476 22.2914C41.8828 20.7295 39.0621 19.5328 33.1171 20.1762C27.0941 20.828 23.7275 22.3229 21.8188 24.2749C19.9709 26.1647 19.0001 28.9922 19.0001 33.5512C19.0001 38.3951 19.6982 41.2568 21.233 42.9977C22.6925 44.6531 25.5665 46 31.8614 46C36.7006 46 39.4674 44.4261 41.2363 42.2493C43.1356 39.9119 44.2045 36.4878 44.747 32.2606ZM48.6889 43.9983C48.4592 43.9995 48.9185 43.9983 48.6889 43.9983C48.4594 43.9983 47.5408 43.9995 47.3111 43.9983C46.8877 44.7075 46.4168 45.3882 45.8926 46.0332C42.8139 49.8219 38.2182 52 31.8613 52C24.9615 52 19.9049 50.564 16.7324 46.9657C16.552 46.7611 16.3906 46.5469 16.3906 46.5469L16 46.9657L16 73.3023C21.7392 76.4213 34.0576 82.0184 48 82.0184C61.9424 82.0184 74.2608 76.4213 80 73.3023L80 46.9657L79.6094 46.5469C79.6094 46.5469 79.4772 46.728 79.2676 46.9657C76.0951 50.564 71.0385 52 64.1387 52C57.7818 52 53.1861 49.8219 50.1074 46.0332C49.5832 45.3882 49.1123 44.7075 48.6889 43.9983Z", fillRule: "evenodd" },
				{ d: "M58 57C60.2091 57 62 58.7909 62 61L62 69C62 71.2092 60.2091 73 58 73C55.7909 73 54 71.2092 54 69L54 61C54 58.7909 55.7909 57 58 57Z", fillRule: "evenodd" },
				{ d: "M38 57C40.2091 57 42 58.7909 42 61L42 69C42 71.2092 40.2091 73 38 73C35.7909 73 34 71.2092 34 69L34 61C34 58.7909 35.7909 57 38 57Z", fillRule: "evenodd" },
			],
			// GitHub's Copilot mark is one color, black or white: here the theme's text color.
			fill: "currentColor",
			// A trademark of its maker, shown only to say which agent a session runs.
			source: "GitHub's Copilot mark, Copilot_Icon_Black.svg in https://brand.github.com/GitHub_Logos.zip (from https://brand.github.com/brand-identity/copilot), taken on 2026-11-22.",
		},
		resume: null,
		signIn: { status: null, login: { arguments: ["login"], checked: "GitHub Copilot CLI 1.0.129 on Linux on 2026-12-28" } },
		generate: null,
		/*
		 * Run with 1.0.116 on Linux x64 on 2026-11-25 (see docs/architecture.md,
		 * "Agent status"): it reports without a probe. Its changelog first lists
		 * this in 1.0.106, which was not run, so an older one should show only
		 * running or exited. While it asks whether to trust a folder it reports `idle`.
		 */
		/*
		 * No meter, settled from GitHub's documentation on 2026-12-20 (issue
		 * 1062), not run: Copilot CLI was last run as 1.0.116, for its status
		 * above, and its usage was not checked then. GitHub's documentation
		 * shows a person's premium requests on GitHub.com, and in the CLI only
		 * as a warning near the limit, with no command that prints them. GitHub's
		 * REST report of a user's premium requests
		 * (`/users/{username}/settings/billing/premium_request/usage`) gives
		 * how many were used but not the plan's allowance, so no percent. Issue
		 * 1069 runs the current client to look for a headless form.
		 */
		usage: null,
		answer: null,
		terms: null,
		status: { source: "osc-7501", app: "copilot", reports: ["working", "blocked", "done"], idleMayAsk: true },
	},
	{
		id: "qwen",
		name: "Qwen Code",
		label: "Qwen Code",
		provider: null,
		executables: ["qwen"],
		sharedExecutables: [],
		default: false,
		command: "qwen",
		arenaTool: "qwen",
		arenaModelExample: null,
		// As Timber's arena passes it (Timber's src/arena/tools.ts); not run here.
		models: { flags: ["--model", "-m"], effort: null },
		arenaOwnPlan: false,
		mark: {
			viewBox: "0 0 140 140",
			paths: [
				{ d: "M112.116 58.7549C114.875 58.7549 117.432 60.2262 118.815 62.6172L131.684 84.9109C133.065 87.3021 133.066 90.2533 131.684 92.644L127.479 99.9243C126.102 102.315 123.54 103.787 120.78 103.787H112.381C111.006 103.786 109.674 103.416 108.518 102.753L92.8213 129.943L92.8128 129.951C91.4355 132.342 88.8726 133.813 86.1135 133.813H77.7139C74.9553 133.812 72.397 132.342 71.0147 129.951L66.8191 122.671C65.4375 120.28 65.4381 117.329 66.8191 114.938L97.0169 62.6172C98.3933 60.2263 100.957 58.756 103.716 58.7549H112.116Z" },
				{ d: "M27.615 39.9817C30.3724 39.9818 32.9221 41.4557 34.3057 43.844L64.512 96.1731C65.8944 98.5648 65.8947 101.515 64.512 103.906L60.3079 111.187C58.9308 113.577 56.3758 115.048 53.6172 115.049H27.8799C25.1213 115.048 22.563 113.577 21.1807 111.187L16.9766 103.906C15.5952 101.516 15.596 98.5638 16.9766 96.1731L21.1807 88.8928C21.8743 87.6952 22.8533 86.7206 24.009 86.0559L8.31202 58.866C6.93072 56.4757 6.93174 53.5235 8.31202 51.1328L12.5161 43.844C13.8923 41.456 16.4508 39.9841 19.2068 39.9817H27.615Z" },
				{ d: "M68.7844 6.20361C71.5411 6.20513 74.0924 7.67766 75.4751 10.0659L79.6792 17.3547C80.3724 18.5469 80.7131 19.8828 80.7131 21.217H112.116C114.875 21.217 117.432 22.6883 118.815 25.0793L123.019 32.3596C124.401 34.7502 124.4 37.7016 123.019 40.0928L118.815 47.3816C117.438 49.7713 114.874 51.2439 112.116 51.2439H51.7117C48.9537 51.2428 46.395 49.7716 45.0125 47.3816L40.8169 40.0928C39.4354 37.7017 39.4352 34.7506 40.8169 32.3596L53.6856 10.0659C55.0626 7.67766 57.6194 6.20475 60.3762 6.20361H68.7844Z" },
			],
			// Qwen Code's mark is one color: here the theme's text color.
			fill: "currentColor",
			// A trademark of its maker, shown only to say which agent a session runs.
			source: "Qwen Code's mark, sidebar-icon.svg of its VS Code companion, from https://github.com/QwenLM/qwen-code/blob/v0.28.4/packages/vscode-ide-companion/assets/sidebar-icon.svg, taken on 2026-11-27.",
		},
		/*
		 * Verified with Qwen Code 0.28.4 on Linux x64, from its own `--help` and
		 * by running it (see docs/architecture.md, "Going back to a conversation"):
		 * `qwen --session-id <uuid>` starts a new conversation with an id the app
		 * chose, and `qwen --resume <uuid>` goes back to it. The two are never
		 * combined: it refuses an id that already exists under `--session-id`.
		 * A conversation is `projects/<folder>/chats/<id>.jsonl`; before the
		 * first message only a `.runtime.json` is there, which `--resume` refuses.
		 */
		resume: {
			fresh: ["--session-id"],
			resume: ["--resume"],
			picks: ["--session-id", "--resume", "-r", "--continue", "-c", "--fork-session", "--worktree", "-p", "--prompt", "--acp", "--experimental-acp", "--input-format", "--output-format", "-o", "--list-extensions", "-l", "--help", "-h", "--version", "-v"],
			pickingLetters: "rcpolhv",
			subcommands: null,
			conversations: { store: "qwen-projects", folderVariable: "QWEN_HOME", folder: ".qwen" },
		},
		signIn: { status: null, login: null },
		generate: null,
		/*
		 * Run with Qwen Code 0.28.4 on Linux x64 on 2026-11-27 (see
		 * docs/architecture.md, "Agent status"): it reports itself as
		 * `qwen-code`, with no probe, so it gets no status hook. It reports
		 * working, a permission it asks for, and the end of a turn.
		 */
		/*
		 * No meter, settled from Qwen Code's documentation on 2026-12-20 (issue
		 * 1062), not run: Qwen Code was last run as 0.28.4, for its status
		 * above. Its free Qwen OAuth
		 * tier, the only plan it had, ended on 2026-04-15, and otherwise it
		 * bills the person's own API key, which has no plan. Issue 1069 checks
		 * the current client for a command that prints a quota.
		 */
		usage: null,
		answer: null,
		terms: null,
		status: { source: "osc-7501", app: "qwen", reports: ["working", "blocked", "done"] },
	},
	{
		id: "amp",
		name: "Amp",
		label: "Amp",
		provider: "amp",
		executables: ["amp"],
		sharedExecutables: [],
		default: false,
		command: "amp",
		arenaTool: "amp",
		// Timber 0.5.1 refuses another form: "Amp models are written provider/name, such as openai/gpt-6-astra." (2026-12-11).
		arenaModelExample: { model: "openai/gpt-6-astra", required: true },
		// As Timber's arena passes it (Timber's src/arena/tools.ts); not run here.
		models: { flags: ["--model"], effort: null },
		arenaOwnPlan: false,
		mark: {
			viewBox: "0 0 281 144",
			paths: [
				{ d: "M236.014 20C260.431 20.0001 280.602 37.4115 280.603 64.7432C280.602 93.5337 260.065 114.166 233.52 114.166C224.158 114.166 215.639 112.422 208.63 108.49C202.886 105.27 198.203 100.605 194.919 94.3379L188.115 141.822L187.946 143.016H174.214L174.448 141.423L191.772 22.4941H205.372L203.937 31.3369C212.143 23.8608 223.2 20.0002 236.014 20ZM47.082 20.1543C56.4435 20.1543 65.0012 21.8991 72.0488 25.8486C77.8222 29.0831 82.5323 33.7713 85.8271 40.085L88.1201 23.6924L88.2861 22.4932H101.863L89.1611 110.633L88.9873 111.826H75.4092L76.7227 102.855C68.5854 110.456 57.3981 114.323 44.5889 114.323C20.1709 114.323 0.000167223 96.9087 0 69.5771C0.000149745 40.7854 20.54 20.1549 47.082 20.1543ZM116.234 110.636L116.061 111.827H102.485L115.351 23.6855L115.521 22.4941H129.083L116.234 110.636ZM140.673 110.636L140.499 111.827H126.924L139.789 23.6855L139.96 22.4941H153.521L140.673 110.636ZM177.958 22.4941L165.108 110.636L164.935 111.827H151.36L164.225 23.6855L164.396 22.4941H177.958ZM48.4854 31.9844C27.8638 31.985 14.0133 48.3799 14.0127 68.9521C14.0127 77.7907 16.8094 86.1771 22.3145 92.334C27.7973 98.4657 36.0631 102.493 47.2402 102.493C67.8534 102.493 81.7122 85.9487 81.7129 65.3682C81.7129 55.4076 78.2493 47.0792 72.4131 41.2441C66.5794 35.4088 58.2871 31.9844 48.4854 31.9844ZM233.362 31.8291C212.749 31.8297 198.89 48.3716 198.89 68.9521C198.89 78.9123 202.356 87.2403 208.189 93.0742C214.023 98.9107 222.315 102.336 232.116 102.336C252.738 102.335 266.589 85.9407 266.59 65.3682C266.59 56.5296 263.795 48.1424 258.29 41.9863C252.807 35.8551 244.542 31.8291 233.362 31.8291Z" },
			],
			// Amp's wordmark is one color, dark or light: here the theme's text color.
			fill: "currentColor",
			// A trademark of its maker, shown only to say which agent a session runs.
			source: "Amp's wordmark, logo-light.svg in the press kit at https://ampcode.com/press-kit (from https://ampcode.com/logo-light.svg), taken on 2026-11-27.",
		},
		/*
		 * Amp keeps its threads on its own servers, with ids such as `T-<uuid>`
		 * that no flag sets for a new thread, and its only local record of a
		 * terminal's thread is an undocumented file with a hashed name. So the
		 * app cannot know a session's conversation, and Amp starts as typed.
		 */
		resume: null,
		// Its docs say `amp login` signs in, but it was not run, so Sign in is not offered; no command says whether it is signed in.
		signIn: { status: null, login: null },
		generate: null,
		/*
		 * Run with Amp 0.0.1795809628-g8ae72c on Linux x64 on 2026-11-27 (see
		 * docs/architecture.md, "Agent status"): it probes, then reports working,
		 * an approval it asks for (`blocked`, with no kind, seen with an ask rule
		 * for its shell tool, since by default it asks none), and the end of a turn. It
		 * reports nothing, not even `idle`, until it gets its first input, so
		 * `silentUntilInput` lets a prompt wait for its bracketed paste instead.
		 */
		/*
		 * No meter yet (issue 1062), not run: Amp was last run as
		 * 0.0.1795809628, for its status above. Amp's pricing page (ampcode.com/docs/pricing, read on
		 * 2026-12-20) says `amp usage` prints the credit balance, but what it
		 * prints is not documented, and it was not run, so there is nothing to
		 * read it by. Issue 1069 runs it and adds a recipe if it can be read.
		 */
		usage: null,
		answer: null,
		terms: null,
		status: { source: "osc-7501", app: "amp", reports: ["working", "blocked", "done"], silentUntilInput: true },
	},
	{
		id: "pi",
		name: "Pi",
		label: "Pi",
		provider: null,
		executables: ["pi"],
		sharedExecutables: [],
		default: false,
		command: "pi",
		arenaTool: "pi",
		// Pi 1.7.0 `--help`: `--model` "supports \"provider/id\""; `pi --list-models deepseek` listed deepseek-v4-pro (2026-12-11).
		arenaModelExample: { model: "deepseek/deepseek-v4-pro", required: false },
		// As Timber's arena passes it (Timber's src/arena/tools.ts); not run here. Pi takes no `--model=x`.
		models: { flags: ["--model"], effort: null },
		arenaOwnPlan: false,
		mark: {
			viewBox: "0 0 560 560",
			paths: [
				{ d: "M420 280H280V140H0V0H420V280Z" },
				{ d: "M560 560H420V280H560V560Z" },
				{ d: "M140 560H0V140H140V280H280V420H140V560Z" },
			],
			// Pi's mark is one color, dark or light: here the theme's text color.
			fill: "currentColor",
			// A trademark of its maker, shown only to say which agent a session runs.
			source: "Pi's mark, from https://pi.dev/favicon.svg, taken on 2026-11-27.",
		},
		/*
		 * Verified with Pi 1.7.0 on Linux x64, from its own `--help` and by
		 * running it (see docs/architecture.md, "Going back to a conversation"):
		 * `pi --session-id <id>` goes back to the session with that id in the
		 * working folder, creating it otherwise, so a new conversation and a
		 * return to one both use it. It refuses `--session-id` with `--session`,
		 * `--continue`, or `--resume`. A session file is written once there is a
		 * message: `sessions/<folder>/<time>_<id>.jsonl`. On a fresh start it prints
		 * "Warning: No project session found with id '<id>'; creating a new
		 * session with that id." Pi reads no group of short options (`-cp` is an
		 * unknown option) and has short options of several letters, such as `-nc`,
		 * so `pickingLetters` is empty.
		 */
		resume: {
			fresh: ["--session-id"],
			resume: ["--session-id"],
			picks: ["--continue", "-c", "--resume", "-r", "--session", "--session-id", "--fork", "--no-session", "--session-dir", "--agent-dir", "--print", "-p", "--mode", "--export", "--list-models", "--help", "-h", "--version", "-v"],
			pickingLetters: "",
			subcommands: null,
			conversations: { store: "pi-sessions", folderVariable: "PI_CODING_AGENT_DIR", folder: ".pi/agent" },
		},
		signIn: { status: null, login: null },
		generate: null,
		/*
		 * Run with Pi 1.7.0 on Linux x64 on 2026-11-27 (see docs/architecture.md,
		 * "Agent status"): it reports after the app answers its probe, working and
		 * the end of a turn, and `blocked` only for a dialog of an extension.
		 */
		/*
		 * No meter, settled from Pi's documentation (docs/providers.md of its
		 * package) on 2026-12-20 (issue 1062), not run: Pi was last run as
		 * 1.7.0, for its status above. Pi has no plan of its own. It runs on the person's provider keys,
		 * or signs in to another vendor's plan (ChatGPT, Claude, GitHub Copilot,
		 * and others), whose limits are that vendor's.
		 * Issue 1069 checks the current client for a command that prints limits.
		 */
		usage: null,
		answer: null,
		terms: null,
		status: { source: "osc-7501", app: "pi", reports: ["working", "done"] },
	},
] as const satisfies readonly AgentDefinition[];

/** The id of an agent in the table. */
export type AgentId = typeof ROWS[number]["id"];

/** The agents the app knows, in the order their presets are offered. */
export const AGENTS: readonly (AgentDefinition & { id: AgentId })[] = ROWS;

/**
 * The last part of a path, on either kind of separator. A Windows `.exe`
 * name is cut and, as Windows reads it, in any case; any other name keeps
 * its case.
 */
export function executableName(executable: string): string {
	const last = executable.split(/[\\/]/).at(-1) ?? "";
	return last.toLowerCase().endsWith(".exe") ? last.slice(0, -4).toLowerCase() : last;
}

/**
 * The agent an executable is, by the last part of its path, or null. A name
 * other programs install too (`sharedExecutables`, such as `agent`) is the
 * agent only when `realPath`, the file the executable leads to with every
 * link followed, is named as one of its own `executables`; without
 * `realPath` it is no agent.
 */
export function agentByExecutable(executable: string, realPath?: string | null): (AgentDefinition & { id: AgentId }) | null {
	const name = executableName(executable);
	const own = AGENTS.find(agent => agent.executables.includes(name));
	if (own !== undefined) return own;
	if (realPath === undefined || realPath === null) return null;
	const real = executableName(realPath);
	return AGENTS.find(agent => agent.sharedExecutables.includes(name) && agent.executables.includes(real)) ?? null;
}

/** The agent with this id. */
export function agentById(id: AgentId): AgentDefinition & { id: AgentId } {
	return AGENTS.find(agent => agent.id === id)!;
}

/** Whether a word is the id of an agent in the table, as one read from a file or another process may not be. */
export function isAgentId(id: unknown): id is AgentId {
	return AGENTS.some(agent => agent.id === id);
}
