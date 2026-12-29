'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  CreateServiceCallResponseSchema,
  SERVICE_CALL_REASON_META,
  ServiceCallReasonSchema,
  ServiceCallViewSchema,
  type PublicTable,
  type ServiceCallReason,
  type ServiceCallView,
} from '@shabankyo/shared';
import { z } from 'zod';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { Icon } from './Icon';

const CallStatusSchema = z.object({ call: ServiceCallViewSchema });
const STORAGE_CALL_ID_KEY = 'sbk_active_service_call_v1';

interface CallStaffSheetProps {
  open: boolean;
  onClose: () => void;
  tableNumber: number | null;
  qrSig?: string | null;
  tables?: PublicTable[];
}

export function CallStaffSheet({
  open,
  onClose,
  tableNumber,
  qrSig = null,
  tables = [],
}: CallStaffSheetProps) {
  const [selectedTable, setSelectedTable] = useState<string>(
    tableNumber != null ? String(tableNumber) : '',
  );
  const [reason, setReason] = useState<ServiceCallReason>('WAITER');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeCall, setActiveCall] = useState<ServiceCallView | null>(null);
  const [deduplicatedNote, setDeduplicatedNote] = useState(false);

  useEffect(() => {
    if (tableNumber != null) {
      setSelectedTable(String(tableNumber));
    }
  }, [tableNumber]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (typeof window === 'undefined') return;
    const savedId = window.sessionStorage.getItem(STORAGE_CALL_ID_KEY);
    if (!savedId) return;

    apiFetch(`/api/v1/service-calls/${encodeURIComponent(savedId)}/status`, {
      schema: CallStatusSchema,
    })
      .then((res) => {
        if (res.call.status === 'RESOLVED') {
          window.sessionStorage.removeItem(STORAGE_CALL_ID_KEY);
          setActiveCall(null);
        } else {
          setActiveCall(res.call);
        }
      })
      .catch(() => {
        window.sessionStorage.removeItem(STORAGE_CALL_ID_KEY);
      });
  }, [open]);

  useEffect(() => {
    if (!open || !activeCall || activeCall.status === 'RESOLVED') return;
    const timer = window.setInterval(() => {
      void apiFetch(`/api/v1/service-calls/${encodeURIComponent(activeCall.id)}/status`, {
        schema: CallStatusSchema,
      })
        .then((res) => {
          setActiveCall(res.call);
          if (res.call.status === 'RESOLVED' && typeof window !== 'undefined') {
            window.sessionStorage.removeItem(STORAGE_CALL_ID_KEY);
          }
        })
        .catch(() => null);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [open, activeCall]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setDeduplicatedNote(false);

    const parsedTable = Number(selectedTable);
    if (!Number.isInteger(parsedTable) || parsedTable < 1) {
      setError('Please select your table number first.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/v1/service-calls', {
        method: 'POST',
        body: {
          tableNumber: parsedTable,
          ...(qrSig && tableNumber === parsedTable ? { qrSig } : {}),
          reason,
          ...(note.trim() ? { note: note.trim() } : {}),
        },
        schema: CreateServiceCallResponseSchema,
      });
      setActiveCall(res.call);
      setDeduplicatedNote(res.deduplicated);
      setNote('');
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(STORAGE_CALL_ID_KEY, res.call.id);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not reach restaurant team. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetForNewCall = () => {
    setActiveCall(null);
    setDeduplicatedNote(false);
    setError(null);
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(STORAGE_CALL_ID_KEY);
    }
  };

  const reasons = ServiceCallReasonSchema.options;

  return (
    <div className={`ov ${open ? 'open' : ''}`} aria-hidden={!open}>
      <div className="ov-bg" onClick={onClose} />
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="callStaffTitle">
        <div className="ov-head">
          <h2 id="callStaffTitle">Call Staff · Service Bell</h2>
          <button type="button" className="xbtn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>

        <div className="ov-body">
          {activeCall ? (
            <div className="call-status-card">
              <div className="call-status-head">
                <span className="pill unpaid">Table {activeCall.tableNumber}</span>
                <span
                  className={`pill ${
                    activeCall.status === 'RESOLVED'
                      ? 'paid'
                      : activeCall.status === 'ACKNOWLEDGED'
                        ? 'paid'
                        : 'unpaid'
                  }`}
                >
                  {activeCall.status === 'OPEN'
                    ? 'Staff Notified'
                    : activeCall.status === 'ACKNOWLEDGED'
                      ? `On the way${activeCall.acknowledgedByName ? ` · ${activeCall.acknowledgedByName}` : ''}`
                      : 'Completed'}
                </span>
              </div>

              <h3 className="h3 mt-2">{SERVICE_CALL_REASON_META[activeCall.reason].label}</h3>
              {activeCall.note && (
                <p className="text-[13px] text-stone mt-1">“{activeCall.note}”</p>
              )}

              {deduplicatedNote && (
                <p className="text-[12.5px] font-semibold text-res mt-2">
                  Your table already has an active request — our team sees it and will be right with
                  you.
                </p>
              )}

              <p className="text-[12.5px] text-stone mt-3">
                {activeCall.status === 'OPEN'
                  ? 'A chime has sounded on our waiter & till screens.'
                  : activeCall.status === 'ACKNOWLEDGED'
                    ? 'A team member has accepted your request and is heading to your table.'
                    : 'Your request has been marked complete.'}
              </p>

              <div className="mt-4 flex gap-2">
                <button type="button" className="btn sm ghost" onClick={resetForNewCall}>
                  New Request
                </button>
                <button type="button" className="btn sm" onClick={onClose}>
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-4">
              {tableNumber != null ? (
                <div className="selrow">
                  <span>Your table</span>
                  <b>Table {tableNumber}</b>
                </div>
              ) : tables.length > 0 ? (
                <label className="field">
                  <span>Table number *</span>
                  <select
                    required
                    value={selectedTable}
                    onChange={(e) => setSelectedTable(e.target.value)}
                  >
                    <option value="">Select your table</option>
                    {tables.map((tb) => (
                      <option key={tb.id} value={tb.tableNumber}>
                        Table {tb.tableNumber} ({tb.zoneName})
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="field">
                  <span>Table number *</span>
                  <input
                    required
                    type="number"
                    min={1}
                    max={999}
                    inputMode="numeric"
                    value={selectedTable}
                    onChange={(e) => setSelectedTable(e.target.value)}
                    placeholder="e.g. 5"
                  />
                </label>
              )}

              <div>
                <span className="block text-[12px] font-bold uppercase tracking-[0.12em] text-stone mb-2">
                  How can we help?
                </span>
                <div className="call-reasons">
                  {reasons.map((key) => {
                    const meta = SERVICE_CALL_REASON_META[key];
                    const active = reason === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setReason(key)}
                        className={`call-reason-btn ${active ? 'active' : ''}`}
                      >
                        <b>{meta.label}</b>
                        <small>{meta.description}</small>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="field">
                <span>Short note (optional)</span>
                <input
                  type="text"
                  maxLength={160}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Card machine please, or extra chopsticks"
                />
              </label>

              {error && <p className="err">{error}</p>}

              <button type="submit" className="btn block" disabled={submitting}>
                {submitting
                  ? 'Alerting staff…'
                  : `Send Request · ${SERVICE_CALL_REASON_META[reason].label}`}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
