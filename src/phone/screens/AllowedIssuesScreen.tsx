import type { PhoneEngine } from "../../shared/phone/methods";
import { usePermissions } from "../use-permissions";
import { IssuesScreen, type IssuesScreenProps } from "./IssuesScreen";

/** The issues screen, with making and changing issues only while the desktop allows it (issue 1166). */
export function AllowedIssuesScreen({ engine, writes, ...props }: Omit<IssuesScreenProps, "engine"> & { engine: PhoneEngine | null }) {
	const permissions = usePermissions(engine, props.status !== "not-connected");
	return <IssuesScreen {...props} engine={engine} writes={permissions?.issues === true ? writes : null} />;
}
