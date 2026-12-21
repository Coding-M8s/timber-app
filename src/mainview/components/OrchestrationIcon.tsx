/** The Orchestration row's icon, four tiles, in the sidebar and on the phone (issue 1093). */
export function OrchestrationIcon({ className }: { className: string }) {
	return (
		<svg className={className} aria-hidden="true" width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.3">
			<rect x="1.5" y="1.5" width="4" height="4" rx="1" />
			<rect x="7.5" y="1.5" width="4" height="4" rx="1" />
			<rect x="1.5" y="7.5" width="4" height="4" rx="1" />
			<rect x="7.5" y="7.5" width="4" height="4" rx="1" />
		</svg>
	);
}
