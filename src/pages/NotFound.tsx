import { Link } from 'react-router-dom';
export default function NotFound({ what = 'This page' }: { what?: string }) {
  return (
    <div className="grid min-h-[50vh] place-items-center text-center">
      <div>
        <div className="font-display text-6xl font-black text-slate-300">404</div>
        <p className="mt-2 text-slate-600">{what} could not be found.</p>
        <Link to="/" className="btn-primary mt-5 inline-flex">Back to dashboard</Link>
      </div>
    </div>
  );
}
