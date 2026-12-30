import { useLayoutEffect, useState } from "react";

/** The clock while `ticking`, once a second, so shown times go on. Read again before the first paint, so no time shows short. */
export function useNow(ticking: boolean): number {
	const [now, setNow] = useState(() => Date.now());
	useLayoutEffect(() => {
		if (!ticking) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [ticking]);
	return now;
}
