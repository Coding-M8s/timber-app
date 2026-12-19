import { encode } from "uqr";
import { describeAgo } from "./fetch-format";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When a phone was last seen, in a few words: "just now", "5 minutes ago",
 * "3 hours ago", "yesterday", then the date. "never" when it never was.
 */
export function describeLastSeen(lastSeen: number | null, now: number): string {
	if (lastSeen === null) return "never";
	const age = Math.max(0, now - lastSeen);
	if (age < DAY_MS) return describeAgo(lastSeen, now);
	if (age < 2 * DAY_MS) return "yesterday";
	return new Date(lastSeen).toLocaleDateString(undefined, { dateStyle: "medium" });
}

/** The text after a phone's name: " · connected now" or " · last seen 5 minutes ago", and which phone added it when it is a home-screen app (issue 860). */
export function describePhoneState(phone: { connected: boolean; lastSeen: number | null; addedFrom?: string | null }, now: number): string {
	const state = phone.connected ? "connected now" : `last seen ${describeLastSeen(phone.lastSeen, now)}`;
	return phone.addedFrom == null ? state : `added from ${phone.addedFrom} · ${state}`;
}

/** The QR code of a link as one SVG path of black squares on a grid with a quiet zone of 4 modules, plus the grid's size. */
export function qrPath(link: string): { path: string; size: number } {
	const { data, size: modules } = encode(link, { border: 0, ecc: "M" });
	const quiet = 4;
	let path = "";
	for (let y = 0; y < modules; y += 1) {
		for (let x = 0; x < modules; x += 1) {
			if (data[y]?.[x]) path += `M${x + quiet} ${y + quiet}h1v1h-1z`;
		}
	}
	return { path, size: modules + quiet * 2 };
}
