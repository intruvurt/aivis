import { useMemo } from 'react';
import { getAuditLabel, getStandardizedAuditLabel } from '../utils/auditLabels';

/**
 * Custom hook for handling audit labels in a component
 * This ensures labels are always sourced from backend data when available
 */
export const useAuditLabel = (auditType?: string, rawLabel?: string) => {
    return useMemo(() => {
        if (auditType) {
            return getAuditLabel(auditType);
        }

        if (rawLabel) {
            return getStandardizedAuditLabel(rawLabel);
        }

        // Return a default or handle the case where no label is provided
        return 'Audit';
    }, [auditType, rawLabel]);
};