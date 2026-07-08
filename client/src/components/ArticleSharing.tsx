import { Share2, Copy, Check, Mail } from 'lucide-react';
import { useState } from 'react';
import { trackShareEvent } from '../utils/shareEventTracker.js';

function XIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.847h-7.406l-5.8-7.584-6.637 7.584H.474l8.6-9.83L0 1.153h7.594l5.243 6.932 6.064-6.932Zm-1.291 19.492h2.039L6.486 3.24H4.298L17.61 20.645Z" />
    </svg>
  );
}

function LinkedInIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.026-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.369-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286ZM5.337 7.433a2.062 2.062 0 1 1 0-4.124 2.062 2.062 0 0 1 0 4.124ZM7.119 20.452H3.555V9h3.564v11.452ZM22.225 0H1.771C.792 0 0 .774 0 1.729V22.27C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003Z" />
    </svg>
  );
}

interface ArticleSharingProps {
  title: string;
  slug: string;
  description: string;
  canonicalUrl: string;
}

export function ArticleSharing({ title, slug, description, canonicalUrl }: ArticleSharingProps) {
  const [copied, setCopied] = useState(false);

  const shareLinks = {
    twitter: `https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(canonicalUrl)}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(canonicalUrl)}`,
    email: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${description}\n\n${canonicalUrl}`)}`,
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(canonicalUrl);
      trackShareEvent({
        context: 'blog',
        eventType: 'share_copied',
        platform: 'copy',
        slug,
        canonicalUrl,
      });
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  const handleShare = (platform: 'twitter' | 'linkedin' | 'email') => {
    trackShareEvent({
      context: 'blog',
      eventType: 'share_clicked',
      platform,
      slug,
      canonicalUrl,
    });
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
      <div className="flex items-center gap-3 mb-4">
        <Share2 className="h-4 w-4 text-cyan-400" />
        <span className="text-sm font-semibold text-white">Share this article</span>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          onClick={handleCopyLink}
          className="flex items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-400/10 
            px-3 py-2 text-xs font-medium text-cyan-300 hover:bg-cyan-400/20 transition-all"
          title="Copy link to clipboard"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5" /> Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" /> Copy Link
            </>
          )}
        </button>

        <a
          href={shareLinks.twitter}
          onClick={() => handleShare('twitter')}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-2 rounded-lg border border-sky-400/30 bg-sky-400/10 
            px-3 py-2 text-xs font-medium text-sky-300 hover:bg-sky-400/20 transition-all"
          title="Share on X"
        >
          <XIcon className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">X</span>
        </a>

        <a
          href={shareLinks.linkedin}
          onClick={() => handleShare('linkedin')}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-2 rounded-lg border border-blue-400/30 bg-blue-400/10 
            px-3 py-2 text-xs font-medium text-blue-300 hover:bg-blue-400/20 transition-all"
          title="Share on LinkedIn"
        >
          <LinkedInIcon className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">LinkedIn</span>
        </a>

        <a
          href={shareLinks.email}
          onClick={() => handleShare('email')}
          className="flex items-center gap-2 rounded-lg border border-orange-400/30 bg-orange-400/10 
            px-3 py-2 text-xs font-medium text-orange-300 hover:bg-orange-400/20 transition-all"
          title="Share via email"
        >
          <Mail className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Email</span>
        </a>
      </div>
    </div>
  );
}
