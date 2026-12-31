import type { ReactNode } from "react";
import type { SidePanelView } from "../../shared/layout";

/** The icon of each view, drawn in the current color. Chops is Lucide's "axe" (ISC, licenses/lucide.txt). */
export const RAIL_ICONS: Readonly<Record<SidePanelView, ReactNode>> = {
	files: (
		<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<path d="M2 4.6c0-.6.4-1.1 1-1.1h3.2l1.5 1.6H13c.6 0 1 .4 1 1v5.8c0 .6-.4 1.1-1 1.1H3c-.6 0-1-.5-1-1.1z" />
		</svg>
	),
	search: (
		<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<circle cx="7" cy="7" r="4.5" />
			<path d="M10.5 10.5 14 14" />
		</svg>
	),
	changes: (
		<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<circle cx="4.5" cy="3.5" r="1.5" />
			<circle cx="4.5" cy="12.5" r="1.5" />
			<circle cx="11.5" cy="5.5" r="1.5" />
			<path d="M4.5 5v6M11.5 7c0 2.6-2.6 3.3-6.6 4.4" />
		</svg>
	),
	chops: (
		<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d="m14 12-8.5 8.5a2.12 2.12 0 1 1-3-3L11 9" />
			<path d="M15 13 9 7l4-4 6 6h3a8 8 0 0 1-7 7z" />
		</svg>
	),
	bots: (
		<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<rect x="2.8" y="5" width="10.4" height="8" rx="2.2" />
			<path d="M8 5V2.8M6 8.6v.8M10 8.6v.8M1.2 8.4v2M14.8 8.4v2" />
			<circle cx="8" cy="2.4" r=".6" />
		</svg>
	),
	workflows: (
		<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<rect x="1.8" y="2" width="4.4" height="3.6" rx="1" />
			<rect x="9.8" y="10.4" width="4.4" height="3.6" rx="1" />
			<path d="M4 5.6v2.6c0 .9.7 1.6 1.6 1.6h4.2M8.6 8.4l1.4 1.4-1.4 1.4" />
		</svg>
	),
	containers: (
		<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<path d="M8 1.8 13.6 4.7v6.6L8 14.2l-5.6-2.9V4.7z" />
			<path d="M2.6 4.8 8 7.6l5.4-2.8M8 7.6v6.4" />
		</svg>
	),
};
