/** The phone's switches for its terminal (issues 1161 and 1163), each its own and off at first. What they do is in docs/phone.md. */

export const FIT_WIDTH = {
	title: "Fit terminals to this phone",
	note: "While you use a session here, its lines wrap to this phone's width, on the desktop too. The desktop gets its width back when you type or click there, or leave the session here. This choice stays on this phone.",
} as const;

export const TAP_CURSOR = {
	title: "Tap to move the cursor",
	note: "A tap in what you are typing moves the cursor there: in a shell, Claude Code, and Codex. The cursor gets a ring around it. This choice stays on this phone.",
} as const;

export const ANSWERS = {
	title: "Answer buttons",
	note: "When Claude Code or Codex asks a question, show its choices as buttons under the terminal. The phone reads them from the terminal, and one tap types that answer.",
} as const;

/** Issue 1192: the gear in the header of every screen. Kept like the switches above. */
export const SETTINGS_EVERYWHERE = {
	title: "Settings on every screen",
	note: "Show the gear in the header of every screen, not only Workspace's. This choice stays on this phone.",
} as const;

/** The switch for the plan limits' button (issue 1193). */
export const PLAN_LIMITS_EVERYWHERE = {
	title: "Plan limits on every screen",
	note: "Show the fullest plan limit of the desktop's agents in the header of every screen. Tap it for all of them. This choice stays on this phone.",
} as const;

/** Off until the person turns it on: only the kept "on" counts. */
export const readSwitch = (value: string | null | undefined): boolean => value === "on";
/** The choice as it is kept. */
export const writeSwitch = (on: boolean): string => on ? "on" : "off";
