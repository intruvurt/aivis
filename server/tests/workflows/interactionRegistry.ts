export interface UIAction {
    id: string;
    name: string;
    location?: string;
    purpose?: string;
    requiresAuth?: boolean;
    expectedResult?: string;
}

export const InteractionRegistry: UIAction[] = [
    {
        id: 'audit_start',
        name: 'Start Audit',
        location: 'Landing Page',
        purpose: 'Begin URL analysis',
        requiresAuth: false,
        expectedResult: 'Creates audit job'
    }
];

export default InteractionRegistry;
