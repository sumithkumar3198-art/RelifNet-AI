import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, ShieldAlert, UserPlus } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type { DemoAccountInfo, SupportedLanguage, UserRole } from '../types/domain';
import { REGION_OPTIONS } from '../utils/format';

interface AuthPageProps {
  initialMode?: 'login' | 'register';
  onSuccess: () => void;
  onBackHome: () => void;
}

export function AuthPage({ initialMode = 'login', onSuccess, onBackHome }: AuthPageProps) {
  const { login, register, pushToast } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccountInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Exclude<UserRole, 'admin'>>('citizen');
  const [organization, setOrganization] = useState('');
  const [region, setRegion] = useState('Central Hyderabad');
  const [preferredLanguage, setPreferredLanguage] = useState<SupportedLanguage>('en');

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    api
      .getDemoAccounts()
      .then((res) => setDemoAccounts(res.accounts))
      .catch(() => {
        // Non-blocking
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const user = await login(email, password);
        pushToast(`Signed in as ${user.name} (${user.role})`, 'success');
      } else {
        const user = await register({
          name,
          email,
          password,
          role,
          organization,
          region,
          preferredLanguage,
        });
        pushToast(`Account created for ${user.name}`, 'success');
      }
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoQuickSignIn = async (acct: DemoAccountInfo) => {
    setError(null);
    setEmail(acct.email);
    setPassword(acct.demoPasscode);
    setLoading(true);
    try {
      const user = await login(acct.email, acct.demoPasscode);
      pushToast(`Demo session started: ${user.name} (${acct.label})`, 'success');
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start demo session.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] flex flex-col">
      <div className="bg-white border-b border-slate-200 px-6 h-16 flex items-center justify-between">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#101B2D] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          ReliefNet AI
        </button>
        <span className="text-xs font-mono text-amber-700">DEMONSTRATION ENVIRONMENT</span>
      </div>

      <div className="flex-1 max-w-6xl w-full mx-auto px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Auth Form Card */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-6">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 py-2 text-xs font-semibold rounded transition-colors ${
                mode === 'login' ? 'bg-white text-[#101B2D] shadow-sm' : 'text-slate-600 hover:text-[#101B2D]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 py-2 text-xs font-semibold rounded transition-colors ${
                mode === 'register' ? 'bg-white text-[#101B2D] shadow-sm' : 'text-slate-600 hover:text-[#101B2D]'
              }`}
            >
              Create Account
            </button>
          </div>

          <h1 className="text-xl font-bold text-[#101B2D]">
            {mode === 'login' ? 'Access the Operations Platform' : 'Register for ReliefNet AI'}
          </h1>
          <p className="text-[13px] text-slate-600 mt-1">
            {mode === 'login'
              ? 'Sign in or select a demo role.'
              : 'Admin access is assigned internally.'}
          </p>

          {error && (
            <div className="mt-4 flex items-start gap-2 p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30 focus:border-[#3B82F6]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value as Exclude<UserRole, 'admin'>)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30 focus:border-[#3B82F6]"
                    >
                      <option value="citizen">Citizen</option>
                      <option value="responder">Emergency Responder</option>
                      <option value="ngo">NGO / Relief Org</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Language</label>
                    <select
                      value={preferredLanguage}
                      onChange={(e) => setPreferredLanguage(e.target.value as SupportedLanguage)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30 focus:border-[#3B82F6]"
                    >
                      <option value="en">English</option>
                      <option value="hi">Hindi (हिन्दी)</option>
                      <option value="te">Telugu (తెలుగు)</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Region</label>
                    <select
                      value={region}
                      onChange={(e) => setRegion(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30 focus:border-[#3B82F6]"
                    >
                      {REGION_OPTIONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Organisation</label>
                    <input
                      type="text"
                      value={organization}
                      onChange={(e) => setOrganization(e.target.value)}
                      placeholder="Optional"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30 focus:border-[#3B82F6]"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@reliefnet.demo"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30 focus:border-[#3B82F6]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
              <input
                type="password"
                required
                minLength={mode === 'register' ? 6 : 4}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30 focus:border-[#3B82F6]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-[#101B2D] rounded-md hover:bg-[#172B4D] disabled:opacity-60 transition-colors"
            >
              {mode === 'login' ? <KeyRound className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
              {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
        </div>

        {/* Demo Accounts Panel */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-[#101B2D]">Hackathon Demonstration Accounts</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Pre-configured sample profiles for all four roles.
              </p>
            </div>
            <span className="text-[11px] font-mono text-amber-700">DEMO MODE ONLY</span>
          </div>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {demoAccounts.map((acct) => (
              <div
                key={acct.email}
                className="border border-slate-200 rounded-md p-4 flex flex-col justify-between bg-[#F5F7FA]/60"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#172B4D]">{acct.label}</span>
                    <span className="text-[11px] font-mono text-slate-500">{acct.role}</span>
                  </div>
                  <p className="text-sm font-semibold text-[#101B2D] mt-1.5">{acct.name}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{acct.organization}</p>
                  <p className="text-xs text-slate-600 mt-2.5 leading-relaxed">{acct.description}</p>
                  <p className="text-[11px] font-mono text-slate-500 mt-3 truncate">{acct.email}</p>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoQuickSignIn(acct)}
                  className="mt-4 w-full py-2 px-3 text-xs font-semibold text-white bg-[#172B4D] rounded-md hover:bg-[#101B2D] disabled:opacity-60 transition-colors"
                >
                  Enter as {acct.label}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
