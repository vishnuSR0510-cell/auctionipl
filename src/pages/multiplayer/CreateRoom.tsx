import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, Plus } from 'lucide-react';
import { AUCTION_NAME_MAX, cleanName, PARTICIPANT_NAME_MAX } from '../../../shared/protocol';
import { nameError } from '../../multiplayer/validation';
import { useMultiplayer } from './services';
import { Card, Field, inputClass, Notice } from './ui';

type Errors = { auctionName?: string; participantName?: string; form?: string };

/** Field-by-field check with the server's rules, so each field gets its own message. */
function validate(auctionName: string, participantName: string): Errors {
  const e: Errors = {};
  const a = nameError(auctionName, AUCTION_NAME_MAX, 'Auction name', 'Enter an auction name.');
  const p = nameError(participantName, PARTICIPANT_NAME_MAX, 'Your name', 'Enter your name.');
  if (a) e.auctionName = a;
  if (p) e.participantName = p;
  return e;
}

export default function CreateRoom() {
  const { api, sessions, persistent } = useMultiplayer();
  const navigate = useNavigate();
  const [auctionName, setAuctionName] = useState('');
  const [participantName, setParticipantName] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  // A ref, not just state: two clicks in the same tick both see submitting=false before React re-renders.
  const inFlight = useRef(false);

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (inFlight.current) return;
    const v = validate(auctionName, participantName);
    setErrors(v);
    if (v.auctionName || v.participantName) return;

    inFlight.current = true;
    setSubmitting(true);
    const r = await api.createRoom({ auctionName, participantName });
    if (!r.ok) {
      inFlight.current = false;
      setSubmitting(false);
      setErrors(r.error.field === 'participantName' ? { participantName: r.error.message } : { form: r.error.message });
      return;
    }
    const clean = (s: string, max: number) => { const c = cleanName(s, max); return c.ok ? c.value : s.trim(); };
    sessions.save({
      roomId: r.value.roomId, token: r.value.token, seat: r.value.seat,
      participantName: clean(participantName, PARTICIPANT_NAME_MAX), auctionName: clean(auctionName, AUCTION_NAME_MAX), savedAt: Date.now(),
    });
    navigate(`/multiplayer/room/${r.value.roomId}`, { replace: true });
  }

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <Link to="/multiplayer" className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft className="h-4 w-4" aria-hidden />Mini Auction home</Link>
      <Card>
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900">Create an auction room</h1>
        <p className="mt-1 text-[14px] text-slate-500">You will be the host in seat 1. Share the room ID with the other participants.</p>
        <form className="mt-6 space-y-5" onSubmit={onSubmit} noValidate aria-busy={submitting}>
          <Field id="auctionName" label="Auction name" hint={`Up to ${AUCTION_NAME_MAX} characters, e.g. "Office League 2027".`} error={errors.auctionName}>
            <input id="auctionName" name="auctionName" value={auctionName} onChange={(e) => setAuctionName(e.target.value)}
              maxLength={AUCTION_NAME_MAX * 2} autoComplete="off" className={inputClass(!!errors.auctionName)}
              aria-invalid={!!errors.auctionName} aria-describedby={errors.auctionName ? 'auctionName-error' : 'auctionName-hint'} />
          </Field>
          <Field id="participantName" label="Your name" hint={`Up to ${PARTICIPANT_NAME_MAX} characters. Others in the room will see it.`} error={errors.participantName}>
            <input id="participantName" name="participantName" value={participantName} onChange={(e) => setParticipantName(e.target.value)}
              maxLength={PARTICIPANT_NAME_MAX * 2} autoComplete="nickname" className={inputClass(!!errors.participantName)}
              aria-invalid={!!errors.participantName} aria-describedby={errors.participantName ? 'participantName-error' : 'participantName-hint'} />
          </Field>
          {errors.form && <Notice tone="error" testId="form-error">{errors.form}</Notice>}
          {!persistent && <Notice tone="info">This browser is blocking storage, so your seat will be lost if you refresh or close this tab.</Notice>}
          <button type="submit" className="btn-primary w-full py-2.5" disabled={submitting}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
            {submitting ? 'Creating room…' : 'Create room'}
          </button>
        </form>
      </Card>
    </div>
  );
}
