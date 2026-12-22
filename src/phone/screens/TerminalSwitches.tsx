import type { TextSizeStore } from "../platform";
import { FIT_WIDTH, TAP_CURSOR, readSwitch, writeSwitch } from "../terminal-switches";
import { SwitchRow, useKeptSwitch } from "./SwitchRow";

/** Where the phone keeps its two switches for the terminal (issue 1161). */
export interface TerminalSwitchStores {
	fitWidth: TextSizeStore;
	tapCursor: TextSizeStore;
}

/** "Fit terminals to this phone" and "Tap to move the cursor" on the Settings screen, both off at first. */
export function TerminalSwitches({ stores }: { stores: TerminalSwitchStores }) {
	const fits = useKeptSwitch(stores.fitWidth, readSwitch, writeSwitch);
	const taps = useKeptSwitch(stores.tapCursor, readSwitch, writeSwitch);
	return (
		<>
			<SwitchRow name="fit-width" words={FIT_WIDTH} on={fits.on} change={fits.change} />
			<SwitchRow name="tap-cursor" words={TAP_CURSOR} on={taps.on} change={taps.change} />
		</>
	);
}
