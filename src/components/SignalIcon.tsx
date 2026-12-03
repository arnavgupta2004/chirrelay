export type Destination = 'board' | 'post' | 'receive' | 'receipts';
const paths: Record<Destination | 'signal', string> = {
  board: 'M4 4h16v16H4zM8 8h8M8 12h8M8 16h5',
  post: 'M12 4v16M4 12h16',
  receive: 'M5 9a7 7 0 0 1 14 0M8 9a4 4 0 0 1 8 0M12 9v9M8 20h8',
  receipts: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 9l2 2 4-4',
  signal: 'M3 13a9 9 0 0 1 18 0M7 13a5 5 0 0 1 10 0M12 18h.01',
};
export function SignalIcon({ name = 'signal', className = '' }: { name?: Destination | 'signal'; className?: string }) {
  return <svg className={`signal-icon ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
