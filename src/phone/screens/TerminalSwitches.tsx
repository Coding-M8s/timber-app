import type { TextSizeStore } from "../platform";
import { ANSWERS, FIT_WIDTH, TAP_CURSOR, readSwitch, writeSwitch } from "../terminal-switches";
import { SwitchRow, useKeptSwitch } from "./SwitchRow";

/** Where the phone keeps its switches for the terminal (issues 1161 and 1163). */
export interface TerminalSwitchStores {
	fitWidth: TextSizeStore;
	tapCursor: TextSizeStore;
	answers: TextSizeStore;
}

/** "Fit terminals to this phone", "Tap to move the cursor", and "Answer buttons" on the Settings screen, each off at first. */
export function TerminalSwitches({ stores }: { stores: TerminalSwitchStores }) {
	const fits = useKeptSwitch(stores.fitWidth, readSwitch, writeSwitch);
	const taps = useKeptSwitch(stores.tapCursor, readSwitch, writeSwitch);
	const answers = useKeptSwitch(stores.answers, readSwitch, writeSwitch);
	return (
		<>
			<SwitchRow name="fit-width" words={FIT_WIDTH} on={fits.on} change={fits.change} />
			<SwitchRow name="tap-cursor" words={TAP_CURSOR} on={taps.on} change={taps.change} />
			<SwitchRow name="answers" words={ANSWERS} on={answers.on} change={answers.change} />
		</>
	);
}
