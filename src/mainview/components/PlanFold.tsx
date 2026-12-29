import { approvedHeading } from "../crew-plan-format";
import { FoldIcon } from "./FoldIcon";

interface PlanFoldProps {
	tasks: number;
	open: boolean;
	/** The id of what it opens, drawn only while open. */
	body: string;
	className: string;
	onCollapse: (collapsed: boolean) => void;
}

/** The approved plan's heading as a button, on the desktop and the phone (issue 1513): a press collapses the plan to it, and another opens it. */
export function PlanFold({ tasks, open, body, className, onCollapse }: PlanFoldProps) {
	return (
		<button type="button" className={className} aria-expanded={open} aria-controls={open ? body : undefined} onClick={() => onCollapse(open)}>
			<FoldIcon open={open} />
			{approvedHeading(tasks, open)}
		</button>
	);
}
