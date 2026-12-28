import React, { useState } from 'react';
import { KeyRound, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { EnvironmentProfile } from '@shared/types';

interface Props {
  projectId: string;
  environments: EnvironmentProfile[];
  onRefresh: () => Promise<void>;
}

export const EnvironmentsPanel: React.FC<Props> = ({ projectId, environments, onRefresh }) => {
  const [name, setName] = useState('Staging');
  const [baseUrl, setBaseUrl] = useState('https://staging.example.com');
  const [varKey, setVarKey] = useState('tenantId');
  const [varVal, setVarVal] = useState('acme-01');
  const [secretKey, setSecretKey] = useState('apiSecret');
  const [secretVal, setSecretVal] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await window.loadpulse.saveEnvironment({
      id: '',
      projectId,
      name,
      baseUrl,
      variables: varKey ? { [varKey]: varVal } : {},
      plainSecrets: secretKey && secretVal ? { [secretKey]: secretVal } : undefined,
      createdAt: new Date().toISOString(),
    });
    setSecretVal('');
    await onRefresh();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <form
        onSubmit={handleCreate}
        className="lg:col-span-5 rounded-xl border border-slate-800 bg-surface-900 p-4 space-y-3 text-xs"
      >
        <h2 className="text-sm font-semibold text-white flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-indigo-400" />
          New Environment Profile & Encrypted Secrets
        </h2>
        <p className="text-slate-400">
          Secrets are encrypted locally using AES-256-GCM before being persisted to SQLite.
        </p>

        <label className="block space-y-1">
          <span className="text-slate-400">Environment Name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-slate-100"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-slate-400">Base URL Override</span>
          <input
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-slate-100"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <input
            value={varKey}
            onChange={(e) => setVarKey(e.target.value)}
            placeholder="Variable key"
            className="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-slate-100"
          />
          <input
            value={varVal}
            onChange={(e) => setVarVal(e.target.value)}
            placeholder="Variable value"
            className="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-slate-100"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input
            value={secretKey}
            onChange={(e) => setSecretKey(e.target.value)}
            placeholder="Secret key"
            className="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-slate-100"
          />
          <input
            type="password"
            value={secretVal}
            onChange={(e) => setSecretVal(e.target.value)}
            placeholder="Secret value (encrypted)"
            className="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-slate-100"
          />
        </div>

        <button
          type="submit"
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-2 font-semibold text-white"
        >
          <Plus className="h-3.5 w-3.5" /> Save Environment
        </button>
      </form>

      <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-surface-900 p-4 space-y-3">
        <h3 className="text-sm font-semibold text-white">Saved Environments ({environments.length})</h3>
        {environments.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center">No environment overrides configured.</p>
        ) : (
          <div className="space-y-2.5">
            {environments.map((env) => (
              <div key={env.id} className="rounded-lg border border-slate-800 bg-surface-950 p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-white text-sm">{env.name}</span>
                    <span className="ml-2 text-indigo-300 font-mono">{env.baseUrl}</span>
                  </div>
                  <button
                    onClick={async () => {
                      await window.loadpulse.deleteEnvironment(env.id);
                      await onRefresh();
                    }}
                    className="text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="text-slate-400">
                  Variables: {Object.entries(env.variables).map(([k, v]) => `${k}=${v}`).join(', ') || 'None'}
                </div>
                <div className="flex items-center gap-1.5 text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Encrypted Secrets:{' '}
                  {env.secrets.map((s) => `${s.key} (${s.maskedPreview})`).join(', ') || 'None'}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
