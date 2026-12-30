import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  FastForward,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type { Incident, SimulationParams, SimulationState } from '../types/domain';
import { IncidentMapView } from '../components/maps/IncidentMapView';
import { PageHeader, PriorityLabel, StatMetric } from '../components/ui/Primitives';

interface RegionOption {
  key: string;
  label: string;
  stateName: string;
  districtName: string;
  centerLat: number;
  centerLng: number;
}

export function DigitalTwinPage() {
  const { pushToast, subscribeWS } = useAuth();
  const [regions, setRegions] = useState<RegionOption[]>([]);
  const [simulation, setSimulation] = useState<SimulationState | null>(null);
  const [simIncidents, setSimIncidents] = useState<Incident[]>([]);
  const [busy, setBusy] = useState(false);

  const [params, setParams] = useState<SimulationParams>({
    regionKey: 'hyderabad_musi',
    disasterType: 'Flood',
    severityLevel: 3,
    populationExposure: 45,
    durationHours: 24,
    incidentCount: 5,
  });

  const loadSimulation = useCallback(async () => {
    try {
      const res = await api.getSimulation();
      setRegions(res.regions);
      setSimulation(res.simulation);
      setSimIncidents(res.simulatedIncidents);
      if (res.simulation) {
        setParams(res.simulation.params);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to load simulation state.', 'error');
    }
  }, [pushToast]);

  useEffect(() => {
    void loadSimulation();
  }, [loadSimulation]);

  useEffect(() => {
    return subscribeWS((msg) => {
      if (msg.type === 'simulation:updated') {
        void loadSimulation();
      }
    });
  }, [loadSimulation, subscribeWS]);

  const handleStart = async () => {
    setBusy(true);
    try {
      const res = await api.startSimulation(params);
      setSimulation(res.simulation);
      setSimIncidents(res.simulatedIncidents);
      pushToast(`Simulation started: ${res.simulation.params.disasterType} in ${res.simulation.regionLabel}.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not start simulation.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStep = async () => {
    if (!simulation) return;
    setBusy(true);
    try {
      const res = await api.stepSimulation();
      setSimulation(res.simulation);
      setSimIncidents(res.simulatedIncidents);
      pushToast(`Simulation advanced to step ${res.simulation.step}/${res.simulation.maxSteps}.`, 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not advance simulation.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePause = async () => {
    if (!simulation) return;
    const next = simulation.status === 'paused' ? 'running' : 'paused';
    try {
      const res = await api.updateSimulationStatus(next);
      setSimulation(res.simulation);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Status toggle failed.', 'error');
    }
  };

  const handleReset = async () => {
    setBusy(true);
    try {
      await api.resetSimulation();
      setSimulation(null);
      setSimIncidents([]);
      pushToast('Simulation cleared. Synthetic incidents removed.', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Reset failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Disaster Digital Twin"
        subtitle="Scenario simulation for hazard zones, infrastructure risk, and demand."
      />

      <div className="px-4 py-3 rounded-md bg-orange-50 border border-orange-200 text-xs text-[#C2410C] flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong>DEMONSTRATION SIMULATION:</strong> Scenarios generate synthetic zones and incidents marked <span className="font-mono">SIMULATED</span>. They never trigger real emergency dispatch.
        </span>
        <span className="font-mono font-semibold">
          {simulation ? `STATUS: ${simulation.status.toUpperCase()} · STEP ${simulation.step}/${simulation.maxSteps}` : 'IDLE'}
        </span>
      </div>

      {/* Controls */}
      <div className="bg-white border border-emerald-950/10 rounded-md p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
          <label className="text-xs font-medium text-slate-600 lg:col-span-2">
            Geographical Region
            <select
              value={params.regionKey}
              onChange={(e) => setParams((p) => ({ ...p, regionKey: e.target.value }))}
              className="mt-1 w-full text-xs bg-[#F1F8F2] border border-emerald-950/15 rounded-md px-3 py-2 text-[#1F2937]"
            >
              {regions.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label} ({r.stateName})
                </option>
              ))}
            </select>
          </label>

          <label className="text-xs font-medium text-slate-600">
            Disaster Scenario
            <select
              value={params.disasterType}
              onChange={(e) =>
                setParams((p) => ({
                  ...p,
                  disasterType: e.target.value as SimulationParams['disasterType'],
                }))
              }
              className="mt-1 w-full text-xs bg-[#F1F8F2] border border-emerald-950/15 rounded-md px-3 py-2 text-[#1F2937]"
            >
              <option value="Flood">Flood</option>
              <option value="Cyclone">Cyclone</option>
              <option value="Earthquake">Earthquake</option>
              <option value="Landslide">Landslide</option>
            </select>
          </label>

          <label className="text-xs font-medium text-slate-600">
            Severity (1–5): <span className="font-mono text-[#15803D]">{params.severityLevel}</span>
            <input
              type="range"
              min={1}
              max={5}
              value={params.severityLevel}
              onChange={(e) => setParams((p) => ({ ...p, severityLevel: Number(e.target.value) }))}
              className="mt-2 w-full accent-[#15803D]"
            />
          </label>

          <label className="text-xs font-medium text-slate-600">
            Exposure (k): <span className="font-mono text-[#15803D]">{params.populationExposure}k</span>
            <input
              type="range"
              min={10}
              max={200}
              step={5}
              value={params.populationExposure}
              onChange={(e) =>
                setParams((p) => ({ ...p, populationExposure: Number(e.target.value) }))
              }
              className="mt-2 w-full accent-[#15803D]"
            />
          </label>

          <label className="text-xs font-medium text-slate-600">
            Seed Incidents: <span className="font-mono text-[#15803D]">{params.incidentCount}</span>
            <input
              type="range"
              min={3}
              max={10}
              value={params.incidentCount}
              onChange={(e) => setParams((p) => ({ ...p, incidentCount: Number(e.target.value) }))}
              className="mt-2 w-full accent-[#15803D]"
            />
          </label>
        </div>

        <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleStart}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5" />
            {simulation ? 'Restart Scenario' : 'Start Simulation'}
          </button>
          <button
            type="button"
            onClick={handleStep}
            disabled={busy || !simulation || simulation.status === 'completed'}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#163B2B] bg-[#86EFAC] hover:bg-emerald-200 rounded-md disabled:opacity-50"
          >
            <FastForward className="w-3.5 h-3.5" />
            Step Forward
          </button>
          <button
            type="button"
            onClick={handleTogglePause}
            disabled={busy || !simulation || simulation.status === 'completed'}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#163B2B] bg-white border border-emerald-950/20 hover:bg-emerald-50 rounded-md disabled:opacity-50"
          >
            {simulation?.status === 'paused' ? (
              <>
                <Play className="w-3.5 h-3.5" /> Resume
              </>
            ) : (
              <>
                <Pause className="w-3.5 h-3.5" /> Pause
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleReset}
            disabled={busy || !simulation}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#B91C1C] bg-white border border-red-200 hover:bg-red-50 rounded-md disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* KPI Summary */}
      {simulation && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatMetric label="Synthetic Incidents" value={simIncidents.length} tone="danger" />
          <StatMetric
            label="Affected Zones"
            value={simulation.affectedZones.length}
            tone="warning"
            sublabel={simulation.regionLabel}
          />
          <StatMetric
            label="Peak Demand Units"
            value={simulation.resourceDemand.reduce((acc, r) => acc + r.estimatedUnits, 0)}
            sublabel="Estimated total supply"
          />
          <StatMetric
            label="Infra At Risk"
            value={
              simulation.infrastructureImpacts.filter((i) => i.estimatedStatus !== 'Monitoring')
                .length
            }
            tone="warning"
            sublabel={`of ${simulation.infrastructureImpacts.length} critical assets`}
          />
        </div>
      )}

      {/* Map + Trends */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-emerald-950/10 rounded-md overflow-hidden">
          <div className="px-5 py-3.5 border-b border-emerald-950/10 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#163B2B]">
              Simulated Hazard Zones & Synthetic Markers
            </h2>
            <span className="text-[11px] font-mono text-slate-500">
              {simulation ? `${simulation.stateName} · ${simulation.districtName}` : 'Select scenario'}
            </span>
          </div>
          <IncidentMapView
            incidents={simIncidents}
            reliefCenters={[]}
            resources={[]}
            affectedZones={simulation?.affectedZones || []}
            heightClass="h-[360px]"
            showIncidents
            showZones
            showCenters={false}
            showResources={false}
          />
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-emerald-950/10 rounded-md p-5">
            <h2 className="text-sm font-semibold text-[#163B2B] flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#15803D]" />
              Scenario Progression Trend
            </h2>
            <div className="h-[160px] mt-3">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={simulation?.trendSeries || []}>
                  <XAxis dataKey="hour" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} allowDecimals={false} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="cumulativeIncidents"
                    name="Simulated Incidents"
                    stroke="#15803D"
                    fill="#86EFAC"
                    fillOpacity={0.45}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white border border-emerald-950/10 rounded-md p-5">
            <h2 className="text-sm font-semibold text-[#163B2B]">Estimated Resource Demand</h2>
            <div className="h-[160px] mt-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={(simulation?.resourceDemand || []).map((d) => ({
                    name: d.category.replace(' Supplies', '').replace(' Teams', ''),
                    units: d.estimatedUnits,
                  }))}
                  margin={{ left: -16, right: 8 }}
                >
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="units" fill="#163B2B" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Infrastructure Impact & Synthetic Incident List */}
      {simulation && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-emerald-950/10 rounded-md p-5">
            <h2 className="text-sm font-semibold text-[#163B2B] flex items-center gap-2 mb-3">
              <Building2 className="w-4 h-4 text-[#15803D]" />
              Estimated Infrastructure Impacts
            </h2>
            <div className="divide-y divide-slate-100">
              {simulation.infrastructureImpacts.map((inf) => (
                <div key={inf.name} className="py-2.5 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#1F2937]">{inf.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {inf.type} · {inf.note}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-semibold whitespace-nowrap ${
                      inf.estimatedStatus === 'Disrupted'
                        ? 'text-[#B91C1C]'
                        : inf.estimatedStatus === 'At Risk'
                          ? 'text-[#C2410C]'
                          : 'text-[#15803D]'
                    }`}
                  >
                    {inf.estimatedStatus}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-emerald-950/10 rounded-md p-5">
            <h2 className="text-sm font-semibold text-[#163B2B] mb-3">
              Generated Synthetic Incident Reports ({simIncidents.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#F1F8F2] border-b border-emerald-950/10 text-slate-600">
                    <th className="py-2 px-3">ID</th>
                    <th className="py-2 px-3">Synthetic Report</th>
                    <th className="py-2 px-3">Category</th>
                    <th className="py-2 px-3">Priority</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {simIncidents.map((inc) => (
                    <tr key={inc.id}>
                      <td className="py-2.5 px-3 font-mono text-slate-500">{inc.id}</td>
                      <td className="py-2.5 px-3 font-medium text-[#1F2937]">{inc.title}</td>
                      <td className="py-2.5 px-3 text-slate-600">{inc.category}</td>
                      <td className="py-2.5 px-3">
                        <PriorityLabel priority={inc.priorityRecommendation} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
