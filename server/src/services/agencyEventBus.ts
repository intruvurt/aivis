type AgencyEventName =
  | 'audit.completed'
  | 'visibility.drop'
  | 'fix.applied'
  | 'portfolio.project.created'
  | 'portfolio.task.created'
  | 'portfolio.daily.queued'
  | 'tier.upgraded';

type AgencyEventPayloadMap = {
  'audit.completed': { userId: string; workspaceId?: string; projectId?: string; domain: string; score: number };
  'visibility.drop': { userId: string; workspaceId?: string; domain: string; scoreDrop: number; beforeScore: number; afterScore: number };
  'fix.applied': { userId: string; workspaceId?: string; domain: string; confidence: number; mode: string };
  'portfolio.project.created': { userId: string; workspaceId: string; projectId: string; domain: string; plan: string };
  'portfolio.task.created': { userId: string; workspaceId: string; projectId: string; issue: string; priority: 'high' | 'medium' | 'low' };
  'portfolio.daily.queued': { userId: string; workspaceId: string; queued: number };
  'tier.upgraded': { userId: string; fromTier?: string; toTier: string; source: string };
};

type Handler<K extends AgencyEventName> = (payload: AgencyEventPayloadMap[K]) => Promise<void> | void;

const listeners: { [K in AgencyEventName]: Array<Handler<K>> } = {
  'audit.completed': [],
  'visibility.drop': [],
  'fix.applied': [],
  'portfolio.project.created': [],
  'portfolio.task.created': [],
  'portfolio.daily.queued': [],
  'tier.upgraded': [],
};

export function onAgencyEvent<K extends AgencyEventName>(name: K, handler: Handler<K>): void {
  listeners[name].push(handler as any);
}

export async function emitAgencyEvent<K extends AgencyEventName>(name: K, payload: AgencyEventPayloadMap[K]): Promise<void> {
  const handlers = listeners[name] || [];
  await Promise.allSettled(handlers.map((handler) => Promise.resolve(handler(payload as any))));
}
