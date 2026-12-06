export const VERSION: number;
export function check(text: string): { flagged: boolean; matches: { start: number; end: number }[] };
/** The text with every inappropriate word replaced by asterisks. */
export function clean(text: string): string;
export function isClean(text: string): boolean;
