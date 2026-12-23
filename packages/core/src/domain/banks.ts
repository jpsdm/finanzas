/** Bancos conhecidos: cor e sigla servem de reserva quando não há logo. */
export type Bank = { name: string; color: string; initials: string; compe: string; match: RegExp };

export const BANKS: Bank[] = [
  { name: 'Nubank', color: '#8a05be', initials: 'nu', compe: '260', match: /nubank|nu pagamentos|\bnu\b/i },
  { name: 'Bradesco', color: '#cc092f', initials: 'br', compe: '237', match: /bradesco/i },
  { name: 'Itaú', color: '#ec7000', initials: 'it', compe: '341', match: /ita[uú]|uniclass|personnalit/i },
  { name: 'Santander', color: '#ea1d25', initials: 'sa', compe: '033', match: /santander/i },
  { name: 'Banco do Brasil', color: '#f9dd16', initials: 'bb', compe: '001', match: /banco do brasil|\bbb\b|ourocard/i },
  { name: 'Caixa', color: '#0070af', initials: 'cx', compe: '104', match: /caixa/i },
  { name: 'Inter', color: '#ff7a00', initials: 'in', compe: '077', match: /\binter\b/i },
  { name: 'C6 Bank', color: '#242424', initials: 'c6', compe: '336', match: /\bc6\b/i },
  { name: 'BTG Pactual', color: '#0b2859', initials: 'bt', compe: '208', match: /btg/i },
  { name: 'XP', color: '#111111', initials: 'xp', compe: '348', match: /\bxp\b/i },
  { name: 'Sicoob', color: '#003641', initials: 'sc', compe: '756', match: /sicoob/i },
  { name: 'Sicredi', color: '#3fa110', initials: 'si', compe: '748', match: /sicredi/i },
  { name: 'PicPay', color: '#21c25e', initials: 'pp', compe: '380', match: /picpay/i },
  { name: 'Mercado Pago', color: '#009ee3', initials: 'mp', compe: '323', match: /mercado ?pago/i },
  { name: 'Neon', color: '#00a5f0', initials: 'ne', compe: '536', match: /\bneon\b/i },
];

export const bankByName = (text: string | null | undefined) =>
  text ? BANKS.find((b) => b.match.test(text)) : undefined;

/** Descobre o banco pelos nomes das contas ou pelo código COMPE em `banco/agência/conta`. */
export function detectBank(hints: { names: (string | null | undefined)[]; transferNumbers: (string | null | undefined)[] }) {
  for (const number of hints.transferNumbers) {
    const [code, , account] = (number ?? '').split('/');
    const bank = account ? BANKS.find((b) => b.compe === code) : undefined;
    if (bank) return bank;
  }
  for (const name of hints.names) {
    const bank = bankByName(name);
    if (bank) return bank;
  }
  return undefined;
}
