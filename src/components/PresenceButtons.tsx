import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { useMinistry } from '../context/MinistryContext';
import { STATUS_LABELS } from '../lib/presence';
import type { Assignment, AssignmentStatus } from '../types';
import { FormError } from './ui';
import './presence.css';

/**
 * Lets the person answer every function they have in one service at once.
 * Once confirmed only the answer stays, with a small way out; a past service shows just the answer.
 */
export default function PresenceButtons({
  assignments,
  tone = 'light',
  past = false,
}: {
  assignments: Assignment[];
  tone?: 'light' | 'dark';
  past?: boolean;
}) {
  const { respondAssignment, busy } = useMinistry();
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!assignments.length) return null;
  const status: AssignmentStatus = assignments[0].status ?? 'pending';
  async function answer(next: AssignmentStatus, reason = '') {
    setSaving(true);
    setError(null);
    try {
      for (const assignment of assignments) await respondAssignment(assignment.id, next, reason);
      setDeclining(false);
      setNote('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível enviar sua resposta.');
    } finally {
      setSaving(false);
    }
  }
  const disabled = saving || busy;
  return (
    <div className={`presence presence-${tone}`} role="group" aria-label="Sua presença neste culto">
      <span className={`presence-status presence-${status}`}>
        {status === 'confirmed' ? <Check size={14} /> : status === 'declined' ? <X size={14} /> : null}
        {STATUS_LABELS[status]}
      </span>
      {!past && status === 'pending' && assignments.some(item => item.rescheduled) && (
        <small className="presence-note">A data ou o horário deste culto mudou. Confirme de novo.</small>
      )}
      {!declining && !past && status === 'confirmed' && (
        <button type="button" className="presence-change" disabled={disabled} onClick={() => setDeclining(true)}>
          Não vou mais poder
        </button>
      )}
      {!declining && !past && status !== 'confirmed' && (
        <div className="presence-actions">
          <button type="button" className="button button-primary" disabled={disabled} onClick={() => void answer('confirmed')}>
            <Check size={15} />
            Confirmar presença
          </button>
          <button type="button" className="button button-secondary" disabled={disabled} onClick={() => setDeclining(true)}>
            <X size={15} />
            {status === 'declined' ? 'Mudar motivo' : 'Não poderei'}
          </button>
        </div>
      )}
      {declining && (
        <form
          className="presence-decline"
          onSubmit={event => {
            event.preventDefault();
            void answer('declined', note);
          }}
        >
          <label className="field">
            Motivo <span className="muted">(opcional)</span>
            <input value={note} maxLength={300} onChange={event => setNote(event.target.value)} placeholder="Ex.: viagem, trabalho" />
          </label>
          <div className="presence-actions">
            <button className="button button-primary" disabled={disabled}>
              Avisar que não poderei
            </button>
            <button type="button" className="button button-ghost" disabled={disabled} onClick={() => setDeclining(false)}>
              Cancelar
            </button>
          </div>
        </form>
      )}
      {status === 'declined' && assignments[0].statusNote && !declining && (
        <small className="presence-note">Motivo: {assignments[0].statusNote}</small>
      )}
      <FormError error={error} />
    </div>
  );
}

export function StatusBadge({ assignment, unavailableNote }: { assignment: Assignment; unavailableNote?: string }) {
  const status = assignment.status ?? 'pending';
  const unavailable = unavailableNote !== undefined;
  // Marked the date as unavailable and never answered: that is the answer, not "Aguardando".
  if (status === 'pending' && unavailable)
    return (
      <span className="presence-badges">
        <span className="presence-status presence-unavailable" title={unavailableNote || undefined}>
          Marcou indisponível
        </span>
      </span>
    );
  return (
    <span className="presence-badges">
      <span className={`presence-status presence-${status}`} title={assignment.statusNote || undefined}>
        {status === 'confirmed' ? <Check size={12} /> : status === 'declined' ? <X size={12} /> : null}
        {status === 'pending' ? 'Aguardando' : STATUS_LABELS[status]}
      </span>
      {unavailable && status === 'confirmed' && (
        <span className="presence-status presence-unavailable" title={unavailableNote || undefined}>
          Marcou indisponível
        </span>
      )}
    </span>
  );
}
