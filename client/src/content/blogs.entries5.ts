import type { BlogEntry } from './blogs.types.js';

/**
 * December 2026 posts answering questions people ask AI engines about AI
 * citation checks, competitor citations, schema and entity fixes, readiness
 * audits, and whether AiVIS Cite Ledger's results can be verified.
 * Feature claims match shared/src/plans.js, server/src/routes/freeToolsRoutes.ts
 * and server/src/services/citeLedgerService.ts (SHA-256 hash chain).
 * No prices, review quotes, or invented statistics.
 */
export const STATIC_BLOG_ENTRIES_PART5: BlogEntry[] = [
  {
    slug: 'how-to-check-if-chatgpt-claude-perplexity-can-find-and-cite-your-website',
    path: '/blog/implementation/how-to-check-if-chatgpt-claude-perplexity-can-find-and-cite-your-website',
    title: 'How to Check if ChatGPT, Claude, and Perplexity Can Find and Cite Your Website',
    description:
      'A three-layer test for AI visibility: whether GPTBot, OAI-SearchBot, ClaudeBot, Claude-SearchBot, and PerplexityBot can crawl your site, whether AI models can extract answers from it, and whether the engines cite it.',
    excerpt:
      'Whether ChatGPT, Claude, and Perplexity can cite your site comes down to three things: crawler access, answers a model can extract, and being chosen for real buyer questions. Here is how to test each one.',
    publishedAt: '2026-12-17',
    readMinutes: 11,
    category: 'implementation',
    featuredImage: {
      url: '/full-logo-stripe.png',
      alt: 'AiVIS Cite Ledger: How to Check if ChatGPT, Claude, and Perplexity Can Find and Cite Your Website',
      credit: 'AiVIS Cite Ledger',
    },
    tags: ['Citations', 'Extraction', 'Technical', 'Implementation', 'AI-Citation-Readiness'],
    keywords: [
      'how do i know if chatgpt can find my website',
      'can chatgpt cite my website',
      'check if site is crawlable by gptbot claudebot perplexitybot',
      'ai crawler access test',
      'audit if ai models can extract answers from my site',
      'ai citation test',
      'oai-searchbot',
      'claude-searchbot',
      'perplexitybot',
    ],
    author: {
      name: 'Founder, AiVIS Cite Ledger',
      title: 'AI Visibility Research',
      expertise: [
        'AI citation measurement',
        'Answer engine optimization',
        'Crawler access and robots.txt',
        'Evidence-backed auditing',
      ],
      credentials: ['Built AiVIS Cite Ledger from production citation audits'],
      experience: 'Builds and operates the AiVIS Cite Ledger audit and citation testing pipeline.',
    },
    content:
      'You can find out whether ChatGPT, Claude, and Perplexity can find and cite your website without guessing. The test has three layers: whether each engine\'s crawler is allowed to fetch your pages, whether the fetched page contains answers a model can lift out cleanly, and whether the engines actually cite you when real buyers ask real questions. This guide walks through each layer, in order, with the checks that matter.\n\n:::summary\n- Layer 1, access: confirm the search and user-fetch agents for each engine are allowed in robots.txt and are not blocked by your firewall or CDN.\n- Layer 2, extraction: confirm the answer is in the HTML a crawler receives, near the top, in plain sentences that make sense on their own.\n- Layer 3, citation: run a fixed set of buyer questions on each engine, save every answer, and record whether your domain is cited.\n- Fix in that order. Citation work is wasted while access is blocked, and access is wasted while the page has nothing extractable to offer.\n:::\n\n## Why "can ChatGPT find my site" is really three questions\n\nWhen people ask whether ChatGPT can find and cite their website, they usually mean one thing: does my business show up when someone asks an AI assistant about what I do? That outcome depends on three separate conditions, and each one fails for different reasons.\n\nThe first condition is access. An answer engine can only cite a page that its systems were allowed to fetch. Most major AI companies now run several different crawlers, and the one that matters for citations is not always the one site owners have heard of. A site can block the right crawler by accident through a wildcard rule, a security plugin, or a CDN bot setting, and never notice.\n\nThe second condition is extraction. Being fetched is not the same as being usable. If the useful content only appears after JavaScript runs, sits inside an image or a tab, or depends on the surrounding page to make sense, the model has nothing clean to quote. It moves on to a source that states the same fact more plainly.\n\nThe third condition is selection. Even when a page is reachable and extractable, the engine still has to pick it over every other candidate for a given question. Selection is where competition, entity clarity, and trust come in, and it is the only layer you can only observe by asking the engines directly.\n\nThe rest of this guide tests each layer in turn. Work through them in order, because a failure at one layer makes the layers below it irrelevant.\n\n## Layer 1: can the AI crawlers reach your pages?\n\n### Know which crawler does which job\n\nThe biggest source of confusion is that each AI company runs more than one agent. OpenAI documents three on its [crawler overview page](https://developers.openai.com/api/docs/bots): GPTBot for model training, OAI-SearchBot for ChatGPT search, and ChatGPT-User for fetches a person starts in a chat. OpenAI states that sites opted out of OAI-SearchBot will not be shown in ChatGPT search answers, so that is the agent to check first if ChatGPT citations are the goal.\n\nAnthropic follows the same pattern in its [help center article on crawling](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web): ClaudeBot for training, Claude-SearchBot for search indexing, and Claude-User for fetches triggered by a user\'s question. Perplexity documents PerplexityBot for its search index and Perplexity-User for user-triggered visits on its [crawler page](https://docs.perplexity.ai/docs/resources/perplexity-crawlers).\n\nThe practical rule is simple. Blocking a training crawler is a choice about model training. Blocking a search crawler is a choice about whether that engine can cite you. Many sites block GPTBot and ClaudeBot on purpose and then assume they have done nothing to their AI search visibility, which is true only if the search agents are still allowed. Our longer guide to [AI crawlers in robots.txt](https://aivis.biz/blog/implementation/ai-crawlers-robots-txt-2026-search-bots-training-bots-user-fetchers) covers every agent and what blocking it costs.\n\n### Read your robots.txt the way a crawler does\n\nOpen your robots.txt file at the root of your domain and look for three patterns. A group for a specific agent such as OAI-SearchBot, Claude-SearchBot, or PerplexityBot with a Disallow rule. A wildcard group, written with an asterisk as the user agent, with a broad Disallow that catches every bot without a group of its own. And rules that block the folders where your most useful pages live, such as a blog, docs, or help center.\n\nRemember that crawlers follow the most specific group that matches their name, as described in the robots exclusion standard, [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309). If you have a named group for an agent, the wildcard rules do not apply to it at all. That cuts both ways: a permissive named group can rescue a blocked agent, and a restrictive named group can block one that the wildcard would have allowed.\n\nEach subdomain needs its own robots.txt. If your docs live on a docs subdomain and your blog on the main domain, check both files.\n\n### Check the layers robots.txt does not show\n\nRobots.txt is a statement of intent. It does not prove the crawler actually gets through. Firewalls, CDN bot protection, rate limits, and geo-blocking can all return an error to an AI crawler even when robots.txt allows it. The symptom is a site that looks open on paper and is still never cited.\n\nTo test this, request one of your key pages with each crawler\'s user agent string and look at the response code. A 200 response with the full page is what you want. A 403, a 429, a challenge page, or a redirect to a login screen means the crawler is being turned away before it reaches your content. User agent tests are not perfect, because some protection systems check the source IP address as well, but a block on the user agent alone is a clear finding.\n\nThe free [robots checker](https://aivis.biz/robots-checker) covers the robots.txt part for the major AI agents in one pass. It tells you which agents are allowed or blocked, marks the ones that matter for citations, and also reads the page\'s robots meta tag and X-Robots-Tag header, which can keep a page out of search results even when robots.txt lets the crawler in. The firewall and CDN test above is still worth doing by hand.\n\n## Layer 2: can an AI model extract an answer from the page?\n\n### Check what the crawler actually receives\n\nMany modern sites render their content in the browser with JavaScript. A person sees a complete page. A crawler that does not run JavaScript, or runs it with tight limits, may see an empty shell with a loading spinner. To check, view the raw source of the page in your browser rather than inspecting the rendered page, and search for a sentence from your main content. If it is missing from the raw source, many AI crawlers will not see it either.\n\nServer-side rendering or prerendering fixes this. The goal is for the HTML response itself to contain your headings, your paragraphs, and your structured data, so that every crawler sees the same page a person does.\n\n### Check whether answers stand on their own\n\nAnswer engines build responses from passages, not from whole pages. A passage is useful to them when it answers a question in a few sentences without needing the rest of the page for context. Compare these two openings for a pricing page. One says "As mentioned above, it depends on your plan." The other says "The Basic plan includes five user seats; the Pro plan adds reporting and API access." The second can be quoted. The first cannot.\n\nLook at your most important pages and ask whether the key facts pass this test. Signs of trouble include answers buried below long introductions, facts that only appear in images or charts, numbers without units or dates, and pronouns that point back to a previous section.\n\n### Check headings, structure, and structured data\n\nClear headings that match the questions people ask make passages easier to find. A heading such as "How much does it cost?" followed by a direct answer is easier to extract than a heading such as "Investment". Lists and tables help when the content is a set of steps or a comparison.\n\nStructured data helps with identity rather than ranking. Organization markup names your company, your logo, and your official profiles. Article markup names the author and the publication date. FAQ markup pairs each question with its answer. None of it guarantees a citation, and Google states plainly that no special schema is required for its AI features. It does remove guesswork about who published the page and when, which matters when an engine is deciding between near-identical sources.\n\nThe free [content extractability checker](https://aivis.biz/content-extractability) grades a page for heading structure, answer blocks, and question patterns, and the [schema validator](https://aivis.biz/schema-validator) checks the structured data a crawler finds.\n\n## Layer 3: do the engines actually cite you?\n\n### Build a fixed list of buyer questions\n\nThe only way to know whether an engine cites you is to ask it, and the quality of that test depends on the questions you ask. Write down ten to thirty questions a buyer would ask before they know your name. For a bookkeeping firm, that might be "how do I find a bookkeeper for a small restaurant" rather than the firm\'s name. For software, it might be "tool to check if my site is crawlable by AI bots" rather than the product name.\n\nBranded questions, the ones that include your company name, are useful too, but they measure something different. They check whether the engine describes you correctly. Unbranded questions check whether the engine finds you at all. Keep the two groups separate. Our guide to [building a citation test query set](https://aivis.biz/blog/playbook/how-to-build-a-citation-test-query-set-branded-vs-unbranded) explains how to balance them.\n\nDecide which questions you should be cited for before you run them. If you decide afterwards, it is too easy to grade yourself generously.\n\n### Run the questions and keep the evidence\n\nRun each question on each engine you care about, with web search turned on where the product offers a choice. For every answer, save the full text, the list of cited sources, the engine and model if shown, and the date. Screenshots are better than nothing, but text is searchable and easier to compare between runs.\n\nThen record, for each question and engine, one of three outcomes. Cited, when your domain appears as a source. Mentioned, when your brand is named but not linked. Missing, when neither happens. Note which domains were cited instead of you, because those are the pages you are competing with for that question.\n\nRun important questions more than once. Answer engines are not deterministic. The same question can return different sources an hour later, from a different location, or after a model update. A single missing result is a data point. The same result across several runs and several weeks is a pattern.\n\n### Interpret the results\n\nThe pattern of results tells you which layer to work on next. Missing everywhere, on every engine, usually points back to access or extraction, because a structural problem affects all engines at once. Cited by one engine and missing on another usually points to a crawler that is blocked for one company and not the other, or to differences in how each engine retrieves sources. Our post on [why a site is cited in ChatGPT but not Claude, Perplexity, or Gemini](https://aivis.biz/blog/visibility-systems/cited-in-chatgpt-but-not-claude-perplexity-gemini) covers those differences.\n\nMentioned but not cited is its own signal. It means the engine knows who you are but does not treat your pages as a source for the answer. That usually comes down to extraction: another page states the relevant fact more plainly than yours does.\n\n## A one-afternoon checklist\n\nYou can run the whole test for one important page in an afternoon, using nothing more than a browser and the engines themselves.\n\n1. Open robots.txt on every domain and subdomain that serves the page and confirm OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, and PerplexityBot are not blocked.\n2. Request the page with each agent\'s user agent and confirm a 200 response with full content.\n3. View the raw page source and confirm the main content, headings, and structured data are present without JavaScript.\n4. Read the first screen of the page and rewrite any key fact that does not make sense on its own.\n5. Write ten buyer questions the page should answer and decide which ones you should be cited for.\n6. Run them on ChatGPT, Claude, and Perplexity, save every answer, and record cited, mentioned, or missing.\n7. Note the domains cited in your place, and read their pages to see how they state the answer.\n8. Fix the biggest gap, wait for the page to be fetched again, and re-run the same questions.\n\n## How AiVIS Cite Ledger runs this test for you\n\nDoing this by hand works, and it is worth doing once so you understand what the numbers mean. It becomes slow when you have many pages, several engines, and a need to show progress over time.\n\nA free audit at [aivis.biz](https://aivis.biz/) covers the first two layers for a page: crawler access, rendering, structured data, entity clarity, and how extractable the content is. Each finding comes with the evidence it was based on, so you can check it against your own page. Paid plans add the third layer: they generate buyer questions for your site, run them through AI models with web search, and record whether your domain was cited, mentioned, or missing for each one. Readiness scores and observed citation results are reported separately, because one is a prediction from page structure and the other is what an engine actually did. Plan details are on the [pricing page](https://aivis.biz/pricing).\n\n## Common mistakes when testing AI visibility\n\n**Asking the engine about itself.** Asking ChatGPT "can you see my website?" does not test anything reliable. The model may fetch the page on request with a user-triggered agent that has different rules from its search crawler, or it may answer from memory. Test with real buyer questions instead.\n\n**Testing only branded questions.** Your own name almost always returns your own site. That shows recognition, not discovery.\n\n**Blocking the search crawler while trying to block training.** If the goal is to opt out of training, block the training agents by name and leave the search agents open.\n\n**Trusting robots.txt alone.** A firewall or CDN rule can block what robots.txt allows. Check the actual response.\n\n**Treating one run as the answer.** Results vary between runs. Look for patterns across repeated runs and across weeks before you change strategy.',
    faqItems: [
      {
        question: 'How do I know if ChatGPT can find and cite my website?',
        answer:
          'Check three things in order. First, confirm OAI-SearchBot and ChatGPT-User are allowed in robots.txt and not blocked by a firewall or CDN. Second, confirm your key answers are in the raw HTML and make sense on their own. Third, ask ChatGPT with search on the questions your buyers ask, save each answer, and record whether your domain is cited.',
      },
      {
        question: 'How do I check if my site is crawlable by GPTBot, ClaudeBot, and PerplexityBot?',
        answer:
          "Read your robots.txt for named groups and wildcard rules that affect each agent, then request a key page with each agent's user agent and confirm a 200 response with full content. Remember that GPTBot and ClaudeBot are training crawlers; for citations, the search agents OAI-SearchBot, Claude-SearchBot, and PerplexityBot matter most.",
      },
      {
        question: 'Is there a tool to audit whether AI models can extract answers from my site?',
        answer:
          'Yes. An AI citation readiness audit checks whether content is present without JavaScript, whether headings and passages stand on their own, and whether structured data identifies the publisher. AiVIS Cite Ledger offers a free audit and a free content extractability checker at aivis.biz.',
      },
    ],
    keyPoints: [
      'Testing AI visibility means testing three layers in order: crawler access, extraction, and citation.',
      'Search agents such as OAI-SearchBot, Claude-SearchBot, and PerplexityBot decide whether an engine can cite you; training crawlers do not.',
      'Robots.txt shows intent only; firewalls and CDN bot rules can still turn crawlers away.',
      'Answers must be in the raw HTML and make sense on their own to be quoted.',
      'Only real buyer questions, saved and repeated, show whether engines actually cite you.',
    ],
    externalSources: [
      {
        title: 'Overview of OpenAI Crawlers',
        url: 'https://developers.openai.com/api/docs/bots',
        publisher: 'OpenAI',
      },
      {
        title: 'Does Anthropic crawl data from the web, and how can site owners block the crawler?',
        url: 'https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web',
        publisher: 'Anthropic',
      },
      {
        title: 'Perplexity Crawlers',
        url: 'https://docs.perplexity.ai/docs/resources/perplexity-crawlers',
        publisher: 'Perplexity',
      },
      {
        title: 'RFC 9309: Robots Exclusion Protocol',
        url: 'https://www.rfc-editor.org/rfc/rfc9309',
        publisher: 'IETF',
        publishedAt: '2022-09-01',
      },
    ],
    sourceMediumUrl:
      'https://aivis.biz/blog/implementation/how-to-check-if-chatgpt-claude-perplexity-can-find-and-cite-your-website',
    relatedPostSlugs: [
      'ai-crawlers-robots-txt-2026-search-bots-training-bots-user-fetchers',
      'how-to-build-a-citation-test-query-set-branded-vs-unbranded',
      'cited-in-chatgpt-but-not-claude-perplexity-gemini',
    ],
    tier: 'free',
    featured: false,
  },
  {
    slug: 'why-perplexity-and-chatgpt-cite-your-competitors-not-your-business',
    path: '/blog/visibility-systems/why-perplexity-and-chatgpt-cite-your-competitors-not-your-business',
    title: 'Why Perplexity and ChatGPT Cite Your Competitors but Not Your Business',
    description:
      'The five common reasons AI answer engines cite a competitor instead of you, how to find out which one applies, and what to look for in software that tracks whether AI quotes your business or skips it.',
    excerpt:
      'When Perplexity or ChatGPT cites a competitor instead of you, their page usually won a selection step: easier to reach, easier to quote, or clearer about who they are. Here is how to find the cause and track it.',
    publishedAt: '2026-12-17',
    readMinutes: 11,
    category: 'visibility-systems',
    featuredImage: {
      url: '/full-logo-stripe.png',
      alt: 'AiVIS Cite Ledger: Why Perplexity and ChatGPT Cite Your Competitors but Not Your Business',
      credit: 'AiVIS Cite Ledger',
    },
    tags: ['Citations', 'Strategy', 'Visibility', 'Comparison', 'AI-Citation-Readiness'],
    keywords: [
      'why does perplexity cite my competitors',
      'why does chatgpt cite competitors not me',
      'ai answer engine competitor citations',
      'software that tracks ai citations',
      'track whether ai quotes my business',
      'ai citation tracking tool',
      'competitor citation analysis',
    ],
    author: {
      name: 'Founder, AiVIS Cite Ledger',
      title: 'AI Visibility Research',
      expertise: [
        'AI citation measurement',
        'Answer engine optimization',
        'Crawler access and robots.txt',
        'Evidence-backed auditing',
      ],
      credentials: ['Built AiVIS Cite Ledger from production citation audits'],
      experience: 'Builds and operates the AiVIS Cite Ledger audit and citation testing pipeline.',
    },
    content:
      'When Perplexity or ChatGPT cites your competitors and skips your business, the cause is almost never a grudge or a paid placement. It is usually that their page was easier to reach, easier to quote, or clearer about who they are for that exact question. This guide explains the most common reasons engines choose a competitor, how to find out which reason applies to you, and what to look for in software that tracks it.\n\n:::summary\n- Answer engines pick a handful of sources per question. Losing to a competitor means their page won a selection step, not that yours is invisible everywhere.\n- The usual causes are access, extractability, entity clarity, coverage of the exact question, and third-party corroboration.\n- Find the cause by running the same buyer questions for you and for named competitors, then reading the pages that were cited.\n- Tracking software should record the full answer, the cited sources, the engine, and the date for every question, and keep observed results separate from predictions.\n:::\n\n## How an answer engine chooses its sources\n\nPerplexity, ChatGPT search, Claude with web search, and Google\'s AI features all work in a broadly similar way. They take the question, search for candidate pages, read passages from some of them, and write an answer that cites a few. The details differ between products and change often, but one part stays the same: most candidates are dropped, and only a small number are cited.\n\nThat makes AI citations a selection problem. For any given question, there may be dozens of pages that could answer it. The engine is looking for the ones it can reach, read quickly, trust, and quote without distorting. If a competitor\'s page does those things better for that question, it gets the citation, even if your product is better.\n\nResearch on generative search supports the idea that page content and presentation affect selection. The [GEO study by Aggarwal and colleagues](https://arxiv.org/abs/2311.09735), accepted at KDD 2024, built a benchmark of queries and found that changes to how content is written could raise its visibility in generative engine answers by up to 40% in their tests, with results that varied by domain. Treat that as evidence that presentation matters, not as a promise for any specific engine today.\n\n## The five most common reasons a competitor wins\n\n### 1. Their pages can be fetched and yours cannot\n\nThe most basic cause is access. If your robots.txt, firewall, or CDN blocks PerplexityBot or OAI-SearchBot, those engines cannot read your pages, and a competitor who allows them wins by default. Perplexity documents its search crawler and its user-triggered fetcher on its [crawler page](https://docs.perplexity.ai/docs/resources/perplexity-crawlers), and it recommends allowing PerplexityBot if you want to appear in its results.\n\nThis cause is easy to rule out and surprisingly common. Security plugins and bot-management settings often block unfamiliar crawlers by default. Check access before anything else, because no amount of content work helps while the engine is turned away at the door. Our guide to [checking whether ChatGPT, Claude, and Perplexity can find and cite your site](https://aivis.biz/blog/implementation/how-to-check-if-chatgpt-claude-perplexity-can-find-and-cite-your-website) walks through the access tests.\n\n### 2. Their answer is easier to quote\n\nEngines prefer passages that answer the question directly, in a few sentences, without needing the rest of the page for context. If a competitor\'s page says "We serve restaurants in Austin and San Antonio, and onboarding takes two weeks", and yours says "We pride ourselves on a tailored approach for every client", their sentence can be quoted and yours cannot.\n\nLook at the specific passage the engine cited from the competitor. It is often short, factual, and near the top of the page, under a heading that restates the question. Compare it with the closest passage on your own page. The difference is frequently more about how the fact is written than about whether you have the fact at all.\n\n### 3. Their identity is clearer\n\nEngines need to know who a page belongs to and what that business does. A competitor with consistent naming, clear Organization structured data, an about page that states what they do in plain words, and matching profiles on other sites is easy to identify. A business whose name varies between the logo, the page title, and directory listings, or whose homepage never says plainly what it sells, is harder to place.\n\nWhen identity is unclear, an engine may skip you, or worse, describe you with details that belong to a similarly named business. Our post on [the hidden entity graph problem](https://aivis.biz/blog/visibility-systems/the-hidden-entity-graph-problem-why-ai-cites-competitors-not-you) goes deeper on how entity confusion leads to competitor citations.\n\n### 4. They have a page for the exact question\n\nEngines match questions to pages. If a buyer asks "which payroll service handles tips for restaurant staff", and a competitor has a page about payroll for restaurants that mentions tip reporting, and your site has one general payroll page, the competitor has the better match. Your general page might mention restaurants once, but it does not answer the question as directly.\n\nThis is the most common reason in practice, and it is good news, because it is the most fixable. Make a list of the questions you lose and check whether you have a page that answers each one directly. Often you do not.\n\n### 5. Other sites talk about them\n\nAnswer engines do not rely only on a company\'s own pages. Reviews, comparisons, directories, forums, news articles, and industry lists all appear as sources. If competitors are mentioned on the sites engines tend to cite for your category, they get pulled into answers even for questions their own pages do not cover well.\n\nYou cannot control third-party sites, but you can find out which ones are cited for your category, check whether you are listed there, and make sure the information about you is accurate. That is slow work, and it is worth doing after the on-site causes are fixed.\n\n## How to find out which reason applies to you\n\nGuessing wastes time. A short, structured test tells you which of the five causes is behind each lost question.\n\nFirst, write the questions. List ten to thirty questions a buyer asks before they know your name, plus a few that name your business. Mark which ones you should be cited for. Our guide to [building a citation test query set](https://aivis.biz/blog/playbook/how-to-build-a-citation-test-query-set-branded-vs-unbranded) covers how to choose and balance them.\n\nSecond, run them for you and your competitors. Ask each question on each engine you care about. Save the full answer and the list of cited sources. Record whether your domain was cited, mentioned without a link, or missing, and which competitor domains were cited.\n\nThird, read the winning pages. For each question you lost, open the competitor page that was cited and find the passage the answer drew on. Note whether the competitor wins on access, on a quotable answer, on identity, on having a dedicated page, or on third-party mentions.\n\nFourth, sort and fix. Group your lost questions by cause. Access problems come first because they affect everything. Missing pages come next because they are usually the largest group. Writing and identity fixes follow.\n\nFifth, re-run the same questions. After a fix, wait for the page to be fetched again, then run exactly the same questions on the same engines. Changing the questions between runs makes it impossible to tell what improved.\n\n## A worked example\n\nHere is how the process looks for a made-up business, a small bookkeeping firm that serves restaurants. The names and questions are illustrative, not results from a real test.\n\nThe firm writes twelve questions. Eight are unbranded, such as "bookkeeper that understands restaurant tip reporting" and "how often should a restaurant reconcile its point of sale with the bank". Four include the firm\'s name, such as "is this firm good for multi-location restaurants". It marks six of the unbranded questions as ones it should be cited for, because its service pages cover those topics.\n\nIt runs all twelve on Perplexity and ChatGPT with search turned on. The branded questions return its own site, with one wrong detail: an answer says the firm only serves one city, because an old directory listing still says so. Of the six unbranded questions it expected to win, it is cited for one. Three go to a national competitor with a dedicated restaurant bookkeeping page. Two go to a forum thread and an accounting software vendor\'s help article.\n\nReading the cited pages makes the causes clear. The competitor has one page per question, each opening with a two-sentence answer. The forum thread and the help article answer a narrow how-to question that the firm\'s site never addresses. The firm\'s robots.txt is fine, so access is not the issue. The fix list writes itself: update the directory listing, add a short page answering the reconciliation question directly, and rewrite the opening of the restaurant service page so that it states who the firm serves, where, and how tip reporting is handled, in plain sentences.\n\nFour weeks later the firm re-runs the same twelve questions. Whatever the results, they now compare like with like, and each change in the answers can be traced to a change on the site or a change in the engine.\n\n## When the "competitor" is not a competitor\n\nNot every source that takes your place is a business you compete with. Engines often cite forums, question-and-answer sites, software help centers, government pages, and encyclopedias, especially for how-to and definition questions. These sources win because they answer a narrow question directly, and because they are seen as neutral.\n\nYou cannot replace a government page as the source for a regulation. You can make sure that when an answer explains the regulation, it has a reason to cite your page for the practical part: what a business like your customer should do about it. That usually means a page that answers the follow-up question the neutral source leaves open.\n\nIt also helps to remember that a cited source is not always a faithful one. A 2023 study of generative search engines by [Liu, Zhang and Liang](https://arxiv.org/abs/2304.09848) found that many generated statements were not fully supported by the sources they cited. A competitor being cited for a question does not mean the answer describes them, or you, correctly. Read the answer, not just the source list.\n\n## What to look for in software that tracks AI citations\n\nDoing this by hand for one page is useful. Doing it every week across many pages, several engines, and a list of competitors is a job for software. When you evaluate tools that track whether AI answer engines quote your business or skip it, these are the questions to ask.\n\n**Does it store the full answer?** A dashboard that shows only "cited" or "not cited" cannot be checked. You want the answer text and the cited URLs for every test, so you can see exactly what the engine said and dispute a result if needed.\n\n**Does it separate observed results from predictions?** A citation seen in a real answer is evidence. A score computed from page structure is an estimate of how likely you are to be cited. Both are useful. They should be labelled differently, and a tool that blends them into one number without saying so makes it hard to know what you are looking at.\n\n**Does it test unbranded questions?** Questions that include your name measure recognition. Questions that do not measure discovery, and discovery is where competitors take business from you.\n\n**Does it show who was cited instead of you?** Knowing you are missing is half the picture. Knowing which competitor domain took the citation tells you which page to study.\n\n**Does it report by engine?** Engines differ in how they retrieve and show sources. An average across engines hides the one that never cites you.\n\n**Does it repeat tests over time?** Answers vary between runs. A tool should run the same questions repeatedly and show the trend, not a single snapshot.\n\n**Does it check the accuracy of what is said?** A citation next to a wrong price or a misattributed claim is a problem, not a win. Our guide to [grading AI citation quality](https://aivis.biz/blog/methodology/how-to-grade-ai-citation-quality-accuracy-fidelity-attribution) explains accuracy, claim fidelity, and attribution checks.\n\n## How AiVIS Cite Ledger handles competitor citations\n\nAiVIS Cite Ledger was built around this workflow. A free audit at [aivis.biz](https://aivis.biz/) checks the on-site causes for a page: crawler access, rendering, structured data, entity clarity, and how quotable the content is, with the evidence behind each finding. Paid plans add citation testing, which generates buyer questions for your site, runs them through AI models with web search, and records for each one whether your domain was cited, mentioned, or missing, along with the sources that were cited. Higher plans add competitor tracking, so the same questions are checked against the competitors you name. Plan details are on the [pricing page](https://aivis.biz/pricing).\n\nReadiness scores and observed citation results are reported separately, so you can always tell a prediction from something an engine actually did.\n\n## Common mistakes\n\n**Assuming the competitor paid for placement.** Where answer engines show ads, they label them as sponsored and keep them apart from the cited sources. When a competitor appears as a cited source, look at their page first.\n\n**Copying the competitor\'s page.** Studying how a winning page states its answer is useful. Copying it produces a near-duplicate that has no reason to be chosen over the original.\n\n**Testing only on one engine.** Each engine retrieves sources differently. Winning on one tells you little about another.\n\n**Changing the question list between runs.** Keep the questions fixed so that changes in the results reflect changes in your pages or in the engines, not in the test.\n\n**Stopping at a citation.** Check what the answer says about you. Our post on [why AI credits competitors for your content](https://aivis.biz/blog/founder-notes/your-content-is-being-cited-your-competitors-are-getting-the-credit) covers the case where you are cited and still lose the credit.',
    faqItems: [
      {
        question: 'Why does Perplexity cite my competitors but not my business?',
        answer:
          "Usually because the competitor's page won a selection step for that question: PerplexityBot could reach it, it answered the question directly in a few quotable sentences, its identity was clear, or other sites mention it. Run the same questions for both businesses and read the cited competitor page to see which reason applies.",
      },
      {
        question:
          'Is there software that tracks whether AI answer engines quote my business or skip it?',
        answer:
          'Yes. AI citation tracking tools run a fixed set of questions on engines such as ChatGPT and Perplexity and record whether your domain is cited, mentioned, or missing. Look for tools that store the full answer and sources, test unbranded questions, report by engine, show who was cited instead, and repeat tests over time.',
      },
      {
        question: 'Can I pay to be cited in AI answers?',
        answer:
          'Where answer engines show ads, they label them as sponsored and keep them apart from the cited sources. Being cited as a source depends on the page itself: whether it can be fetched, quoted, and identified, and whether it answers the exact question.',
      },
    ],
    keyPoints: [
      'Answer engines cite only a few sources per question, so losing to a competitor means losing a selection step.',
      'The five common causes are access, quotable answers, identity, a page for the exact question, and third-party mentions.',
      'Find the cause by running the same buyer questions for you and competitors and reading the cited pages.',
      'Tracking software should store full answers and cited sources, report by engine, and separate observations from predictions.',
    ],
    externalSources: [
      {
        title: 'GEO: Generative Engine Optimization',
        url: 'https://arxiv.org/abs/2311.09735',
        publisher: 'arXiv (KDD 2024)',
        author:
          'Pranjal Aggarwal, Vishvak Murahari, Tanmay Rajpurohit, Ashwin Kalyan, Karthik Narasimhan, Ameet Deshpande',
        publishedAt: '2023-11-16',
      },
      {
        title: 'Evaluating Verifiability in Generative Search Engines',
        url: 'https://arxiv.org/abs/2304.09848',
        publisher: 'arXiv',
        author: 'Nelson F. Liu, Tianyi Zhang, Percy Liang',
        publishedAt: '2023-04-19',
      },
      {
        title: 'Perplexity Crawlers',
        url: 'https://docs.perplexity.ai/docs/resources/perplexity-crawlers',
        publisher: 'Perplexity',
      },
    ],
    sourceMediumUrl:
      'https://aivis.biz/blog/visibility-systems/why-perplexity-and-chatgpt-cite-your-competitors-not-your-business',
    relatedPostSlugs: [
      'the-hidden-entity-graph-problem-why-ai-cites-competitors-not-you',
      'competitor-tracking-find-the-structural-gaps-and-win',
      'how-to-build-a-citation-test-query-set-branded-vs-unbranded',
    ],
    tier: 'free',
    featured: false,
  },
  {
    slug: 'fix-structured-data-and-entity-signals-so-ai-describes-your-brand-correctly',
    path: '/blog/implementation/fix-structured-data-and-entity-signals-so-ai-describes-your-brand-correctly',
    title: 'How to Fix Structured Data and Entity Signals So AI Describes Your Brand Correctly',
    description:
      'Why ChatGPT, Claude, and other AI models reconstruct brands incorrectly, which structured data and entity fixes reduce the errors, and how to audit missing schema and broken entity signals on your site.',
    excerpt:
      'AI models get brands wrong when the signals about them are missing, inconsistent, or easy to confuse with someone else. Structured data will not force a citation, but it removes the guesswork. Here is what to fix.',
    publishedAt: '2026-12-17',
    readMinutes: 11,
    category: 'implementation',
    featuredImage: {
      url: '/full-logo-stripe.png',
      alt: 'AiVIS Cite Ledger: How to Fix Structured Data and Entity Signals So AI Describes Your Brand Correctly',
      credit: 'AiVIS Cite Ledger',
    },
    tags: ['Schema', 'Structured Data', 'Entity Graph', 'Implementation', 'Answer Fidelity'],
    keywords: [
      'how to fix structured data so chatgpt cites my content',
      'structured data for claude and chatgpt',
      'why ai models get my brand wrong',
      'ai brand hallucination fix',
      'entity signals for ai search',
      'audit missing schema',
      'organization schema for ai',
      'broken entity signals',
    ],
    author: {
      name: 'Founder, AiVIS Cite Ledger',
      title: 'AI Visibility Research',
      expertise: [
        'AI citation measurement',
        'Answer engine optimization',
        'Crawler access and robots.txt',
        'Evidence-backed auditing',
      ],
      credentials: ['Built AiVIS Cite Ledger from production citation audits'],
      experience: 'Builds and operates the AiVIS Cite Ledger audit and citation testing pipeline.',
    },
    content:
      "AI models describe a brand incorrectly when the signals about it are missing, inconsistent, or easier to confuse with someone else's. Structured data will not force ChatGPT or Claude to cite you, but it removes guesswork about who you are, what you sell, and which pages are yours. This guide explains why models reconstruct brands wrongly, which schema and entity fixes help, and how to find the broken signals on your own site.\n\n:::summary\n- Models do not look your brand up in a single record. They assemble a description from many pages, and fill gaps with the most likely guess.\n- Wrong descriptions usually trace back to inconsistent names, missing facts, old third-party listings, or a similarly named business.\n- Structured data helps by stating identity facts plainly: name, URL, logo, official profiles, authors, dates, and question-and-answer pairs.\n- Google says no special schema is needed for its AI features. Treat markup as a way to remove ambiguity, not as a ranking switch.\n- Audit identity across your site and the main sites that describe you, then fix the inconsistencies before adding more markup.\n:::\n\n## Why AI models get brands wrong\n\nWhen a model answers a question about your business, it does not open a single official record. It works from two things: what it learned during training, and what it retrieves from the web at answer time when search is turned on. Both are collections of fragments written by different people at different times. The model combines them into one description.\n\nThat process works well for famous brands, because the fragments agree. It works less well for smaller or newer businesses, because there are fewer fragments, and the ones that exist may disagree. An old directory listing has last year's address. A press release uses the company's former name. A review site files the business under the wrong category. A similarly named company in another country has more pages than you do.\n\nWhen fragments disagree or are missing, the model has to fill the gap. Language models are known to produce fluent statements that are not supported by their sources. The research literature calls this hallucination, and the [survey by Huang and colleagues](https://arxiv.org/abs/2311.05232) describes how it arises both from gaps in training data and from how models combine what they retrieve. For a brand, the result looks like a confident answer with your name on it and someone else's details inside.\n\n## The most common ways a brand gets reconstructed wrongly\n\n**Name collisions.** Two businesses share a name, or one name is also a common word. The model blends them, giving you the other company's founding date, location, or product line.\n\n**Inconsistent naming on your own site.** The logo says one thing, the page title another, the footer a third, and the structured data a fourth. Each variation looks like it could be a different entity.\n\n**Stale third-party facts.** Directories, review sites, and old articles keep describing the business as it was. If those pages outnumber your own clear statements, the old version wins.\n\n**Missing facts.** If your site never says plainly where you operate, who you serve, or what your plans include, the model infers it from whatever it can find, which may be a competitor's page.\n\n**Credit drift.** Your research, method, or product idea is described under a larger competitor's name, because their pages are cited more often in your category. Our post on [competitors getting the credit for your content](https://aivis.biz/blog/founder-notes/your-content-is-being-cited-your-competitors-are-getting-the-credit) covers this case in depth.\n\n## Training-time errors and retrieval-time errors\n\nNot every wrong answer has the same cause, and the fix depends on which kind you are looking at. It helps to split errors into two groups.\n\nA retrieval-time error comes from the pages the engine fetched while answering. You can usually spot it because the answer cites a source, and when you open that source, it contains the wrong fact: an old directory listing, an outdated article, or a page about a different company with a similar name. These errors are the easiest to fix. Correct or remove the source where you can, make sure your own page states the right fact more clearly, and the next answer that retrieves the updated pages has a better chance of getting it right.\n\nA training-time error comes from what the model learned before it was released. It shows up when the model states something wrong without citing a source, or when it gives the same wrong fact with web search turned off. These errors change more slowly, because they only shift when the model is retrained or updated. You cannot edit a model's memory directly. What you can do is make sure that when the engine does search the web, it finds clear, consistent, current facts that outweigh the old ones, and make sure that the next round of training data contains the right version.\n\nA simple test separates the two. Ask the same question twice on an engine that lets you choose: once with web search on, once with it off. If the wrong fact appears only with search on, look at the cited sources. If it appears only with search off, it was learned in training, and the long-term fix is consistent public information. If it appears in both, start with the sources, because they are the part you can change soonest.\n\nKeep a simple log of each wrong fact, which engine stated it, whether search was on, the cited source if any, and the date. When you re-test after a fix, the log shows whether the error went away, moved to a different engine, or stayed the same. That record is also useful when you need to explain to a colleague or a client why an answer still says something you corrected weeks ago.\n\n## What structured data can and cannot do\n\nStructured data is code on your page, usually in JSON-LD format, that states facts in a form machines can read without interpreting prose. It uses the shared vocabulary from schema.org, so that \"this is an organization, this is its name, this is its logo\" means the same thing to every system that reads it.\n\nIt is worth being precise about its limits. Google's own guidance on [AI features and your website](https://developers.google.com/search/docs/appearance/ai-features) says structured data is not required for its generative AI features and that there is no special markup to add for them. No major answer engine documents structured data as a ranking factor for citations. So markup will not, by itself, make ChatGPT or Claude cite you.\n\nWhat it does is remove ambiguity. When an engine retrieves your page, clear markup tells it who published the page, which organization that is, what its official profiles are, who wrote the article, and when it was published or updated. When it is deciding between near-identical sources, or trying to describe your business, those facts are available without guessing. That is the problem behind most wrong brand descriptions, so it is the problem markup helps solve.\n\n## The schema fixes that matter most for AI citations\n\n### Organization markup on your home page\n\nGoogle's [Organization structured data documentation](https://developers.google.com/search/docs/appearance/structured-data/organization) recommends placing organization details on your home page or a single page that describes the organization. Useful properties include name, alternate names, legal name, URL, logo, description, contact details, address, founding date, and sameAs. Google describes sameAs as the URL of a page on another site with more information about your organization, such as your official social profiles or a business registry listing.\n\nThe important part is consistency. The name in your markup should match the name in your logo, your page titles, and your main profiles. If you have a legal name and a trading name, state both, using legalName and alternateName, rather than letting engines guess that they are the same business. Our guide to [Organization schema as minimum viable JSON-LD](https://aivis.biz/blog/seo/organization-schema-the-minimum-viable-json-ld-for-ai-citation) gives a full example.\n\n### Article and author markup on content pages\n\nFor blog posts, guides, and documentation, Article markup states the headline, the author, the publisher, and the dates. Pointing the publisher back to your organization ties each page to your brand. Naming a real author with a profile page helps engines understand who is behind the claim. Accurate published and modified dates help them prefer your current version over an outdated copy elsewhere.\n\n### FAQ markup for question-and-answer content\n\nWhen a page answers common questions, FAQ markup pairs each question with its answer in a form that is easy to read without the surrounding layout. Keep the answers complete and self-contained, and make sure the visible page shows the same text as the markup. Mismatches between markup and visible content undermine trust in both. Our post on [adding FAQPage schema](https://aivis.biz/blog/seo/faqpage-schema-is-a-3x-citation-amplifier-how-to-add-it) covers the details.\n\n### Product, service, and local business markup where it fits\n\nIf you sell defined products or plans, Product or Service markup can state names, descriptions, and offers. If you serve customers at a location, LocalBusiness markup can state your address, hours, and service area. Only mark up facts that are true and visible on the page, and keep them updated when the facts change. A stale price in markup is worse than none.\n\n## Entity signals beyond schema\n\nMarkup states your identity. The rest of your site and the wider web have to agree with it.\n\n**One clear sentence about what you do.** Your home page and about page should each say, in one plain sentence near the top, what the business is, who it serves, and where. That sentence is often what ends up in an answer.\n\n**A real about page.** List the company name, what it does, when it started, who runs it, and how to contact it. Engines use these pages to describe businesses.\n\n**Consistent names everywhere you control.** Page titles, headings, footers, social profiles, directory listings, and app store pages should all use the same name and description.\n\n**Corrected third-party listings.** Find the directories, review sites, and industry lists that describe you, and fix wrong addresses, categories, and descriptions. These pages are often cited directly.\n\n**Disambiguation when you share a name.** If another business has the same or a similar name, say explicitly what you are and are not, for example \"not affiliated with the similarly named company in another country\", on your about page. It is better for an engine to read that sentence than to guess.\n\n## How to audit missing schema and broken entity signals\n\nAn audit for AI search should answer two questions for each important page: what does a machine see when it reads this page, and does it agree with what the rest of the web says about you?\n\n1. List your key pages: home, about, main product or service pages, pricing, and your most important guides.\n2. For each one, view the raw page source and confirm that the structured data is present without JavaScript, valid, and consistent with the visible content.\n3. Check that the organization name, URL, and logo are identical across every page's markup.\n4. Check that every content page names an author and a publisher, and has accurate dates.\n5. Search for your brand name on the main AI engines and write down every fact they state about you. Mark each fact as correct, outdated, or wrong.\n6. For each wrong fact, find where it comes from. Often it is a single old listing or a similarly named business.\n7. Fix your own pages first, then the third-party sources, then re-check the same questions after the pages have been fetched again.\n\nStep 5 is the part most audits skip. It turns a schema checklist into a brand-accuracy check. Our guide to [grading AI citation quality](https://aivis.biz/blog/methodology/how-to-grade-ai-citation-quality-accuracy-fidelity-attribution) explains how to score attribute accuracy and attribution so you can track whether the fixes worked.\n\n## How AiVIS Cite Ledger explains schema and entity problems\n\nA free audit at [aivis.biz](https://aivis.biz/) reads a page the way a crawler does and reports missing or broken structured data, inconsistent entity names, and missing identity facts. Each finding says what was observed, why it matters for AI answers, and what to change, with the evidence it was based on, so you can check it against your own source. The free [schema validator](https://aivis.biz/schema-validator) checks the markup on any URL on its own.\n\nIn the app, Brand Check lets you list the facts AI should get right about your business, such as your name, what you offer, and where you operate, and checks answers against them. Paid plans add citation testing, so you can see how engines describe you in real answers over time. Plan details are on the [pricing page](https://aivis.biz/pricing).\n\n## Common mistakes\n\n**Adding markup that contradicts the page.** Structured data should describe what the visible page says. Markup that claims facts the page does not show erodes trust.\n\n**Marking up every page as an organization.** Put the full Organization block on the home page or about page, and reference it from other pages, rather than repeating different versions everywhere.\n\n**Fixing schema and ignoring listings.** If ten directory pages describe you wrongly and your own page describes you correctly, the directories may still win. Fix both.\n\n**Expecting overnight changes.** Engines need to fetch the updated pages again, and facts learned during training change only when models are updated. Track progress over weeks, with the same questions each time.\n\n**Assuming the model will ask.** Engines rarely say when they are unsure. A confident wrong answer is the normal symptom of missing or conflicting signals, so check what they say rather than assuming silence means accuracy.",
    faqItems: [
      {
        question: 'Why do AI models describe my brand incorrectly?',
        answer:
          'Models build a description from many fragments: training data and pages retrieved at answer time. When those fragments disagree, are out of date, or belong to a similarly named business, the model fills the gap with its best guess. Inconsistent naming, stale directory listings, and missing facts on your own site are the most common causes.',
      },
      {
        question: 'Does structured data make ChatGPT or Claude cite my content?',
        answer:
          'Not by itself. No major answer engine documents structured data as a citation ranking factor, and Google says no special schema is needed for its AI features. Structured data helps by stating your name, URL, logo, official profiles, authors, and dates plainly, which removes ambiguity when an engine is identifying or describing you.',
      },
      {
        question: 'Which schema types matter most for AI answers?',
        answer:
          'Organization markup on the home or about page, Article markup with author, publisher, and dates on content pages, and FAQ markup on question-and-answer content. Product, Service, or LocalBusiness markup helps where it fits. Keep every property consistent with the visible page.',
      },
    ],
    keyPoints: [
      'Models assemble a brand description from many fragments and fill gaps with the most likely guess.',
      'Wrong descriptions trace back to name collisions, inconsistent naming, stale listings, and missing facts.',
      'Google says no special schema is needed for its AI features; markup removes ambiguity rather than acting as a ranking switch.',
      'Organization, Article, and FAQ markup, kept consistent with the visible page, are the highest-value fixes.',
      'Separate retrieval-time errors, which cite a source you can fix, from training-time errors, which change slowly.',
    ],
    externalSources: [
      {
        title: 'Organization structured data',
        url: 'https://developers.google.com/search/docs/appearance/structured-data/organization',
        publisher: 'Google Search Central',
      },
      {
        title: 'AI features and your website',
        url: 'https://developers.google.com/search/docs/appearance/ai-features',
        publisher: 'Google Search Central',
      },
      {
        title:
          'A Survey on Hallucination in Large Language Models: Principles, Taxonomy, Challenges, and Open Questions',
        url: 'https://arxiv.org/abs/2311.05232',
        publisher: 'arXiv (ACM TOIS)',
        author: 'Lei Huang et al.',
        publishedAt: '2023-11-09',
      },
    ],
    sourceMediumUrl:
      'https://aivis.biz/blog/implementation/fix-structured-data-and-entity-signals-so-ai-describes-your-brand-correctly',
    relatedPostSlugs: [
      'organization-schema-the-minimum-viable-json-ld-for-ai-citation',
      'faqpage-schema-is-a-3x-citation-amplifier-how-to-add-it',
      'your-content-is-being-cited-your-competitors-are-getting-the-credit',
    ],
    tier: 'free',
    featured: false,
  },
  {
    slug: 'ai-citation-readiness-audit-vs-seo-tools-evidence-backed-scoring',
    path: '/blog/comparison/ai-citation-readiness-audit-vs-seo-tools-evidence-backed-scoring',
    title: 'AI Citation Readiness Audit vs SEO Tools: What Evidence-Backed Scoring Checks',
    description:
      'What an AI citation readiness audit checks that SEO tools do not, what makes a score evidence-backed, how to check whether Google AI Overviews can cite your pages, and how to compare AI visibility audit tools.',
    excerpt:
      'SEO tools measure where a page ranks. A citation readiness audit measures whether ChatGPT, Perplexity, Claude, and Google AI can reach, read, identify, and quote it. Here is what to check and how to compare tools.',
    publishedAt: '2026-12-17',
    readMinutes: 11,
    category: 'comparison',
    featuredImage: {
      url: '/full-logo-stripe.png',
      alt: 'AiVIS Cite Ledger: AI Citation Readiness Audit vs SEO Tools: What Evidence-Backed Scoring Checks',
      credit: 'AiVIS Cite Ledger',
    },
    tags: ['Comparison', 'AI-Citation-Readiness', 'Evidence', 'Citations', 'Strategy'],
    keywords: [
      'ai citation readiness audit',
      'evidence-backed ai visibility scoring',
      'alternative to seo tools for ai search',
      'can google ai overviews cite my pages',
      'compare ai visibility audit tools',
      'chatgpt and perplexity citation measurement',
      'ai visibility audit',
    ],
    author: {
      name: 'Founder, AiVIS Cite Ledger',
      title: 'AI Visibility Research',
      expertise: [
        'AI citation measurement',
        'Answer engine optimization',
        'Crawler access and robots.txt',
        'Evidence-backed auditing',
      ],
      credentials: ['Built AiVIS Cite Ledger from production citation audits'],
      experience: 'Builds and operates the AiVIS Cite Ledger audit and citation testing pipeline.',
    },
    content:
      "An AI citation readiness audit checks whether answer engines such as ChatGPT, Perplexity, Claude, and Google's AI features can reach a page, read it, understand who published it, and quote it accurately. A traditional SEO tool checks how a page is likely to rank in a list of links. The two overlap, but they answer different questions. This guide explains what a readiness audit should check, what makes its scoring evidence-backed, and how to compare tools.\n\n:::summary\n- SEO tools measure ranking signals for a list of links. Citation readiness audits measure whether a page can be fetched, extracted, identified, and quoted by answer engines.\n- An evidence-backed score ties every finding to something observable: a response code, a missing property, a passage, a saved answer.\n- Readiness is a prediction from page structure. Citation results are observations from real answers. A good tool keeps them separate.\n- For Google's AI features, Google says a page must be indexed and eligible for a snippet, and that no special markup is required.\n- Compare tools on what they observe, what they store, and whether you can check their findings yourself.\n:::\n\n## Why SEO tools do not answer the AI question\n\nClassic SEO tools grew up around one outcome: where a page appears in a ranked list of links. They measure keywords, backlinks, page speed, crawl errors, and position tracking. Those signals still matter, because answer engines often start from a search index, and a page that is not indexed cannot be cited.\n\nBut answer engines add steps that ranking tools do not look at. After finding candidate pages, they read passages, decide which ones answer the question, and write a response that cites a few sources. A page can rank well and still never be quoted, because its answer is buried, its key facts are in an image, or its identity is unclear. A page can also be cited for questions it does not rank highly for, because one passage answers the question more directly than anything above it.\n\nSo the question \"can Google AI cite my pages?\" needs a different kind of check. Google's own guidance on [AI features and your website](https://developers.google.com/search/docs/appearance/ai-features) is a good starting point: it says a page must be indexed and eligible to be shown in Google Search with a snippet to appear as a supporting link, and that structured data is not required and there is no special schema for these features. That means the basic SEO hygiene still counts, and the rest of the work is about what happens after a page is found.\n\n## What a citation readiness audit should check\n\nA useful audit looks at the page the way an answer engine does, layer by layer. The specific names vary between tools, but these are the areas that matter.\n\n### Access\n\nCan the crawlers that power AI search reach the page? That means checking robots.txt for each search and user-fetch agent, not just the training crawlers, and checking for firewall, CDN, or rate-limit rules that turn crawlers away. It also means checking robots meta tags and X-Robots-Tag headers, and for Google's features, whether the page is eligible for a snippet at all.\n\n### Rendering\n\nDoes the HTML that a crawler receives contain the content, or is it assembled later by JavaScript? An audit should compare what a crawler gets with what a person sees.\n\n### Extractability\n\nCan a passage be lifted out and still make sense? That covers heading structure, how close the answer is to the top, whether paragraphs stand on their own, whether facts have units and dates, and whether key information is locked in images, tabs, or downloads.\n\n### Identity and entity clarity\n\nDoes the page say clearly who published it, and does that match the rest of the site? That covers organization and author markup, consistent naming, an about page, and links to official profiles.\n\n### Structured data\n\nIs the markup present, valid, consistent with the visible page, and appropriate for the content type? Markup is not a ranking switch, but it removes guesswork about identity, authorship, and dates.\n\n### Trust and freshness\n\nDoes the page show an author, a publication or update date, and sources for its claims? Are there signs it is out of date?\n\n### Observed citations\n\nSeparately from all of the above, does the page actually get cited when real questions are asked? This is the only part that cannot be inferred from the page itself. It has to be observed by running questions through the engines.\n\n## What makes a score evidence-backed\n\nMany tools produce a single number. The number is only as useful as your ability to understand and check it. An evidence-backed score has three properties.\n\n**Every finding points to an observation.** \"Organization markup is missing\" should come with the page that was checked, when, and what was found instead. \"OAI-SearchBot is blocked\" should come with the robots.txt rule that blocks it. You should be able to open your own page and confirm the finding.\n\n**Predictions and observations are labelled differently.** A readiness score is a prediction: given what the page looks like, how likely is it to be cited? A citation result is an observation: this engine, on this date, for this question, did or did not cite the page. Both are valuable. Blending them into one number without saying so hides which part of a change came from your work and which came from the engine.\n\n**Results can be reproduced.** If you run the same audit on the same page twice without changing anything, structural findings should be the same. Observed citation results will vary, because answer engines are not deterministic, and a good tool says so and shows results across repeated runs rather than a single snapshot.\n\nResearch on cited answers shows why this matters. A 2023 study of generative search engines by [Liu, Zhang and Liang](https://arxiv.org/abs/2304.09848) found that a large share of generated statements were not fully supported by their citations. If the answers themselves are not always grounded in their sources, a tool that reports on those answers needs to keep the raw evidence so that its conclusions can be checked. Our post on [why every AI visibility audit needs an evidence trail](https://aivis.biz/blog/technology/why-every-ai-visibility-audit-needs-an-evidence-trail) goes into more detail.\n\n## How to compare AI visibility audit tools\n\nThe market for AI visibility tools has grown quickly, and tools differ in what they actually measure. These are the questions that separate them.\n\n| Question to ask | Why it matters |\n|---|---|\n| Does it check access for each AI search crawler by name? | Blocking a search agent removes you from that engine's answers, while blocking a training agent does not |\n| Does it read the page as a crawler receives it? | Content assembled by JavaScript may be invisible to many crawlers |\n| Does each finding include the evidence behind it? | You need to confirm a finding before you spend time fixing it |\n| Does it run real questions through answer engines? | Readiness is a prediction; only real answers show whether you are cited |\n| Does it store the full answer and cited sources? | Without the raw answer, you cannot check a result or see who was cited instead |\n| Does it separate readiness scores from observed results? | Mixing them hides what changed and why |\n| Does it test unbranded questions? | Branded questions measure recognition; unbranded questions measure discovery |\n| Does it report by engine? | Engines retrieve and display sources differently |\n| Does it track the same questions over time? | Answers vary between runs, so trends matter more than snapshots |\n\nUse the table as a checklist when you trial a tool. Run it on a page where you already know the answer to a few questions, such as a page you know is blocked for one crawler, and see whether the tool finds it and shows its evidence. Our [evidence matrix of generative engine optimization tools](https://aivis.biz/blog/geo/best-generative-engine-optimization-tools-2026-evidence-matrix) and the [comparison pages](https://aivis.biz/compare) show how specific tools line up.\n\n## Checking readiness for Google's AI features specifically\n\nGoogle's AI Overviews and AI Mode deserve their own section, because the rules differ from other engines in one important way: they draw on Google's own search index, and Google documents the eligibility requirements. If you want to know whether Google AI can cite your pages, start with the conditions Google itself states, then move on to the shared work of extractability and identity.\n\n**Is the page indexed?** Use the URL inspection tool in Google Search Console to confirm that the page is indexed and that the indexed version is the one you expect. A page that is not indexed cannot appear as a supporting link. Common causes include a noindex tag left over from staging, a canonical tag pointing elsewhere, or a page that Google has crawled but chosen not to index.\n\n**Is the page eligible for a snippet?** Google's guidance says a page must be eligible to be shown with a snippet. Snippet controls such as a nosnippet robots directive, or a very low max-snippet value, limit how much of the page Google can show. Check the robots meta tag and the X-Robots-Tag header on the pages you care about, and make sure you are not restricting snippets by accident.\n\n**Is the page allowed for Googlebot?** Google-Extended is a separate product token that controls some uses of content for Google's AI models, and Google documents that it does not affect inclusion in Google Search. Blocking Googlebot, on the other hand, removes the page from Search and therefore from AI Overviews. Make sure any AI-related robots rules target the agents you mean to target.\n\n**What does Search Console show?** Google's documentation on AI features describes Search Console reporting that shows how people reach your content through AI Overviews and AI Mode. Where that reporting is available for your property, it is first-party data about your own site, and it is worth checking alongside any third-party tool.\n\nOnce those conditions are met, the remaining work is the same as for other engines: answers that stand on their own, clear identity, consistent facts, and pages that address the exact questions buyers ask. Our post on [how ChatGPT, Perplexity, Claude, and Google AI answer differently](https://aivis.biz/blog/ai-search/how-chatgpt-perplexity-claude-and-google-ai-answer-differently) covers where the engines diverge.\n\n## Where traditional SEO tools still fit\n\nNone of this makes SEO tools obsolete. Indexing, crawl errors, internal linking, page speed, and backlinks all still affect whether a page is found in the first place. For Google's AI features in particular, a page that is not indexed or not eligible for a snippet cannot be a supporting link.\n\nThe practical split looks like this. Use an SEO tool to make sure pages are found, indexed, and healthy. Use a citation readiness audit to make sure the pages that are found can be quoted accurately and are clearly yours. Use citation testing to confirm what the engines actually do. Many teams already have the first and are missing the other two.\n\n## A readiness audit in practice\n\nHere is a sensible sequence for a first audit, whatever tool you use, that keeps the work in the order where each fix makes the next one count.\n\n1. Pick five pages that matter commercially: the home page, the main product or service page, pricing, and two important guides.\n2. Run a readiness audit on each and list the findings by layer: access, rendering, extractability, identity, structured data, trust.\n3. Fix access and rendering findings first, because they block everything else.\n4. Fix identity and extractability findings next. Rewrite key passages so they stand on their own, and make naming consistent.\n5. Write ten to twenty buyer questions those pages should answer, and run them on the engines you care about. Our guide to [building a citation test query set](https://aivis.biz/blog/playbook/how-to-build-a-citation-test-query-set-branded-vs-unbranded) explains how.\n6. Record cited, mentioned, or missing for each question and engine, and which domains were cited instead.\n7. Re-run the audit and the questions after the pages have been fetched again, and compare like with like.\n\n## How AiVIS Cite Ledger approaches the audit\n\nAiVIS Cite Ledger was built as a citation readiness audit rather than an SEO tool. A free audit at [aivis.biz](https://aivis.biz/) scores a page across ten areas, including crawler access, rendering, structured data, entity and heading signals, content depth, and trust, and ties each finding to the evidence it was based on, so you can check it against your own page. The free [robots checker](https://aivis.biz/robots-checker), [schema validator](https://aivis.biz/schema-validator), and [content extractability checker](https://aivis.biz/content-extractability) run individual checks without an account.\n\nPaid plans add citation testing: buyer questions are generated for your site and run through AI models with web search, and the results are recorded per question as cited, mentioned, or missing. Readiness scores and observed results are reported separately. The [methodology page](https://aivis.biz/methodology) explains how scores are built, and plan details are on the [pricing page](https://aivis.biz/pricing).\n\n## Common mistakes when choosing a tool\n\n**Choosing on the score alone.** Two tools can give the same page very different numbers. What matters is whether the findings are specific, checkable, and useful.\n\n**Assuming a rank tracker measures AI visibility.** Position in a list of links is related to, but not the same as, being quoted in an answer.\n\n**Ignoring how results are collected.** Ask whether citation results come from real answers or are estimated. Both can be useful, but you need to know which you are looking at.\n\n**Testing only on your best page.** Run a trial on a page you know has problems, so you can judge whether the tool finds them.",
    faqItems: [
      {
        question: 'What is an AI citation readiness audit?',
        answer:
          'It is a check of whether AI answer engines can reach a page, read its content without JavaScript, identify who published it, and quote its answers accurately. It covers crawler access, rendering, extractability, entity clarity, structured data, and trust signals, and ideally pairs them with real citation tests.',
      },
      {
        question: 'Is there an alternative to SEO tools that shows if Google AI can cite my pages?',
        answer:
          "Yes. Start with Google's own requirements: the page must be indexed and eligible for a snippet. Then use a citation readiness audit to check extractability and identity, and run real questions to see whether the page is used as a supporting link. Search Console also offers reporting on AI features where available.",
      },
      {
        question: 'What makes an AI visibility score evidence-backed?',
        answer:
          'Each finding points to a specific observation, such as a robots.txt rule, a missing markup property, or a saved answer, so you can confirm it. Predictions from page structure and observations from real answers are labelled separately, and structural findings are reproducible on repeat runs.',
      },
    ],
    keyPoints: [
      'SEO tools measure ranking; citation readiness audits measure access, rendering, extractability, identity, structured data, and trust.',
      'An evidence-backed score ties every finding to an observation you can check on your own page.',
      'Readiness is a prediction; observed citations come from real answers; the two should be labelled separately.',
      'For Google AI features, a page must be indexed and snippet-eligible, and no special markup is required.',
      'Compare tools on what they observe, what they store, and whether you can check their findings.',
    ],
    externalSources: [
      {
        title: 'AI features and your website',
        url: 'https://developers.google.com/search/docs/appearance/ai-features',
        publisher: 'Google Search Central',
      },
      {
        title: 'Evaluating Verifiability in Generative Search Engines',
        url: 'https://arxiv.org/abs/2304.09848',
        publisher: 'arXiv',
        author: 'Nelson F. Liu, Tianyi Zhang, Percy Liang',
        publishedAt: '2023-04-19',
      },
    ],
    sourceMediumUrl:
      'https://aivis.biz/blog/comparison/ai-citation-readiness-audit-vs-seo-tools-evidence-backed-scoring',
    relatedPostSlugs: [
      'best-generative-engine-optimization-tools-2026-evidence-matrix',
      'why-every-ai-visibility-audit-needs-an-evidence-trail',
      'how-chatgpt-perplexity-claude-and-google-ai-answer-differently',
    ],
    tier: 'free',
    featured: false,
  },
  {
    slug: 'is-aivis-cite-ledger-accurate-how-to-verify-its-results',
    path: '/blog/methodology/is-aivis-cite-ledger-accurate-how-to-verify-its-results',
    title: 'Is AiVIS Cite Ledger Accurate? How It Works and How to Verify Its Results',
    description:
      'How AiVIS Cite Ledger audits AI visibility, how its hash-chained evidence ledger works, where its limits are, how to read reviews of any tool, and step-by-step ways to check its findings yourself.',
    excerpt:
      'You should not have to take any AI visibility tool on trust. Here is how AiVIS Cite Ledger works, what its tamper-evident evidence ledger does and does not do, its limits, and how to verify its findings yourself.',
    publishedAt: '2026-12-17',
    readMinutes: 11,
    category: 'methodology',
    featuredImage: {
      url: '/full-logo-stripe.png',
      alt: 'AiVIS Cite Ledger: Is AiVIS Cite Ledger Accurate? How It Works and How to Verify Its Results',
      credit: 'AiVIS Cite Ledger',
    },
    tags: ['CITE LEDGER', 'BRAG', 'Evidence', 'Foundational', 'Citations'],
    keywords: [
      'is aivis cite ledger legit',
      'is aivis cite ledger accurate',
      'aivis cite ledger reviews',
      'aivis cite ledger',
      'ai citation evidence ledger',
      'tamper-evident evidence ledger',
      'brag evidence findings',
      'how to verify ai visibility tool results',
    ],
    author: {
      name: 'Founder, AiVIS Cite Ledger',
      title: 'AI Visibility Research',
      expertise: [
        'AI citation measurement',
        'Answer engine optimization',
        'Crawler access and robots.txt',
        'Evidence-backed auditing',
      ],
      credentials: ['Built AiVIS Cite Ledger from production citation audits'],
      experience: 'Builds and operates the AiVIS Cite Ledger audit and citation testing pipeline.',
    },
    content:
      "Is AiVIS Cite Ledger accurate, and can you trust what it says about your AI visibility? The honest answer is that you should not have to take any tool's word for it. AiVIS Cite Ledger is designed so that each finding can be checked against your own page and each stored record can be checked for tampering. This guide explains how the platform works, what its ledger does, where its limits are, and how to verify results yourself.\n\n:::summary\n- AiVIS Cite Ledger audits whether answer engines can reach, read, identify, and quote a page, and paid plans test real questions against AI models with web search.\n- Every audit finding is tied to an evidence record: what was observed, where, and when, so you can confirm it on your own site.\n- Evidence records for an audit are hash-chained, so any change to a stored record breaks the chain and can be detected.\n- Readiness scores are predictions from page structure. Citation results are observations from real answers. They are reported separately.\n- No tool can guarantee that an AI engine will cite you, and answers vary between runs. Judge any tool, including this one, on whether you can check its work.\n:::\n\n## What AiVIS Cite Ledger actually does\n\nAiVIS Cite Ledger answers one question for a website: can AI answer engines such as ChatGPT, Perplexity, Claude, and Google's AI features find a page, read it, understand who published it, and cite it accurately? It does that in two parts.\n\nThe first part is a readiness audit. The platform fetches the page the way a crawler would and checks crawler access in robots.txt and page headers, whether the content is present in the HTML without JavaScript, structured data, heading structure, entity naming, how well passages stand on their own, and trust signals such as authorship and dates. The result is a score from 0 to 100 across ten areas, with a list of findings. A free audit is available at [aivis.biz](https://aivis.biz/) without a paid plan.\n\nThe second part is citation testing, available on paid plans. The platform generates buyer questions for your site, runs them through AI models with web search, and records for each one whether your domain was cited, mentioned without a link, or missing, along with the sources that were cited. Higher plans add competitor tracking, so the same questions are checked for the competitors you name.\n\nThe two parts measure different things and are reported separately. A readiness score says how well a page is set up to be cited. A citation result says what an engine actually did when asked. Keeping them apart means that when a number changes, you can tell whether your page changed or the engine did.\n\n## How findings are tied to evidence\n\nThe core design rule is that a score should never appear without the observations behind it. Each finding in an audit carries an evidence record that states what was observed, where on the page or in which response, and when. If the audit says your Organization markup is missing a logo, the record points to the markup it read. If it says a crawler is blocked, the record points to the robots.txt rule or response it found.\n\nThat makes findings checkable. You can open your own page source, look at the same place, and confirm or dispute what the audit says. It also makes progress checkable: after a fix, a new audit either shows the finding resolved, with a new evidence record, or it does not. Our posts on [why every AI visibility audit needs an evidence trail](https://aivis.biz/blog/technology/why-every-ai-visibility-audit-needs-an-evidence-trail) and [how evidence gates filter findings](https://aivis.biz/blog/infrastructure/brag-evidence-gates-how-aivis-cite-ledger-uses-proof-first-citation-filtering) explain the reasoning in more depth.\n\nThe platform calls this evidence system BRAG, and the [BRAG evidence explainer](https://aivis.biz/what-is-brag-evidence) describes it in full.\n\n## What \"ledger\" means here, and what it does not mean\n\nThe name Cite Ledger refers to how evidence is stored. For each audit, evidence records are kept in order, and each one is linked to the one before it by a cryptographic hash. The record's own content is hashed with SHA-256, and that hash is combined with the previous record's chain hash to produce a new chain hash. When the ledger for an audit is read back, the platform recomputes every link and reports whether the whole chain is still valid.\n\nThe effect is that the records are tamper-evident. If anyone changed a stored record after the fact, even a single character, its hash would no longer match, every later link would break, and the check would report the chain as invalid. This is the same basic idea behind well-known append-only logs, such as the public logs used for web certificates described in [RFC 6962, Certificate Transparency](https://www.rfc-editor.org/rfc/rfc6962).\n\nIt is worth being precise about the limits, because \"immutable ledger\" can sound like more than it is. The ledger is stored in the platform's own database. It is not a public blockchain, and hash chaining does not physically prevent a change; it makes a change detectable. The guarantee is that you can tell whether the evidence behind a report is the same evidence that was recorded at the time, which is what matters when a report is used to show progress or settle a disagreement.\n\n## How to read an audit report\n\nA report is easier to judge when you know what each part is for. An AiVIS Cite Ledger audit report has a few distinct parts, and it helps to read them in order.\n\n**The readiness score.** A number from 0 to 100 that summarizes how well the page is set up to be cited. Treat it as a headline, not a verdict. Two pages with the same score can have very different problems, so the score is mostly useful for tracking one page over time.\n\n**The area scores.** The overall score is built from ten areas, such as crawler access, rendering, structured data, entity and heading signals, content depth, and trust. The lowest area usually tells you where to start. Some problems, such as a blocked crawler or content that only appears after JavaScript runs, limit the whole score, because nothing else matters until they are fixed.\n\n**The findings.** Each finding names a specific problem, explains why it matters for AI answers, says what to change, and carries its evidence record. This is the part to act on. Sort by priority, fix the top items, and check each against your page before you start.\n\n**The citation results.** On plans that include citation testing, the report lists the questions that were run, the engines or models they were run on, and whether your domain was cited, mentioned, or missing for each one, with the sources that were cited. This is the observed half of the picture. Read it for patterns: which kinds of questions you win, which you lose, and who wins instead.\n\n**The evidence ledger.** Behind the findings sits the hash-chained record of what was observed. Most people never need to open it. It is there for when a result is questioned, when you need to show a client or colleague exactly what was found on a given date, or when you want to confirm that a stored report has not changed since it was made.\n\nIf a part of the report is empty, check why before drawing conclusions. A missing citation section may mean the plan does not include testing, or that live checks were still running when the report was opened, rather than that nothing was found.\n\n## Where the limits are\n\nAny honest description of an AI visibility tool has to include what it cannot do. These limits apply to AiVIS Cite Ledger and, in most cases, to every tool in the category.\n\n**No tool can guarantee a citation.** Answer engines decide what to cite, and none of them publish their selection rules in full. A high readiness score means the page removes the common reasons engines skip a source. It does not mean an engine will choose it.\n\n**Answers vary between runs.** The same question asked twice can produce different answers and different sources, because of model updates, location, and randomness in how answers are generated. Citation results should be read as patterns across repeated runs, not as a single verdict.\n\n**Models answering from training cannot know about recent changes.** When a model answers without web search, it relies on what it learned before release. A new business, product, or page may be invisible to that mode no matter how good the page is. That is why citation testing uses models with web search, and why results from different modes should not be mixed.\n\n**Readiness scores are predictions.** The score is built from what the page looks like, using weights described on the [methodology page](https://aivis.biz/methodology). It is a model of what tends to help, not a measurement of what an engine did.\n\n**Reports can be incomplete while checks are running.** Live answer checks take longer than the readiness audit. A report link created before they finish shows the readiness score first, and says so, and the citation results appear when the checks complete.\n\nResearch on generative search shows why these limits matter. A 2023 study by [Liu, Zhang and Liang](https://arxiv.org/abs/2304.09848) found that many statements in generated answers were not fully supported by the sources they cited. Any tool that reports on AI answers inherits that uncertainty. The useful response is to keep the raw answers and evidence, so that conclusions can be checked, rather than to hide the uncertainty behind a single number.\n\n## How to verify AiVIS Cite Ledger's results yourself\n\nYou do not need to trust the platform to use it. Every main claim it makes can be checked with tools you already have.\n\n1. **Check a crawler finding.** If an audit says an AI crawler is blocked, open your robots.txt and find the rule. If it says the crawler is allowed, confirm there is no group for that agent that blocks the page.\n2. **Check a rendering finding.** View the raw source of the page in your browser and search for a sentence from the main content. If the audit says content is missing without JavaScript, the sentence will not be there.\n3. **Check a structured data finding.** Find the JSON-LD block in the page source, or run the page through the free [schema validator](https://aivis.biz/schema-validator), and confirm the property the audit says is missing or wrong.\n4. **Check a citation result.** Take one question from your citation results and ask it yourself on the same engine with web search on. Expect some variation, but over several tries the pattern should be similar.\n5. **Check the evidence chain.** For an audit's evidence ledger, the chain check reports whether every record still matches its stored hash.\n6. **Re-run after a fix.** Change one thing on the page, wait for it to be live, and run the audit again. The related finding should change, and nothing unrelated should.\n\nIf a finding does not hold up when you check it, that is a fault in the tool, and it should be reported. The [How we verify results](https://aivis.biz/trust) page explains the verification approach, and the [status page](https://aivis.biz/status) shows whether the services behind audits and answer checks are running.\n\n## About reviews\n\nPeople often search for reviews of a tool before trying it, and that is sensible. It is also worth knowing how to read them. In the United States, the Federal Trade Commission's [final rule on consumer reviews and testimonials](https://www.ftc.gov/news-events/news/press-releases/2024/08/federal-trade-commission-announces-final-rule-banning-fake-reviews-testimonials), announced in August 2024, bans fake reviews and testimonials, including reviews by people who never used the product, and restricts buying reviews. Good practice for any buyer is to prefer reviews that describe a specific use and result, check whether a reviewer has a stake in the product, and test the claims yourself where you can.\n\nFor a tool like AiVIS Cite Ledger, the most reliable review is your own. The free audit and the free tools need no payment details, so you can run them on a page you know well, check each finding against the page as described above, and decide whether the results are useful before paying for anything. This post does not quote reviews or testimonials, because the claims here are meant to be checked, not taken on trust.\n\n## How to evaluate any AI visibility tool\n\nThe same questions apply to every tool in this category, including competitors. Our [evidence matrix of AI visibility tools](https://aivis.biz/blog/geo/best-generative-engine-optimization-tools-2026-evidence-matrix) and the [comparison pages](https://aivis.biz/compare) apply them in detail.\n\n**Can you see the evidence for each finding?** A finding you cannot check is an opinion.\n\n**Are predictions and observations labelled differently?** You should always know whether a number came from page structure or from a real answer.\n\n**Does it store raw answers?** Without the full answer and its sources, you cannot confirm a citation result or see who was cited instead.\n\n**Does it test questions that do not include your name?** Questions with your brand name mostly measure recognition. Discovery happens on unbranded questions.\n\n**Does it say what it cannot do?** A tool that promises citations, or shows one result as final, is overstating what any tool can know.\n\n## Finding AiVIS Cite Ledger's own pages\n\nIf you are researching the platform itself, these are its main public pages. The [What is AiVIS Cite Ledger](https://aivis.biz/what-is-aivis) page describes the product. The [Cite Ledger page](https://aivis.biz/cite-ledger) explains the evidence ledger. The [methodology page](https://aivis.biz/methodology) explains scoring. The [FAQ](https://aivis.biz/faq) answers common questions about accuracy, plans, and data. The [pricing page](https://aivis.biz/pricing) lists the plans and what each includes.",
    faqItems: [
      {
        question: 'Is AiVIS Cite Ledger legit and accurate?',
        answer:
          'AiVIS Cite Ledger is designed so you do not have to take its word for it. Each audit finding is tied to an evidence record you can check on your own page, readiness scores are reported separately from observed citation results, and stored evidence is hash-chained so changes are detectable. You can run a free audit and check each finding yourself.',
      },
      {
        question: 'Is the AiVIS Cite Ledger evidence ledger immutable?',
        answer:
          "It is tamper-evident rather than physically immutable. Evidence records for each audit are linked by SHA-256 hashes, so changing any stored record breaks the chain and the platform's chain check reports it. The ledger is stored in the platform's database, not on a public blockchain.",
      },
      {
        question: 'Where can I find reviews of AiVIS Cite Ledger?',
        answer:
          'Look for reviews that describe a specific use and result, and check whether the reviewer has a stake in the product. The most reliable test is your own: run the free audit on a page you know well and confirm each finding against the page source.',
      },
    ],
    keyPoints: [
      'AiVIS Cite Ledger pairs a readiness audit with citation testing on paid plans, and reports them separately.',
      'Every finding is tied to an evidence record you can check against your own page.',
      'Evidence records for an audit are SHA-256 hash-chained, so later changes are detectable; the ledger is tamper-evident, not a public blockchain.',
      'No tool can guarantee a citation, and answers vary between runs.',
      'The most reliable review is your own: run the free audit and check each finding.',
    ],
    externalSources: [
      {
        title: 'RFC 6962: Certificate Transparency',
        url: 'https://www.rfc-editor.org/rfc/rfc6962',
        publisher: 'IETF',
        author: 'B. Laurie, A. Langley, E. Kasper',
        publishedAt: '2013-06-01',
      },
      {
        title: 'Evaluating Verifiability in Generative Search Engines',
        url: 'https://arxiv.org/abs/2304.09848',
        publisher: 'arXiv',
        author: 'Nelson F. Liu, Tianyi Zhang, Percy Liang',
        publishedAt: '2023-04-19',
      },
      {
        title:
          'Federal Trade Commission Announces Final Rule Banning Fake Reviews and Testimonials',
        url: 'https://www.ftc.gov/news-events/news/press-releases/2024/08/federal-trade-commission-announces-final-rule-banning-fake-reviews-testimonials',
        publisher: 'U.S. Federal Trade Commission',
        publishedAt: '2024-08-14',
      },
    ],
    sourceMediumUrl:
      'https://aivis.biz/blog/methodology/is-aivis-cite-ledger-accurate-how-to-verify-its-results',
    relatedPostSlugs: [
      'why-every-ai-visibility-audit-needs-an-evidence-trail',
      'brag-evidence-gates-how-aivis-cite-ledger-uses-proof-first-citation-filtering',
      'why-aivis-is-built-on-evidence-not-opinions',
    ],
    tier: 'free',
    featured: false,
  },
];
