'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ALL_API_KEY_SCOPES,
  API_KEY_PRESETS,
  API_KEY_SCOPE_META,
  ApiKeyListResponseSchema,
  CreateApiKeyResponseSchema,
  type ApiKeyScope,
  type ApiKeyView,
} from '@shabankyo/shared';
import { apiFetch } from '@/lib/api-client';
import { getPublicApiUrl } from '@/lib/env';

interface AdminApiKeysPanelProps {
  onFlash: (msg: string) => void;
  onError: (err: unknown) => void;
}

function getKeyStatus(key: ApiKeyView): { label: string; cls: string } {
  if (!key.active) return { label: 'REVOKED', cls: 'unpaid' };
  if (key.expiresAt && new Date(key.expiresAt).getTime() <= Date.now()) {
    return { label: 'EXPIRED', cls: 'unpaid' };
  }
  return { label: 'ACTIVE', cls: 'paid' };
}

export function AdminApiKeysPanel({ onFlash, onError }: AdminApiKeysPanelProps) {
  const [keys, setKeys] = useState<ApiKeyView[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyName, setKeyName] = useState('');
  const [scopes, setScopes] = useState<ApiKeyScope[]>([...API_KEY_PRESETS[0]!.scopes]);
  const [expiresInDays, setExpiresInDays] = useState<string>('90');
  const [submitting, setSubmitting] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState<{
    name: string;
    rawKey: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);

  const loadKeys = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/v1/admin/api-keys', {
        schema: ApiKeyListResponseSchema,
      });
      setKeys(res.keys);
    } catch (err) {
      onError(err);
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  const toggleScope = (scope: ApiKeyScope) => {
    setScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const applyPreset = (presetScopes: ApiKeyScope[], presetLabel: string) => {
    setScopes([...presetScopes]);
    if (!keyName.trim()) {
      setKeyName(presetLabel);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (scopes.length === 0) {
      onError(new Error('Please select at least one permission scope'));
      return;
    }
    setSubmitting(true);
    try {
      const created = await apiFetch('/api/v1/admin/api-keys', {
        method: 'POST',
        body: {
          name: keyName.trim(),
          scopes,
          expiresInDays: expiresInDays === 'never' ? null : Number(expiresInDays),
        },
        schema: CreateApiKeyResponseSchema,
      });
      setRevealedSecret({ name: created.apiKey.name, rawKey: created.rawKey });
      setKeyName('');
      setCopiedKey(false);
      setCopiedCurl(false);
      await loadKeys();
      onFlash(`Issued Till API key "${created.apiKey.name}"`);
    } catch (err) {
      onError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRotate = async (key: ApiKeyView) => {
    if (
      !window.confirm(
        `Rotate "${key.name}"? The existing key (${key.keyPrefix}…) will stop working immediately.`,
      )
    ) {
      return;
    }
    try {
      const rotated = await apiFetch(`/api/v1/admin/api-keys/${key.id}/rotate`, {
        method: 'POST',
        schema: CreateApiKeyResponseSchema,
      });
      setRevealedSecret({ name: rotated.apiKey.name, rawKey: rotated.rawKey });
      setCopiedKey(false);
      setCopiedCurl(false);
      await loadKeys();
      onFlash(`Rotated "${key.name}" — copy your new key now`);
    } catch (err) {
      onError(err);
    }
  };

  const handleRevoke = async (key: ApiKeyView) => {
    if (!window.confirm(`Revoke "${key.name}" (${key.keyPrefix}…)? Integrations using it will be blocked immediately.`)) {
      return;
    }
    try {
      await apiFetch(`/api/v1/admin/api-keys/${key.id}`, { method: 'DELETE' });
      await loadKeys();
      onFlash(`Revoked "${key.name}"`);
    } catch (err) {
      onError(err);
    }
  };

  const tenantHost =
    typeof window !== 'undefined' ? window.location.host : 'localhost:3000';
  const curlExample = revealedSecret
    ? `curl -H "Authorization: Bearer ${revealedSecret.rawKey}" -H "X-Tenant-Host: ${tenantHost}" "${getPublicApiUrl()}/api/v1/integrations/whoami"`
    : '';

  return (
    <div className="panel">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="h3" style={{ marginBottom: 4 }}>
            Till &amp; Partner API Keys
          </h3>
          <p className="text-[13px] text-stone max-w-[66ch]">
            Issue scoped API keys (<code>sbk_live_…</code>) for external tills/EPOS terminals,
            delivery aggregators, local print bridges, or accounting tools. Keys are hashed cleanly
            and never grant access to Admin staff, GDPR, or platform settings.
          </p>
        </div>
      </div>

      {/* 1-Click Integration Presets */}
      <div className="mb-4">
        <span className="tk-lbl">Quick scope presets</span>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {API_KEY_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.scopes, preset.label)}
              className="p-2.5 rounded-[4px] border border-line bg-canvas hover:border-ink text-left transition-colors"
            >
              <div className="text-[12.5px] font-semibold text-ink">{preset.label}</div>
              <div className="text-[11px] text-stone mt-0.5 leading-snug">
                {preset.description}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Create Key Form */}
      <form onSubmit={handleCreate} className="p-4 rounded-[6px] border border-line bg-canvas grid gap-3.5 mb-5">
        <div className="grid grid-cols-1 md:grid-cols-[1.5fr_1fr_auto] gap-3 items-end">
          <label className="field">
            <span>Integration / Terminal Name *</span>
            <input
              required
              minLength={2}
              maxLength={80}
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="e.g. Front Counter Till #2 or Deliverect"
            />
          </label>
          <label className="field">
            <span>Key Expiration</span>
            <select value={expiresInDays} onChange={(e) => setExpiresInDays(e.target.value)}>
              <option value="30">30 days</option>
              <option value="90">90 days (Recommended)</option>
              <option value="365">1 year</option>
              <option value="never">No expiry</option>
            </select>
          </label>
          <button type="submit" className="btn sm" style={{ height: 42 }} disabled={submitting}>
            {submitting ? 'Generating…' : '+ Generate API Key'}
          </button>
        </div>

        <div>
          <span className="tk-lbl">Allowed scopes ({scopes.length}/{ALL_API_KEY_SCOPES.length})</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {ALL_API_KEY_SCOPES.map((scope) => {
              const checked = scopes.includes(scope);
              const meta = API_KEY_SCOPE_META[scope];
              return (
                <label
                  key={scope}
                  className={`flex items-start gap-2.5 p-2.5 rounded-[4px] border cursor-pointer text-[12px] ${
                    checked ? 'bg-white border-crimson' : 'bg-white/60 border-line'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleScope(scope)}
                    className="mt-0.5 shrink-0"
                  />
                  <span>
                    <b className="block text-ink">
                      {meta.label}{' '}
                      <code className="text-[10.5px] font-normal text-stone">{scope}</code>
                    </b>
                    <span className="block text-[11px] text-stone leading-snug mt-0.5">
                      {meta.description}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      </form>

      {/* Shown-Once Secret Banner */}
      {revealedSecret && (
        <div className="p-4 mb-5 border border-ok bg-[#F2FBF4] rounded-[6px] grid gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <b className="text-[13.5px] text-ink">
                Copy your new API key for &ldquo;{revealedSecret.name}&rdquo;
              </b>
              <p className="text-[12px] text-stone">
                For security, this full secret is shown once and cannot be viewed again.
              </p>
            </div>
            <button
              type="button"
              className="mini"
              onClick={() => setRevealedSecret(null)}
            >
              Dismiss
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 bg-white p-2.5 rounded-[4px] border border-line">
            <code className="text-[12.5px] font-mono text-ink break-all flex-1">
              {revealedSecret.rawKey}
            </code>
            <button
              type="button"
              className="btn dark sm shrink-0"
              onClick={async () => {
                await navigator.clipboard.writeText(revealedSecret.rawKey);
                setCopiedKey(true);
                setTimeout(() => setCopiedKey(false), 1800);
              }}
            >
              {copiedKey ? 'Copied ✓' : 'Copy Key'}
            </button>
          </div>

          <div className="grid gap-1">
            <span className="text-[11px] font-semibold text-stone uppercase tracking-[0.06em]">
              Quick verification command (curl)
            </span>
            <div className="flex flex-wrap items-center gap-2 bg-white p-2 rounded-[4px] border border-line">
              <code className="text-[11.5px] font-mono text-stone break-all flex-1">
                {curlExample}
              </code>
              <button
                type="button"
                className="btn ghost sm shrink-0"
                onClick={async () => {
                  await navigator.clipboard.writeText(curlExample);
                  setCopiedCurl(true);
                  setTimeout(() => setCopiedCurl(false), 1800);
                }}
              >
                {copiedCurl ? 'Copied ✓' : 'Copy curl'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Existing Keys Table */}
      {loading ? (
        <p className="text-[13px] text-stone">Loading API keys…</p>
      ) : keys.length === 0 ? (
        <p className="text-[13px] text-stone">
          No API keys issued yet. Pick a preset above and click Generate API Key when a till or partner needs access.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="hist">
            <thead>
              <tr>
                <th>Integration</th>
                <th>Scopes</th>
                <th>Last Used</th>
                <th>Status</th>
                <th className="r">Actions</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => {
                const st = getKeyStatus(k);
                return (
                  <tr key={k.id}>
                    <td>
                      <b>{k.name}</b>
                      <code className="block text-[11px] text-stone font-mono mt-0.5">
                        {k.keyPrefix}••••••••
                      </code>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1 max-w-[340px]">
                        {k.scopes.map((sc) => (
                          <span
                            key={sc}
                            className="px-1.5 py-0.5 rounded-[3px] border border-line bg-canvas text-[10.5px] font-mono text-ink"
                          >
                            {sc}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="text-[12px] text-stone">
                      {k.lastUsedAt
                        ? new Date(k.lastUsedAt).toLocaleString('en-GB', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'Never used'}
                      {k.lastUsedIp && <span className="block text-[10.5px]">{k.lastUsedIp}</span>}
                    </td>
                    <td>
                      <span className={`pill ${st.cls}`}>{st.label}</span>
                      {k.expiresAt && (
                        <span className="block text-[10.5px] text-stone mt-0.5">
                          Exp {new Date(k.expiresAt).toLocaleDateString('en-GB')}
                        </span>
                      )}
                    </td>
                    <td className="r">
                      {k.active && (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            className="mini"
                            onClick={() => void handleRotate(k)}
                          >
                            Rotate
                          </button>
                          <button
                            type="button"
                            className="mini text-crimson"
                            onClick={() => void handleRevoke(k)}
                          >
                            Revoke
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
