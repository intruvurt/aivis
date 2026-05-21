import { Eye, Share2, MessageSquare, Bookmark } from 'lucide-react';
import { useState } from 'react';

interface ArticleEngagementProps {
  slug: string;
  views?: number;
  shares?: number;
  comments?: number;
  onCommentClick?: () => void;
}

export function ArticleEngagement({
  slug,
  views = 0,
  shares = 0,
  comments = 0,
  onCommentClick,
}: ArticleEngagementProps) {
  const [bookmarked, setBookmarked] = useState(false);

  return (
    <div
      className="flex flex-wrap items-center gap-4 text-xs text-white/60 
      border-t border-white/10 pt-4 mt-6"
    >
      <div className="flex items-center gap-2">
        <Eye className="h-3.5 w-3.5 text-cyan-400/60" />
        <span>{views.toLocaleString()} views</span>
      </div>

      <div className="flex items-center gap-2">
        <Share2 className="h-3.5 w-3.5 text-cyan-400/60" />
        <span>{shares} shares</span>
      </div>

      <button
        onClick={onCommentClick}
        className="flex items-center gap-2 text-white/60 hover:text-cyan-400 transition-colors"
      >
        <MessageSquare className="h-3.5 w-3.5" />
        <span>{comments} comments</span>
      </button>

      <button
        onClick={() => setBookmarked(!bookmarked)}
        className={`flex items-center gap-2 ml-auto transition-colors ${
          bookmarked ? 'text-cyan-400' : 'text-white/60 hover:text-cyan-400'
        }`}
      >
        <Bookmark className={`h-3.5 w-3.5 ${bookmarked ? 'fill-cyan-400' : ''}`} />
        <span>{bookmarked ? 'Saved' : 'Save'}</span>
      </button>
    </div>
  );
}
