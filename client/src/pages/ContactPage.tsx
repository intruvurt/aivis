import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta.js';
import {
  Mail,
  CreditCard,
  Handshake,
  Newspaper,
  ShieldAlert,
  Code2,
  HelpCircle,
  ChevronDown,
  Send,
  CheckCircle2,
  AlertCircle,
  Phone,
  ExternalLink,
} from 'lucide-react';

// ── Contact departments ─────────────────────────────────────────────────────

const DEPARTMENTS = [
  {
    id: 'support',
    label: 'General Support',
    email: 'support@aivis.biz',
    icon: HelpCircle,
    color: 'text-cyan-400',
    description: 'Technical questions, audit issues, account access',
  },
  {
    id: 'billing',
    label: 'Billing & Invoices',
    email: 'support@aivis.biz',
    icon: CreditCard,
    color: 'text-emerald-400',
    description: 'Plan upgrades, invoices, payment issues',
  },
  {
    id: 'partnerships',
    label: 'Partnerships & Agencies',
    email: 'support@aivis.biz',
    icon: Handshake,
    color: 'text-violet-400',
    description: 'Agency reseller programs, enterprise deals',
  },
  {
    id: 'press',
    label: 'Press & Media',
    email: 'support@aivis.biz',
    icon: Newspaper,
    color: 'text-amber-400',
    description: 'Press kit, interviews, media mentions',
  },
  {
    id: 'security',
    label: 'Security',
    email: 'support@aivis.biz',
    icon: ShieldAlert,
    color: 'text-red-400',
    description: 'Vulnerability reports, responsible disclosure',
  },
  {
    id: 'api',
    label: 'API & Developer',
    email: 'support@aivis.biz',
    icon: Code2,
    color: 'text-blue-400',
    description: 'API keys, integration help, SDK questions',
  },
];

// ── Preset subject lines per department ────────────────────────────────────

const PRESET_SUBJECTS: Record<string, string[]> = {
  support: [
    "I can't run an audit on my website",
    'My score seems incorrect or outdated',
    'Audit result is stuck / not completing',
    'My account is not accessible',
    'I need help understanding my report',
    'Feature request',
    'Other',
  ],
  billing: [
    'I need an invoice or receipt',
    'Charge on my card I don\'t recognise',
    'I want to upgrade my plan',
    'I want to downgrade or cancel',
    'Refund request',
    'Other',
  ],
  partnerships: [
    'Agency reseller inquiry',
    'White-label / co-brand interest',
    'Enterprise plan discussion',
    'Integration / API partnership',
    'Other',
  ],
  press: [
    'Press kit request',
    'Interview or podcast request',
    'Product data for an article',
    'Case study collaboration',
    'Other',
  ],
  security: [
    'Vulnerability report (responsible disclosure)',
    'Data breach notification',
    'GDPR / data deletion request',
    'Privacy concern',
    'Other',
  ],
  api: [
    'API key activation or reset',
    'Rate limit increase request',
    'SDK or CLI integration help',
    'Webhook configuration',
    'Other',
  ],
};

export default function ContactPage() {
  usePageMeta({
    title: 'Contact AiVIS Cite Ledger — Support, Billing & Partnerships',
    description:
      'Reach the AiVIS Cite Ledger team. General support, billing, partnerships, press, and API developer enquiries.',
    path: '/contact',
  });

  const [dept, setDept] = useState(DEPARTMENTS[0]);
  const [deptOpen, setDeptOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [customSubject, setCustomSubject] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'success' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const presets = PRESET_SUBJECTS[dept.id] || PRESET_SUBJECTS.support;
  const isCustomSubject = subject === 'Other' || subject === '';
  const effectiveSubject = isCustomSubject ? customSubject : subject;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !effectiveSubject.trim() || !message.trim()) return;

    setStatus('sending');
    setErrorMsg('');

    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          department: dept.id,
          subject: effectiveSubject.trim(),
          message: message.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Something went wrong. Please email support@aivis.biz directly.');
        setStatus('error');
      } else {
        setStatus('success');
      }
    } catch (err) {
      console.error('[ContactPage] submit error:', err);
      setErrorMsg('Network error. Please email support@aivis.biz directly.');
      setStatus('error');
    }
  }

  return (
    <div className="min-h-screen bg-[#080c0a] text-white">
        {/* Hero */}
        <div className="relative border-b border-white/[0.06] bg-[linear-gradient(180deg,#0d1611_0%,#080c0a_100%)]">
          <div className="h-px bg-gradient-to-r from-transparent via-[#22ff6e]/30 to-transparent" />
          <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6 text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#22ff6e]/20 bg-[#22ff6e]/8 px-4 py-1.5 text-xs font-semibold uppercase tracking-widest text-[#22ff6e] mb-6">
              Contact Us
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white mb-4">
              How can we help?
            </h1>
            <p className="text-[15px] text-white/50 max-w-xl mx-auto">
              Choose the right team below and we'll get back to you within 24 hours. For urgent
              issues you can also reach us directly.
            </p>

            {/* Direct contact row */}
            <div className="mt-7 flex flex-wrap justify-center gap-4 text-[13px]">
              <a
                href="mailto:support@aivis.biz"
                className="inline-flex items-center gap-1.5 text-white/50 hover:text-[#22ff6e] transition-colors"
              >
                <Mail className="h-3.5 w-3.5" />
                support@aivis.biz
              </a>
              <a
                href="tel:+1-706-907-5299"
                className="inline-flex items-center gap-1.5 text-white/50 hover:text-[#22ff6e] transition-colors"
              >
                <Phone className="h-3.5 w-3.5" />
                +1-706-907-5299
              </a>
            </div>
          </div>
        </div>

        {/* Department cards + form */}
        <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:py-16">
          <div className="grid gap-8 lg:grid-cols-[260px_1fr]">

            {/* Left — department selector */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-white/40 mb-3 px-1">
                Select Department
              </p>
              {DEPARTMENTS.map((d) => {
                const Icon = d.icon;
                const active = d.id === dept.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setDept(d);
                      setSubject('');
                      setCustomSubject('');
                    }}
                    className={`w-full text-left rounded-xl px-4 py-3 border transition-all ${
                      active
                        ? 'border-[#22ff6e]/30 bg-[#22ff6e]/8'
                        : 'border-white/[0.06] bg-white/[0.02] hover:border-white/12 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? d.color : 'text-white/30'}`} />
                      <span
                        className={`text-[13px] font-medium ${active ? 'text-white' : 'text-white/60'}`}
                      >
                        {d.label}
                      </span>
                    </div>
                    {active && (
                      <p className="text-[11px] text-white/35 mt-1.5 ml-[26px]">
                        {d.description}
                      </p>
                    )}
                  </button>
                );
              })}

              {/* Other channels */}
              <div className="mt-6 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-white/40 mb-3">
                  Other Channels
                </p>
                <div className="space-y-2.5 text-[12px] text-white/50">
                  <a
                    href="https://open.substack.com/pub/dobleduche"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 hover:text-white/80 transition-colors"
                  >
                    <ExternalLink className="w-3 h-3" /> Substack
                  </a>
                  <a
                    href="https://dev.to"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 hover:text-white/80 transition-colors"
                  >
                    <ExternalLink className="w-3 h-3" /> dev.to
                  </a>
                  <Link
                    to="/help"
                    className="flex items-center gap-1.5 hover:text-white/80 transition-colors"
                  >
                    <HelpCircle className="w-3 h-3" /> Help Center
                  </Link>
                  <Link
                    to="/faq"
                    className="flex items-center gap-1.5 hover:text-white/80 transition-colors"
                  >
                    <HelpCircle className="w-3 h-3" /> FAQ
                  </Link>
                </div>
              </div>
            </div>

            {/* Right — form */}
            <div>
              {status === 'success' ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-emerald-400/20 bg-emerald-500/8 p-14 text-center">
                  <CheckCircle2 className="w-12 h-12 text-emerald-400 mb-4" />
                  <h2 className="text-xl font-semibold text-white mb-2">Message sent</h2>
                  <p className="text-sm text-white/50 max-w-sm">
                    We've received your message and will reply to{' '}
                    <strong className="text-white/70">{email}</strong> within 24 hours.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setStatus('idle');
                      setName('');
                      setEmail('');
                      setSubject('');
                      setCustomSubject('');
                      setMessage('');
                    }}
                    className="mt-8 rounded-lg border border-white/10 px-5 py-2 text-sm text-white/60 hover:text-white hover:border-white/25 transition-all"
                  >
                    Send another message
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleSubmit}
                  className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-6 sm:p-8 space-y-5"
                >
                  <div className="flex items-center gap-3 mb-1">
                    {React.createElement(dept.icon, {
                      className: `w-5 h-5 ${dept.color}`,
                    })}
                    <div>
                      <h2 className="text-[15px] font-semibold text-white">{dept.label}</h2>
                      <p className="text-[12px] text-white/40">{dept.description}</p>
                    </div>
                  </div>

                  {/* Error banner */}
                  {status === 'error' && (
                    <div className="flex items-center gap-2.5 rounded-lg bg-red-500/10 border border-red-400/20 px-4 py-3 text-sm text-red-300">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      {errorMsg}
                    </div>
                  )}

                  {/* Name + Email */}
                  <div className="grid sm:grid-cols-2 gap-4">
                    <Field label="Your name" required>
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Jane Smith"
                        required
                        maxLength={120}
                        className={inputClass}
                      />
                    </Field>
                    <Field label="Email address" required>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="jane@company.com"
                        required
                        className={inputClass}
                      />
                    </Field>
                  </div>

                  {/* Subject preset dropdown */}
                  <Field label="Subject" required>
                    <div className="relative">
                      <select
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        className={`${inputClass} appearance-none pr-10 cursor-pointer`}
                      >
                        <option value="" className="bg-[#1a2320]">
                          — Select a topic —
                        </option>
                        {presets.map((p) => (
                          <option key={p} value={p} className="bg-[#1a2320]">
                            {p}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
                    </div>
                  </Field>

                  {/* Custom subject when "Other" or nothing selected */}
                  {isCustomSubject && (
                    <Field label={subject === 'Other' ? 'Custom subject' : 'Or type your subject'} required={isCustomSubject}>
                      <input
                        type="text"
                        value={customSubject}
                        onChange={(e) => setCustomSubject(e.target.value)}
                        placeholder="Briefly describe your question"
                        maxLength={200}
                        required={isCustomSubject}
                        className={inputClass}
                      />
                    </Field>
                  )}

                  {/* Message */}
                  <Field label="Message" required>
                    <textarea
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Provide as much detail as possible — URL, error message, steps to reproduce, etc."
                      required
                      rows={6}
                      maxLength={4000}
                      className={`${inputClass} resize-y min-h-[120px]`}
                    />
                    <p className="mt-1.5 text-[11px] text-white/25 text-right">
                      {message.length}/4000
                    </p>
                  </Field>

                  {/* Routing notice */}
                  <div className="rounded-lg bg-white/[0.025] border border-white/[0.06] px-4 py-3 flex items-start gap-2.5">
                    <Mail className="w-3.5 h-3.5 mt-0.5 shrink-0 text-white/30" />
                    <p className="text-[12px] text-white/35">
                      This message will be routed to{' '}
                      <span className="text-white/55 font-medium">{dept.email}</span>. We reply
                      within 24 hours Mon–Fri.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={status === 'sending'}
                    className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#22ff6e] text-[#080c0a] font-semibold text-[14px] py-3.5 transition-all hover:bg-[#1fe060] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {status === 'sending' ? (
                      <>
                        <span className="h-4 w-4 border-2 border-[#080c0a]/30 border-t-[#080c0a] rounded-full animate-spin" />
                        Sending…
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        Send Message
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
    </div>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="block text-[11px] font-semibold uppercase tracking-widest text-white/45 mb-2">
        {label}
        {required && <span className="text-[#22ff6e] ml-0.5">*</span>}
      </label>
      {children}
    </div>
  );
}

const inputClass =
  'w-full rounded-lg bg-white/[0.04] border border-white/10 px-4 py-3 text-sm text-white placeholder:text-white/25 focus:outline-none focus:ring-2 focus:ring-[#22ff6e]/20 focus:border-[#22ff6e]/25 transition-all';
