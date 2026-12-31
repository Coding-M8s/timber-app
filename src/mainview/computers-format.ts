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
