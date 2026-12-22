import '@fontsource-variable/inter';
import './globals.css';
import { connection } from 'next/server';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import * as s from '@finanzas/core/db/schema';
import { Nav } from '@/ui/nav';
import pkg from '../../../../package.json';

export const metadata = { title: 'finanzas' };

export default async function Layout({ children }: { children: React.ReactNode }) {
  await connection();
  const db = await getDb();
  const accounts = await db.select({ kind: s.accounts.kind }).from(s.accounts).where(eq(s.accounts.archived, false));
  const count = (kind: 'account' | 'card') => accounts.filter((a) => a.kind === kind).length;
  return (
    <html lang="pt-BR">
      <body>
        <div className="mx-auto flex max-w-[1500px] flex-col gap-5 p-3.5 md:flex-row md:items-start">
          <Nav accounts={count('account')} cards={count('card')} version={pkg.version} />
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </body>
    </html>
  );
}
