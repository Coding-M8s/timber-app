import type { TextSizeStore } from "../platform";
import { ANSWERS, TAP_CURSOR, readSwitch, writeSwitch } from "../terminal-switches";
import { SwitchRow, useKeptSwitch } from "./SwitchRow";

/** Where the phone keeps its switches for the terminal (issues 1161 and 1163). */
export interface TerminalSwitchStores {
	tapCursor: TextSizeStore;
	answers: TextSizeStore;
}

/** "Tap to move the cursor", and "Answer buttons" on the Settings screen, each on until turned off. */
export function TerminalSwitches({ stores }: { stores: TerminalSwitchStores }) {
	const taps = useKeptSwitch(stores.tapCursor, readSwitch, writeSwitch);
	const answers = useKeptSwitch(stores.answers, readSwitch, writeSwitch);
	return (
		<>
			<SwitchRow name="tap-cursor" words={TAP_CURSOR} on={taps.on} change={taps.change} />
			<SwitchRow name="answers" words={ANSWERS} on={answers.on} change={answers.change} />
		</>
	);
}
