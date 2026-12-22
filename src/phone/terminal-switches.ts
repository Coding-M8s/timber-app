/** The phone's two switches for its terminal (issue 1161), each its own and off at first. What they do is in docs/phone.md. */

export const FIT_WIDTH = {
	title: "Fit terminals to this phone",
	note: "While you use a session here, its lines wrap to this phone's width, on the desktop too. The desktop gets its width back when you type or click there, or leave the session here. This choice stays on this phone.",
} as const;

export const TAP_CURSOR = {
	title: "Tap to move the cursor",
	note: "A tap in what you are typing moves the cursor there: in a shell, Claude Code, and Codex. The cursor gets a ring around it. This choice stays on this phone.",
} as const;

/** Off until the person turns it on: only the kept "on" counts. */
export const readSwitch = (value: string | null | undefined): boolean => value === "on";
/** The choice as it is kept. */
export const writeSwitch = (on: boolean): string => on ? "on" : "off";
