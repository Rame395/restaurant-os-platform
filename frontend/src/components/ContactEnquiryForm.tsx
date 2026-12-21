'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { CreateContactEnquiryResponseSchema } from '@shabankyo/shared';
import { apiFetch, ApiClientError } from '@/lib/api-client';

export function ContactEnquiryForm() {
  const t = useTranslations();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSent(false);

    if (!name.trim() || !/^\S+@\S+\.\S+$/.test(email.trim()) || !message.trim()) {
      setError(t('err_enq'));
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch('/api/v1/contact', {
        method: 'POST',
        body: {
          name: name.trim(),
          email: email.trim(),
          subject: subject.trim() || undefined,
          message: message.trim(),
        },
        schema: CreateContactEnquiryResponseSchema,
      });
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t('err_enq'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="panel form" onSubmit={(e) => void handleSubmit(e)} noValidate>
      <h2 className="h3">{t('h_enquiry')}</h2>
      <div className="grid2">
        <label className="field">
          <span>{t('name')}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </label>
        <label className="field">
          <span>{t('email')}</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
        </label>
      </div>
      <label className="field">
        <span>{t('subject')}</span>
        <input value={subject} onChange={(e) => setSubject(e.target.value)} />
      </label>
      <label className="field">
        <span>{t('message')}</span>
        <textarea
          style={{ minHeight: 150 }}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
      </label>
      {error && <p className="err">{error}</p>}
      {sent && <p className="okmsg">{t('sent_ok')}</p>}
      <button className="btn block" type="submit" disabled={submitting}>
        {t('send')}
      </button>
    </form>
  );
}
