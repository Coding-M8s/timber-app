import { useEffect, useState } from "react";

/** Whether a media query matches, as it changes. Where there is no browser to ask, as when a test renders to text, it does not. */
export function useMedia(query: string): boolean {
	const [matches, setMatches] = useState(() => typeof matchMedia === "function" && matchMedia(query).matches);
	useEffect(() => {
		const media = matchMedia(query);
		const changed = () => setMatches(media.matches);
		media.addEventListener("change", changed);
		changed();
		return () => media.removeEventListener("change", changed);
	}, [query]);
	return matches;
}
