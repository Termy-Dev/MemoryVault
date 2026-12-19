import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { authorized } from './auth';

export async function hasSession() {
  return authorized((await cookies()).get('mv_session')?.value);
}

export async function requireSession() {
  if (!await hasSession()) redirect('/login');
}
