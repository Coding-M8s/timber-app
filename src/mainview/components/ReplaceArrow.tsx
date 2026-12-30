/** The button at the left of a find field that shows or hides the replace row, as in VS Code. */
export function ReplaceArrow({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
	const label = shown ? "Hide replace" : "Show replace";
	return (
		<button type="button" className="icon-button replace-arrow" aria-label={label} title={label} aria-expanded={shown} onClick={onToggle}>
			<svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
				<path d={shown ? "M3.5 6 8 10.5 12.5 6" : "M6 3.5 10.5 8 6 12.5"} />
			</svg>
		</button>
	);
}
