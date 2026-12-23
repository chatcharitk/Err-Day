/**
 * The order branches appear in everywhere in the app: สุขุมวิท, บางนา,
 * เซ็นทรัลเวิลด์ — the order they opened, so a new branch goes last.
 * Use it for every branch list: `orderBy: BRANCH_ORDER`, or
 * `orderBy: { branch: BRANCH_ORDER }` on rows that belong to a branch.
 */
export const BRANCH_ORDER = { createdAt: "asc" } as const;
