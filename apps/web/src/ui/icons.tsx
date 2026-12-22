import {
  ArrowLeftRight, Baby, Banknote, BarChart3, Beer, BookOpen, Briefcase, Bus, Car, CircleDollarSign, Coffee, CreditCard,
  Dumbbell, Ellipsis, Fuel, Gamepad2, Gift, GraduationCap, HandCoins, Hammer, Heart, HeartPulse, House, Lightbulb, Music,
  PawPrint, Percent, PiggyBank, Pill, Plane, Receipt, Repeat, Shield, Shirt, ShoppingCart, Smartphone, Sparkles, Star,
  Tag, Ticket, TrendingUp, User, Users, Utensils, Wifi, type LucideIcon,
} from 'lucide-react';

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  house: House, cart: ShoppingCart, food: Utensils, coffee: Coffee, beer: Beer, car: Car, fuel: Fuel, bus: Bus,
  plane: Plane, health: HeartPulse, pill: Pill, gym: Dumbbell, pet: PawPrint, subscription: Repeat, phone: Smartphone,
  wifi: Wifi, energy: Lightbulb, repair: Hammer, shirt: Shirt, gift: Gift, game: Gamepad2, music: Music,
  ticket: Ticket, book: BookOpen, school: GraduationCap, baby: Baby, user: User, users: Users, heart: Heart,
  card: CreditCard, receipt: Receipt, percent: Percent, shield: Shield, piggy: PiggyBank, chart: BarChart3,
  trend: TrendingUp, work: Briefcase, money: CircleDollarSign, cash: Banknote, refund: HandCoins, star: Star,
  sparkles: Sparkles, tag: Tag, transfer: ArrowLeftRight, other: Ellipsis,
};

const BY_NAME: [RegExp, string][] = [
  [/^outr[oa]s?\b/i, 'other'],
  [/\bcasa\b|moradia|aluguel|condom/i, 'house'], [/mercado|super|feira/i, 'cart'], [/aliment|restaur|lanche|ifood/i, 'food'],
  [/transporte|uber|[oô]nibus/i, 'bus'], [/carro|ve[ií]culo|autom/i, 'car'], [/combust/i, 'fuel'], [/sa[uú]de/i, 'health'],
  [/farm[aá]c/i, 'pill'], [/academia|esporte/i, 'gym'], [/pet/i, 'pet'], [/assinat|servi[cç]/i, 'subscription'],
  [/viag/i, 'plane'], [/lazer|divers/i, 'ticket'], [/d[ií]vida|empr[eé]st/i, 'receipt'], [/imposto|taxa/i, 'percent'],
  [/invest/i, 'chart'], [/reembols/i, 'refund'], [/casal|fam[ií]lia/i, 'users'], [/cart[aã]o/i, 'card'],
  [/sal[aá]rio/i, 'star'], [/rendiment/i, 'trend'], [/receita/i, 'money'], [/educa|curso|escola/i, 'school'],
  [/roupa|vestu/i, 'shirt'], [/presente/i, 'gift'], [/internet/i, 'wifi'], [/luz|energia/i, 'energy'],
];

export const iconKey = (name: string, saved?: string | null) =>
  saved && CATEGORY_ICONS[saved] ? saved : (BY_NAME.find(([re]) => re.test(name))?.[1] ?? 'tag');

/** Círculo colorido com o ícone da categoria. */
export function CategoryIcon({
  name = '',
  icon,
  color = '#6f6e6a',
  size = 34,
  tip,
}: {
  name?: string;
  icon?: string | null;
  color?: string;
  size?: number;
  /** nome mostrado ao passar o mouse, onde o ícone aparece sozinho */
  tip?: string;
}) {
  const Icon = CATEGORY_ICONS[iconKey(name, icon)]!;
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full text-white"
      style={{ width: size, height: size, background: color }}
      data-tip={tip}
      role={tip ? 'img' : undefined}
      aria-label={tip ? `Categoria: ${tip}` : undefined}
      aria-hidden={tip ? undefined : true}
    >
      <Icon size={Math.round(size * 0.52)} strokeWidth={2.2} />
    </span>
  );
}
