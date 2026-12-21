import { PINCH_TEXT, readPinch, writePinch } from "../pinch";
import type { TextSizeStore } from "../platform";
import { SwitchRow, useKeptSwitch } from "./SwitchRow";

/** "Pinch to change the terminal's text size" (issue 954) on the Settings screen, off at first. */
export function PinchRow({ store }: { store: TextSizeStore }) {
	const { on, change } = useKeptSwitch(store, readPinch, writePinch);
	return <SwitchRow name="pinch" words={PINCH_TEXT} on={on} change={change} />;
}
