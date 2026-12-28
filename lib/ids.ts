/**
 * A row id sent by the browser. Server action arguments are typed only on paper: a caller can send an object, which
 * Prisma would read as a filter ({ not: "" } matches every row) instead of one id.
 */
export const isId = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= 64;
