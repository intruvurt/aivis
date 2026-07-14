export declare const MILESTONES: readonly {
    readonly id: string;
    readonly title: string;
    readonly description: string;
}[];
export type Milestone = (typeof MILESTONES)[number];
export type MilestoneId = Milestone["id"];
export default MILESTONES;
