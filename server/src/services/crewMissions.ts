/**
 * Mission routing for Agent Crew investigations.
 *
 * Pure and deterministic: an objective maps to a preset or a custom objective, and
 * to an ordered chain of roles. Roles never run out of order, and no role produces
 * evidence on its own. Evidence comes only from committed citation_ledger rows.
 */

export type MissionRole = 'scout' | 'auditor' | 'analyst';

export const MISSION_ROLE_ORDER: readonly MissionRole[] = Object.freeze(['scout', 'auditor', 'analyst']);

export type MissionPresetKey =
  | 'competitive_intelligence'
  | 'citation_integrity'
  | 'brand_representation';

export interface MissionPreset {
  key: MissionPresetKey;
  title: string;
  completionCondition: string;
}

/** Presets replace the three standalone blueprints. Underlying runtime is unchanged. */
export const MISSION_PRESETS: Readonly<Record<MissionPresetKey, MissionPreset>> = Object.freeze({
  competitive_intelligence: {
    key: 'competitive_intelligence',
    title: 'Competitive Intelligence',
    completionCondition: 'Every target and competitor prompt has a committed result for each platform.',
  },
  citation_integrity: {
    key: 'citation_integrity',
    title: 'Citation Integrity Investigation',
    completionCondition: 'Every priority prompt has a committed result, and each gap is labelled.',
  },
  brand_representation: {
    key: 'brand_representation',
    title: 'Brand Representation Audit',
    completionCondition: 'Every brand attribution check is linked to its prompt, or marked unresolved.',
  },
});

export interface MissionPlan {
  presetKey: MissionPresetKey | null;
  objective: string;
  roles: readonly MissionRole[];
  completionCondition: string;
}

const MAX_OBJECTIVE_LENGTH = 1000;

export class MissionInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MissionInputError';
  }
}

export function routeMission(input: { objective?: string; presetKey?: string }): MissionPlan {
  const presetKey = input.presetKey as MissionPresetKey | undefined;
  if (presetKey !== undefined && !(presetKey in MISSION_PRESETS)) {
    throw new MissionInputError('Unknown mission preset.');
  }

  const objective = String(input.objective ?? '').trim();
  if (objective.length > MAX_OBJECTIVE_LENGTH) {
    throw new MissionInputError('Objective is too long.');
  }
  if (!presetKey && objective.length < 4) {
    throw new MissionInputError('Describe what you want investigated, or choose a preset.');
  }

  // Investigations always follow the same chain: observe, check evidence, interpret.
  // Presets change the completion condition, not the order.
  const preset = presetKey ? MISSION_PRESETS[presetKey] : null;
  return {
    presetKey: preset?.key ?? null,
    objective: preset ? preset.title : objective,
    roles: MISSION_ROLE_ORDER,
    completionCondition:
      preset?.completionCondition ?? 'Every checked prompt has a committed result, and each finding is labelled.',
  };
}

/** A role may run only when every earlier role in the chain has completed. */
export function canRunRole(role: MissionRole, completed: ReadonlySet<MissionRole>): boolean {
  const index = MISSION_ROLE_ORDER.indexOf(role);
  return MISSION_ROLE_ORDER.slice(0, index).every((prior) => completed.has(prior));
}
