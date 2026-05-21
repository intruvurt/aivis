import { Share2, Copy, Check, Twitter, Linkedin, Mail } from 'lucide-react';
import { useState } from 'react';
import { trackShareEvent } from '../utils/shareEventTracker';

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
          title="Share on Twitter"
        >
          <Twitter className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Twitter</span>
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
          <Linkedin className="h-3.5 w-3.5" />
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
