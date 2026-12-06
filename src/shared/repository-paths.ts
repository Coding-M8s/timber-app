/**
 * Lists of repositories kept in the app's preferences by primary checkout,
 * such as the Pull and "Delete my review on Done" settings. Pure.
 */

/** Whether a value read from outside can be a primary checkout's path. */
export const isRepositoryPath = (value: unknown): value is string => typeof value === "string" && value !== "" && !/[\0\n]/.test(value);

/** The paths sorted, each once. */
export const tidyPaths = (paths: readonly string[]): string[] => [...new Set(paths)].sort();
