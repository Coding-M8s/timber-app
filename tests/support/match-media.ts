/** Runs a render with a `matchMedia` that matches nothing, as a screen draws with `useMedia` (the Workspace list's theme, issue 912) and a page with no window has none. */
export function withMatchMedia<Result>(render: () => Result): Result {
	const target = globalThis as { matchMedia?: unknown };
	const kept = target.matchMedia;
	target.matchMedia = () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined });
	try {
		return render();
	} finally {
		target.matchMedia = kept;
	}
}
