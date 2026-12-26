/** The phone's switches for its terminal (issues 1161, 1163, and 1165), each its own and off at first. What they do is in docs/phone.md. */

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

export const KEEP_TYPING = {
	title: "Keep what you type while not connected",
	note: "Words you type in a terminal while this phone is not connected stay above its keys. Once it is connected again, one tap types them there, without Enter, and one throws them away. Nothing is sent by itself, and nothing is kept while a program asks for a password. Turning this off throws away what is kept. This choice stays on this phone.",
} as const;

/** Off until the person turns it on: only the kept "on" counts. */
export const readSwitch = (value: string | null | undefined): boolean => value === "on";
/** The choice as it is kept. */
export const writeSwitch = (on: boolean): string => on ? "on" : "off";
