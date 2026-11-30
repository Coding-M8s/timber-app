/**
 * The address a repository's ports open at (issue 514): a template saved per
 * repository, such as `http://www.example.localhost:{port}`, with the host
 * port filled in by plain text replacement. It is kept in the app's settings
 * on this machine only, never in a repository or in Timber's config.
 * Everything here is pure.
 */

import { webLink } from "./terminal";

/** What a template holds where the host port goes. */
const PORT_PLACEHOLDER = "{port}";

/** The address of a port when its repository saved no template. */
export const DEFAULT_PORT_ADDRESS = `http://localhost:${PORT_PLACEHOLDER}`;

/** The templates saved, by the path of a repository's primary checkout. */
export type PortAddresses = Record<string, string>;

/** What saving a template answered. */
export type PortAddressResult =
	| { outcome: "saved"; addresses: PortAddresses }
	/** The template is not one an address can be made from: nothing was saved. */
	| { outcome: "refused"; message: string }
	/** The repository is not in the list: nothing was saved. */
	| { outcome: "unknown" }
	/** The repositories come from TIMBER_APP_REPOS, so nothing is saved. */
	| { outcome: "overridden" }
	| { outcome: "failed"; message: string };

/** A template with every `{port}` replaced by the host port. Plain text: nothing in it is read as a pattern. */
export function fillPortAddress(template: string, hostPort: number): string {
	return template.replaceAll(PORT_PLACEHOLDER, String(hostPort));
}

/** The ports a template is filled with to check it: the smallest and the largest, so no real port makes a broken address. */
const CHECK_PORTS = [1, 65535];

/** The most characters a template can have. */
export const MAX_PORT_ADDRESS_LENGTH = 2000;

/**
 * What a typed template saves: a template, null to clear it when nothing
 * is typed, or why it is refused. Spaces around it are dropped. It has to
 * hold `{port}`, and once that is filled in, be an http or https link
 * the browser is handed as it is (`webLink`, as `openLink` checks it): no
 * spaces or control characters in it.
 */
export function checkPortAddress(text: string): { ok: true; template: string | null } | { ok: false; message: string } {
	const template = text.trim();
	if (template === "") return { ok: true, template: null };
	if (template.length > MAX_PORT_ADDRESS_LENGTH) return { ok: false, message: `The address can have at most ${MAX_PORT_ADDRESS_LENGTH} characters.` };
	if (!template.includes(PORT_PLACEHOLDER)) return { ok: false, message: `The address needs ${PORT_PLACEHOLDER} where the port goes.` };
	if (!/^https?:\/\//i.test(template)) return { ok: false, message: "The address has to start with http:// or https://." };
	if (CHECK_PORTS.some(port => webLink(fillPortAddress(template, port)) === null)) {
		return { ok: false, message: "With a port filled in, that is not a web address. Write it as http://host:{port}, with no spaces." };
	}
	return { ok: true, template };
}

/** The template a repository saved, or null. Safe for any path, `__proto__` too. */
export function portAddressOf(addresses: PortAddresses, repository: string): string | null {
	return Object.hasOwn(addresses, repository) ? addresses[repository]! : null;
}

/** The templates with one saved, or with null taken away. */
export function withPortAddress(addresses: PortAddresses, repository: string, template: string | null): PortAddresses {
	const next = { ...addresses };
	if (template === null) delete next[repository];
	else next[repository] = template;
	return next;
}

/**
 * The templates as a settings file holds them: only those of repositories
 * in `repositories`, each one `checkPortAddress` takes. Anything else is
 * dropped on its own.
 */
export function readPortAddresses(value: unknown, repositories: readonly string[]): PortAddresses {
	const addresses: PortAddresses = {};
	if (typeof value !== "object" || value === null || Array.isArray(value)) return addresses;
	for (const [repository, template] of Object.entries(value)) {
		if (!repositories.includes(repository) || typeof template !== "string") continue;
		const checked = checkPortAddress(template);
		if (checked.ok && checked.template !== null) addresses[repository] = checked.template;
	}
	return addresses;
}
