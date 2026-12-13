import { useEffect, useState } from "react";

/** Whether a media query matches, as it changes. */
export function useMedia(query: string): boolean {
	const [matches, setMatches] = useState(() => matchMedia(query).matches);
	useEffect(() => {
		const media = matchMedia(query);
		const changed = () => setMatches(media.matches);
		media.addEventListener("change", changed);
		changed();
		return () => media.removeEventListener("change", changed);
	}, [query]);
	return matches;
}
