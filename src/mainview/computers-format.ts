import type { ComputerReach, SavedComputer } from "../shared/computers";

/** The words of Settings, Computers (issue 1648). */

export const COMPUTERS_DESCRIPTION = "Other computers this one can reach. Each runs its own Timber.";

export const COMPUTERS_LINKS_LABEL = "What connects to this computer";

export const COMPUTERS_GROUPS = { add: "Add a computer", list: "My computers" } as const;

export const ADD_STEPS = "On the other computer, open Settings, Phone, press Connect a computer, and copy the link.";

export const LINK_LABEL = "Link from the other computer";

export const NAME_LABEL = "Name";

export const NAME_HINT = "Left empty, it is called what it calls itself.";

export const REMOVE_NOTE = "Remove forgets a computer and its keys here only. It lists this computer until you press Revoke there, in Settings, Phone.";

export const NO_COMPUTERS = "No computers added yet.";

export const CHECKING = "Checking whether it can be reached.";

/** Where a computer stands: what the last check said, or why it could not be made. */
export type ReachShown = ComputerReach | { state: "checking" } | { state: "failed"; message: string };

export function describeReach(reach: ReachShown): string {
	if (reach.state === "checking") return CHECKING;
	if (reach.state === "failed") return `Could not check: ${reach.message}`;
	if (reach.state === "reachable") return `Reachable at ${reach.address}`;
	if (reach.state === "refused") return "Reachable, but it no longer takes this computer. Add it again with a new link.";
	return "Not reachable";
}

export const describeAddresses = ({ addresses }: SavedComputer): string => addresses.join(" · ");

/* Switching the window to one of them (issue 1649): the title bar, the palette, and the screen over the workspace. */
export const THIS_COMPUTER = "This computer";
export const SWITCH_GROUP_LABEL = "Computer shown";
export const PALETTE_COMPUTERS_HEADING = "Computers";
export const SWITCH_BACK_LABEL = `Switch to ${THIS_COMPUTER.toLowerCase()}`;
export const switchToLabel = (name: string): string => `Switch to ${name}`;
export const switchToHint = (name: string): string => `Shows ${name} in this window. Sessions on both computers keep running.`;
export const SWITCH_BACK_HINT = "Shows this computer's own work again. Sessions on both computers keep running.";
export const youAreOn = (name: string): string => `You are on ${name}`;
export const connectingTo = (name: string): string => `Connecting to ${name}`;
export const lostConnection = (name: string): string => `Lost the connection to ${name}. Its sessions keep running there. Trying again.`;
export const cannotReach = (name: string): string => `${name} cannot be reached`;
export const CANNOT_REACH_TEXT = "Check that Timber runs there with Let phones connect on, and that both are on the same network.";
export const TRYING_AGAIN = "Trying again.";
export const noLongerTakes = (name: string): string => `${name} no longer takes this computer`;
export const ADD_AGAIN_TEXT = "Add it again with a new link from its Connect a computer.";
export const COMPUTERS_SETTINGS_LABEL = "Computers settings";
