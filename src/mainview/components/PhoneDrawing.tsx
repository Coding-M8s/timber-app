import type { ReactNode } from "react";
import type { PhoneDrawingKind } from "../phone-settings-format";

/**
 * A simple drawing beside a step of Connect a phone (issue 1224): a phone, and
 * what to look for on it. They are drawings, not copies of iOS or Android
 * screens, and the dialog says so.
 */

/** A square of squares, standing for a QR code. */
const CODE = <path d="M17 22h8v8h-8z M31 22h8v8h-8z M17 36h8v8h-8z M31 36h3v3h-3z M36 41h3v3h-3z" fill="currentColor" stroke="none" />;

const SCREENS: Record<PhoneDrawingKind, { label: string; drawn: ReactNode }> = {
	scan: { label: "A phone's camera pointed at a code", drawn: <>{CODE}<path d="M13 21v-3h5 M38 18h5v5 M43 43v5h-5 M18 48h-5v-5" /></> },
	pair: { label: "A phone with a Pair button", drawn: <><path d="M18 24h20 M18 30h20 M18 36h14" /><rect x="16" y="46" width="24" height="10" rx="3" fill="currentColor" stroke="none" /></> },
	share: { label: "A phone's Share button, a square with an arrow up", drawn: <><path d="M22 34h-4v22h20V34h-4 M28 44V20 M21 27l7-7 7 7" /></> },
	menu: { label: "A phone browser's menu button, three dots", drawn: <><path d="M13 18h30" /><path d="M39 23v1 M39 29v1 M39 35v1" strokeWidth="4" /><path d="M16 46h24" /></> },
	home: { label: "A phone's home screen with a new icon", drawn: <><rect x="16" y="20" width="9" height="9" rx="2" /><rect x="31" y="20" width="9" height="9" rx="2" /><rect x="16" y="35" width="9" height="9" rx="2" fill="currentColor" /></> },
	digits: { label: "A phone and a computer showing the same digits", drawn: <><path d="M17 30h4 M26 30h4 M35 30h4" strokeWidth="5" /><path d="M17 40h4 M26 40h4 M35 40h4" strokeWidth="5" /></> },
};

export function PhoneDrawing({ kind }: { kind: PhoneDrawingKind }) {
	const { label, drawn } = SCREENS[kind];
	return (
		<svg className="phone-drawing" role="img" aria-label={label} viewBox="0 0 56 72" width="42" height="54" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<rect x="8" y="3" width="40" height="66" rx="7" />
			<path d="M23 9h10" />
			{drawn}
		</svg>
	);
}
