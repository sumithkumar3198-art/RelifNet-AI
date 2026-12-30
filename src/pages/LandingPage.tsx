import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BrainCircuit,
  Compass,
  FileWarning,
  Globe2,
  MapPin,
  Mic,
  Radio,
  SlidersHorizontal,
  TrendingUp,
  Users,
  WifiOff,
} from 'lucide-react';
import { api } from '../services/api';
import { Modal } from '../components/ui/Primitives';

interface LandingPageProps {
  onNavigateDashboard: () => void;
  onNavigateReport: () => void;
  onNavigateAuth: (mode?: 'login' | 'register') => void;
}

const HERO_IMG = '/src/assets/images/hero_disaster_response_1798294818775.jpg';
const CONTROL_IMG = '/src/assets/images/command_control_center_1798294821993.jpg';
const MEDICAL_IMG = '/src/assets/images/relief_medical_camp_1798294819149.jpg';

export function LandingPage({
  onNavigateDashboard,
  onNavigateReport,
  onNavigateAuth,
}: LandingPageProps) {
  const [overview, setOverview] = useState<{
    demoMode: boolean;
    aiLiveAvailable: boolean;
    counts: {
      totalReports: number;
      activeIncidents: number;
      resolvedIncidents: number;
      availableResources: number;
      reliefCenters: number;
    };
  } | null>(null);
  const [infoModal, setInfoModal] = useState<'about' | 'contact' | 'privacy' | null>(null);

  useEffect(() => {
    api
      .getPublicOverview()
      .then((res) => setOverview(res))
      .catch(() => {
        // Non-blocking fallback for preview card
      });
  }, []);

  const counts = overview?.counts ?? {
    totalReports: 12,
    activeIncidents: 9,
    resolvedIncidents: 3,
    availableResources: 7,
    reliefCenters: 5,
  };

  return (
    <div className="min-h-screen bg-[#F1F8F2] text-[#1F2937]">
      {/* Strict 3-zone Top Bar */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-emerald-950/10">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-[#163B2B] whitespace-nowrap shrink-0"
          >
            ReliefNet AI
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#problem" className="hover:text-[#15803D] transition-colors whitespace-nowrap shrink-0">
              Challenge
            </a>
            <a href="#solution" className="hover:text-[#15803D] transition-colors whitespace-nowrap shrink-0">
              Intelligence
            </a>
            <a href="#features" className="hover:text-[#15803D] transition-colors whitespace-nowrap shrink-0">
              Platform
            </a>
            <a href="#workflow" className="hover:text-[#15803D] transition-colors whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#impact" className="hover:text-[#15803D] transition-colors whitespace-nowrap shrink-0">
              Safeguards
            </a>
          </nav>

          <button
            type="button"
            onClick={onNavigateDashboard}
            className="px-4 py-2 text-sm font-medium text-white bg-[#15803D] rounded-md hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0"
          >
            Open Command Centre
          </button>
        </div>
      </header>

      <main id="top">
        {/* Hero Section */}
        <section className="bg-[#163B2B] text-white">
          <div className="max-w-7xl mx-auto px-6 py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="lg:col-span-6 flex flex-col justify-center"
              >
                <p className="text-xs font-medium tracking-wide text-[#86EFAC] mb-4">
                  National Disaster Intelligence & Response Coordination Platform
                </p>
                <h1 className="text-[clamp(2.2rem,4vw,3.45rem)] leading-[1.08] font-bold tracking-tight text-white [text-wrap:balance]">
                  Beyond Response. Towards Intelligent Disaster Management.
                </h1>
                <p className="mt-4 text-base text-emerald-50/85 leading-relaxed max-w-xl">
                  Unified coordination for citizens, responders, NGOs, and authorities with AI briefings, simulation, and offline reporting.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={onNavigateDashboard}
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#163B2B] bg-[#86EFAC] rounded-md hover:bg-emerald-200 transition-colors whitespace-nowrap shrink-0"
                  >
                    Explore National Dashboard
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onNavigateReport}
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#EF4444] rounded-md hover:bg-[#DC2626] transition-colors whitespace-nowrap shrink-0"
                  >
                    <FileWarning className="w-4 h-4" />
                    Report an Emergency
                  </button>
                </div>

                <p className="mt-5 text-xs text-emerald-100/70 max-w-lg">
                  Demonstration environment with fictional data. All actions require human verification.
                </p>
              </motion.div>

              {/* Hero Command Preview */}
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                className="lg:col-span-6 flex flex-col"
              >
                <div className="relative h-full min-h-[340px] rounded-md overflow-hidden border border-white/15 bg-[#123023]">
                  <img
                    src={HERO_IMG}
                    alt="Aerial view of flood disaster staging tents and rescue boats"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#163B2B]/95 via-[#163B2B]/45 to-[#163B2B]/20" />

                  <div className="absolute top-4 left-4 right-4 flex items-center justify-between text-xs text-white/90">
                    <span className="font-medium">National Simulation Preview · 4-State Grid</span>
                    <span className="font-mono text-[11px] text-[#86EFAC]">DEMO MODE</span>
                  </div>

                  <div className="absolute inset-x-0 top-14 bottom-24 pointer-events-none">
                    <div className="absolute left-[18%] top-[34%] flex items-center gap-1.5 bg-[#163B2B]/90 border border-white/20 px-2.5 py-1 rounded text-[11px] font-medium text-white">
                      <span className="w-2 h-2 bg-[#EF4444] rounded-sm" aria-hidden="true" />
                      Telangana · Medical
                    </div>
                    <div className="absolute right-[16%] top-[24%] flex items-center gap-1.5 bg-[#163B2B]/90 border border-white/20 px-2.5 py-1 rounded text-[11px] font-medium text-white">
                      <span className="w-2 h-2 bg-[#F97316] rounded-sm" aria-hidden="true" />
                      Odisha · Cyclone Watch
                    </div>
                    <div className="absolute left-[44%] bottom-[16%] flex items-center gap-1.5 bg-[#163B2B]/90 border border-white/20 px-2.5 py-1 rounded text-[11px] font-medium text-white">
                      <span className="w-2 h-2 bg-[#86EFAC] rounded-sm" aria-hidden="true" />
                      Kerala · Landslide Team
                    </div>
                  </div>

                  <div className="absolute inset-x-4 bottom-4 grid grid-cols-4 gap-3 bg-[#163B2B]/92 backdrop-blur border border-white/15 rounded-md p-3.5">
                    <div>
                      <p className="text-[11px] text-emerald-100/75">Reports</p>
                      <p className="text-lg font-semibold font-mono tabular-nums text-white mt-0.5">
                        {counts.totalReports}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-emerald-100/75">Active</p>
                      <p className="text-lg font-semibold font-mono tabular-nums text-[#F97316] mt-0.5">
                        {counts.activeIncidents}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-emerald-100/75">Resolved</p>
                      <p className="text-lg font-semibold font-mono tabular-nums text-[#86EFAC] mt-0.5">
                        {counts.resolvedIncidents}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-emerald-100/75">Ready Units</p>
                      <p className="text-lg font-semibold font-mono tabular-nums text-white mt-0.5">
                        {counts.availableResources}
                      </p>
                    </div>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* Challenge Section */}
        <section id="problem" className="max-w-7xl mx-auto px-6 py-20">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-wide text-[#15803D]">01. The Challenge</p>
            <h2 className="text-3xl font-bold tracking-tight text-[#163B2B] mt-2 [text-wrap:balance]">
              Fragmented reports, blind supply gaps, and intermittent connectivity slow disaster relief
            </h2>
            <p className="text-[15px] text-slate-600 mt-2.5 leading-relaxed">
              Multi-state emergencies strain coordination with overlapping reports, shifting risks, and uneven resource visibility.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6 border-t border-emerald-950/15 pt-8">
            <div>
              <h3 className="text-base font-semibold text-[#163B2B]">Conflicting & duplicate inputs</h3>
              <p className="text-sm text-slate-600 mt-1.5 leading-snug">
                Duplicate reports are clustered and flagged for human review.
              </p>
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#163B2B]">Reactive resource allocation</h3>
              <p className="text-sm text-slate-600 mt-1.5 leading-snug">
                Shortage forecasting prevents inefficient dispatch during demand surges.
              </p>
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#163B2B]">Connectivity dropouts</h3>
              <p className="text-sm text-slate-600 mt-1.5 leading-snug">
                Offline queuing preserves urgent reports until networks return.
              </p>
            </div>
          </div>
        </section>

        {/* Solution Section */}
        <section id="solution" className="bg-white border-y border-emerald-950/10">
          <div className="max-w-7xl mx-auto px-6 py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
              <div className="lg:col-span-6">
                <div className="h-full min-h-[300px] rounded-md overflow-hidden border border-emerald-950/10 bg-emerald-50">
                  <img
                    src={CONTROL_IMG}
                    alt="Emergency operations analysts reviewing geospatial maps inside a modern control room"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-semibold tracking-wide text-[#15803D]">02. Grounded Intelligence</p>
                <h2 className="text-3xl font-bold tracking-tight text-[#163B2B] mt-2 [text-wrap:balance]">
                  Every briefing, forecast, and allocation plan traces back to verifiable operational data
                </h2>
                <p className="text-[15px] text-slate-600 mt-3 leading-relaxed">
                  All outputs reference recorded data only. Missing fields and fallback modes are stated plainly.
                </p>
                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div className="border-t border-emerald-950/15 pt-3">
                    <p className="font-semibold text-[#163B2B]">Conversational AI briefings</p>
                    <p className="text-slate-600 mt-1 text-[13px]">Query pending requests, shortages, and verified clusters.</p>
                  </div>
                  <div className="border-t border-emerald-950/15 pt-3">
                    <p className="font-semibold text-[#163B2B]">Auditable state transitions</p>
                    <p className="text-slate-600 mt-1 text-[13px]">Every administrative action logs prior and updated states.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Platform Capabilities Bento */}
        <section id="features" className="max-w-7xl mx-auto px-6 py-20">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
            <div>
              <p className="text-xs font-semibold tracking-wide text-[#15803D]">03. Platform Capabilities</p>
              <h2 className="text-3xl font-bold tracking-tight text-[#163B2B] mt-2">
                Twelve integrated modules for national disaster readiness
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateAuth('login')}
              className="text-sm font-semibold text-[#15803D] hover:text-[#166534] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              Try demo role accounts
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="bg-white border border-emerald-950/10 rounded-md p-6">
              <BrainCircuit className="w-5 h-5 text-[#15803D]" aria-hidden="true" />
              <h3 className="text-base font-semibold text-[#163B2B] mt-3">AI Command Centre</h3>
              <p className="text-[13px] text-slate-600 mt-1.5 leading-snug">
                Grounded briefings, pattern alerts, and shortage Q&A.
              </p>
            </div>

            <div className="bg-white border border-emerald-950/10 rounded-md p-6">
              <Globe2 className="w-5 h-5 text-[#15803D]" aria-hidden="true" />
              <h3 className="text-base font-semibold text-[#163B2B] mt-3">Disaster Digital Twin</h3>
              <p className="text-[13px] text-slate-600 mt-1.5 leading-snug">
                Simulate flood, cyclone, earthquake, and landslide impact.
              </p>
            </div>

            <div className="bg-white border border-emerald-950/10 rounded-md p-6">
              <SlidersHorizontal className="w-5 h-5 text-[#15803D]" aria-hidden="true" />
              <h3 className="text-base font-semibold text-[#163B2B] mt-3">Resource Optimisation</h3>
              <p className="text-[13px] text-slate-600 mt-1.5 leading-snug">
                Strategy-ranked allocation plans with human approval.
              </p>
            </div>

            <div className="bg-white border border-emerald-950/10 rounded-md p-6">
              <Mic className="w-5 h-5 text-[#15803D]" aria-hidden="true" />
              <h3 className="text-base font-semibold text-[#163B2B] mt-3">Multilingual Voice Assistant</h3>
              <p className="text-[13px] text-slate-600 mt-1.5 leading-snug">
                Voice reporting in English, Hindi, and Telugu.
              </p>
            </div>

            <div className="bg-white border border-emerald-950/10 rounded-md p-6">
              <TrendingUp className="w-5 h-5 text-[#15803D]" aria-hidden="true" />
              <h3 className="text-base font-semibold text-[#163B2B] mt-3">Predictive Analytics</h3>
              <p className="text-[13px] text-slate-600 mt-1.5 leading-snug">
                24, 48, and 72-hour trend forecasts with uncertainty bands.
              </p>
            </div>

            <div className="md:col-span-3 bg-[#163B2B] text-white rounded-md p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="max-w-2xl">
                <div className="flex flex-wrap items-center gap-4 text-[#86EFAC] text-xs font-medium">
                  <span className="inline-flex items-center gap-1.5">
                    <Radio className="w-4 h-4" aria-hidden="true" />
                    WebSocket Mission Control
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <WifiOff className="w-4 h-4" aria-hidden="true" />
                    Offline Emergency Queue
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-4 h-4" aria-hidden="true" />
                    Multi-State Geospatial Grid
                  </span>
                </div>
                <h3 className="text-lg font-semibold mt-2">
                  Built for field resilience across connected and disconnected emergency zones
                </h3>
                <p className="text-[13px] text-emerald-50/80 mt-1 leading-snug">
                  Offline reports queue locally and sync automatically once connectivity returns.
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateDashboard}
                className="px-5 py-2.5 text-sm font-semibold text-[#163B2B] bg-[#86EFAC] rounded-md hover:bg-emerald-200 transition-colors whitespace-nowrap shrink-0"
              >
                Launch Dashboard
              </button>
            </div>
          </div>
        </section>

        {/* Workflow */}
        <section id="workflow" className="bg-white border-y border-emerald-950/10">
          <div className="max-w-7xl mx-auto px-6 py-20">
            <p className="text-xs font-semibold tracking-wide text-[#15803D]">04. Operational Workflow</p>
            <h2 className="text-3xl font-bold tracking-tight text-[#163B2B] mt-2">
              From citizen voice note to verified field closure
            </h2>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-5 gap-6">
              {[
                { step: '01', title: 'Capture', desc: 'Text or voice intake, online or offline.' },
                { step: '02', title: 'Cluster', desc: 'Duplicates and conflicts flagged for review.' },
                { step: '03', title: 'Simulate', desc: 'Demand and zone impact modelling.' },
                { step: '04', title: 'Optimise', desc: 'Admin-approved resource assignments.' },
                { step: '05', title: 'Execute', desc: 'Live mission status tracking.' },
              ].map((item) => (
                <div key={item.step} className="border-t-2 border-[#15803D] pt-4">
                  <span className="font-mono text-xs text-[#166534]">{item.step}</span>
                  <h3 className="text-base font-semibold text-[#163B2B] mt-1">{item.title}</h3>
                  <p className="text-[13px] text-slate-600 mt-1 leading-snug">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Safeguards & Readiness */}
        <section id="impact" className="max-w-7xl mx-auto px-6 py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center">
              <p className="text-xs font-semibold tracking-wide text-[#15803D]">
                05. Transparency & Safeguards
              </p>
              <h2 className="text-3xl font-bold tracking-tight text-[#163B2B] mt-2 [text-wrap:balance]">
                Designed to assist disaster authorities — never to replace them
              </h2>
              <p className="text-sm text-slate-600 mt-2.5 max-w-xl leading-snug">
                Demo data, simulations, and AI outputs are clearly labelled and distinct from verified records.
              </p>

              <div className="mt-8 grid grid-cols-2 sm:grid-cols-3 gap-6 border-t border-emerald-950/15 pt-6">
                <div>
                  <p className="text-3xl font-bold font-mono tabular-nums text-[#163B2B]">4</p>
                  <p className="text-xs font-medium text-slate-600 mt-1">Simulated state grids</p>
                  <p className="text-[11px] text-slate-500">TS · AP · OD · KL</p>
                </div>
                <div>
                  <p className="text-3xl font-bold font-mono tabular-nums text-[#163B2B]">3</p>
                  <p className="text-xs font-medium text-slate-600 mt-1">Voice & NLP languages</p>
                  <p className="text-[11px] text-slate-500">English · Hindi · Telugu</p>
                </div>
                <div>
                  <p className="text-3xl font-bold font-mono tabular-nums text-[#163B2B]">100%</p>
                  <p className="text-xs font-medium text-slate-600 mt-1">Human-verified dispatch</p>
                  <p className="text-[11px] text-slate-500">Full audit history</p>
                </div>
              </div>

              <div className="mt-8 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={onNavigateReport}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#15803D] rounded-md hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0"
                >
                  <Compass className="w-4 h-4" />
                  Submit Test Report
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateAuth('register')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#163B2B] bg-white border border-emerald-950/20 rounded-md hover:bg-emerald-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Users className="w-4 h-4" />
                  Create Account
                </button>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="h-full min-h-[280px] rounded-md overflow-hidden border border-emerald-950/10 bg-emerald-50">
                <img
                  src={MEDICAL_IMG}
                  alt="Humanitarian volunteers organizing drinking water and medical supply kits in a relief centre"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-emerald-950/10">
        <div className="max-w-7xl mx-auto px-6 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div>
            <p className="text-base font-bold text-[#163B2B]">ReliefNet AI</p>
            <p className="text-xs text-slate-500 mt-1">
              Beyond Response. Towards Intelligent Disaster Management.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-sm text-slate-600">
            <button type="button" onClick={() => setInfoModal('about')} className="hover:text-[#15803D] transition-colors">
              About
            </button>
            <a href="#features" className="hover:text-[#15803D] transition-colors">
              Platform
            </a>
            <button type="button" onClick={() => setInfoModal('contact')} className="hover:text-[#15803D] transition-colors">
              Contact
            </button>
            <button type="button" onClick={() => setInfoModal('privacy')} className="hover:text-[#15803D] transition-colors">
              Privacy
            </button>
          </div>
        </div>
      </footer>

      <Modal
        open={infoModal === 'about'}
        title="About ReliefNet AI"
        subtitle="National Disaster Intelligence Demonstration Platform"
        onClose={() => setInfoModal(null)}
      >
        <p className="text-sm text-slate-600 leading-relaxed">
          A human-in-the-loop decision-support platform for disaster response coordination, briefings, simulation, and resource allocation.
        </p>
      </Modal>
      <Modal
        open={infoModal === 'contact'}
        title="Contact & Demonstration Walkthrough"
        subtitle="Role-based demonstration environment"
        onClose={() => setInfoModal(null)}
      >
        <div className="space-y-2 text-sm text-slate-600">
          <p>Use the role accounts on the sign-in screen to test each portal.</p>
          <p className="font-mono text-xs text-slate-500 pt-2">coordination@reliefnet.demo · National Simulation Grid</p>
        </div>
      </Modal>
      <Modal
        open={infoModal === 'privacy'}
        title="Privacy & Safety Safeguards"
        subtitle="Responsible disaster data handling"
        onClose={() => setInfoModal(null)}
      >
        <p className="text-sm text-slate-600 leading-relaxed">
          All Demonstration Mode records are fictional. Passwords are hashed, sessions remain in memory, and tracking requires explicit consent.
        </p>
      </Modal>
    </div>
  );
}
