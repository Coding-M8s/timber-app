import { type ReactNode, useState } from "react";

/** How a picture drew: its size in pixels, or that it could not be drawn. `address` names the picture, so a new one starts again. */
export interface Drawn {
	address: string;
	width: number;
	height: number;
	broken: boolean;
}

/** How the picture at `address` drew, or null before it has: what drew is of the picture that shows now only. */
export function useDrawn(address: string | undefined): [Drawn | null, (drawn: Drawn) => void] {
	const [drawn, setDrawn] = useState<Drawn | null>(null);
	return [drawn !== null && drawn.address === address ? drawn : null, setDrawn];
}

/**
 * An image, fit into its box and never drawn larger than it is; the box, with
 * the `picture` class, centers it on a checkerboard, so a transparent one stays
 * readable in any theme (Picture.css). Only ever an `<img>` of its bytes, so
 * an SVG's scripts never run and it loads nothing from elsewhere. `broken`
 * shows in its place when it cannot be drawn.
 */
export function Picture({ address, alt, drawn, onDrawn, broken }: { address: string; alt: string; drawn: Drawn | null; onDrawn: (drawn: Drawn) => void; broken: ReactNode }) {
	if (drawn?.broken) return broken;
	return (
		<img
			src={address}
			alt={alt}
			draggable={false}
			onLoad={event => onDrawn({ address, width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight, broken: false })}
			onError={() => onDrawn({ address, width: 0, height: 0, broken: true })}
		/>
	);
}
