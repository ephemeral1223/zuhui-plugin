export declare const modes: readonly ["regular", "explore", "audit"];
type Mode = (typeof modes)[number];
export declare const names: {
    regular: string;
    explore: string;
    audit: string;
};
export declare function commandMode(text: string): Mode | 'default' | undefined;
export declare function entry(topic: string, mode: unknown, fallback: unknown, command?: Mode | 'default'): {
    topic: string;
    mode: Mode;
};
export declare function prompt(r: any, role: any, stage: string, round: number, input: any, toolPolicy?: string): string;
export declare const text: (v: any) => v is string;
export declare function normalize(stage: string, d: any, mode: string): any;
export declare function valid(stage: string, d: any, q: any, topic: string): boolean;
export declare function applyPatches(base: string, patches: unknown, append: unknown): {
    text: string;
    applied: number;
    appliedItems: any[];
    appended: boolean;
    skipped: any[];
    mode: string;
};
export declare function revisedFrom(base: string, d: any): {
    text: any;
    mode: string;
    applied: number;
    appliedItems: any[];
    appended: boolean;
    skipped: any[];
};
export declare function needsReview(issues: any[], round: number): boolean;
export declare function reviewInput(r: any, reviewer: string): {
    proposals: any;
    pending: any;
    routes: any;
    previous: any;
    evidenceRefs: any;
};
export declare function acceptReview(r: any, s: any): void;
export declare function responseInput(r: any, p: any, round: number): {
    proposal: any;
    issues: any;
    alternatives: any;
    contributions: any;
    evidenceRefs: any;
} | undefined;
export declare function acceptResponse(r: any, s: any, q: any): void;
export declare function summaryInput(r: any): {
    innovationCandidates?: any[] | undefined;
    proposals: any;
    issues: any;
    reviewHistory: any;
    alternatives: any;
    contributions: any;
    openQuestions: unknown[];
    evidenceRefs: any;
    stopReason: any;
};
export declare function finish(r: any, d: any): void;
export {};
