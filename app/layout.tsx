import type { ReactNode } from 'react';
import './style.css';

export const metadata = { title: 'MemoryVault · Photo library', robots: { index: false, follow: false } };
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><header><span className="brand">MemoryVault</span></header>{children}</body></html>;
}
