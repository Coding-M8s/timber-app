/** Two branches that join: the icon of the Landing row, in the sidebar (issue 1538) and on the phone (issue 1549). */
export function LandingIcon({ className }: { className: string }) {
	return (
		<svg className={className} aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
			<circle cx="6" cy="5" r="2.2" />
			<circle cx="6" cy="19" r="2.2" />
			<circle cx="18" cy="12" r="2.2" />
			<path d="M6 7.2v9.6M6 7.5c0 3.5 4 4.5 9.8 4.5" />
		</svg>
	);
}
