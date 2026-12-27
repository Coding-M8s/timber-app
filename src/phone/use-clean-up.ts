import { useEffect, useRef, useState } from "react";
import { type CleanUpOptions, type CleanUpWorld, createPhoneCleanUp } from "./clean-up";

export interface CleanUpTarget extends CleanUpWorld, Pick<CleanUpOptions, "drafts" | "send"> {}

/** The state of one Clean up merged sheet: `createPhoneCleanUp`, drawn and told of the page's changes. */
export function useCleanUp({ engine, repository, pullRequests, held, drafts, send }: CleanUpTarget) {
	const [, draw] = useState(0);
	const sending = useRef(send);
	sending.current = send;
	const [controller] = useState(() => createPhoneCleanUp({ drafts, changed: () => draw(count => count + 1), send: request => sending.current(request) }));
	useEffect(() => {
		controller.start();
		return controller.dispose;
	}, [controller]);
	useEffect(() => controller.look({ engine, repository, pullRequests, held }), [controller, engine, repository, pullRequests, held]);
	return { standing: controller.read(), controller };
}
