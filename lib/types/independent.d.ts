export declare function finishIndependent(parent: any, record: any, limit?: number): Promise<void>;
export declare function startCompatible(ctx: any, spec: any, service: any, row: any, mode?: string): Promise<any>;
export declare function listIndependent(parent: any, limit?: number): Promise<{
    meetingId: string;
    stages: {
        stageId: string;
        role: string;
    }[];
}[]>;
export declare function askIndependent(ctx: any, exec: any, args: any, policies: Map<string, 'read' | 'off' | 'ask'>, limit?: number): Promise<{
    meetingId: string;
    stageId: string;
    role: string;
    answer: string;
}>;
export declare function startIndependent(ctx: any, spec: any): Promise<{
    childId: any;
    result: Promise<{
        output: unknown[];
        stopReason: string;
        diagnostic: string;
    }>;
    dispose: () => Promise<void>;
}>;
