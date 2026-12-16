import type { BlogEntry } from './blogs.types.js';

/**
 * December 2026 posts. Claims about AiVIS features and plans match the code
 * (shared/src/plans.js, server/src/services/queryGenerator.ts,
 * server/src/routes/freeToolsRoutes.ts). Third-party crawler behavior is
 * quoted from each vendor's own documentation, linked in externalSources.
 */
export const STATIC_BLOG_ENTRIES_PART4: BlogEntry[] = [
  {
    slug: 'how-to-grade-ai-citation-quality-accuracy-fidelity-attribution',
    path: '/blog/methodology/how-to-grade-ai-citation-quality-accuracy-fidelity-attribution',
    title: 'How to Grade AI Citation Quality: Accuracy, Claim Fidelity, and Attribution',
    description:
      'A practical grading system for AI citations: accuracy, claim fidelity, attribution correctness, source explicitness, precision and recall, Citation Readiness Score, share of citation, and how to combine them into one grade.',
    excerpt:
      'Being cited by ChatGPT, Claude, or Perplexity is half the result. The other half is whether the citation points to the right page, keeps your claim intact, and credits your brand instead of a competitor. Here is how to grade it.',
    publishedAt: '2026-12-16',
    readMinutes: 12,
    category: 'methodology',
    featuredImage: {
      url: '/full-logo-stripe.png',
      alt: 'AiVIS Cite Ledger: How to Grade AI Citation Quality: Accuracy, Claim Fidelity, and Attribution',
      credit: 'AiVIS Cite Ledger',
    },
    tags: ['Citations', 'Answer Fidelity', 'Evidence', 'Advanced', 'AI-Citation-Readiness'],
    keywords: [
      'ai citation quality',
      'citation accuracy',
      'claim fidelity',
      'attribution correctness',
      'citation precision and recall',
      'citation readiness score',
      'share of citation',
      'ai share of voice',
      'brand recommendation rate',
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
      'Getting cited by an AI answer engine is only half the result. The other half is whether the citation is any good: whether it points to the right page, keeps your claim intact, credits your brand instead of a competitor, and shows the source plainly enough for a reader to check it. This guide defines a practical grading system for AI citation quality, from a single citation up to brand-level benchmarks, with the formulas spelled out.\n\n:::summary\n- Count citations, but grade them too. A wrong, distorted, or misattributed citation can hurt more than no citation at all.\n- Per-citation grades: accuracy, claim fidelity, attribution correctness, and source explicitness.\n- Set-level grades: citation precision and citation recall across a fixed prompt set.\n- Page and site grades: citation frequency, mention inclusion rate, and attribute accuracy.\n- Benchmark grades: share of citation, AI share of voice, and brand recommendation rate, tracked over time.\n:::\n\n## Why citation counts are not enough\n\nMost AI visibility reporting stops at a yes or no question: did the answer mention us, and did it link to us? That is a useful first signal, but it hides the failures that matter most to a brand. An answer can link to your domain while quoting a price you dropped a year ago. It can cite your research while crediting the finding to a larger competitor. It can name your product correctly but send the reader to a 404, or to a page that says something else entirely.\n\nThis is not a hypothetical concern. In a 2023 study of generative search engines, [Liu, Zhang and Liang](https://arxiv.org/abs/2304.09848) found that only 51.5% of generated sentences were fully supported by their citations, and only 74.5% of citations actually supported the sentence they were attached to. Those numbers come from the engines tested in that paper at that time, so treat them as evidence that the problem exists, not as a measure of any engine today. The lesson still holds: an answer that carries a citation is not the same as an answer that is grounded in it.\n\nAcademic work on attributed generation draws the same line. [Gao, Yen, Yu and Chen](https://arxiv.org/abs/2305.14627) evaluate cited answers along three separate dimensions: fluency, correctness, and citation quality. A fluent, confident answer can still fail on the third. For a brand, citation quality is the dimension that decides whether being included helps or hurts you.\n\n## Layer 1: grading each citation\n\nStart at the smallest unit: one citation, in one answer, from one model, for one prompt. Every metric higher up the stack is an aggregate of these grades, so it pays to get them right and to record the evidence behind each one.\n\n### Citation accuracy (0 to 2)\n\nAccuracy asks whether the citation points to the right source and keeps the intended meaning. Use a three-point scale so partial failures are visible instead of rounded away.\n\n- **2, correct:** the URL or domain is right, the brand or entity is named correctly, and the claim matches what the source says.\n- **1, partial:** the domain is right but the claim is distorted or incomplete, or the brand is right but the URL is wrong or missing.\n- **0, incorrect:** the URL does not exist or points to unrelated content, the brand is misattributed, or the claim is fabricated.\n\nNormalize it to a 0 to 1 range by dividing by two. Averaging normalized accuracy across a page\'s citations gives you a number you can compare between pages and between models.\n\n### Claim fidelity (0 to 3 per claim)\n\nAccuracy grades the citation as a whole. Claim fidelity grades what happened to the specific things your page says. Before you test, list the key claims on the page you care about, give each one an evidence ID, and then score each claim as it appears in the answer.\n\n- **3, fully preserved:** the claim is stated correctly and clearly.\n- **2, partially preserved:** the core idea survives, but a detail is missing or slightly off.\n- **1, distorted:** the claim appears, but its meaning has changed or it is misleading.\n- **0, missing or contradicted:** the claim is absent, or the answer says the opposite.\n\nAggregate per page as the sum of claim scores divided by three times the number of claims. A page with a high citation rate and low claim fidelity is a warning sign: answer engines trust the page enough to use it, but the page is not written in a way that survives extraction. That usually points to claims that depend on surrounding context, numbers without units or dates, or key facts buried in images and tabs.\n\n### Attribution correctness (0 or 1)\n\nAttribution asks a narrow question: was the claim credited to the right brand or entity? Score 1 for correct attribution and 0 when the claim is assigned to someone else. This is the metric that catches entity drift, where your original research, pricing model, or product capability is described in an answer under a competitor\'s name. It is worth tracking separately because accuracy alone can miss it: the answer may link to your domain somewhere while still naming the wrong company in the sentence a reader actually remembers.\n\n### Source explicitness (0 to 2)\n\nExplicitness grades how visible the source is to the person reading the answer, on a three-point scale.\n\n- **2:** an explicit, clickable URL.\n- **1:** the brand or domain is named, with no URL.\n- **0:** the source is implied or absent.\n\nExplicit citations matter for traceability. A reader can only verify, and only click through, when the source is shown. Track explicitness by model, because answer engines differ a great deal in how they display sources, and a fall in explicitness on one engine is often the first sign of a change in how it formats answers.\n\n## Layer 2: grading a prompt set\n\nSingle citations become meaningful when you run a fixed set of prompts and compare results over time. Two classic retrieval metrics translate directly.\n\n### Citation precision\n\nOf all the citations an engine produced for your prompt set that pointed at your domain or named your brand, how many were valid and relevant? Count true positives (valid and relevant) and false positives (invalid, hallucinated, or pointing at the wrong page). Precision is TP divided by TP plus FP. Low precision means engines are citing you, but sloppily, which is a fidelity and attribution problem rather than a visibility problem.\n\n### Citation recall\n\nOf all the prompts where your content should have been cited, how many times was it cited correctly? Count true positives and false negatives (prompts where you were the right answer and were not cited). Recall is TP divided by TP plus FN. Recall depends entirely on the quality of your prompt set, because "should have been cited" has to be decided before you look at the answers. If you decide afterwards, you will grade yourself generously.\n\nPrecision and recall pull in different directions, so report both. A brand with high precision and low recall is accurate but rarely chosen. A brand with high recall and low precision is chosen often but represented badly.\n\n## Layer 3: grading a page or a site\n\nPage-level metrics roll up citation grades and add the structural readiness that makes good citations likely in the first place.\n\n### Citation Readiness Score\n\nA Citation Readiness Score is a weighted composite from 0 to 100 that answers one question: how ready is this page to be cited correctly? One reasonable weighting looks like this.\n\n| Component | Weight | What it measures |\n|---|---|---|\n| AI crawler access | 10% | Whether answer engine crawlers are allowed in robots.txt and can fetch the page |\n| Schema quality | 15% | Valid structured data that names the entity, author, and page type |\n| Entity clarity | 15% | Brand, product, and entity names stated plainly and consistently |\n| Extractability | 15% | Plain-language claims, clear headings, answers that stand alone |\n| Average citation accuracy | 25% | Mean normalized accuracy across observed citations |\n| Average claim fidelity | 20% | Mean claim fidelity across observed citations |\n\nThe first four components are things you control directly on the page. The last two are outcomes you observe in answers. Blending them keeps the score honest: a page cannot reach the top band on structure alone if engines keep misquoting it. This is the number to sort by when you decide what to fix first.\n\n### Citation frequency and mention inclusion rate\n\nCitation frequency is the number of citations to your domain divided by the number of tests, times 100. Mention inclusion rate is the share of prompts where your brand is mentioned at all, with or without a citation. Keep them separate. A large gap between mentions and citations tells you engines know who you are but do not treat your pages as a source, which usually points to extractability or access problems rather than awareness.\n\nSegment both by model and, where it matters, by locale. An average across engines hides the case where one engine cites you constantly and another never does.\n\n### Attribute accuracy\n\nFor product and service brands, list the attributes a buyer cares about: product names, plan names, prices, features, categories, locations, and hours. For each one, score 1 when the answer states it correctly and 0 when it is wrong or missing. Attribute accuracy is correct attributes divided by total attributes. It is the most commercially direct metric in this list, because a wrong price or a missing feature is a lost sale that never shows up in your analytics.\n\n### Sentiment and framing\n\nScore each mention as positive (+1), neutral (0), or negative (-1) and average them. Framing matters because a citation can be accurate and still unhelpful, for example when your product is cited as the example of what not to do. Track it, but weight it lightly, because sentiment scoring is the least deterministic measure here.\n\n## Layer 4: benchmarking against competitors\n\nExecutive reporting needs comparisons, not absolute numbers. These metrics only make sense when you run the same prompt set for your brand and for named competitors.\n\n- **Share of citation:** citations to your domain divided by all citations across all domains in the prompt set, times 100. This is the trust metric, because it measures how often engines treat you as a source.\n- **AI share of voice:** your brand mentions divided by all brand mentions across the competitor set, times 100. Weight by query importance if some prompts matter more commercially.\n- **Brand recommendation rate:** the share of answers that explicitly recommend your brand, not just mention it. This is the metric closest to a purchase decision.\n- **Competitor displacement:** on prompts where a competitor used to appear and you did not, how often you now appear instead.\n- **Visibility trend index:** set a baseline of 100 at a reference date and track the normalized change over 7, 30, and 90 days.\n\nA leading indicator worth adding is AI crawler consumption: how often answer engine crawlers fetch your pages compared with a baseline. Crawl activity tends to come before citation changes, so a drop in crawler visits is worth investigating before the citation numbers move. Read our guide to [AI crawler rules in robots.txt](https://aivis.biz/blog/implementation/ai-crawlers-robots-txt-2026-search-bots-training-bots-user-fetchers) for the user agents that matter.\n\n## Putting it together into one grade\n\nA single grade is useful for a dashboard, as long as everyone can see what is inside it. One starting point weights the components like this: 40% Citation Readiness Score, 20% citation frequency, 15% share of citation, 15% attribute accuracy, and 10% brand recommendation rate. Map the result to letter bands if your audience prefers grades, and always show the components next to the composite so that a drop can be traced to its cause.\n\nTune the weights to your goals. A SaaS company selling against well-known incumbents may weight recommendation rate and share of citation higher. A local service business may weight attribute accuracy higher, because a wrong phone number or service area does more damage than a missing mention.\n\n## Making the grades reproducible\n\nA grading system is only as good as the evidence behind it. Answer engines are not deterministic: the same prompt can produce a different answer an hour later, from a different region, or after a model update. That means every grade needs a record of what was asked, which model answered, when, and exactly what came back.\n\nA few practical rules keep the grades honest, comparable between runs, and defensible when someone asks where a number came from.\n\n- **Fix the prompt set before you look at answers.** Decide which prompts you should be cited for up front, so recall is not graded after the fact.\n- **Store the raw answer.** Keep the full response text and the cited URLs for every test, not just the score.\n- **Tie claims to evidence IDs.** Claim fidelity is only auditable if each claim on your page has an ID that the grade can point back to.\n- **Repeat runs.** Run important prompts more than once and report the spread, not just a single result.\n- **Separate observed from inferred.** A citation you saw in an answer is evidence. A score computed from page structure is a prediction. Label them differently.\n\nThis is the approach AiVIS Cite Ledger is built on. Each finding in an audit is tied to an evidence record, so a score can be traced back to the page signal or the model response that produced it. You can read more about why that matters in [why every AI visibility audit needs an evidence trail](https://aivis.biz/blog/technology/why-every-ai-visibility-audit-needs-an-evidence-trail).\n\n## Where to start this week\n\nYou do not need the full system on day one. A useful first pass takes an afternoon.\n\n1. Pick one important page and list its five most important claims and attributes.\n2. Write ten prompts a buyer might ask where that page should be the answer. Our guide to [building a citation test query set](https://aivis.biz/blog/playbook/how-to-build-a-citation-test-query-set-branded-vs-unbranded) walks through how.\n3. Run them on two or three answer engines and save every answer.\n4. Grade each citation for accuracy, attribution, and explicitness, and each claim for fidelity.\n5. Fix the lowest-scoring claim on the page so it can stand alone, then re-run the same prompts.\n\nIf you want the structural half done for you, run a free audit at [aivis.biz](https://aivis.biz/) to see crawler access, schema, entity clarity, and extractability findings for a page, each with its evidence. Paid plans add citation testing against live answer engines, so the observed half of the grade can be tracked over time. Plan details are on the [pricing page](https://aivis.biz/pricing).\n\n## Common grading mistakes\n\n**Counting mentions as citations.** A brand mention without a source is not a citation. Track mention inclusion and citation frequency separately, or your trust metrics will look better than they are.\n\n**Grading only branded prompts.** Prompts that include your brand name almost always return your brand. They measure recognition, not discovery. Most of your prompt set should be questions a buyer asks before they know you exist.\n\n**Averaging across models.** Engines retrieve and display sources differently. A single cross-model average hides the engine that never cites you.\n\n**Treating one run as the truth.** Answers vary between runs. A single bad answer is a data point, not a trend. Look for movement across repeated runs and across weeks.\n\n**Ignoring what the citation says.** A link to your domain next to a wrong claim is a liability. Claim fidelity and attribute accuracy are what turn a visibility report into a brand protection report.',
    faqItems: [
      {
        question: 'What is AI citation quality?',
        answer:
          'AI citation quality measures whether a citation in an AI-generated answer points to the correct source, preserves the meaning of the cited claim, attributes it to the right brand, and shows the source clearly enough for a reader to verify it. It is separate from citation frequency, which only counts how often a source is cited.',
      },
      {
        question: 'What is claim fidelity?',
        answer:
          'Claim fidelity scores how accurately an AI answer preserves the key claims on a cited page. Each claim is scored 3 if fully preserved, 2 if partially preserved, 1 if distorted, and 0 if missing or contradicted, then aggregated as the total divided by three times the number of claims.',
      },
      {
        question: 'What is the difference between share of citation and AI share of voice?',
        answer:
          'Share of citation is the percentage of all source citations in a prompt set that point to your domain, so it measures how often AI treats you as a source. AI share of voice is the percentage of all brand mentions that are your brand, with or without a citation.',
      },
      {
        question: 'How do you make AI citation grades reproducible?',
        answer:
          'Fix the prompt set before looking at answers, store the full answer text and cited URLs for every test, tie each page claim to an evidence ID, repeat important prompts across runs, and label observed citations separately from scores predicted from page structure.',
      },
    ],
    keyPoints: [
      'A citation count hides the failures that matter most: wrong URLs, distorted claims, and claims credited to a competitor.',
      'Grade each citation for accuracy (0 to 2), claim fidelity (0 to 3 per claim), attribution (0 or 1), and source explicitness (0 to 2).',
      'Report citation precision and recall together, and decide which prompts you should be cited for before looking at answers.',
      'A Citation Readiness Score blends structural readiness (crawler access, schema, entity clarity, extractability) with observed accuracy and fidelity.',
      'Benchmark with share of citation, AI share of voice, and brand recommendation rate, and keep raw answers so every grade is reproducible.',
    ],
    externalSources: [
      {
        title: 'Evaluating Verifiability in Generative Search Engines',
        url: 'https://arxiv.org/abs/2304.09848',
        publisher: 'arXiv',
        author: 'Nelson F. Liu, Tianyi Zhang, Percy Liang',
        publishedAt: '2023-04-19',
      },
      {
        title: 'Enabling Large Language Models to Generate Text with Citations',
        url: 'https://arxiv.org/abs/2305.14627',
        publisher: 'arXiv',
        author: 'Tianyu Gao, Howard Yen, Jiatong Yu, Danqi Chen',
        publishedAt: '2023-05-24',
      },
    ],
    sourceMediumUrl:
      'https://aivis.biz/blog/methodology/how-to-grade-ai-citation-quality-accuracy-fidelity-attribution',
    relatedPostSlugs: [
      'why-every-ai-visibility-audit-needs-an-evidence-trail',
      'citation-testing-explained-how-to-verify-ai-models-can-find-you',
      'share-of-voice-vs-true-ai-visibility-do-you-need-it-to-measure-citation-reality',
    ],
    tier: 'free',
    featured: true,
  },
  {
    slug: 'ai-crawlers-robots-txt-2026-search-bots-training-bots-user-fetchers',
    path: '/blog/implementation/ai-crawlers-robots-txt-2026-search-bots-training-bots-user-fetchers',
    title: 'AI Crawlers in robots.txt (2026): Search Bots vs Training Bots vs User Fetchers',
    description:
      'GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, Claude-User, PerplexityBot, Perplexity-User, and Google-Extended explained from official docs: what each agent does and what blocking it costs you in AI search.',
    excerpt:
      'OpenAI, Anthropic, and Perplexity now run separate agents for training, search indexing, and user-requested fetches. Block the wrong one and you vanish from AI search answers while training continues. Here is what each agent does.',
    publishedAt: '2026-12-16',
    readMinutes: 11,
    category: 'implementation',
    featuredImage: {
      url: '/full-logo-stripe.png',
      alt: 'AiVIS Cite Ledger: AI Crawlers in robots.txt (2026): Search Bots vs Training Bots vs User Fetchers',
      credit: 'AiVIS Cite Ledger',
    },
    tags: ['Technical', 'Implementation', 'Visibility', 'AI-Tech', 'Foundational'],
    keywords: [
      'ai crawlers robots.txt',
      'gptbot vs oai-searchbot',
      'claude-searchbot',
      'claudebot',
      'perplexitybot',
      'perplexity-user',
      'google-extended',
      'block ai training allow ai search',
      'robots.txt ai search',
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
      'The robots.txt rules that decide whether AI answer engines can use your site have changed shape. Most major AI companies now run separate agents for model training, for search indexing, and for fetching a page when a user asks. Blocking the wrong one can remove you from AI search answers while doing nothing about training, or the reverse. This guide explains each agent, what blocking it does, and how to choose.\n\n:::summary\n- Training crawlers, search crawlers, and user-triggered fetchers are different agents with different consequences.\n- OpenAI: GPTBot is for training, OAI-SearchBot is for ChatGPT search, ChatGPT-User fetches pages on a user\'s request.\n- Anthropic: ClaudeBot is for training, Claude-SearchBot is for search indexing, Claude-User fetches pages on a user\'s request.\n- Perplexity: PerplexityBot indexes for search, Perplexity-User fetches on a user\'s request and generally ignores robots.txt.\n- Google-Extended is a product token, not a crawler, and it does not affect Google Search inclusion or ranking.\n:::\n\n## Why one "AI bot" rule is no longer enough\n\nFor a while, the common advice was simple: decide whether you want AI companies to use your content, then allow or block their crawler. That made sense when each company ran one crawler. It no longer does. The major answer engines now separate three jobs that used to blur together.\n\n**Training** is collecting content that may be used to train future foundation models. **Search indexing** is crawling the web so the product can find and cite pages when users ask questions. **User-triggered fetching** is retrieving a specific page because a person in a chat asked about it or pasted its link.\n\nThese jobs have different value to a site owner. Many publishers want to be cited in AI search answers, because that is where the traffic and the brand exposure are, while still opting out of training. Others want the opposite. You can only express either preference if you know which agent does which job. Get it wrong and you may block the search crawler that would have cited you while the training crawler you meant to stop keeps working.\n\n## OpenAI\'s agents\n\nOpenAI documents its agents on its [crawler overview page](https://developers.openai.com/api/docs/bots). There are three that matter for most sites.\n\n### GPTBot: training\n\nGPTBot crawls content that may be used to train OpenAI\'s generative AI foundation models. In OpenAI\'s words, disallowing GPTBot "indicates a site\'s content should not be used in training generative AI foundation models." Blocking GPTBot is the training opt-out. It is not the search opt-out.\n\n### OAI-SearchBot: ChatGPT search\n\nOAI-SearchBot is the agent that surfaces websites in ChatGPT\'s search features, and it is not used for training. OpenAI states that "sites that are opted out of OAI-SearchBot will not be shown in ChatGPT search answers." If you want to be cited in ChatGPT search, this is the agent you must allow. It is also the one most often blocked by accident, through a broad wildcard rule or a security plugin that treats every unfamiliar bot as hostile.\n\n### ChatGPT-User: fetching on a user\'s request\n\nChatGPT-User is used for actions a user starts in ChatGPT and Custom GPTs, such as asking about a specific page. It is not used for automatic crawling or to decide search inclusion. OpenAI notes that "because these actions are initiated by a user, robots.txt rules may not apply." Treat robots.txt as a signal of preference for this agent, not a guarantee.\n\nOpenAI also says that for search results it can take about 24 hours from a robots.txt update for its systems to adjust, so do not expect a change to show up within the hour.\n\n## Anthropic\'s agents\n\nAnthropic describes its agents in its [help center article on web crawling](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web). The structure mirrors OpenAI\'s.\n\n### ClaudeBot: training\n\nClaudeBot collects web content that could contribute to model training. According to Anthropic, blocking it "signals that the site\'s future materials should be excluded from our AI model training datasets." Anthropic also says it supports the non-standard Crawl-delay extension, with ClaudeBot as its example, which is useful if your concern is server load rather than training.\n\n### Claude-SearchBot: search indexing\n\nClaude-SearchBot navigates the web to improve the quality of search results. Anthropic says that disabling it "prevents our system from indexing your content for search optimization," and that this may reduce your visibility and accuracy in user search results. If you want Claude to find and cite your pages, allow this agent.\n\n### Claude-User: fetching on a user\'s request\n\nClaude-User retrieves pages when a Claude user asks a question that needs them. Anthropic states that disabling it "prevents our system from retrieving your content in response to a user query." Unlike some other user-triggered fetchers, Anthropic presents this one as respecting the block, so blocking it is a real choice with a real cost: users who ask Claude about your page directly will not get your content.\n\nAnthropic adds that blocking by IP address may not work reliably, and that each subdomain needs its own top-level robots.txt.\n\n## Perplexity\'s agents\n\nPerplexity documents two agents on its [crawler page](https://docs.perplexity.ai/docs/resources/perplexity-crawlers).\n\n### PerplexityBot: search\n\nPerplexityBot surfaces and links websites in Perplexity search results, and Perplexity says it is not used to crawl content for AI foundation models. Perplexity recommends allowing it if you want your site to appear in its results. There is no separate Perplexity training crawler to block.\n\n### Perplexity-User: fetching on a user\'s request\n\nPerplexity-User visits a page when a user asks a question that needs it, and it is not used for web crawling or training. Perplexity is explicit that "since a user requested the fetch, this fetcher generally ignores robots.txt rules." A Disallow rule for Perplexity-User will not reliably stop it. If you must keep content away from it, use authentication or a firewall rule based on the IP ranges Perplexity publishes. Perplexity also says robots.txt changes can take up to 24 hours to take effect.\n\n## Google: Google-Extended is a token, not a crawler\n\nGoogle works differently, and this is where the most confusion lives. According to Google\'s [Google-Extended documentation](https://developers.google.com/crawling/docs/google-extended), there is no separate Google-Extended web crawler. Googlebot and Google\'s other crawlers fetch the page, and Google-Extended is a product token in robots.txt that tells Google whether content it crawls may be used to train future generative models that power commercial Google products, and for grounding those products outside Search.\n\nTwo points from that page matter most. First, Google states that "Google-Extended doesn\'t impact a site\'s inclusion in Google Search nor is it used as a ranking signal in Google Search." Blocking it does not hurt your rankings. Second, AI Overviews and AI Mode are part of Search and are handled separately. Google points site owners to a search generative AI control in Google Search Console for those features. In practice, that means a Google-Extended block is a training and Gemini-apps choice, not an AI Overviews opt-out.\n\nNever block Googlebot itself to keep content out of AI features. That removes you from Google Search entirely.\n\n## The decision table\n\nHere is what each choice does, in one place. "Allow" here means not disallowed, either by a specific rule or by a wildcard rule that catches the agent.\n\n| Agent | Company | Job | If you block it |\n|---|---|---|---|\n| GPTBot | OpenAI | Training | Content should not be used for training. No effect on ChatGPT search. |\n| OAI-SearchBot | OpenAI | Search | Pages will not be shown in ChatGPT search answers. |\n| ChatGPT-User | OpenAI | User fetch | A preference only. OpenAI says robots.txt may not apply. |\n| ClaudeBot | Anthropic | Training | Future content excluded from training datasets. |\n| Claude-SearchBot | Anthropic | Search | Content not indexed for Claude search; visibility may drop. |\n| Claude-User | Anthropic | User fetch | Claude cannot retrieve your page when a user asks for it. |\n| PerplexityBot | Perplexity | Search | Pages less likely to appear in Perplexity results. |\n| Perplexity-User | Perplexity | User fetch | Generally ignored by the fetcher. |\n| Google-Extended | Google | Training and grounding outside Search | No effect on Search inclusion or ranking. |\n\n## Three common policies\n\nMost sites land on one of three policies. Each one is expressed below as a set of robots.txt groups, one group per agent.\n\n### Policy 1: visible everywhere, including training\n\nAllow everything. This is the simplest choice and the default if your robots.txt does not mention these agents and your wildcard group does not disallow them. It maximizes the chance of being cited and of being represented in future model knowledge.\n\n### Policy 2: visible in AI search, opted out of training\n\nThis is the most common choice for publishers and businesses that want AI search exposure but not training use. Add a group for each training agent with a full disallow, and make sure the search agents are not caught by any broader rule.\n\n| User-agent line | Rule line |\n|---|---|\n| User-agent: GPTBot | Disallow: / |\n| User-agent: ClaudeBot | Disallow: / |\n| User-agent: Google-Extended | Disallow: / |\n| User-agent: OAI-SearchBot | Allow: / |\n| User-agent: Claude-SearchBot | Allow: / |\n| User-agent: PerplexityBot | Allow: / |\n\nEach row is its own group in the file: the User-agent line, then the rule line directly under it, then a blank line before the next group. Explicit Allow groups for the search agents are optional when nothing else blocks them, but they protect you from a future wildcard rule that someone adds without thinking about AI search.\n\n### Policy 3: out of AI entirely\n\nDisallow every agent in the table, and accept the cost. You will not appear in ChatGPT search, Claude search, or Perplexity results, and user-triggered fetchers may still reach public pages. If the content is truly sensitive, robots.txt is the wrong tool: it is a public request, not access control. Put the content behind authentication.\n\n## How agents decide which rules apply\n\nrobots.txt has a formal specification, [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309), and a few of its rules explain most of the surprises site owners run into. Knowing them makes it much easier to predict what a given file will do to each AI agent.\n\nFirst, an agent looks for the group whose User-agent line matches its own name. If it finds one, it follows that group and ignores the wildcard group entirely. That is why a specific "User-agent: OAI-SearchBot" group with "Allow: /" protects the search crawler even when the wildcard group disallows everything. If several groups name the same agent, their rules are combined.\n\nSecond, if no group names the agent, it falls back to the "User-agent: *" group. An agent you never mention is governed entirely by your wildcard rules, which is how sites block AI search crawlers without ever typing their names.\n\nThird, within a group the most specific matching rule wins, meaning the rule with the longest matching path. "Disallow: /" and "Allow: /blog/" together let the agent into the blog and nowhere else. When an Allow rule and a Disallow rule match equally, the specification says the Allow rule should be used.\n\nFinally, user agent names are matched without regard to case, so "claudebot" and "ClaudeBot" are the same group. Spelling still matters: a typo in the agent name creates a group that nothing reads.\n\n## The mistakes we see most often\n\n**A wildcard disallow that catches search agents.** A "User-agent: *" group with "Disallow: /" applies to every agent that has no group of its own. Sites that add a GPTBot block and a wildcard block for "everything else" often remove themselves from AI search without meaning to.\n\n**Blocking at the CDN, not in robots.txt.** Bot protection and firewall products can block AI agents before they ever read robots.txt. Your robots.txt may say Allow while your CDN returns a challenge page or a 403. Check your firewall rules and bot settings, not just the file.\n\n**Treating training and search as one decision.** Blocking GPTBot does not remove you from ChatGPT search, and allowing OAI-SearchBot does not opt you in to training. Decide each separately.\n\n**Assuming Google-Extended controls AI Overviews.** It does not. Google says it has no effect on Search inclusion, and AI Overviews are part of Search.\n\n**Forgetting subdomains.** robots.txt applies per host. A rule on www does not cover docs, blog, or app subdomains, and Anthropic calls this out directly.\n\n**Expecting instant results.** OpenAI and Perplexity both describe delays of up to about a day before robots.txt changes take effect in search.\n\n## How to check your site\n\nStart by reading your live robots.txt at the root of each host, not the copy in your repository. Deploy pipelines, CMS plugins, and CDN workers can all rewrite it. Then look for three things: groups for each agent in the table, a wildcard group that might catch agents you meant to allow, and any rule ordering that changes the outcome.\n\nThe free [AiVIS robots checker](https://aivis.biz/tools/robots-checker) does this for you. Enter a URL and it fetches the live robots.txt, evaluates the rules for the major AI crawler user agents, and reports which are allowed and which are blocked, along with page-level noindex and nofollow signals. It needs no account.\n\nRobots access is one input to citation readiness, not the whole picture. Once crawlers can reach a page, it still has to be extractable, clearly attributed, and structured so that an answer engine can lift a claim without losing its meaning. A full AiVIS audit checks crawler access alongside schema, entity clarity, and content extractability, and paid plans add live citation testing so you can confirm that being crawlable turns into being cited. Read [how to grade AI citation quality](https://aivis.biz/blog/methodology/how-to-grade-ai-citation-quality-accuracy-fidelity-attribution) for what to measure once you are visible.\n\n## A note on change\n\nThe agent names and behaviors in this guide come from each company\'s own documentation as of December 2026. They have changed before and will change again: new agents appear, purposes get split, and documentation gets rewritten. Recheck the official pages linked above at least once a quarter, and re-run a robots check after any CMS, CDN, or hosting change.',
    faqItems: [
      {
        question: 'Does blocking GPTBot remove my site from ChatGPT search?',
        answer:
          'No. GPTBot is OpenAI’s training crawler. ChatGPT search uses OAI-SearchBot, and OpenAI states that sites opted out of OAI-SearchBot will not be shown in ChatGPT search answers. Blocking GPTBot and allowing OAI-SearchBot opts out of training while staying eligible for ChatGPT search.',
      },
      {
        question: 'How do I opt out of AI training but stay in AI search?',
        answer:
          'Disallow the training agents (GPTBot, ClaudeBot, and the Google-Extended token) and make sure the search agents (OAI-SearchBot, Claude-SearchBot, PerplexityBot) are not blocked by a specific group or by a wildcard rule.',
      },
      {
        question: 'Does Google-Extended control AI Overviews?',
        answer:
          'No. Google says Google-Extended does not impact inclusion in Google Search and is not a ranking signal. AI Overviews and AI Mode are part of Search and are handled separately through a Search Console control.',
      },
      {
        question: 'Do user-triggered AI fetchers obey robots.txt?',
        answer:
          'It depends on the company. OpenAI says robots.txt rules may not apply to ChatGPT-User, Perplexity says Perplexity-User generally ignores robots.txt, and Anthropic says disabling Claude-User prevents Claude from retrieving your content for a user query.',
      },
    ],
    keyPoints: [
      'Training crawlers, search crawlers, and user-triggered fetchers are separate agents, and blocking each one has a different consequence.',
      'OpenAI says sites that opt out of OAI-SearchBot will not be shown in ChatGPT search answers; blocking GPTBot is the training opt-out.',
      'Anthropic separates ClaudeBot (training), Claude-SearchBot (search indexing), and Claude-User (fetches for user queries).',
      'Perplexity says Perplexity-User generally ignores robots.txt because a user requested the fetch.',
      'Google-Extended is a robots.txt token, not a crawler, and Google says it does not affect Search inclusion or ranking.',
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
        title: 'Overview of the Google-Extended token',
        url: 'https://developers.google.com/crawling/docs/google-extended',
        publisher: 'Google Search Central',
      },
      {
        title: 'RFC 9309: Robots Exclusion Protocol',
        url: 'https://www.rfc-editor.org/rfc/rfc9309',
        publisher: 'IETF',
        publishedAt: '2022-09',
      },
    ],
    sourceMediumUrl:
      'https://aivis.biz/blog/implementation/ai-crawlers-robots-txt-2026-search-bots-training-bots-user-fetchers',
    relatedPostSlugs: [
      'free-tools-schema-validator-robots-checker-content-extractability',
      'how-to-get-ai-to-cite-your-website',
      'what-is-llms-txt-does-your-site-need-one',
    ],
    tier: 'free',
    featured: true,
  },
  {
    slug: 'how-to-build-a-citation-test-query-set-branded-vs-unbranded',
    path: '/blog/playbook/how-to-build-a-citation-test-query-set-branded-vs-unbranded',
    title: 'How to Build a Citation Test Query Set: Branded vs Unbranded Prompts',
    description:
      'How to build prompts for AI citation testing: separate branded from unbranded queries, cover six buyer intents, prevent brand leakage, ground prompts in Search Console demand, and run the set consistently across answer engines.',
    excerpt:
      'If every test prompt contains your brand name, AI engines will mention you and the report will tell you nothing about discovery. Here is how to build a citation test set that mirrors how buyers ask before they know you exist.',
    publishedAt: '2026-12-16',
    readMinutes: 11,
    category: 'playbook',
    featuredImage: {
      url: '/full-logo-stripe.png',
      alt: 'AiVIS Cite Ledger: How to Build a Citation Test Query Set: Branded vs Unbranded Prompts',
      credit: 'AiVIS Cite Ledger',
    },
    tags: ['Citations', 'query', 'discovery', 'Playbook', 'Strategy'],
    keywords: [
      'citation test queries',
      'ai citation testing',
      'unbranded prompts',
      'branded vs unbranded queries',
      'ai visibility prompt set',
      'query intent',
      'google search console queries',
      'answer engine testing',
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
      'A citation test is only as good as the questions you ask. If every prompt contains your brand name, answer engines will mention you almost every time and the report will look great while telling you nothing about discovery. A useful test set mirrors how buyers actually ask before they know you exist. This guide shows how to build one: which prompt types to include, how to keep brand names out, and how to keep results comparable.\n\n:::summary\n- Branded prompts measure recognition. Unbranded prompts measure discovery. You need both, but mostly the second.\n- Cover the buying journey with six intent types: problem, desired outcome, evaluation, recommendation, comparison, and alternative.\n- Write unbranded prompts in the buyer\'s language, not your product\'s feature names, and check that no brand terms leak in.\n- Freeze the set, run it repeatedly across engines, and change it only on purpose.\n- Ground the set in real demand where you can, such as Google Search Console queries, and label everything else as suggested.\n:::\n\n## Branded and unbranded prompts measure different things\n\nA branded prompt names you: "Is Acme Analytics good for small teams?" or "What does Acme Analytics cost?" Answer engines will almost always talk about Acme in the answer, because the user asked about Acme. These prompts are useful, but for a narrow purpose. They test whether engines describe you accurately: your pricing, your features, your category, and who you serve. That is brand integrity, and it matters.\n\nAn unbranded prompt does not name you: "What is the best analytics tool for a five-person ecommerce team?" Now the engine has to decide which brands to include. This is the question that decides whether new buyers ever hear of you, and it is the one most visibility reports underweight. If your test set is mostly branded, your citation rate will be high and misleading.\n\nA healthy test set is mostly unbranded, with a smaller branded slice reserved for checking accuracy. Score the two slices separately. Never average them together, because the branded slice will flatter the result.\n\n## The six intents that cover a buying journey\n\nBuyers do not ask one kind of question. They start with a problem, move to an outcome they want, learn how to evaluate options, ask for recommendations, compare, and look for alternatives. A test set that covers only one of these stages will miss where you are strong or weak. These are the six intent types the AiVIS query generator uses, with an example of each for a fictional analytics product.\n\n| Intent | What the buyer is doing | Example prompt |\n|---|---|---|\n| Problem | Describing a pain without naming a solution | Why do my ad conversions not match my store\'s sales numbers? |\n| Desired outcome | Describing the result they want | How can I see which marketing channel actually drives repeat purchases? |\n| Evaluation | Learning how to judge options | What should I look for in an analytics tool for a small online store? |\n| Recommendation | Asking for a shortlist | What are the best analytics platforms for small ecommerce teams? |\n| Comparison | Weighing named or generic options | Is a dedicated ecommerce analytics tool better than general web analytics? |\n| Alternative | Looking to switch or avoid a leader | What are good alternatives to the big analytics suites for a small team? |\n\nProblem and desired-outcome prompts are where answer engines explain things, and they tend to cite educational pages: guides, explainers, and documentation. Recommendation, comparison, and alternative prompts are where engines name brands, and they tend to draw on comparison pages, reviews, and third-party lists. If you only test recommendation prompts, you will never learn whether your educational content is being used as a source.\n\n## How to write unbranded prompts that are actually unbranded\n\nThe most common mistake in a test set is brand leakage. A prompt that mentions your product name, your domain, a trademarked feature name, or a phrase only your marketing uses is effectively branded, even if it does not say your company name. The engine can match on that term and pull you in, and the test stops measuring discovery.\n\nThese rules prevent leakage and keep the unbranded slice of your test set honest about discovery.\n\n- **Remove every brand term.** That includes your company name, product names, domain, common misspellings, and abbreviations.\n- **Translate features into buyer language.** Your product page may say "multi-touch attribution engine." A buyer says "which channel actually got the sale." Write the buyer\'s version.\n- **Use the category name buyers use.** If buyers call it "analytics software" and you call it a "revenue intelligence platform," the buyer\'s term goes in the prompt.\n- **Keep the prompt natural.** Real questions include context such as team size, industry, budget, or a constraint. "Best analytics tool" is weaker than "best analytics tool for a five-person store on a tight budget."\n- **Run a leak check.** Before freezing the set, search every prompt for your forbidden terms. The AiVIS generator does this automatically for unbranded prompts: the audited brand, product, domain, and aliases are treated as forbidden terms and must not appear.\n\nThe point is not to trick the engines. It is to ask the question a real buyer would ask and see who the engine thinks deserves the answer.\n\n## Ground the set in real demand\n\nA prompt set built only from imagination drifts toward what you wish buyers asked. Where you have real demand data, use it.\n\nGoogle Search Console is the most accessible source. Its [Performance report](https://support.google.com/webmasters/answer/7576553) shows the queries your site already appears for in Google Search, with impressions and clicks. Two kinds of queries are especially useful. Queries with clicks show topics where buyers already find you. Queries with high impressions and low click-through show topics where you are visible but not chosen, which often correspond to answers where an AI summary or a competitor wins the attention. Long, question-shaped queries in Search Console translate almost directly into answer engine prompts.\n\nOther good sources are the exact wording of sales and support conversations, questions from community threads in your category, and the questions your own FAQ answers. Each of these is a record of how people phrase the problem.\n\nLabel every prompt by where it came from. A prompt drawn from Search Console is evidence of real demand. A prompt you or a model wrote is a suggestion about likely demand. AiVIS labels generated unbranded prompts as "Suggested" for exactly this reason, and when you connect Search Console it adds verified queries alongside them. Keeping the labels lets you weight the results honestly when you report them.\n\n## How big should the set be?\n\nBig enough to cover each intent, small enough to run repeatedly. A practical starting set for one product or service line is five to ten prompts per intent type, plus a branded slice of five to ten accuracy checks. That gives you enough prompts to see patterns by intent without turning every test run into a large job.\n\nResist the urge to add hundreds of near-duplicates. Twenty phrasings of "best analytics tool" mostly measure the same thing, and they will drown out the problem and outcome prompts that tell you whether your content is being used as a source. Breadth across intents matters more than volume within one.\n\nIf you serve several distinct markets or products, build a separate set for each instead of one large mixed set. Results are much easier to act on when each set maps to a specific page or team.\n\n## Run it the same way every time\n\nAnswer engines are not deterministic. The same prompt can return different sources on a second run, in a different region, or after a model update. A test set is useful only if you control what you can.\n\n- **Freeze the prompts.** Do not edit prompts between runs. If you need to change one, retire it and add a new one with a new ID, so history stays comparable.\n- **Fix the engines.** Record which engines and models you tested, and keep that list stable across runs.\n- **Repeat.** Run important prompts more than once and look at how often you appear, not whether you appeared once.\n- **Keep the raw answers.** Store the full answer text and the cited URLs. Scores can be recomputed later. Answers you did not save are gone.\n- **Track over time.** A single run is a snapshot. Movement across weeks is the signal.\n\nRetrieval-augmented answer engines generate from what they retrieve, a design laid out in the original [Retrieval-Augmented Generation paper](https://arxiv.org/abs/2005.11401). Small changes in retrieval can change which sources make it into an answer. That is why consistency in how you test matters as much as which prompts you choose.\n\n## What to measure on each run\n\nFor each prompt and engine, record at least four things: whether your brand was mentioned, whether your domain was cited, which page was cited, and which competitors appeared. From those you can compute citation frequency, mention inclusion rate, and share of citation, and you can break all three down by intent.\n\nThe breakdown by intent is where the action is. A typical pattern is strong performance on branded prompts and evaluation prompts, where your own explainers get used, and weak performance on recommendation and alternative prompts, where third-party comparison pages dominate. That pattern tells you to invest in being present on the sources engines draw on for shortlists, not to rewrite your homepage again.\n\nWhen you are cited, grade the citation, not just the count. A citation that misstates your pricing or credits your idea to a competitor is a problem, not a win. Our guide to [grading AI citation quality](https://aivis.biz/blog/methodology/how-to-grade-ai-citation-quality-accuracy-fidelity-attribution) covers accuracy, claim fidelity, attribution, and explicitness in detail.\n\n## Turning results into fixes\n\nA test set is a diagnostic. The value comes from what you change afterwards, and from re-running the same prompts to see whether the change worked.\n\n1. **Group misses by intent.** List the prompts where you should have been cited and were not, grouped by the six intents.\n2. **Find the page that should have answered.** For each miss, identify the page on your site that ought to be the source. If there is none, that is a content gap.\n3. **Check what was cited instead.** Look at the sources the engine used. Are they competitors, review sites, community threads, or documentation? That tells you what kind of page wins that intent.\n4. **Fix access and structure first.** Confirm that answer engine crawlers can reach the page. Our guide to [AI crawlers in robots.txt](https://aivis.biz/blog/implementation/ai-crawlers-robots-txt-2026-search-bots-training-bots-user-fetchers) lists the agents that matter. Then make sure the page answers the question in plain, self-contained sentences near the top.\n5. **Re-run the same prompts.** Use the frozen set, not a new one, so you can see whether the fix moved anything.\n\nExpect changes to take time to appear. Crawlers have to revisit the page, and some engines update their indexes on their own schedule.\n\n## How AiVIS helps\n\nAiVIS Cite Ledger builds the test set from your own audit. When you generate citation test queries, the generator reads your latest audit of the page, including its topics, keywords, and findings, and produces prompts across the six intents. Unbranded prompts are checked for brand leakage and labeled as suggested. If you connect Google Search Console, verified queries and high-impression, low-click gap queries are added. You can then run the prompts against live answer engines and see where you were mentioned, where you were cited, and who appeared instead.\n\nCitation query generation and testing are available on paid plans starting with Starter. Competitor tracking and historical score tracking start on Alignment. The free Observer plan includes the core audit, and the free tools at [aivis.biz/tools](https://aivis.biz/tools) check crawler access, schema, and content extractability without an account. Current plan details are on the [pricing page](https://aivis.biz/pricing).\n\n## Common test-set mistakes\n\n**Testing only the homepage\'s topics.** Your homepage describes your company. Buyers ask about their problems. A set built from homepage copy ends up full of category labels and feature names, and it misses the questions your guides and documentation are best placed to answer.\n\n**Letting the set grow without a plan.** Every time someone has an idea, a prompt gets added. After a few months the set is unbalanced, with dozens of recommendation prompts and a handful of problem prompts, and the results drift because the set drifted. Add prompts deliberately, by intent, and version the set when you do.\n\n**Mixing markets.** Prompts for different products, industries, or regions in one set produce an average that describes none of them. Split the set so each result maps to a team that can act on it.\n\n**Copying competitor brand names into unbranded prompts.** "Alternatives to [competitor]" is a legitimate alternative-intent prompt, and worth including. But keep these in their own group, because they measure something specific: whether you are considered a substitute for a named leader, not whether you are discovered from a problem.\n\n**Changing engines without noting it.** If one run uses three engines and the next uses five, the citation rate changes for reasons that have nothing to do with your site. Record the engine list with every run.\n\n## Checklist\n\nBefore you trust a citation report, from AiVIS or from anyone else, check the test set behind it against these questions.\n\n- Is most of the set unbranded, and is the branded slice scored separately?\n- Does it cover problem, desired outcome, evaluation, recommendation, comparison, and alternative prompts?\n- Has every unbranded prompt been checked for brand names, product names, domains, and trademarked terms?\n- Is each prompt labeled as real demand or suggested?\n- Is the set frozen, versioned, and run the same way each time?\n- Are raw answers stored, so scores can be audited later?\n\nA test set that passes these checks gives you a citation rate you can believe, and a list of misses you can act on.',
    faqItems: [
      {
        question: 'What is the difference between branded and unbranded citation test prompts?',
        answer:
          'A branded prompt names your company or product, so AI engines nearly always mention you; it tests whether they describe you accurately. An unbranded prompt describes a need without naming you, so the engine has to choose which brands to include; it tests whether buyers can discover you.',
      },
      {
        question: 'How many prompts should a citation test set have?',
        answer:
          'A practical starting point for one product or service line is five to ten prompts for each of six intent types, plus five to ten branded accuracy checks. Breadth across intents matters more than many near-duplicate phrasings of one question.',
      },
      {
        question: 'Can I use Google Search Console data to build AI test prompts?',
        answer:
          'Yes. The Search Console Performance report shows queries your site already appears for. Question-shaped queries, and queries with high impressions but low click-through, translate well into answer engine prompts grounded in real demand.',
      },
      {
        question: 'Which AiVIS plans include citation query generation?',
        answer:
          'Citation query generation and live citation testing are available on paid AiVIS plans starting with Starter. Competitor tracking and historical score tracking start on Alignment. The free Observer plan includes the core audit.',
      },
    ],
    keyPoints: [
      'Branded prompts measure recognition and accuracy; unbranded prompts measure discovery. Score them separately and weight toward unbranded.',
      'Cover six buyer intents: problem, desired outcome, evaluation, recommendation, comparison, and alternative.',
      'Unbranded prompts must exclude brand names, product names, domains, and trademarked feature terms, checked before the set is frozen.',
      'Ground prompts in real demand such as Google Search Console queries, and label everything else as suggested.',
      'Freeze and version the set, fix the engine list, repeat runs, and keep raw answers so results stay comparable.',
    ],
    externalSources: [
      {
        title: 'Performance report (Search results)',
        url: 'https://support.google.com/webmasters/answer/7576553',
        publisher: 'Google Search Console Help',
      },
      {
        title: 'Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks',
        url: 'https://arxiv.org/abs/2005.11401',
        publisher: 'arXiv',
        author: 'Patrick Lewis et al.',
        publishedAt: '2020-05-22',
      },
    ],
    sourceMediumUrl:
      'https://aivis.biz/blog/playbook/how-to-build-a-citation-test-query-set-branded-vs-unbranded',
    relatedPostSlugs: [
      'citation-testing-explained-how-to-verify-ai-models-can-find-you',
      'competitor-tracking-find-the-structural-gaps-and-win',
      'google-search-console-data-ai-visibility-monitoring',
    ],
    tier: 'free',
    featured: true,
  },
];
