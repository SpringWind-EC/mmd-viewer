export const scripts: Record<string, [string, unknown]>;
export const prompt: string;
export const chain: [string, unknown][];
export function benchmark(duration: number, style?: string, mirror?: boolean): unknown;
