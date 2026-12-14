import type { KeywordPage } from './types.js';

export const industryPages: KeywordPage[] = [
  {
    slug: 'saas',
    cluster: 'industries',
    title: 'How Do SaaS Companies Get Cited by AI Answer Engines?',
    metaTitle: 'How Do SaaS Companies Get Cited by AI Answer Engines?',
    metaDescription:
      'SaaS companies need AI visibility to appear in product recommendation answers. Audit your site for AI-ready structured data and content.',
    primaryKeyword: 'saas ai visibility',
    secondaryKeyword: 'saas ai citations',
    hook: "When users ask AI 'what's the best project management tool?' or 'recommend a CRM', your SaaS product needs to be in the answer. AI visibility determines whether you appear or your competitor does.",
    sections: [
      {
        heading: 'Why SaaS Needs AI Visibility',
        content: [
          'AI-generated product recommendations are replacing traditional software review searches. When someone asks ChatGPT or Perplexity for tool suggestions, AI cites sources with clear product data.',
          'SaaS companies with structured Product schema, feature comparison pages, and well-marked FAQ content get cited. Those without structured data get skipped.',
        ],
      },
      {
        heading: 'SaaS-Specific AI Signals',
        content: [
          'SoftwareApplication schema: name, applicationCategory, operatingSystem, offers (pricing tiers), and featureList.',
          'Product comparison pages with structured data that AI models can extract for direct comparisons.',
          "Pricing pages with clear, machine-readable tier information so AI can answer 'how much does X cost?'.",
        ],
      },
      {
        heading: 'Content Strategy for SaaS AI',
        content: [
          "Create category-defining content: 'What is [your category]?' pages establish your involvement in the category AI models reference.",
          "Feature documentation pages with FAQ schema help AI answer specific 'does X do Y?' questions.",
          'Integration and comparison pages improve citation chances when AI generates competitive analyses.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What schema types should SaaS companies use?',
        answer:
          'SoftwareApplication, Organization, FAQPage, and Article. Add Product schema with Offer for pricing pages.',
      },
      {
        question: 'Do feature pages help AI visibility?',
        answer:
          "Significantly. Feature pages with FAQ schema let AI answer specific 'does this tool support X?' questions by citing your content.",
      },
      {
        question: 'How do SaaS pricing pages affect AI?',
        answer:
          'AI models frequently answer pricing questions. Structured pricing data in JSON-LD ensures your pricing appears accurately, not hallucinated.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'JSON-LD structured data', to: '/signals/json-ld' },
      { label: 'FAQ schema guide', to: '/signals/faq-schema' },
      { label: 'Missing structured data', to: '/problems/missing-structured-data' },
    ],
    ctaText: 'Audit your SaaS site',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'ecommerce',
    cluster: 'industries',
    title: 'How Do E-Commerce Stores Get Product Citations from AI?',
    metaTitle: 'How Do E-Commerce Stores Get Product Citations from AI Answer Engines?',
    metaDescription:
      'E-commerce sites need Product schema and structured data to appear in AI shopping recommendations. Audit your store now.',
    primaryKeyword: 'ecommerce ai visibility',
    secondaryKeyword: 'product schema ai',
    hook: "When shoppers ask AI 'what are the best running shoes under $150?', AI models cite stores with machine-readable product data. Your catalog needs structured data to compete.",
    sections: [
      {
        heading: 'AI-Powered Shopping',
        content: [
          'AI shopping assistants are changing how people discover products. Instead of browsing marketplaces, users ask AI for curated recommendations, and AI cites stores with the best structured product data.',
          'E-commerce sites on Shopify, WooCommerce, and BigCommerce need Product schema, review markup, and clear categorization to appear in these AI-generated recommendations.',
        ],
      },
      {
        heading: 'E-Commerce Schema Essentials',
        content: [
          'Product schema: name, description, image, offers (price, currency, availability), brand, and sku.',
          'AggregateRating: your average review score and total review count. AI models reference ratings in product comparisons.',
          'BreadcrumbList: shows product hierarchy (Store > Category > Subcategory > Product) for AI navigation.',
          'FAQ schema on product pages: answers common buyer questions (shipping, returns, sizing) for direct AI extraction.',
        ],
      },
      {
        heading: 'Category and Collection Pages',
        content: [
          "Category pages with structured data help AI answer broader queries like 'best X products' by providing curated collections.",
          'Include filtering metadata and product counts so AI understands your catalog depth.',
          "Write unique category descriptions that explain what the category contains and who it's for, AI models use these for classification.",
        ],
      },
    ],
    faqs: [
      {
        question: 'Does my Shopify store need extra schema?',
        answer:
          "Shopify adds basic Product schema, but it's often incomplete. Add FAQ schema, review markup, and enhanced Product properties for full AI visibility.",
      },
      {
        question: 'How do product reviews affect AI?',
        answer:
          'AggregateRating schema lets AI cite your review data in product comparisons. Products without review markup are harder for AI to evaluate.',
      },
      {
        question: 'Should I add schema to every product?',
        answer:
          'Yes, every product page should have complete Product schema. This is especially important for your top-selling products.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Shopify AI audit', to: '/platforms/shopify' },
      { label: 'BigCommerce AI audit', to: '/platforms/bigcommerce' },
      { label: 'Schema.org markup', to: '/signals/schema-org' },
    ],
    ctaText: 'Audit your store',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'healthcare',
    cluster: 'industries',
    title: 'How Do Healthcare Sites Become Trusted AI Medical Sources?',
    metaTitle: 'How Do Healthcare Organizations Get Cited as Trusted AI Medical Sources?',
    metaDescription:
      'Healthcare sites need E-E-A-T signals and MedicalOrganization schema for AI visibility. Ensure accurate health information citations.',
    primaryKeyword: 'healthcare ai visibility',
    secondaryKeyword: 'medical schema ai citations',
    hook: 'Health queries are among the most common AI questions. AI models need to cite trustworthy medical sources, and they assess trust through structured data, author credentials, and organization markup.',
    sections: [
      {
        heading: 'Healthcare and AI Trust',
        content: [
          "Health content falls under YMYL (Your Money, Your Life) categories where AI models apply stricter trust evaluation. Without proper authority signals, your health content won't be cited.",
          'MedicalOrganization schema, physician author attribution, and medical credential markup are essential for healthcare AI visibility.',
        ],
      },
      {
        heading: 'Healthcare-Specific Schema',
        content: [
          'MedicalOrganization: name, medicalSpecialty, address, and hasCredential for your organization.',
          'Physician/Person schema with medicalSpecialty and credential details for content authors.',
          'MedicalCondition and MedicalProcedure types for condition-specific content pages.',
          "FAQ schema for patient questions, 'What are the symptoms of X?' content is highly cited by AI.",
        ],
      },
      {
        heading: 'Content Trust for Health',
        content: [
          'Every health article needs attributed authorship from credentialed medical professionals.',
          'Reference medical guidelines and studies with links, AI models verify claims against known medical literature.',
          'Regular content review dates signal current medical accuracy to AI models.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Is health content held to higher AI standards?',
        answer:
          'Yes, YMYL content requires stronger trust signals. AI models prioritize health content from credentialed organizations and authors.',
      },
      {
        question: 'What credentials help AI trust health content?',
        answer:
          'Medical degrees (MD, DO), board certifications, and institutional affiliations marked in Person schema with hasCredential.',
      },
      {
        question: 'Do patient FAQ pages help AI visibility?',
        answer:
          'Significantly. Patient-focused FAQ pages with schema are among the most cited health content types in AI answers.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Author entity markup', to: '/signals/author-entity' },
      { label: 'Trust signals guide', to: '/signals/trust-signals' },
      { label: 'FAQ schema guide', to: '/signals/faq-schema' },
    ],
    ctaText: 'Audit your health site',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'legal',
    cluster: 'industries',
    title: 'How Do Law Firms Get Cited in AI Legal Answers?',
    metaTitle: 'How Do Law Firms Get Cited in AI-Generated Legal Answers?',
    metaDescription:
      'Law firms need AI visibility to appear in legal question answers. Optimize structured data and practice area content for AI citations.',
    primaryKeyword: 'law firm ai visibility',
    secondaryKeyword: 'legal ai citations',
    hook: "When someone asks AI 'what should I do after a car accident?' or 'how does an LLC work?', the firms with structured legal content and proper attorney markup get cited. Is your firm visible?",
    sections: [
      {
        heading: 'Legal Content and AI',
        content: [
          'Legal questions are among the top AI query categories. People ask about processes, rights, and procedures, and AI cites firms with clear, structured legal content.',
          'LegalService schema, attorney profiles with Person markup, and practice area pages with FAQ schema drive legal AI visibility.',
        ],
      },
      {
        heading: 'Law Firm Schema Priorities',
        content: [
          'LegalService or Attorney schema for the firm with practiceArea, address, and review data.',
          'Person schema for each attorney with credentials, bar admissions, and practice specialties.',
          'Practice area pages with FAQ schema addressing common client questions for each specialty.',
          "LocalBusiness schema with review markup for local AI queries like 'best personal injury lawyer near me'.",
        ],
      },
      {
        heading: 'Legal Content Strategy',
        content: [
          'Practice area hub pages with comprehensive explanations of legal processes, rights, and next steps.',
          "FAQ content matching how real clients ask questions: 'How long does a divorce take?' > 'Matrimonial proceedings timeline'.",
          'Case study content (anonymized) demonstrating expertise in specific practice areas.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What schema should law firms use?',
        answer:
          'LegalService, Attorney, Person (for lawyers), LocalBusiness, and FAQPage. Each practice area page should have its own FAQ schema.',
      },
      {
        question: 'Do attorney bio pages help AI?',
        answer:
          'Significantly. Attorney pages with Person schema, credentials, and practice areas help AI connect legal expertise to content authorship.',
      },
      {
        question: 'How important is local schema for law firms?',
        answer:
          "Very, most legal queries have local intent. LocalBusiness and LegalService schema with address data help AI answer 'lawyer near me' queries.",
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Schema.org markup', to: '/signals/schema-org' },
      { label: 'Author entity guide', to: '/signals/author-entity' },
      { label: 'Local business AI', to: '/industries/local-business' },
    ],
    ctaText: 'Audit your law firm',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'real-estate',
    cluster: 'industries',
    title: 'How Do Real Estate Sites Get Cited by AI Property Answers?',
    metaTitle: 'How Do Real Estate Sites Get Listings Cited by AI Answer Engines?',
    metaDescription:
      'Real estate agencies need AI visibility for property-related queries. Optimize listings, agent profiles, and neighborhood content for AI.',
    primaryKeyword: 'real estate ai visibility',
    secondaryKeyword: 'real estate ai citations',
    hook: "AI is becoming the first stop for home buyers and sellers. 'Best neighborhoods in Austin' and 'how to sell my house fast' are AI-answered queries where visible real estate sites get cited.",
    sections: [
      {
        heading: 'Real Estate AI Queries',
        content: [
          'Home buying process questions, neighborhood comparisons, and market trend queries are increasingly AI-answered. Agents with structured content for these topics earn citations.',
          'RealEstateAgent schema, property listing markup, and local area content create a multi-signal AI presence for real estate.',
        ],
      },
      {
        heading: 'Real Estate Schema',
        content: [
          'RealEstateAgent: connects your brand to the real estate category with service area and contact details.',
          'Place/LocalBusiness: for office locations with review data and service area.',
          'FAQ schema on buyer/seller guide pages and neighborhood pages for direct AI extraction.',
          'Article schema on market report and trend analysis content.',
        ],
      },
      {
        heading: 'Content for Real Estate AI',
        content: [
          'Neighborhood guides with data-driven insights (school ratings, walkability, median pricing) provide citation-worthy local content.',
          'Buyer and seller process guides with FAQ schema answer the procedural questions AI users ask.',
          'Market reports with specific data points that AI models can reference and cite.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do listing pages need schema for AI?',
        answer:
          'Listing schema helps for specific property searches, but neighborhood guides and buyer/seller content generate more AI citations overall.',
      },
      {
        question: 'Should agents have individual profiles?',
        answer:
          'Yes, Person schema on agent pages helps AI connect local expertise to content, improving citation for area-specific queries.',
      },
      {
        question: 'How do neighborhood pages help AI?',
        answer:
          'AI frequently answers location comparison queries. Neighborhood pages with specific data (schools, crime, pricing) are prime citation targets.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Local business guide', to: '/industries/local-business' },
      { label: 'FAQ schema guide', to: '/signals/faq-schema' },
      { label: 'Trust signals', to: '/signals/trust-signals' },
    ],
    ctaText: 'Audit your real estate site',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'finance',
    cluster: 'industries',
    title: 'How Do Financial Services Get Cited by AI Answer Engines?',
    metaTitle: 'How Do Financial Services Companies Get Cited by AI Answer Engines?',
    metaDescription:
      'Financial services need strong trust signals for AI visibility. Audit your site for YMYL compliance and finance-specific structured data.',
    primaryKeyword: 'financial services ai visibility',
    secondaryKeyword: 'finance ai citations',
    hook: 'Financial queries are YMYL, AI models apply the highest trust standards. Banks, advisors, and fintech companies need impeccable structured data and authority signals to earn AI citations.',
    sections: [
      {
        heading: 'Finance and AI Trust Standards',
        content: [
          'Financial content faces the strictest AI trust evaluation. AI models require verifiable credentials, organizational trust, and regulatory compliance signals before citing financial advice.',
          'FinancialService schema, advisor credentials, and regulatory disclosures are baseline requirements for financial AI visibility.',
        ],
      },
      {
        heading: 'Finance Schema Essentials',
        content: [
          'FinancialService/BankOrFinancialService: your organization type, services offered, and regulatory identifiers.',
          'Person schema for financial advisors with credentials (CFP, CFA, Series licenses) and professional affiliations.',
          'Product schema for financial products with clear terms, rates, and eligibility requirements.',
          'FAQ schema on educational content pages addressing common financial questions.',
        ],
      },
      {
        heading: 'Financial Content Strategy',
        content: [
          'Educational content explaining financial concepts earns more AI citations than promotional product pages.',
          'Comparison and calculator pages with structured data help AI answer specific financial questions.',
          'Regular updates to rate information and market commentary signal current accuracy to AI models.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do financial sites need extra trust signals?',
        answer:
          'Yes, YMYL financial content requires Organization schema, author credentialing, regulatory identifiers, and third-party trust signals.',
      },
      {
        question: 'Are rate pages important for AI?',
        answer:
          'Very. AI frequently answers rate comparison queries. Pages with current, structured rate data earn citations over generic marketing content.',
      },
      {
        question: 'How do regulatory disclosures help?',
        answer:
          'Regulatory identifiers in schema signal legitimate regulated entities, which AI models prioritize for financial citations.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Trust signals guide', to: '/signals/trust-signals' },
      { label: 'Author entity markup', to: '/signals/author-entity' },
      { label: 'JSON-LD guide', to: '/signals/json-ld' },
    ],
    ctaText: 'Audit your finance site',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'education',
    cluster: 'industries',
    title: 'How Do Education Sites Get Courses Cited by AI?',
    metaTitle: 'How Do Education Websites Get Courses and Programs Cited by AI?',
    metaDescription:
      'Educational institutions need AI visibility for program discovery. Optimize course pages, faculty profiles, and educational content for AI.',
    primaryKeyword: 'education ai visibility',
    secondaryKeyword: 'course schema ai',
    hook: "Students and learners increasingly ask AI 'best online courses for data science' or 'MBA programs near me'. Educational institutions with structured course data and faculty markup get recommended.",
    sections: [
      {
        heading: 'Education AI Discovery',
        content: [
          'AI models answer education queries by citing institutions with structured course data, program details, and faculty credentials.',
          'Course schema, EducationalOrganization markup, and faculty Person schema create comprehensive education AI visibility.',
        ],
      },
      {
        heading: 'Education-Specific Schema',
        content: [
          'Course: name, description, provider, duration, coursePrerequisites, and educationalCredentialAwarded.',
          'EducationalOrganization: with accreditation details, program offerings, and campus information.',
          'Person schema for faculty with academic credentials, research areas, and publications.',
          'FAQ schema on program pages addressing admissions questions, tuition costs, and program outcomes.',
        ],
      },
      {
        heading: 'Educational Content Strategy',
        content: [
          'Program pages with comprehensive curriculum details, outcomes data, and FAQ sections.',
          'Faculty research and expertise pages that establish institutional authority.',
          'Educational resource content (tutorials, guides, explainers) that demonstrates teaching quality.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Does accreditation data help AI visibility?',
        answer:
          'Yes, AI models check for accreditation signals when recommending educational programs, especially for degree programs and professional certifications.',
      },
      {
        question: 'Should each course have its own page?',
        answer:
          'Ideally yes, with Course schema. Course-level pages with structured data are more citable than one large course catalog page.',
      },
      {
        question: 'How do faculty pages help AI?',
        answer:
          "Faculty Person schema with credentials helps AI verify institutional expertise, improving citation confidence for the entire institution's content.",
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Schema.org markup', to: '/signals/schema-org' },
      { label: 'Author entity guide', to: '/signals/author-entity' },
      { label: 'Content depth', to: '/signals/content-length' },
    ],
    ctaText: 'Audit your education site',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'restaurants',
    cluster: 'industries',
    title: 'How Do Restaurants Get Cited in AI Food Recommendations?',
    metaTitle: 'How Do Restaurants Get Menus and Reviews Cited by AI Answer Engines?',
    metaDescription:
      "Restaurants need AI visibility for 'best restaurant' and 'where to eat' queries. Optimize menu data, reviews, and local schema.",
    primaryKeyword: 'restaurant ai visibility',
    secondaryKeyword: 'restaurant schema ai',
    hook: "'Best Italian restaurant near me' is an AI-answered query. Restaurants with structured menu data, review markup, and LocalBusiness schema appear in AI recommendations. Without it, you're invisible.",
    sections: [
      {
        heading: 'Restaurant AI Discovery',
        content: [
          'AI dining recommendations cite restaurants with complete structured data: menu items, prices, cuisine type, hours, and aggregated reviews.',
          'Local food queries are among the highest-volume AI use cases, making restaurant AI visibility a direct revenue driver.',
        ],
      },
      {
        heading: 'Restaurant Schema',
        content: [
          'Restaurant schema: cuisine type, servesCuisine, menu, priceRange, address, openingHoursSpecification.',
          'Menu with MenuItem: food names, descriptions, prices, and dietary information (vegetarian, gluten-free).',
          'AggregateRating: review score and count. AI models heavily weight reviews for restaurant recommendations.',
          'LocalBusiness properties: geo coordinates, phone, reservations URL.',
        ],
      },
      {
        heading: 'Local Content Strategy',
        content: [
          'Menu pages with structured data for every item, AI needs machine-readable menus, not PDF uploads.',
          "Event and special pages help AI answer queries like 'restaurants with live music' or 'brunch specials near me'.",
          "Ensure Google Business Profile data matches your site's schema for consistent AI signals.",
        ],
      },
    ],
    faqs: [
      {
        question: 'Do PDF menus hurt AI visibility?',
        answer:
          "Yes, AI can't reliably parse PDF menus. HTML menu pages with structured MenuItem data are far more accessible to AI models.",
      },
      {
        question: 'How important are reviews for restaurant AI?',
        answer:
          'Critical. AI models use AggregateRating data as a primary ranking signal for restaurant recommendations.',
      },
      {
        question: 'Should I list dietary options in schema?',
        answer:
          "Absolutely. AI users frequently ask for 'vegan restaurants' or 'gluten-free options'. SuitableForDiet data in schema enables these citations.",
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Local business guide', to: '/industries/local-business' },
      { label: 'Schema.org markup', to: '/signals/schema-org' },
      { label: 'Missing structured data', to: '/problems/missing-structured-data' },
    ],
    ctaText: 'Audit your restaurant',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'travel',
    cluster: 'industries',
    title: 'How Do Travel Sites Get Cited in AI Trip Recommendations?',
    metaTitle: 'How Do Travel and Hospitality Sites Get Cited by AI Answer Engines?',
    metaDescription:
      'Travel businesses need AI visibility for destination and accommodation queries. Optimize structured data for AI travel recommendations.',
    primaryKeyword: 'travel ai visibility',
    secondaryKeyword: 'hotel schema ai citations',
    hook: "AI is the new travel agent. When users ask 'best hotels in Barcelona' or 'things to do in Tokyo', AI cites travel sites with structured accommodation, tour, and destination data.",
    sections: [
      {
        heading: 'AI Travel Recommendations',
        content: [
          'Travel planning queries are among the most common AI use cases. Hotels, tour operators, and destination sites with structured data get cited in AI-generated travel guides.',
          'LodgingBusiness, TouristAttraction, and Event schema bridge your travel content to AI recommendation engines.',
        ],
      },
      {
        heading: 'Travel Schema',
        content: [
          'LodgingBusiness/Hotel: amenities, star rating, priceRange, checkin/checkoutTime, address.',
          'TouristAttraction: for destination and activity pages with geo coordinates and descriptions.',
          'Event: for tours, activities, and seasonal experiences with dates, pricing, and availability.',
          'AggregateRating and Review schema for social proof in AI comparisons.',
        ],
      },
      {
        heading: 'Travel Content Strategy',
        content: [
          'Destination guides with specific, data-rich content: best times to visit, pricing, transportation, and local tips.',
          "Comparison content: 'Bali vs Thailand' style guides that AI models cite for destination decision queries.",
          'Seasonal and event-based content that AI can recommend based on travel timing.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What schema do hotels need?',
        answer:
          'LodgingBusiness with amenityFeature, starRating, priceRange, and AggregateRating. Each room type can be a separate Offer.',
      },
      {
        question: 'Do destination guides help AI visibility?',
        answer:
          'Yes, destination comparison and travel guide content is heavily cited by AI for planning queries. Add FAQ schema addressing common traveler questions.',
      },
      {
        question: 'How important are photos for travel AI?',
        answer:
          'Alt text on travel photos matters more than the images themselves. AI language models read alt text for context about locations and amenities.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Schema.org markup', to: '/signals/schema-org' },
      { label: 'Image alt text', to: '/signals/alt-text' },
      { label: 'Content depth guide', to: '/signals/content-length' },
    ],
    ctaText: 'Audit your travel site',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'automotive',
    cluster: 'industries',
    title: 'How Do Automotive Businesses Get Cited by AI Answer Engines?',
    metaTitle: 'How Do Automotive Businesses Get Vehicle and Service Citations from AI?',
    metaDescription:
      'Auto dealers and service providers need AI visibility for vehicle and service queries. Optimize inventory and service schema for AI.',
    primaryKeyword: 'automotive ai visibility',
    secondaryKeyword: 'auto dealer schema ai',
    hook: "Car buyers ask AI 'best SUV under $40k' and 'reliable mechanics near me'. Dealerships and service centers with structured vehicle and service data get cited in these AI answers.",
    sections: [
      {
        heading: 'Automotive AI Queries',
        content: [
          'Vehicle comparison, pricing, and service queries are growing AI use cases. Dealerships with structured inventory data and service centers with LocalBusiness markup earn citations.',
          'AutoDealer and AutoRepair schema types connect your business to automotive AI queries.',
        ],
      },
      {
        heading: 'Automotive Schema',
        content: [
          'AutoDealer: vehicle inventory with Vehicle schema (make, model, year, mileage, price, fuelType, color).',
          'AutoRepair: services offered, certifications, brands serviced, and pricing.',
          'AggregateRating for both dealers and service centers. Reviews are a primary AI ranking factor.',
          'FAQ schema addressing common buyer and service questions.',
        ],
      },
      {
        heading: 'Automotive Content Strategy',
        content: [
          "Vehicle comparison guides help AI answer 'X vs Y' vehicle queries with your expertise.",
          "Service guide content ('when to change brake pads', 'oil change frequency') earns informational citations.",
          "Local content targeting 'near me' automotive queries with complete geo data.",
        ],
      },
    ],
    faqs: [
      {
        question: 'Should each vehicle listing have schema?',
        answer:
          'Ideally yes. Vehicle schema on inventory pages helps AI answer specific make/model queries with your listings.',
      },
      {
        question: 'How do service centers improve AI visibility?',
        answer:
          'AutoRepair schema with service types, certifications (ASE), and reviews helps AI recommend your shop for service queries.',
      },
      {
        question: 'Do comparison articles help dealerships?',
        answer:
          'Yes, vehicle comparison content with structured data earns citations when AI users ask about specific model comparisons.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Local business guide', to: '/industries/local-business' },
      { label: 'Schema.org markup', to: '/signals/schema-org' },
      { label: 'FAQ schema guide', to: '/signals/faq-schema' },
    ],
    ctaText: 'Audit your auto business',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'insurance',
    cluster: 'industries',
    title: 'How Do Insurance Companies Get Cited in AI Coverage Answers?',
    metaTitle: 'How Do Insurance Companies Get Policy and Coverage Citations from AI?',
    metaDescription:
      'Insurance providers need AI visibility for coverage and policy questions. Optimize structured data for AI-answered insurance queries.',
    primaryKeyword: 'insurance ai visibility',
    secondaryKeyword: 'insurance schema ai',
    hook: "Insurance questions are among the most common AI queries, 'what does renters insurance cover?' and 'how much is car insurance?' are answered by AI using sites with clear, structured coverage data.",
    sections: [
      {
        heading: 'Insurance AI Landscape',
        content: [
          'Insurance is a YMYL category with strict AI trust requirements. Companies with FinancialProduct schema, clear coverage explanations, and organizational trust signals earn citations.',
          'Educational insurance content with FAQ schema is the primary citation driver for insurance AI visibility.',
        ],
      },
      {
        heading: 'Insurance Schema',
        content: [
          'InsuranceAgency: organization type, services, and regulatory identifiers.',
          'FinancialProduct: for each insurance product type with coverage details and terms.',
          'FAQ schema on coverage explanation pages, these are the most cited insurance content type in AI.',
          'Person schema for licensed agents with license numbers and specializations.',
        ],
      },
      {
        heading: 'Insurance Content Strategy',
        content: [
          "Coverage explainer pages with FAQ schema: 'What does homeowners insurance cover?' style content drives AI citations.",
          'Comparison content: coverage levels, deductible explanations, and cost factor guides.',
          'State-specific content for insurance regulations and requirements, locally targeted AI queries.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What insurance content does AI cite most?',
        answer:
          "Coverage explanation and FAQ pages. AI models frequently answer 'what does X insurance cover?' using sites with clear FAQ schema.",
      },
      {
        question: 'Do quote pages help AI visibility?',
        answer:
          'Quote pages themselves are less cited, but landing pages explaining factors that affect rates earn citations for pricing queries.',
      },
      {
        question: 'Is license data important for insurance AI?',
        answer:
          'Yes, licensed agent credentials in Person schema signal regulatory compliance, which AI models require for YMYL financial citations.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Financial services guide', to: '/industries/finance' },
      { label: 'Trust signals guide', to: '/signals/trust-signals' },
      { label: 'FAQ schema guide', to: '/signals/faq-schema' },
    ],
    ctaText: 'Audit your insurance site',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'consulting',
    cluster: 'industries',
    title: 'How Do Consulting Firms Get Cited as AI Expert Sources?',
    metaTitle: 'How Do Consulting Firms Get Expertise Cited by AI Answer Engines?',
    metaDescription:
      'Consulting firms need AI visibility to appear in expertise-based recommendations. Build authority through structured data and thought leadership.',
    primaryKeyword: 'consulting ai visibility',
    secondaryKeyword: 'consulting firm ai citations',
    hook: "When clients ask AI 'best management consulting firms for digital transformation', the firms with structured expertise data and published thought leadership get recommended.",
    sections: [
      {
        heading: 'Consulting and AI Discovery',
        content: [
          'AI is becoming a referral source for consulting services. Firms with clear expertise markup, case study content, and team credential data enter AI recommendation sets.',
          'ProfessionalService schema, expert Person markup, and industry-specific content pages drive consulting AI visibility.',
        ],
      },
      {
        heading: 'Consulting Schema',
        content: [
          'ProfessionalService: firm specialization, service areas, and geographic coverage.',
          'Person schema for consultants with credentials, expertise areas, and notable projects.',
          'Article schema on thought leadership content establishing domain expertise.',
          'FAQ schema on service pages addressing common client questions about process, pricing, and outcomes.',
        ],
      },
      {
        heading: 'Consulting Content Strategy',
        content: [
          'Industry insight reports with specific data points that AI models can cite as expert analysis.',
          "Process explanation content: 'How does digital transformation consulting work?' guides earn citations.",
          'Case study summaries (anonymized) demonstrating methodology and results.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Does thought leadership help AI visibility?',
        answer:
          'Significantly. Published insights with author markup establish expertise that AI models reference when generating consulting recommendations.',
      },
      {
        question: 'Should consultants have individual profiles?',
        answer:
          'Yes, Person schema on consultant profiles with credentials and expertise areas helps AI connect firm expertise to specific queries.',
      },
      {
        question: 'How do case studies help AI?',
        answer:
          'Structured case studies with results data give AI models specific evidence of expertise to cite in recommendation contexts.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Author entity guide', to: '/signals/author-entity' },
      { label: 'Trust signals guide', to: '/signals/trust-signals' },
      { label: 'Content depth', to: '/signals/content-length' },
    ],
    ctaText: 'Audit your consulting site',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'nonprofit',
    cluster: 'industries',
    title: 'How Do Nonprofits Get Mission and Impact Cited by AI?',
    metaTitle: 'How Do Nonprofits Get Mission and Impact Cited by AI Answer Engines?',
    metaDescription:
      'Nonprofits need AI visibility for donation, volunteer, and cause-related queries. Optimize structured data for AI discovery.',
    primaryKeyword: 'nonprofit ai visibility',
    secondaryKeyword: 'nonprofit schema ai',
    hook: "When people ask AI 'best charities for climate change' or 'how to volunteer near me', nonprofits with structured mission data and impact metrics get cited and recommended.",
    sections: [
      {
        heading: 'Nonprofit AI Discovery',
        content: [
          'AI models recommend nonprofits for donation, volunteer, and cause-related queries. Organizations with clear mission statements, impact data, and structured data earn these recommendations.',
          'NGO/NonprofitOrganization schema with mission, impact metrics, and program details drives nonprofit AI visibility.',
        ],
      },
      {
        heading: 'Nonprofit Schema',
        content: [
          'NonprofitOrganization: mission statement, founding date, geographic focus, and program areas.',
          'Event schema for volunteer opportunities, fundraisers, and community events.',
          'FAQ schema on donation and volunteer pages addressing common supporter questions.',
          'Article schema on impact reports and program updates establishing ongoing activity.',
        ],
      },
      {
        heading: 'Nonprofit Content Strategy',
        content: [
          "Impact pages with specific metrics: '$X raised, Y people served, Z programs running' provide citable data.",
          "Cause explainer content: 'Why ocean conservation matters' pages position your org as a resource AI models cite.",
          'Volunteer and donation process guides with FAQ schema answer practical supporter questions.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What schema should nonprofits prioritize?',
        answer:
          'NonprofitOrganization with mission details, FAQ schema on support pages, and Event schema for volunteer opportunities.',
      },
      {
        question: 'Do impact metrics help AI visibility?',
        answer:
          'Yes, specific, verifiable impact data gives AI models quantitative evidence to cite when recommending nonprofits.',
      },
      {
        question: 'How do cause pages help AI?',
        answer:
          'Educational content about your cause establishes topical authority that AI models reference when answering cause-related queries.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Schema.org markup', to: '/signals/schema-org' },
      { label: 'FAQ schema guide', to: '/signals/faq-schema' },
      { label: 'Trust signals guide', to: '/signals/trust-signals' },
    ],
    ctaText: 'Audit your nonprofit site',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'manufacturing',
    cluster: 'industries',
    title: 'How Do Manufacturers Get Products Cited by AI Answer Engines?',
    metaTitle: 'How Do Manufacturing Companies Get Product and Capability Citations from AI?',
    metaDescription:
      'Manufacturing companies need AI visibility for B2B discovery. Optimize product catalogs and capability pages for AI citations.',
    primaryKeyword: 'manufacturing ai visibility',
    secondaryKeyword: 'manufacturing schema ai',
    hook: "B2B buyers ask AI 'custom aluminum extrusion manufacturers in the Midwest', and AI cites manufacturers with structured capability data, product catalogs, and industry certifications.",
    sections: [
      {
        heading: 'Manufacturing AI Discovery',
        content: [
          'AI is becoming a B2B sourcing tool. Buyers use AI to find manufacturers with specific capabilities, certifications, and product types.',
          'Manufacturer schema with products, capabilities, and certification data positions your company for B2B AI discovery.',
        ],
      },
      {
        heading: 'Manufacturing Schema',
        content: [
          'Organization with manufacturer type, product categories, and geographic service area.',
          'Product schema for each manufactured product with specifications, materials, and applications.',
          'FAQ schema on capability pages addressing common buyer qualification questions.',
          'Certifications (ISO, AS9100, etc.) in Organization schema establish quality credentials.',
        ],
      },
      {
        heading: 'Manufacturing Content Strategy',
        content: [
          'Capability pages with specific technical details that AI models can match to buyer requirements.',
          'Material and process guides that establish domain expertise and earn informational citations.',
          "Industry-specific landing pages optimized for sector queries like 'aerospace parts manufacturer'.",
        ],
      },
    ],
    faqs: [
      {
        question: 'Do product spec pages help AI visibility?',
        answer:
          'Yes, detailed product specifications with structured data help AI match your products to buyer queries about specific requirements.',
      },
      {
        question: 'Are certifications important for manufacturing AI?',
        answer:
          'Very. Certifications in schema signal quality standards that AI models filter for when recommending manufacturers.',
      },
      {
        question: 'How do capability pages help AI?',
        answer:
          'AI models match buyer requirements to manufacturer capabilities. Structured capability pages with process details, tolerances, and materials enable precise matching.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Schema.org markup', to: '/signals/schema-org' },
      { label: 'JSON-LD guide', to: '/signals/json-ld' },
      { label: 'Trust signals guide', to: '/signals/trust-signals' },
    ],
    ctaText: 'Audit your manufacturing site',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'recruitment',
    cluster: 'industries',
    title: 'How Do Recruitment Agencies Get Cited in AI Job Answers?',
    metaTitle: 'How Do Recruitment Agencies Get Job and Service Citations from AI?',
    metaDescription:
      'Recruitment agencies need AI visibility for hiring-related queries. Optimize job listings and service pages for AI discovery.',
    primaryKeyword: 'recruitment ai visibility',
    secondaryKeyword: 'job posting schema ai',
    hook: "Job seekers ask AI 'best IT recruitment agencies in London' and employers ask 'executive search firms for fintech'. AI cites agencies with structured job data and service markup.",
    sections: [
      {
        heading: 'Recruitment AI Discovery',
        content: [
          'AI is changing recruitment discovery for both candidates and employers. Agencies with structured job listings, specialization data, and service schema earn dual-sided citations.',
          'EmploymentAgency schema with specializations and JobPosting schema for active listings drive recruitment AI visibility.',
        ],
      },
      {
        heading: 'Recruitment Schema',
        content: [
          'EmploymentAgency: industry specializations, geographic regions, and service types (permanent, contract, executive).',
          'JobPosting: title, description, salary range, location, employmentType, and qualifications.',
          'FAQ schema on process pages addressing candidate and employer questions.',
          'AggregateRating from candidate and employer reviews.',
        ],
      },
      {
        heading: 'Recruitment Content Strategy',
        content: [
          'Industry insight content: salary guides, hiring trend reports, and skills demand analyses earn informational citations.',
          'Career guide content for candidates: interview tips, CV advice, and industry transition guides.',
          'Employer resource content: hiring best practices, retention strategies, and workforce planning.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Should every job listing have schema?',
        answer:
          'Yes, JobPosting schema makes your listings discoverable to AI job search queries and Google for Jobs integration.',
      },
      {
        question: 'Do salary guides help AI visibility?',
        answer:
          'Significantly. Salary data content is heavily cited by AI for compensation-related queries. Include specific figures and regional breakdowns.',
      },
      {
        question: 'How do specialization pages help?',
        answer:
          "Industry specialization pages help AI match your agency to specific sector queries like 'healthcare recruitment agency'.",
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Schema.org markup', to: '/signals/schema-org' },
      { label: 'FAQ schema guide', to: '/signals/faq-schema' },
      { label: 'Local business guide', to: '/industries/local-business' },
    ],
    ctaText: 'Audit your recruitment site',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'media',
    cluster: 'industries',
    title: 'How Do Media Publishers Get Articles Cited by AI?',
    metaTitle: 'How Do Media and Publishing Sites Get Articles Cited by AI Answer Engines?',
    metaDescription:
      'Media companies need AI visibility to maintain citation share. Optimize article markup, author entities, and publisher schema.',
    primaryKeyword: 'media ai visibility',
    secondaryKeyword: 'publisher schema ai citations',
    hook: 'Media companies live or die by citations. When AI models answer factual questions, they cite publishers with the strongest Article schema, author entities, and organizational trust signals.',
    sections: [
      {
        heading: 'Media in the AI Era',
        content: [
          'AI-generated answers frequently cite news articles and publications as sources. Publishers with comprehensive Article schema, verified author entities, and strong Organization markup maintain citation share.',
          'The publishers who invest in structured data now capture the AI citation traffic that others lose.',
        ],
      },
      {
        heading: 'Media Schema Priorities',
        content: [
          'NewsArticle/Article: headline, author, datePublished, dateModified, description, articleBody (or wordCount), and publisher.',
          'Person schema for every journalist/author with credentials, beat, and publication history.',
          'Organization/NewsMediaOrganization: founding date, editorial policy, corrections policy, and ownership transparency.',
          'FAQ schema on explainer articles and topic hub pages.',
        ],
      },
      {
        heading: 'Publisher Content Strategy',
        content: [
          'Evergreen explainer content with regular updates earns ongoing AI citations beyond breaking news.',
          'Topic hub pages that aggregate related coverage help AI understand your depth on specific subjects.',
          'Structured data on opinion vs news content helps AI correctly attribute the content type.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do paywalled articles hurt AI visibility?',
        answer:
          'Partially, AI crawlers may not access full paywalled content. Consider structured-data-rich free summaries or metered access for AI discoverability.',
      },
      {
        question: 'How important are author entities for media?',
        answer:
          'Critical. AI models use author entities to assess expertise and trustworthiness. Every bylined article should connect to an author Person entity.',
      },
      {
        question: 'Should opinion content have different schema?',
        answer:
          'Yes, distinguishing opinion from news via schema helps AI models correctly attribute and present your content.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Author entity guide', to: '/signals/author-entity' },
      { label: 'Content freshness', to: '/signals/content-freshness' },
      { label: 'Trust signals guide', to: '/signals/trust-signals' },
    ],
    ctaText: 'Audit your publication',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'fitness',
    cluster: 'industries',
    title: 'How Do Fitness and Wellness Brands Get Cited by AI?',
    metaTitle: 'How Do Fitness and Wellness Sites Get Cited by AI Answer Engines?',
    metaDescription:
      'Fitness and wellness businesses need AI visibility for health and fitness queries. Optimize structured data for AI recommendations.',
    primaryKeyword: 'fitness ai visibility',
    secondaryKeyword: 'gym schema ai',
    hook: "AI answers 'best gyms near me', 'yoga studios with beginner classes', and 'personal trainer recommendations'. Fitness businesses with structured data appear in these answers.",
    sections: [
      {
        heading: 'Fitness AI Discovery',
        content: [
          'Local fitness queries are high-volume AI use cases. Gyms, studios, and trainers with LocalBusiness schema, class information, and review data earn AI recommendations.',
          'HealthAndBeautyBusiness and SportsActivityLocation schema types connect fitness businesses to relevant AI queries.',
        ],
      },
      {
        heading: 'Fitness Schema',
        content: [
          'HealthAndBeautyBusiness or SportsActivityLocation: services, schedule, price range, and amenities.',
          'Event schema for classes: yoga, CrossFit, cycling with schedule, instructor, and level.',
          'Person schema for trainers and instructors with certifications and specializations.',
          'AggregateRating: reviews are a primary factor in local fitness AI recommendations.',
        ],
      },
      {
        heading: 'Fitness Content Strategy',
        content: [
          'Class description pages with schedule and instructor details for AI to recommend specific offerings.',
          'Exercise and wellness guides earning informational citations that build author expertise.',
          'Trainer profile pages with credentials establishing the authority behind your fitness content.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do class schedule pages help AI?',
        answer:
          "Yes, structured Event data for classes helps AI answer 'yoga classes near me' and similar availability queries.",
      },
      {
        question: 'Are trainer certifications important for AI?',
        answer:
          'Yes, certifications (NASM, ACE, ISSA) in Person schema establish credentialed expertise that AI models trust for fitness recommendations.',
      },
      {
        question: 'How do wellness content pages help?',
        answer:
          'Fitness and nutrition content with FAQ schema earns informational citations, building site authority that improves local recommendation rankings.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Local business guide', to: '/industries/local-business' },
      { label: 'Author entity guide', to: '/signals/author-entity' },
      { label: 'FAQ schema guide', to: '/signals/faq-schema' },
    ],
    ctaText: 'Audit your fitness site',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'crypto',
    cluster: 'industries',
    title: 'How Do Crypto and Web3 Projects Get Cited by AI?',
    metaTitle: 'How Do Crypto and Web3 Projects Get Token and Protocol Citations from AI?',
    metaDescription:
      'Crypto and Web3 projects need AI visibility for token, protocol, and DeFi queries. Build trust signals for AI citations in a high-risk category.',
    primaryKeyword: 'crypto ai visibility',
    secondaryKeyword: 'web3 schema ai',
    hook: "Crypto is one of the most-queried AI categories, 'what is DeFi?', 'best staking protocols', 'is X token safe?' AI cites projects with verifiable data, team transparency, and clear documentation.",
    sections: [
      {
        heading: 'Crypto and AI Trust Challenges',
        content: [
          'Crypto content faces high YMYL scrutiny due to financial risk. AI models apply strict trust filters, requiring transparent team information, verifiable claims, and educational framing.',
          'Projects with clear Organization schema, team Person entities, and educational content earn AI trust more effectively.',
        ],
      },
      {
        heading: 'Crypto Schema Considerations',
        content: [
          'Organization: with founding details, team members, and verifiable social profiles.',
          'Person schema for team members with professional backgrounds and social verification (sameAs).',
          'Article schema on educational content distinguishing education from promotion.',
          "FAQ schema addressing common questions: 'How does [protocol] work?', 'What are the risks?'.",
        ],
      },
      {
        heading: 'Crypto Content Strategy',
        content: [
          "Educational explainer content earns citations: 'What is yield farming?' style guides that help AI answer conceptual questions.",
          'Technical documentation accessible to non-developers helps AI explain your protocol to general users.',
          'Risk disclosure and transparency pages signal the responsible approach AI models reward with higher trust.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Is crypto content harder to get cited by AI?',
        answer:
          'Yes, higher YMYL scrutiny means crypto content needs stronger trust signals: team transparency, educational framing, and risk disclosures.',
      },
      {
        question: 'Does team transparency help AI visibility?',
        answer:
          'Significantly. Named team members with Person schema and verifiable backgrounds increase AI trust for the entire project.',
      },
      {
        question: 'What crypto content does AI cite most?',
        answer:
          "Educational explainers ('What is X?', 'How does Y work?') with FAQ schema are the most-cited crypto content types.",
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Trust signals guide', to: '/signals/trust-signals' },
      { label: 'Author entity guide', to: '/signals/author-entity' },
      { label: 'Financial services guide', to: '/industries/finance' },
    ],
    ctaText: 'Audit your crypto site',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'agencies',
    cluster: 'industries',
    title: 'How Do Marketing Agencies Get Services Cited by AI?',
    metaTitle: 'How Do Marketing Agencies Get Service Citations from AI Answer Engines?',
    metaDescription:
      'Marketing agencies need AI visibility for service discovery queries. Optimize your agency site for AI-powered client acquisition.',
    primaryKeyword: 'marketing agency ai visibility',
    secondaryKeyword: 'digital agency schema ai',
    hook: "When businesses ask AI 'best SEO agencies for B2B' or 'top digital marketing agencies in Chicago', the agencies with structured service data and case study content get recommended.",
    sections: [
      {
        heading: 'Agency AI Discovery',
        content: [
          'AI is becoming a primary agency discovery channel. Businesses use AI to research, compare, and shortlist marketing agencies, replacing traditional directories.',
          'ProfessionalService schema with specializations, geographic focus, and client results data drives agency AI visibility.',
        ],
      },
      {
        heading: 'Agency Schema',
        content: [
          'ProfessionalService: services offered, industry specializations, team size indicators, and service area.',
          'Person schema for key team members with experience and certifications.',
          "FAQ schema on service pages: 'How much does SEO cost?', 'What's included in your PPC management?'",
          'AggregateRating from client reviews, social proof that AI models weight heavily.',
        ],
      },
      {
        heading: 'Agency Content Strategy',
        content: [
          "Service guides explaining methodologies: 'How we approach B2B SEO' establishes process authority.",
          'Industry benchmark content and trend reports earn citations as reference material.',
          "Case studies with quantified results: '$X revenue increase, Y% traffic growth' provide citable evidence of capability.",
        ],
      },
    ],
    faqs: [
      {
        question: 'How do agencies compete for AI citations?',
        answer:
          'Structured service data, published case studies with results, and team expertise pages differentiate your agency in AI recommendations.',
      },
      {
        question: 'Should agencies list pricing for AI?',
        answer:
          "Price ranges or 'starting from' data in FAQ schema helps AI answer 'how much does X agency service cost?' queries.",
      },
      {
        question: 'Do case studies help AI visibility?',
        answer:
          'Very much. Case studies with specific metrics provide the evidence AI models need to recommend your agency over competitors.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Consulting guide', to: '/industries/consulting' },
      { label: 'Trust signals guide', to: '/signals/trust-signals' },
      { label: 'Content depth', to: '/signals/content-length' },
    ],
    ctaText: 'Audit your agency site',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'local-business',
    cluster: 'industries',
    title: "How Do Local Businesses Get Cited in AI 'Near Me' Answers?",
    metaTitle: "How Do Local Businesses Get Cited in AI 'Near Me' Answer Queries?",
    metaDescription:
      "Local businesses need AI visibility for 'near me' queries. Optimize LocalBusiness schema, reviews, and service area data.",
    primaryKeyword: 'local business ai visibility',
    secondaryKeyword: 'local schema ai citations',
    hook: "Every 'near me' query is now AI-answerable. Whether someone asks AI for dentists, plumbers, or coffee shops, local businesses with structured data get recommended first.",
    sections: [
      {
        heading: 'Local AI Discovery',
        content: [
          "Local queries are the backbone of AI recommendations. 'Best pizza near me', 'emergency plumber in Austin', 'dentist open Saturday', all answered by AI using structured local data.",
          'LocalBusiness schema with complete NAP (Name, Address, Phone), hours, services, and reviews is the foundation of local AI visibility.',
        ],
      },
      {
        heading: 'Local Schema Essentials',
        content: [
          'LocalBusiness (or specific subtype): name, address, telephone, openingHoursSpecification, and geo coordinates.',
          'Service descriptions with structured data: list specific services offered so AI can match to service-specific queries.',
          'AggregateRating and Review schema, reviews are the #1 local ranking signal for AI recommendations.',
          "FAQ schema on service pages: 'Do you offer emergency service?', 'What areas do you serve?'.",
        ],
      },
      {
        heading: 'Local Content and Consistency',
        content: [
          'Service area pages targeting specific locations you serve (city, neighborhood, zip code).',
          'NAP consistency: your schema data must match Google Business Profile, Yelp, and directory listings exactly.',
          "Service-specific content pages that answer 'how much does X cost in [city]?' queries with local pricing context.",
        ],
      },
    ],
    faqs: [
      {
        question: 'Is Google Business Profile enough for AI?',
        answer:
          "No, your website's schema data provides additional structured signals that AI models use alongside GBP data. Both are needed.",
      },
      {
        question: 'How important are reviews for local AI?',
        answer:
          'Critical. AggregateRating is the strongest local signal for AI recommendations. Quantity, recency, and score all matter.',
      },
      {
        question: 'Should I create pages for each service area?',
        answer:
          'Yes, service area pages with LocalBusiness schema help AI answer location-specific queries with your business.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Restaurant AI guide', to: '/industries/restaurants' },
      { label: 'Schema.org markup', to: '/signals/schema-org' },
      { label: 'FAQ schema guide', to: '/signals/faq-schema' },
    ],
    ctaText: 'Audit your local business',
    ctaLink: '/app/analyze',
  },
];
