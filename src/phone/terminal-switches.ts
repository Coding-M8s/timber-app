/** The phone's switches for its terminal (issues 1161, 1163, and 1165), each its own and on until turned off (issue 1223). What they do is in docs/phone.md. */

export const TAP_CURSOR = {
	title: "Tap to move the cursor",
	note: "A tap in what you are typing moves the cursor there: in a shell, Claude Code, and Codex. The cursor gets a ring around it. This choice stays on this phone.",
} as const;

export const ANSWERS = {
	title: "Answer buttons",
	note: "When Claude Code or Codex asks a question, show its choices as buttons under the terminal. The phone reads them from the terminal, and one tap types that answer.",
} as const;

export const KEEP_TYPING = {
	title: "Keep what you type while not connected",
	note: "Words you type in a terminal while this phone is not connected stay above its keys. Once it is connected again, one tap types them there, without Enter, and one throws them away. Nothing is sent by itself, and nothing is kept while a program asks for a password. Turning this off throws away what is kept. This choice stays on this phone.",
} as const;

/** Issue 1192: the gear in the header of every screen. Kept like the switches above. */
export const SETTINGS_EVERYWHERE = {
	title: "Settings on every screen",
	note: "Show the gear in the header of every screen, not only Workspace's. This choice stays on this phone.",
} as const;

/** The switch for the plan limits' button (issue 1193). */
export const PLAN_LIMITS_EVERYWHERE = {
	title: "Plan limits on every screen",
	note: "Show the fullest 5-hour plan limit of the desktop's agents in the header of every screen. Tap it for all of them. This choice stays on this phone.",
} as const;

/** On until the person turns it off: only the kept "off" counts. The page keeps one only when the person changes it. */
export const readSwitch = (value: string | null | undefined): boolean => value !== "off";
/** The choice as it is kept. */
export const writeSwitch = (on: boolean): string => on ? "on" : "off";
