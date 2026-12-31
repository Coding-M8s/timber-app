/**
 * Where the keys the app keeps are (issue 1154), for Settings, About. Never a
 * key: only where each file's are.
 */

/**
 * - `keyring`: all of them in the system keyring.
 * - `file`: at least one in the file beside the settings, since the keyring did not take it.
 * - `unreadable`: in the system keyring, which does not give them now.
 * - `invalid`: the file cannot be read by this version, so no key in it is used.
 * - `none`: there are none.
 */
export type KeyPlace = "keyring" | "file" | "unreadable" | "invalid" | "none";

export interface KeyPlaces {
	/** The settings folder, which holds the four files. */
	folder: string;
	/** The phone bridge's secret key and the push private key (phone.json). */
	phone: KeyPlace;
	/** The API keys for agents' plan limits (agent-keys.json). */
	agents: KeyPlace;
	/** The Slack tokens (slack-tokens.json). */
	slack: KeyPlace;
	/** The keys of the pairings with my computers (computers.json). */
	computers: KeyPlace;
}
