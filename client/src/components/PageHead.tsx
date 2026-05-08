import React from 'react';
import { usePageMeta } from '../hooks/usePageMeta';

type PageHeadProps = Parameters<typeof usePageMeta>[0];

/**
 * Thin wrapper around usePageMeta for consistent per-route metadata setup.
 */
export default function PageHead(props: PageHeadProps) {
  usePageMeta(props);
  return null;
}
