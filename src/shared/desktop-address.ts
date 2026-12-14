/**
 * Where a web link from the desktop's terminal leads when the phone opens it
 * (issue 812). `localhost` in it means the desktop, while the phone's browser
 * would look on the phone. Pure, so it is tested without a page.
 */

import { webLink } from "./terminal";

export type LinkStep =
	/** Not a web link: nothing opens. */
	| { kind: "none" }
	/** Opens as it is. */
	| { kind: "open"; url: string }
	/** A web address the terminal shows as other text, so the person has to see it first. */
	| { kind: "hidden"; url: string }
	/**
	 * An address on the desktop itself. `reach` is the same address under the name the phone reaches the desktop by, or
	 * null for a name such as `app.localhost`, which a server tells its sites apart by and would not know under another.
	 */
	| { kind: "desktop"; url: string; reach: string | null };

const isLocalName = (host: string) => host.endsWith(".localhost");

/** Whether a host, as the URL parser writes it, is the machine the address is opened on. */
export function isOwnMachine(host: string): boolean {
	const name = host.replace(/\.$/, "");
	return name === "localhost" || isLocalName(name) || /^127(\.\d+){3}$/.test(name) || name === "0.0.0.0" || name === "[::1]" || name === "[::]" || name.startsWith("[::ffff:7f");
}

/**
 * What tapping `address` does on a page the desktop serves at `pageHost` (`location.hostname`). `shown` is the link's text:
 * a program can mark any text as a link (OSC 8), and what it printed may come from anywhere.
 */
export function linkStepFor(address: string, pageHost: string, shown = address): LinkStep {
	const url = webLink(address);
	if (url === null) return { kind: "none" };
	const parsed = new URL(url);
	// A page that is itself on this machine, as the demo is, reaches the same servers.
	if (!isOwnMachine(parsed.hostname) || isOwnMachine(pageHost)) return { kind: webLink(shown.trim()) === url ? "open" : "hidden", url };
	if (isLocalName(parsed.hostname.replace(/\.$/, ""))) return { kind: "desktop", url, reach: null };
	parsed.hostname = pageHost;
	return { kind: "desktop", url, reach: parsed.href };
}
