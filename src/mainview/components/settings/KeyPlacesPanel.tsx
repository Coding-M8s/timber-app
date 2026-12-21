import { useEffect, useRef, useState } from "react";
import type { KeyPlaces } from "../../../shared/key-places";
import { KEY_PLACES_CHECKING, KEY_PLACES_FAILED, keyPlaceRows } from "../../key-places-format";
import { useStore } from "../../store/react";
import { UnlockShownKeys } from "./UnlockKeys";

/** Where each of the app's keys is, as drawn from the answer: null before one, "failed" when none could be had. */
export function KeyPlacesView({ places }: { places: KeyPlaces | "failed" | null }) {
	if (places === null || places === "failed") return <p className="about-text" role="status">{places === null ? KEY_PLACES_CHECKING : KEY_PLACES_FAILED}</p>;
	return (
		<dl className="about-rows">
			{keyPlaceRows(places).map(row => (
				<div key={row.label} className="about-row">
					<dt className="about-label">{row.label}</dt>
					<dd className="about-value">{row.value}</dd>
				</div>
			))}
		</dl>
	);
}

/** Where the keys are, asked each time the section shows, since a key saved in another section changes it. */
export function KeyPlacesPanel() {
	const store = useStore();
	const [places, setPlaces] = useState<KeyPlaces | "failed" | null>(null);
	const place = useRef<HTMLDivElement>(null);

	useEffect(() => {
		let gone = false;
		const seen = new IntersectionObserver(entries => {
			if (!entries.some(entry => entry.isIntersecting)) return;
			void store.keyPlaces().then(answer => {
				if (!gone) setPlaces(answer ?? "failed");
			});
		});
		// The whole section is watched, not this group, which can be below the fold and would then never ask.
		const section = place.current?.closest(".settings-section");
		if (section) seen.observe(section);
		return () => {
			gone = true;
			seen.disconnect();
		};
	}, [store]);

	return (
		<div ref={place} className="key-places">
			<KeyPlacesView places={places} />
			{places !== null && places !== "failed" && <UnlockShownKeys places={places} onAnswer={setPlaces} />}
		</div>
	);
}
