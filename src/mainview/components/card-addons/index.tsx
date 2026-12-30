import { type ComponentType, Fragment } from "react";
import { AgentQuestionAddOn } from "./AgentQuestion";
import type { CardAddOnProps } from "./card-addon";
import { CrewQuestionAddOn } from "./CrewQuestion";
import { CrewReportAddOn } from "./CrewReport";
import { FailingChecksAddOn } from "./FailingChecks";
import { FileOverlapsAddOn } from "./FileOverlaps";
import { FollowUpAddOn } from "./FollowUp";
import { MergingAddOn } from "./Merging";
import { PlanMembershipAddOn } from "./PlanMembership";
import { ReviewLoopAddOn } from "./ReviewLoop";
import { StackedStartAddOn } from "./StackedStart";
import { WorkerLimitAddOn } from "./WorkerLimit";

/** The parts a worker's card has under its tile, in the order they are drawn. Each is a component in a file of its own in this folder. */
const CARD_ADDONS: readonly ComponentType<CardAddOnProps>[] = [AgentQuestionAddOn, CrewQuestionAddOn, CrewReportAddOn, ReviewLoopAddOn, WorkerLimitAddOn, FailingChecksAddOn, MergingAddOn, FollowUpAddOn, StackedStartAddOn, FileOverlapsAddOn, PlanMembershipAddOn];

export function CardAddOns(props: CardAddOnProps) {
	// Another agent session in the worktree starts every part afresh.
	return <Fragment key={props.worker.session?.id ?? ""}>{CARD_ADDONS.map((AddOn, index) => <AddOn key={index} {...props} />)}</Fragment>;
}
