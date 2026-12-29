/** The chevron of a heading that folds its part: down while open, right while folded. */
export function FoldIcon({ open }: { open: boolean }) {
	return (
		<svg aria-hidden="true" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d={open ? "M3 6l5 5 5-5" : "M6 3l5 5-5 5"} />
		</svg>
	);
}
