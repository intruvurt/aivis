import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import PublicPageFrame from '../components/PublicPageFrame';
import {
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildWebPageSchema,
  buildSharedProductSchema,
} from '../lib/seoSchema';

interface DictionaryTerm {
  term: string;
  definition: string;
  example: string;
}

const DICTIONARY_TERMS: DictionaryTerm[] = [
  {
    term: 'AiVIS Cite Ledger',
    definition: 'A special robot helper that checks if big smart computers can find your website and say "I got this from here!"',
    example: "It's like a friendly detective who looks at your toy box and tells you exactly which toys the other kids can see and talk about.",
  },
  {
    term: 'CITE LEDGER Score',
    definition: 'A big number from 0 to 100 that shows how easy it is for smart computers to notice and talk about your website.',
    example: 'It\'s like a report card for your website! 100 means "Everyone can see and talk about my cool stuff!" 0 means "Nobody can find it."',
  },
  {
    term: 'BRAG',
    definition: 'A special rule that says: "Only show proof that is really there." It makes sure the robot helper only believes things it can actually see and check.',
    example: 'It\'s like when you say "I have 10 cookies!" and BRAG makes you show the cookies instead of just talking. No fake stories allowed!',
  },
  {
    term: 'Citation',
    definition: 'When a smart computer says "I learned this from this website" and shows where it came from.',
    example: 'It\'s like when your teacher says "This answer came from Timmy\'s drawing!" The computer is giving credit to the right place.',
  },
  {
    term: 'Evidence',
    definition: 'The real proof that something is true. Like words, pictures, or special code on your website that the robot helper can see and show to others.',
    example: 'It\'s like having your name written on your toy so everyone knows it\'s really yours. No guessing!',
  },
  {
    term: 'Gap',
    definition: 'A missing piece. Something important that the smart computers cannot find or understand on your website.',
    example: 'It\'s like when you\'re building a puzzle and one piece is lost under the couch. The picture isn\'t finished until you find it!',
  },
  {
    term: 'Fix',
    definition: 'The easy steps you take to fill the gaps so smart computers can see and talk about your website better.',
    example: 'It\'s like when your toy is broken and you use tape or glue to make it work again. The robot helper tells you exactly what tape to use.',
  },
  {
    term: 'The Ledger',
    definition: 'A magic notebook that never lies and never gets erased. It writes down everything the robot helper found, like a super honest diary.',
    example: 'Imagine a notebook that writes itself and you can never rip out pages or change what it says. It always tells the truth about your website.',
  },
  {
    term: 'Entity',
    definition: 'The main thing your website is about. Like your toy store, your superhero team, or your favorite game.',
    example: 'It\'s like the star of the show! The robot helper needs to know exactly who or what the website is talking about before it can tell other kids.',
  },
  {
    term: 'Remediation',
    definition: 'The list of fixes the robot helper gives you, like a helpful to-do list to make your website easier for smart computers to understand.',
    example: 'It\'s like when Mom gives you a list of chores: First put away your toys, then make your bed. Do the list and everything gets better!',
  },
  {
    term: 'Deterministic',
    definition: 'The robot helper always gives the exact same answer when it sees the same website. It never guesses or changes its mind.',
    example: 'It is like a super honest friend who always tells the same story the same way every single time you ask.',
  },
  {
    term: 'Semantic Telemetry',
    definition: 'Special smart sensors that watch how big computers understand and use your website over time. It measures what they notice and what they miss.',
    example: 'It is like magic cameras that follow your toys around all day and tell you exactly which ones the other kids played with the most.',
  },
  {
    term: 'Interpretation Verification',
    definition: 'Checking carefully if the big smart computers understood your website the right way. It makes sure they did not get confused.',
    example: 'It is like when you tell a story to your friend and then ask them to tell it back to you. You check if they understood it correctly.',
  },
  {
    term: 'Audit',
    definition: 'When the robot helper visits your website, looks at everything carefully, and writes a full report about what is good and what needs fixing.',
    example: 'It is like a teacher coming to your room to check if your toys are organized nicely and to give you helpful tips to make it even better.',
  },
  {
    term: 'MCP',
    definition: 'Special tools that let different robot helpers talk to each other and work together like a team. Short for Model Context Protocol.',
    example: 'It is like walkie talkies or magic phones that let your toy robots call each other when they need help building something together.',
  },
  {
    term: 'RAG',
    definition: 'A smart way big computers look up information from your website before they answer questions. It helps them give better answers.',
    example: 'It is like when you look inside your toy box first before telling someone what cool toys you have. You check the real things instead of guessing.',
  },
  {
    term: 'GraphRAG',
    definition: 'An even smarter way of looking up information by drawing connections between different things on your website, like a map of how everything is linked.',
    example: 'It is like drawing lines between your toys to see which ones belong together in the same game or story. It finds the hidden connections.',
  },
  {
    term: 'Observability',
    definition: 'Being able to clearly see what is happening inside the whole system. Like having special glasses that let you watch the robot helper work.',
    example: 'It is like having X-ray glasses for your toy robot. You can see inside and know exactly if it is working well or needs a little fix.',
  },
];

export default function KidsDictionary() {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedTerm, setExpandedTerm] = useState<string | null>(null);

  usePageMeta({
    title: 'AiVIS Words for Little Helpers | AiVIS Cite Ledger',
    description: 'Super simple explanations so even a 5-year-old can understand what AiVIS Cite Ledger does!',
    canonical: '/kids-dictionary',
  });

  const filteredTerms = useMemo(() => {
    if (!searchQuery) return DICTIONARY_TERMS;
    const lower = searchQuery.toLowerCase();
    return DICTIONARY_TERMS.filter(
      (item) =>
        item.term.toLowerCase().includes(lower) ||
        item.definition.toLowerCase().includes(lower) ||
        item.example.toLowerCase().includes(lower)
    );
  }, [searchQuery]);

  const breadcrumbs = [
    { name: 'Home', url: '/' },
    { name: 'Dictionary', url: '/kids-dictionary' },
  ];

  const schemas = [
    buildWebPageSchema({
      title: 'AiVIS Words for Little Helpers',
      description: 'Simple explanations of AiVIS Cite Ledger terms',
      url: '/kids-dictionary',
    }),
    buildBreadcrumbSchema(breadcrumbs),
    buildSharedProductSchema(),
  ];

  return (
    <PublicPageFrame breadcrumbs={breadcrumbs} schemas={schemas}>
      <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        {/* Header */}
        <div className="text-center mb-12">
          <h1 className="text-4xl sm:text-5xl font-bold text-blue-600 mb-4">
            ■ AiVIS Words<br />for Little Helpers
          </h1>
          <p className="text-lg text-gray-600 dark:text-gray-400 mb-4">
            Super simple explanations so even a 5-year-old can understand what AiVIS Cite Ledger does!
          </p>
          <p className="text-base text-gray-700 dark:text-gray-300 max-w-2xl mx-auto">
            These are special words from AiVIS — a robot helper that checks if big smart computers (like ChatGPT) can find websites and talk about them nicely. Each word has a simple meaning and a fun example, just like when grown-ups explain things with toys and stories.
          </p>
        </div>

        {/* Search Bar */}
        <div className="mb-8">
          <div className="relative">
            <Search className="absolute left-4 top-3.5 h-5 w-5 text-gray-400" />
            <input
              type="text"
              placeholder="Search words..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-12 pr-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          {filteredTerms.length !== DICTIONARY_TERMS.length && (
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
              Showing {filteredTerms.length} of {DICTIONARY_TERMS.length} words
            </p>
          )}
        </div>

        {/* Dictionary Items */}
        <div className="space-y-3">
          {filteredTerms.map((item) => (
            <div
              key={item.term}
              className="border border-gray-300 dark:border-gray-700 rounded-lg overflow-hidden"
            >
              <button
                onClick={() => setExpandedTerm(expandedTerm === item.term ? null : item.term)}
                className="w-full px-6 py-4 bg-gradient-to-r from-blue-50 to-blue-100 dark:from-gray-800 dark:to-gray-750 flex items-center justify-between hover:from-blue-100 hover:to-blue-150 dark:hover:from-gray-750 dark:hover:to-gray-700 transition-colors"
              >
                <h3 className="font-bold text-lg text-gray-900 dark:text-white text-left">
                  {item.term}
                </h3>
                <ChevronDown
                  className={`h-5 w-5 text-gray-700 dark:text-gray-400 transition-transform flex-shrink-0 ml-4 ${
                    expandedTerm === item.term ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {expandedTerm === item.term && (
                <div className="px-6 py-4 bg-white dark:bg-gray-900 border-t border-gray-300 dark:border-gray-700">
                  <div className="mb-3">
                    <span className="font-semibold text-gray-900 dark:text-white">What it is: </span>
                    <span className="text-gray-700 dark:text-gray-300">{item.definition}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-gray-900 dark:text-white">Like this: </span>
                    <span className="text-gray-700 dark:text-gray-300">{item.example}</span>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>

        {filteredTerms.length === 0 && (
          <div className="text-center py-12">
            <p className="text-gray-600 dark:text-gray-400 text-lg">
              No words found matching "{searchQuery}". Try a different search!
            </p>
          </div>
        )}

        {/* Footer */}
        <div className="mt-16 pt-8 border-t border-gray-300 dark:border-gray-700 text-center">
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">
            Made with ❤ for curious kids and the grow-ups who explain things simply.
          </p>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            AiVIS Cite Ledger. Helping websites get noticed by smart computers.
          </p>
        </div>
      </div>
    </PublicPageFrame>
  );
}
