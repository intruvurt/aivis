import React from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { buildBlogPath, getBlogBySlug } from '../content/blogs.js';

export default function LegacyBlogPostRedirectPage() {
  const { slug } = useParams();
  const entry = slug ? getBlogBySlug(slug) : undefined;

  if (!entry) {
    return <Navigate to="/blog" replace />;
  }

  return <Navigate to={buildBlogPath(entry.category, entry.slug)} replace />;
}
