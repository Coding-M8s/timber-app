import type { TextSizeStore } from "../platform";
import { ANSWERS, KEEP_TYPING, TAP_CURSOR, readSwitch, writeSwitch } from "../terminal-switches";
import { SwitchRow, useKeptSwitch } from "./SwitchRow";

/** Where the phone keeps its switches for the terminal (issues 1161, 1163, and 1165). */
export interface TerminalSwitchStores {
	tapCursor: TextSizeStore;
	answers: TextSizeStore;
	keepTyping: TextSizeStore;
}

/** "Tap to move the cursor", "Answer buttons", and "Keep what you type while not connected" on the Settings screen, each on until turned off. `dropKept` throws away the words kept, as the last one is turned off. */
export function TerminalSwitches({ stores, dropKept }: { stores: TerminalSwitchStores; dropKept: () => void }) {
	const taps = useKeptSwitch(stores.tapCursor, readSwitch, writeSwitch);
	const answers = useKeptSwitch(stores.answers, readSwitch, writeSwitch);
	const keeps = useKeptSwitch(stores.keepTyping, readSwitch, writeSwitch);
	const changeKeeps = () => {
		if (keeps.on) dropKept();
		keeps.change();
	};
	return (
		<>
			<SwitchRow name="tap-cursor" words={TAP_CURSOR} on={taps.on} change={taps.change} />
			<SwitchRow name="answers" words={ANSWERS} on={answers.on} change={answers.change} />
			<SwitchRow name="keep-typing" words={KEEP_TYPING} on={keeps.on} change={changeKeeps} />
		</>
	);
}
