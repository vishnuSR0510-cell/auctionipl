import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, DoorOpen, Loader2, LogIn } from 'lucide-react';
import { cleanName, normaliseRoomId, PARTICIPANT_NAME_MAX, ROOM_ID_LENGTH, type RoomSummary } from '../../../shared/protocol';
import type { ApiError } from '../../multiplayer/api';
import { nameError, roomIdError } from '../../multiplayer/validation';
import { useMultiplayer } from './services';
import { Card, Field, inputClass, Notice } from './ui';

type Errors = { roomId?: string; participantName?: string; form?: string };

export default function JoinRoom() {
  const { roomId: routeRoomId } = useParams();
  const { api, sessions, persistent } = useMultiplayer();
  const navigate = useNavigate();
  const [roomId, setRoomId] = useState(routeRoomId ?? '');
  const [participantName, setParticipantName] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);

  const normalised = normaliseRoomId(roomId);
  const existing = normalised ? sessions.load(normalised) : null;

  // Invitation links arrive with the room ID: show which auction it is (or why it cannot be joined).
  const [preview, setPreview] = useState<{ roomId: string; summary?: RoomSummary; error?: ApiError } | null>(null);
  const previewId = normaliseRoomId(routeRoomId);
  useEffect(() => {
    if (!previewId) return;
    let cancelled = false;
    void api.getRoom(previewId).then((r) => {
      if (!cancelled) setPreview(r.ok ? { roomId: previewId, summary: r.value } : { roomId: previewId, error: r.error });
    });
    return () => { cancelled = true; };
  }, [api, previewId]);

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (inFlight.current) return;
    const e: Errors = {};
    const ridErr = roomIdError(roomId);
    const nameErr = nameError(participantName, PARTICIPANT_NAME_MAX, 'Your name', 'Enter your name.');
    if (ridErr) e.roomId = ridErr;
    if (nameErr) e.participantName = nameErr;
    setErrors(e);
    if (ridErr || nameErr || !normalised) return;

    // Never create a second participant for a room this device already has a seat in.
    if (sessions.load(normalised)) {
      navigate(`/multiplayer/room/${normalised}`);
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    const r = await api.joinRoom(normalised, participantName);
    if (!r.ok) {
      inFlight.current = false;
      setSubmitting(false);
      const err = r.error;
      setErrors(err.field === 'roomId' ? { roomId: err.message } : err.field === 'participantName' ? { participantName: err.message } : { form: err.message });
      return;
    }
    const cleaned = cleanName(participantName, PARTICIPANT_NAME_MAX);
    const summary = preview?.roomId === normalised ? preview.summary : undefined;
    sessions.save({
      roomId: r.value.roomId, token: r.value.token, seat: r.value.seat,
      participantName: cleaned.ok ? cleaned.value : participantName.trim(), auctionName: summary?.auctionName ?? '', savedAt: Date.now(),
    });
    navigate(`/multiplayer/room/${r.value.roomId}`, { replace: true });
  }

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <Link to="/multiplayer" className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft className="h-4 w-4" aria-hidden />Mini Auction home</Link>
      <Card>
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900">Join an auction room</h1>
        <p className="mt-1 text-[14px] text-slate-500">Enter the room ID from the host and the name you want the others to see.</p>

        {preview?.summary && (
          <div className="mt-5" data-testid="room-preview">
            <Notice tone={preview.summary.joinable ? 'info' : 'error'} title={preview.summary.auctionName}>
              {preview.summary.joinable
                ? `${preview.summary.seatsTaken} of ${preview.summary.capacity} seats taken.`
                : preview.summary.stage !== 'waiting' ? 'This auction has already started.' : 'All seats are taken.'}
            </Notice>
          </div>
        )}
        {preview?.error && <div className="mt-5"><Notice tone="error">{preview.error.message}</Notice></div>}

        {existing ? (
          <div className="mt-5 space-y-4" data-testid="existing-seat">
            <Notice tone="success" title="You already have a seat in this room">
              Seat {existing.seat} as {existing.participantName}. Go back to the lobby instead of joining again.
            </Notice>
            <Link to={`/multiplayer/room/${existing.roomId}`} className="btn-primary w-full py-2.5"><DoorOpen className="h-4 w-4" aria-hidden />Go to lobby</Link>
          </div>
        ) : null}

        <form className="mt-6 space-y-5" onSubmit={onSubmit} noValidate aria-busy={submitting}>
          <Field id="roomId" label="Room ID" hint={`${ROOM_ID_LENGTH} letters and numbers, not case-sensitive.`} error={errors.roomId}>
            <input id="roomId" name="roomId" value={roomId} onChange={(e) => setRoomId(e.target.value)} maxLength={ROOM_ID_LENGTH + 10}
              autoComplete="off" autoCapitalize="characters" spellCheck={false} className={`${inputClass(!!errors.roomId)} font-mono uppercase tracking-wider`}
              aria-invalid={!!errors.roomId} aria-describedby={errors.roomId ? 'roomId-error' : 'roomId-hint'} />
          </Field>
          <Field id="participantName" label="Your name" hint={`Up to ${PARTICIPANT_NAME_MAX} characters. Must be different from everyone else in the room.`} error={errors.participantName}>
            <input id="participantName" name="participantName" value={participantName} onChange={(e) => setParticipantName(e.target.value)}
              maxLength={PARTICIPANT_NAME_MAX * 2} autoComplete="nickname" className={inputClass(!!errors.participantName)}
              aria-invalid={!!errors.participantName} aria-describedby={errors.participantName ? 'participantName-error' : 'participantName-hint'} />
          </Field>
          {errors.form && <Notice tone="error" testId="form-error">{errors.form}</Notice>}
          {!persistent && <Notice tone="info">This browser is blocking storage, so your seat will be lost if you refresh or close this tab.</Notice>}
          <button type="submit" className="btn-primary w-full py-2.5" disabled={submitting}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <LogIn className="h-4 w-4" aria-hidden />}
            {submitting ? 'Joining…' : 'Join room'}
          </button>
        </form>
      </Card>
    </div>
  );
}
