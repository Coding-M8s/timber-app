// Builds one of the test pages' builds for a recording, on its own so that strace sees what that build reads
// (scripts/record/run.ts). The recording's environment makes the usual function build into the run's folder.
import { phonePageFolder } from "../../tests/support/phone-page-build";
import { testPages } from "../../tests/support/test-pages";

const BUILDS: Record<string, () => Promise<unknown>> = { pages: testPages, "phone-page": phonePageFolder };

const build = BUILDS[process.argv[2] ?? ""];
if (!build) throw new Error(`Name a build: ${Object.keys(BUILDS).join(" or ")}.`);
await build();
