/** Casino tables have no maximum bet any more: the only limit is what you have. Anything at or above this is shown as "no limit". */
export const NO_LIMIT = 1e12;
export const isNoLimit = (n: number) => n >= 1e9;
export const fmtLimit = (n: number) => (isNoLimit(n) ? "no limit" : n.toLocaleString("en-US"));
