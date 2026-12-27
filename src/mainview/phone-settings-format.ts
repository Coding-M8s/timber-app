import { encode } from "uqr";
import type { PhoneAway, PhoneBridgeStatus } from "../shared/phone/settings";
import { describeAgo } from "./fetch-format";

/** The headings of Settings, Phone's groups, for the section and the Settings search. */
export const PHONE_GROUPS = {
	connection: "Connection",
	pair: "Connect a phone",
	paired: "Paired phones",
	reports: "Problem reports",
	notifications: "Phone notifications",
	permissions: "What phones may do",
} as const;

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

/** How a phone stands, under its name: "Connected now" or "Last seen 5 minutes ago", after which phone added it when it is a home-screen app (issue 860). */
export function describePhoneState(phone: { connected: boolean; lastSeen: number | null; addedFrom?: string | null }, now: number): string {
	const state = phone.connected ? "Connected now" : `Last seen ${describeLastSeen(phone.lastSeen, now)}`;
	return phone.addedFrom == null ? state : `Added from ${phone.addedFrom} · ${state}`;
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

/** The phone a person connects, which picks the steps shown (issue 1224). */
export type PhoneKind = "iphone" | "android";

/** The drawings beside the steps (src/mainview/components/PhoneDrawing.tsx). */
export type PhoneDrawingKind = "scan" | "pair" | "share" | "menu" | "home" | "digits";

export interface PhoneStep {
	text: string;
	drawing: PhoneDrawingKind;
}

/** Each phone's steps after the QR code is on screen. */
export const PHONE_STEPS: Record<PhoneKind, readonly PhoneStep[]> = {
	iphone: [
		{ text: "Scan the code with the Camera app, and open the link in Safari.", drawing: "scan" },
		{ text: "Safari asks \"Pair with this desktop?\". Check the key matches the one above, then tap Pair.", drawing: "pair" },
		{ text: "To keep Timber like an app, tap Share, then Add to Home Screen, then Add. Apple makes you do this yourself.", drawing: "share" },
		{ text: "Open Timber from the home screen. It opens connected. If it shows a Connect button, tap it, and press Allow here.", drawing: "digits" },
	],
	android: [
		{ text: "Scan the code with the Camera app or Google Lens, and open the link in Chrome.", drawing: "scan" },
		{ text: "Chrome asks \"Pair with this desktop?\". Check the key matches the one above, then tap Pair.", drawing: "pair" },
		{ text: "To keep an icon, open Chrome's menu and tap Add to Home screen. Over Wi-Fi it opens in Chrome; the full-screen app needs the step under \"Use it away from home\".", drawing: "menu" },
		{ text: "Open Timber from the icon. It opens connected.", drawing: "home" },
	],
};

/** What plain Wi-Fi cannot do, said before anyone looks for it. */
export const WIFI_LIMIT = "Over plain Wi-Fi, phones block notifications and Timber's own microphone button. The keyboard's microphone still works.";

export interface PhoneFix {
	problem: string;
	fix: string;
	/** Commands the person may run, each with a Copy button. */
	commands?: readonly string[];
}

/** What to fix, for each way connecting goes wrong. */
export const PHONE_FIXES: readonly PhoneFix[] = [
	{ problem: "The phone cannot open the page", fix: "Put the phone on the same Wi-Fi as this computer. A guest network, mobile data, or a VPN on the phone keeps them apart." },
	{
		problem: "Still nothing on the same Wi-Fi",
		fix: "A firewall on this computer may block TCP port 7420. On Linux, run one of these for the firewall you use. On macOS or Windows, let Timber accept connections when asked.",
		commands: ["sudo ufw allow 7420/tcp", "sudo firewall-cmd --add-port=7420/tcp"],
	},
	{ problem: "The phone says the code is wrong, used, or too old", fix: "A code works once, for 10 minutes. Press New code and scan again." },
	{ problem: "An https:// address does not open", fix: "Tailscale is off on the phone. Turn it on, or scan the Wi-Fi code at the top." },
	{ problem: "Allow does not show here", fix: "Keep this window open, and tap Connect on the phone again. After many tries, press New code." },
];

export interface AwayStep {
	label: string;
	done: boolean;
	/** What to do while it is not done. */
	help: string;
	command?: string;
}

/** The steps of "Use it away from home", each checked. */
export function awaySteps(away: PhoneAway, status: Pick<PhoneBridgeStatus, "secureAddress" | "secureProblem">): AwayStep[] {
	return [
		{ label: "Tailscale is installed on this computer", done: away.installed, help: "Install it from tailscale.com/download. It is free for personal use." },
		{ label: "Tailscale is on and signed in", done: away.signedIn, help: "Sign in with your own account. On Linux, run this and open the link it prints.", command: "sudo tailscale up" },
		{ label: "HTTPS certificates are on for your tailnet", done: away.certificates, help: "In the Tailscale admin console, under DNS, turn on MagicDNS and HTTPS Certificates." },
		{ label: "Timber has its HTTPS address", done: status.secureAddress !== null, help: status.secureProblem ?? "Timber makes the certificate itself once the steps above are done. The first can take a minute; press Check again." },
		{ label: "A phone on your tailnet is online", done: away.phoneOnline, help: "On the phone, install Tailscale, sign in to the same account, and leave it on." },
	];
}
