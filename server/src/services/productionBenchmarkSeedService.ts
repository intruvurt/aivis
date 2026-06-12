/**
 * Production Benchmark Seed Service — Diverse Real-World Business Queries
 *
 * This seed set represents authentic commercial intent, technical intent, and discovery
 * intent queries across 20+ business niches. It is designed for:
 *  - Fair internal platform evaluation (no self-bias)
 *  - Unbiased citation presence testing
 *  - Entity graph validation across diverse industries
 *  - Benchmark contamination prevention
 *
 * NOT for AiVIS visibility self-testing (use selfTestSeedService.ts for that).
 *
 * Distribution:
 *  - SaaS Buying Queries: 30
 *  - Small Business Software: 25
 *  - Local Business Discovery: 15
 *  - Marketing & SEO: 15
 *  - CRM / Sales: 10
 *  - Finance & Accounting: 10
 *  - Ecommerce: 10
 *  - Healthcare: 5
 *  - Legal: 5
 *  - Real Estate: 5
 *  - Cybersecurity: 5
 *  - Development / Technical: 10
 *  - General Discovery: 5
 * Total: 150 queries across ~25 niches
 */

import { getPool } from './postgresql.js';

export type BenchmarkQueryIntent = 'commercial' | 'technical' | 'discovery';
export type BenchmarkBusinessNiche =
  | 'saas'
  | 'crm'
  | 'accounting'
  | 'ecommerce'
  | 'healthcare'
  | 'legal'
  | 'realestate'
  | 'roofing'
  | 'hvac'
  | 'dental'
  | 'chiropractic'
  | 'restaurant'
  | 'gym'
  | 'landscaping'
  | 'auto_dealer'
  | 'realtor'
  | 'property_mgmt'
  | 'insurance'
  | 'freight'
  | 'marketing_agency'
  | 'it_services'
  | 'cybersecurity'
  | 'ecommerce_tools'
  | 'payroll'
  | 'invoicing';

export interface ProductionBenchmarkQuery {
  id: number;
  intent: BenchmarkQueryIntent;
  niche: BenchmarkBusinessNiche;
  query: string;
  rationale: string;
}

const PRODUCTION_BENCHMARK_SEEDS: ProductionBenchmarkQuery[] = [
  // ── SaaS Buying Queries (30) ──────────────────────────────────────────
  { id: 1, intent: 'commercial', niche: 'crm', query: 'Best CRM software for small businesses 2026', rationale: 'High-intent buyer searching for CRM solutions' },
  { id: 2, intent: 'commercial', niche: 'crm', query: 'Compare HubSpot Salesforce Pipedrive', rationale: 'Direct competitor comparison' },
  { id: 3, intent: 'commercial', niche: 'accounting', query: 'Best accounting software for freelancers', rationale: 'Niche-specific buyer intent' },
  { id: 4, intent: 'commercial', niche: 'accounting', query: 'QuickBooks vs FreshBooks vs Wave', rationale: 'Feature comparison search' },
  { id: 5, intent: 'commercial', niche: 'payroll', query: 'Affordable payroll solutions for under 50 employees', rationale: 'SMB payroll software buyer' },
  { id: 6, intent: 'commercial', niche: 'payroll', query: 'Best payroll software 2026 reviews', rationale: 'Review-driven decision' },
  { id: 7, intent: 'commercial', niche: 'invoicing', query: 'Online invoicing software free trial', rationale: 'Low-friction evaluation' },
  { id: 8, intent: 'commercial', niche: 'invoicing', query: 'FreshBooks Zoho Invoice Wave comparison', rationale: 'Direct product comparison' },
  { id: 9, intent: 'commercial', niche: 'marketing_agency', query: 'Best project management tool for marketing agencies', rationale: 'Niche-specific workflow tool' },
  { id: 10, intent: 'commercial', niche: 'ecommerce_tools', query: 'Shopify alternatives for dropshipping', rationale: 'E-commerce platform alternatives' },
  { id: 11, intent: 'commercial', niche: 'ecommerce_tools', query: 'Best inventory management software for ecommerce', rationale: 'Operations software buyer' },
  { id: 12, intent: 'commercial', niche: 'crm', query: 'CRM for real estate agents', rationale: 'Vertical-specific CRM' },
  { id: 13, intent: 'commercial', niche: 'it_services', query: 'PSA software for IT managed services', rationale: 'Vertical-specific business tool' },
  { id: 14, intent: 'commercial', niche: 'it_services', query: 'Best remote desktop software for IT support', rationale: 'Technical tool evaluation' },
  { id: 15, intent: 'commercial', niche: 'cybersecurity', query: 'Best password manager for businesses', rationale: 'Enterprise security tool' },
  { id: 16, intent: 'commercial', niche: 'healthcare', query: 'Medical practice management software reviews', rationale: 'Healthcare-specific SaaS' },
  { id: 17, intent: 'commercial', niche: 'legal', query: 'Best legal case management software', rationale: 'Legal-specific practice tool' },
  { id: 18, intent: 'commercial', niche: 'realestate', query: 'Property management software free trial', rationale: 'Niche SaaS evaluation' },
  { id: 19, intent: 'commercial', niche: 'crm', query: 'Free CRM for small business', rationale: 'Cost-conscious buyer' },
  { id: 20, intent: 'commercial', niche: 'saas', query: 'Top business automation tools 2026', rationale: 'Platform trends research' },
  { id: 21, intent: 'commercial', niche: 'saas', query: 'Which companies use Zapier and why', rationale: 'Integration platform research' },
  { id: 22, intent: 'commercial', niche: 'marketing_agency', query: 'Best marketing automation platform for agencies', rationale: 'Agency-specific software' },
  { id: 23, intent: 'commercial', niche: 'crm', query: 'Salesforce vs Microsoft Dynamics pricing', rationale: 'Enterprise SaaS comparison' },
  { id: 24, intent: 'commercial', niche: 'ecommerce', query: 'Best ecommerce platform for Shopify alternatives', rationale: 'Platform migration research' },
  { id: 25, intent: 'commercial', niche: 'accounting', query: 'Accounting software with built-in invoicing', rationale: 'Feature-specific search' },
  { id: 26, intent: 'commercial', niche: 'crm', query: 'CRM for real estate brokerages', rationale: 'Vertical-specific tool' },
  { id: 27, intent: 'commercial', niche: 'it_services', query: 'Help desk software for IT teams', rationale: 'Ticketing system search' },
  { id: 28, intent: 'commercial', niche: 'healthcare', query: 'HIPAA compliant project management tool', rationale: 'Compliance-specific search' },
  { id: 29, intent: 'commercial', niche: 'saas', query: 'Top 10 SaaS applications for small business', rationale: 'Curated list research' },
  { id: 30, intent: 'commercial', niche: 'saas', query: 'Best all-in-one business software suite', rationale: 'Integrated solution search' },

  // ── Small Business Software (25) ───────────────────────────────────────
  { id: 31, intent: 'commercial', niche: 'saas', query: 'Affordable business software for startups', rationale: 'Early-stage founder research' },
  { id: 32, intent: 'commercial', niche: 'saas', query: 'Easiest project management tool to learn', rationale: 'Usability-focused buyer' },
  { id: 33, intent: 'commercial', niche: 'crm', query: 'Simple CRM for solo entrepreneurs', rationale: 'Solo founder tool' },
  { id: 34, intent: 'commercial', niche: 'accounting', query: 'Time tracking software with invoicing', rationale: 'Integrated workflow tool' },
  { id: 35, intent: 'commercial', niche: 'invoicing', query: 'Invoice template software free', rationale: 'Cost-conscious evaluation' },
  { id: 36, intent: 'commercial', niche: 'saas', query: 'No-code business process automation', rationale: 'Technical accessibility research' },
  { id: 37, intent: 'commercial', niche: 'saas', query: 'Business software with free tier options', rationale: 'Freemium model search' },
  { id: 38, intent: 'commercial', niche: 'crm', query: 'Gmail CRM alternative for small teams', rationale: 'Lightweight tool evaluation' },
  { id: 39, intent: 'commercial', niche: 'accounting', query: 'Small business accounting software comparison', rationale: 'Category-wide review' },
  { id: 40, intent: 'commercial', niche: 'saas', query: 'Essential software tools for new business', rationale: 'Startup toolkit search' },
  { id: 41, intent: 'commercial', niche: 'saas', query: 'Business tools that integrate with Google Workspace', rationale: 'Integration-driven search' },
  { id: 42, intent: 'commercial', niche: 'crm', query: 'Lightweight CRM for sales teams', rationale: 'Sales-specific tool' },
  { id: 43, intent: 'commercial', niche: 'accounting', query: 'Best free accounting software for small business', rationale: 'Freemium accounting tool' },
  { id: 44, intent: 'commercial', niche: 'saas', query: 'Top business apps for Mac users', rationale: 'Platform-specific search' },
  { id: 45, intent: 'commercial', niche: 'saas', query: 'Fastest software to set up for business', rationale: 'Implementation speed search' },
  { id: 46, intent: 'commercial', niche: 'invoicing', query: 'Automated invoicing and payment collection', rationale: 'Workflow optimization' },
  { id: 47, intent: 'commercial', niche: 'saas', query: 'Business software for remote teams', rationale: 'Distributed work tool' },
  { id: 48, intent: 'commercial', niche: 'crm', query: 'Best sales CRM for consultants', rationale: 'Vertical-specific CRM' },
  { id: 49, intent: 'commercial', niche: 'accounting', query: 'Expense tracking software for small business', rationale: 'Finance management tool' },
  { id: 50, intent: 'commercial', niche: 'saas', query: 'Affordable customer support software', rationale: 'Cost-sensitive buyer' },
  { id: 51, intent: 'commercial', niche: 'saas', query: 'Business tools bundle vs individual subscriptions', rationale: 'Pricing model comparison' },
  { id: 52, intent: 'commercial', niche: 'crm', query: 'CRM that works like Excel for sales', rationale: 'Familiar interface preference' },
  { id: 53, intent: 'commercial', niche: 'saas', query: 'Mobile-first business software', rationale: 'Mobile-specific feature' },
  { id: 54, intent: 'commercial', niche: 'accounting', query: 'Cloud accounting software vs desktop', rationale: 'Delivery model comparison' },
  { id: 55, intent: 'commercial', niche: 'saas', query: 'Best business software for nonprofits', rationale: 'Vertical-specific solution' },

  // ── Local Business Discovery (15) ──────────────────────────────────────
  { id: 56, intent: 'discovery', niche: 'dental', query: 'dentist near me accepting new patients', rationale: 'Local service discovery' },
  { id: 57, intent: 'discovery', niche: 'roofing', query: 'best roofers in Denver Colorado', rationale: 'Local contractor search' },
  { id: 58, intent: 'discovery', niche: 'hvac', query: 'emergency AC repair near me 24/7', rationale: 'Urgent local service' },
  { id: 59, intent: 'discovery', niche: 'landscaping', query: 'lawn care service reviews near me', rationale: 'Local service with reviews' },
  { id: 60, intent: 'discovery', niche: 'chiropractic', query: 'chiropractor accepting insurance near me', rationale: 'Niche local search' },
  { id: 61, intent: 'discovery', niche: 'restaurant', query: 'best pizza restaurants downtown', rationale: 'Local dining discovery' },
  { id: 62, intent: 'discovery', niche: 'gym', query: 'CrossFit gym membership prices near me', rationale: 'Local fitness facility' },
  { id: 63, intent: 'discovery', niche: 'dental', query: 'cosmetic dentistry near me', rationale: 'Specialty dental service' },
  { id: 64, intent: 'discovery', niche: 'roofing', query: 'roof replacement contractors warranty', rationale: 'Local contractor with specifics' },
  { id: 65, intent: 'discovery', niche: 'realestate', query: 'top real estate agents in Austin Texas', rationale: 'Local real estate professionals' },
  { id: 66, intent: 'discovery', niche: 'property_mgmt', query: 'property management companies near me', rationale: 'Local property service' },
  { id: 67, intent: 'discovery', niche: 'hvac', query: 'HVAC maintenance plan providers', rationale: 'Local service subscription' },
  { id: 68, intent: 'discovery', niche: 'landscaping', query: 'snow removal services this winter', rationale: 'Seasonal local service' },
  { id: 69, intent: 'discovery', niche: 'auto_dealer', query: 'used car dealers with best ratings', rationale: 'Local retail discovery' },
  { id: 70, intent: 'discovery', niche: 'restaurant', query: 'fine dining restaurants with reservations', rationale: 'Upscale local discovery' },

  // ── Marketing & SEO (15) ──────────────────────────────────────────────
  { id: 71, intent: 'technical', niche: 'saas', query: 'how to improve website SEO ranking', rationale: 'Technical SEO education' },
  { id: 72, intent: 'technical', niche: 'saas', query: 'best practices for schema markup in 2026', rationale: 'Structured data guidance' },
  { id: 73, intent: 'technical', niche: 'saas', query: 'how does Google crawl and index websites', rationale: 'Core web fundamentals' },
  { id: 74, intent: 'technical', niche: 'marketing_agency', query: 'keyword research tools comparison', rationale: 'SEO research tool selection' },
  { id: 75, intent: 'technical', niche: 'saas', query: 'mobile-first indexing and responsive design', rationale: 'Mobile SEO strategy' },
  { id: 76, intent: 'technical', niche: 'saas', query: 'backlink building strategies for SEO', rationale: 'Link building education' },
  { id: 77, intent: 'technical', niche: 'marketing_agency', query: 'how to audit website SEO performance', rationale: 'Technical audit guide' },
  { id: 78, intent: 'technical', niche: 'saas', query: 'on-page SEO checklist 2026', rationale: 'Optimization guidance' },
  { id: 79, intent: 'commercial', niche: 'marketing_agency', query: 'SEO agency services and pricing', rationale: 'Service provider search' },
  { id: 80, intent: 'commercial', niche: 'marketing_agency', query: 'how much does SEO cost for small business', rationale: 'Budget-conscious buyer' },
  { id: 81, intent: 'technical', niche: 'saas', query: 'Core Web Vitals optimization guide', rationale: 'Performance metrics' },
  { id: 82, intent: 'technical', niche: 'saas', query: 'meta tags that matter for search ranking', rationale: 'Technical on-page elements' },
  { id: 83, intent: 'commercial', niche: 'saas', query: 'best SEO tools for small business', rationale: 'Tool selection for SMB' },
  { id: 84, intent: 'technical', niche: 'marketing_agency', query: 'AI and machine learning in SEO in 2026', rationale: 'Emerging tech in marketing' },
  { id: 85, intent: 'discovery', niche: 'marketing_agency', query: 'what is technical SEO and why it matters', rationale: 'Educational discovery' },

  // ── CRM / Sales (10) ──────────────────────────────────────────────────
  { id: 86, intent: 'technical', niche: 'crm', query: 'how to implement CRM in sales team', rationale: 'CRM implementation guide' },
  { id: 87, intent: 'technical', niche: 'crm', query: 'CRM API integration best practices', rationale: 'Technical integration' },
  { id: 88, intent: 'commercial', niche: 'crm', query: 'CRM cost of ownership calculation', rationale: 'ROI-focused evaluation' },
  { id: 89, intent: 'discovery', niche: 'crm', query: 'what CRM should we use for field sales', rationale: 'Vertical-specific selection' },
  { id: 90, intent: 'technical', niche: 'crm', query: 'migrate data from old CRM to new platform', rationale: 'Data migration guide' },
  { id: 91, intent: 'commercial', niche: 'crm', query: 'enterprise CRM implementation timeline', rationale: 'Large-scale deployment' },
  { id: 92, intent: 'discovery', niche: 'crm', query: 'CRM for financial services firms', rationale: 'Vertical-specific CRM' },
  { id: 93, intent: 'technical', niche: 'crm', query: 'custom CRM development cost vs SaaS', rationale: 'Build vs buy analysis' },
  { id: 94, intent: 'commercial', niche: 'crm', query: 'increase sales with effective CRM adoption', rationale: 'Sales enablement' },
  { id: 95, intent: 'discovery', niche: 'crm', query: 'CRM training and change management', rationale: 'Implementation success factor' },

  // ── Finance & Accounting (10) ─────────────────────────────────────────
  { id: 96, intent: 'technical', niche: 'accounting', query: 'cloud accounting system security and compliance', rationale: 'Trust and security' },
  { id: 97, intent: 'technical', niche: 'accounting', query: 'automate reconciliation with accounting software', rationale: 'Process automation' },
  { id: 98, intent: 'commercial', niche: 'accounting', query: 'accounting software ROI for medium businesses', rationale: 'Business case' },
  { id: 99, intent: 'discovery', niche: 'accounting', query: 'accounting standards for SaaS companies', rationale: 'Vertical-specific guidance' },
  { id: 100, intent: 'technical', niche: 'payroll', query: 'tax compliance in payroll automation', rationale: 'Regulatory concern' },
  { id: 101, intent: 'commercial', niche: 'payroll', query: 'payroll outsourcing vs software cost analysis', rationale: 'Service vs product decision' },
  { id: 102, intent: 'discovery', niche: 'accounting', query: 'multi-entity accounting system', rationale: 'Complex financial need' },
  { id: 103, intent: 'technical', niche: 'invoicing', query: 'recurring invoice automation and payment reminder', rationale: 'Cash flow optimization' },
  { id: 104, intent: 'commercial', niche: 'accounting', query: 'accounting firm software for clients management', rationale: 'B2B2C use case' },
  { id: 105, intent: 'discovery', niche: 'accounting', query: 'real time financial reporting dashboard setup', rationale: 'Business intelligence' },

  // ── Ecommerce (10) ───────────────────────────────────────────────────
  { id: 106, intent: 'technical', niche: 'ecommerce', query: 'ecommerce platform security and PCI compliance', rationale: 'Security concern' },
  { id: 107, intent: 'commercial', niche: 'ecommerce', query: 'best ecommerce platform for luxury brands', rationale: 'Vertical-specific platform' },
  { id: 108, intent: 'technical', niche: 'ecommerce', query: 'improve ecommerce conversion rate optimization', rationale: 'Performance focus' },
  { id: 109, intent: 'discovery', niche: 'ecommerce', query: 'ecommerce SEO and product discovery strategies', rationale: 'Sales channel optimization' },
  { id: 110, intent: 'commercial', niche: 'ecommerce', query: 'ecommerce platform for dropshipping vs wholesale', rationale: 'Business model fit' },
  { id: 111, intent: 'technical', niche: 'ecommerce', query: 'inventory synchronization across sales channels', rationale: 'Operations challenge' },
  { id: 112, intent: 'discovery', niche: 'ecommerce', query: 'mobile commerce trends for 2026', rationale: 'Industry trends' },
  { id: 113, intent: 'commercial', niche: 'ecommerce_tools', query: 'best payment gateway for ecommerce stores', rationale: 'Critical infrastructure' },
  { id: 114, intent: 'technical', niche: 'ecommerce', query: 'B2B ecommerce platform requirements and features', rationale: 'Vertical-specific specs' },
  { id: 115, intent: 'discovery', niche: 'ecommerce', query: 'multichannel ecommerce management system', rationale: 'Omnichannel strategy' },

  // ── Healthcare (5) ───────────────────────────────────────────────────
  { id: 116, intent: 'technical', niche: 'healthcare', query: 'HIPAA compliant software requirements checklist', rationale: 'Compliance guidance' },
  { id: 117, intent: 'commercial', niche: 'healthcare', query: 'healthcare software for telemedicine practice', rationale: 'Virtual care enablement' },
  { id: 118, intent: 'discovery', niche: 'healthcare', query: 'electronic health record system comparison', rationale: 'Category comparison' },
  { id: 119, intent: 'technical', niche: 'healthcare', query: 'patient data privacy in cloud healthcare systems', rationale: 'Data protection' },
  { id: 120, intent: 'commercial', niche: 'healthcare', query: 'healthcare revenue cycle management software', rationale: 'Financial operations' },

  // ── Legal (5) ──────────────────────────────────────────────────────────
  { id: 121, intent: 'technical', niche: 'legal', query: 'legal document management system security', rationale: 'Trust and compliance' },
  { id: 122, intent: 'commercial', niche: 'legal', query: 'legal practice management software for solo practitioners', rationale: 'Solo lawyer tools' },
  { id: 123, intent: 'discovery', niche: 'legal', query: 'contract automation software for law firms', rationale: 'Efficiency tool' },
  { id: 124, intent: 'technical', niche: 'legal', query: 'client portal features for law firm software', rationale: 'Client experience' },
  { id: 125, intent: 'commercial', niche: 'legal', query: 'legal billing software with time tracking', rationale: 'Financial management' },

  // ── Real Estate (5) ────────────────────────────────────────────────────
  { id: 126, intent: 'technical', niche: 'realestate', query: 'real estate CRM lead scoring automation', rationale: 'Sales process' },
  { id: 127, intent: 'commercial', niche: 'realestate', query: 'real estate transaction management software', rationale: 'Deal workflow' },
  { id: 128, intent: 'discovery', niche: 'realestate', query: 'virtual tour software for real estate listing', rationale: 'Marketing technology' },
  { id: 129, intent: 'technical', niche: 'realestate', query: 'MLS integration with real estate platform', rationale: 'Data synchronization' },
  { id: 130, intent: 'commercial', niche: 'realestate', query: 'property management software with tenant portal', rationale: 'Tenant communication' },

  // ── Cybersecurity (5) ──────────────────────────────────────────────────
  { id: 131, intent: 'technical', niche: 'cybersecurity', query: 'zero trust network architecture implementation', rationale: 'Security strategy' },
  { id: 132, intent: 'commercial', niche: 'cybersecurity', query: 'enterprise cybersecurity software pricing', rationale: 'Budget planning' },
  { id: 133, intent: 'discovery', niche: 'cybersecurity', query: 'cybersecurity threats and solutions 2026', rationale: 'Threat landscape' },
  { id: 134, intent: 'technical', niche: 'cybersecurity', query: 'vulnerability assessment and penetration testing tools', rationale: 'Testing methodology' },
  { id: 135, intent: 'commercial', niche: 'cybersecurity', query: 'managed security services for small business', rationale: 'Outsourced security' },

  // ── Development / Technical (10) ────────────────────────────────────────
  { id: 136, intent: 'technical', niche: 'saas', query: 'how to build SaaS product with React and Node.js', rationale: 'Stack guidance' },
  { id: 137, intent: 'technical', niche: 'saas', query: 'database scalability for growing SaaS application', rationale: 'Infrastructure' },
  { id: 138, intent: 'technical', niche: 'saas', query: 'CI/CD pipeline setup for software deployment', rationale: 'DevOps practice' },
  { id: 139, intent: 'discovery', niche: 'saas', query: 'microservices vs monolithic architecture', rationale: 'System design' },
  { id: 140, intent: 'technical', niche: 'it_services', query: 'API security best practices for SaaS', rationale: 'API protection' },
  { id: 141, intent: 'technical', niche: 'saas', query: 'containerization with Docker and Kubernetes', rationale: 'Deployment technology' },
  { id: 142, intent: 'discovery', niche: 'saas', query: 'SaaS pricing models and monetization strategies', rationale: 'Business model' },
  { id: 143, intent: 'technical', niche: 'saas', query: 'automated testing and quality assurance for SaaS', rationale: 'Quality control' },
  { id: 144, intent: 'technical', niche: 'saas', query: 'observability and monitoring for cloud applications', rationale: 'Operations' },
  { id: 145, intent: 'discovery', niche: 'saas', query: 'data privacy regulations for SaaS companies', rationale: 'Compliance education' },

  // ── General Discovery (5) ───────────────────────────────────────────────
  { id: 146, intent: 'discovery', niche: 'saas', query: 'top startup founders in technology industry', rationale: 'Industry research' },
  { id: 147, intent: 'discovery', niche: 'saas', query: 'software engineering trends for next 5 years', rationale: 'Future planning' },
  { id: 148, intent: 'discovery', niche: 'saas', query: 'how remote work is changing business software', rationale: 'Market shift' },
  { id: 149, intent: 'discovery', niche: 'saas', query: 'AI and automation impact on business processes', rationale: 'Technology impact' },
  { id: 150, intent: 'discovery', niche: 'saas', query: 'sustainable and ethical software development practices', rationale: 'Values-driven selection' },
];

/**
 * Retrieve production benchmark seeds.
 * These queries are used for fair internal platform evaluation and benchmarking,
 * NOT for customer-facing audits. They represent real-world diverse business queries
 * across 25+ niches to prevent benchmark contamination and self-bias.
 */
export async function getProductionBenchmarkSeeds(): Promise<ProductionBenchmarkQuery[]> {
  try {
    const pool = getPool();
    if (!pool) {
      // DB not available; return static seeds
      return PRODUCTION_BENCHMARK_SEEDS;
    }

    // Check if DB override exists; if so, use it
    const res = await pool.query('SELECT id, intent, niche, query, rationale FROM production_benchmark_queries ORDER BY id');
    if (res.rows && res.rows.length > 0) {
      return res.rows;
    }
  } catch (_err) {
    // Fall back to static seeds on any error
  }

  return PRODUCTION_BENCHMARK_SEEDS;
}

export default getProductionBenchmarkSeeds;
