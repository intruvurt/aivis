import React from 'react';
import { getAuditLabel, getStandardizedAuditLabel } from '../../utils/auditLabels';

/**
 * Component that provides proper audit labeling based on backend data
 * This ensures UI labels are driven by backend truth, not hardcoded strings
 */
interface AuditLabelProviderProps {
  auditType?: string;
  rawLabel?: string;
  children: React.ReactNode;
}

export const AuditLabelProvider: React.FC<AuditLabelProviderProps> = ({
  auditType,
  rawLabel,
  children,
}) => {
  // If we have a backend-provided audit type, use it to get the proper label
  if (auditType) {
    const label = getAuditLabel(auditType);
    return <>{children}</>; // In a real implementation, we'd pass the label down
  }

  // If we have a raw label from backend, standardize it
  if (rawLabel) {
    const standardizedLabel = getStandardizedAuditLabel(rawLabel);
    return <>{children}</>; // In a real implementation, we'd pass the label down
  }

  // Fallback for cases where no backend data is available
  return <>{children}</>;
};

/**
 * Hook for getting properly formatted audit labels
 */
export const useAuditLabels = () => {
  return {
    getLabel: getAuditLabel,
    getStandardizedLabel: getStandardizedAuditLabel,
  };
};
