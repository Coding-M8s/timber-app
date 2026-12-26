import { useEffect, useRef, useState } from "react";
import { type CleanUpOptions, type CleanUpWorld, createPhoneCleanUp } from "./clean-up";

export interface CleanUpTarget extends CleanUpWorld, Pick<CleanUpOptions, "drafts" | "onRan"> {}

/** The state of one Clean up merged sheet: `createPhoneCleanUp`, drawn, told of the page's changes and of the page going out of sight. */
export function useCleanUp({ engine, repository, pullRequests, drafts, onRan }: CleanUpTarget) {
	const [, draw] = useState(0);
	const ran = useRef(onRan);
	ran.current = onRan;
	const [controller] = useState(() => createPhoneCleanUp({
		drafts,
		changed: () => draw(count => count + 1),
		hidden: () => document.visibilityState === "hidden",
		onRan: () => ran.current(),
	}));
	useEffect(() => {
		controller.start();
		return controller.dispose;
	}, [controller]);
	useEffect(() => controller.look({ engine, repository, pullRequests }), [controller, engine, repository, pullRequests]);
	useEffect(() => {
		const seen = () => document.visibilityState === "hidden" ? controller.interrupt() : controller.shown();
		document.addEventListener("visibilitychange", seen);
		return () => document.removeEventListener("visibilitychange", seen);
	}, [controller]);
	return { snapshot: controller.read(), controller };
}
