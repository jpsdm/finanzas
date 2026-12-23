import { bankByName } from './banks';

export type LogoProps = { logo?: string | null; color: string; initials?: string; connected: boolean; title: string };

type Account = { name: string; color: string; connectionId: number | null; pluggyAccountId: string | null };
type Connection = { id: number; bankName: string | null; bankLogo: string | null; bankColor: string | null };

/** Logo de uma conta: o banco da conexão ou, em contas manuais, o que o nome indicar. */
export function logoFor(account: Account, connections: Connection[]): LogoProps {
  const linked = connections.find((c) => c.id === account.connectionId);
  const guess = bankByName(linked?.bankName) ?? bankByName(account.name);
  // conta manual de um banco já conectado aproveita o mesmo logo
  const sameBank = connections.find((c) => c.bankLogo && guess && bankByName(c.bankName)?.name === guess.name);
  return {
    logo: linked?.bankLogo ?? sameBank?.bankLogo,
    color: linked?.bankColor ?? guess?.color ?? account.color,
    initials: guess?.initials ?? linked?.bankName?.slice(0, 2),
    connected: Boolean(account.pluggyAccountId),
    title: linked?.bankName ?? guess?.name ?? account.name,
  };
}
