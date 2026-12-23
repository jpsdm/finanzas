import {
  ArrowLeftRight, Baby, Banknote, BarChart3, Beer, BookOpen, Briefcase, Bus, Car, CircleDollarSign, Coffee, CreditCard, Dumbbell, Ellipsis,
  Fuel, Gamepad2, Gift, GraduationCap, Hammer, HandCoins, Heart, HeartPulse, House, Lightbulb, Music, PawPrint, Percent, PiggyBank, Pill,
  Plane, Receipt, Repeat, Shield, Shirt, ShoppingCart, Smartphone, Sparkles, Star, Tag, Ticket, TrendingUp, User, Users, Utensils, Wifi,
  type LucideIcon,
} from 'lucide-react-native';
import { View } from 'react-native';
import { guessIcon } from '@finanzas/core/domain/icons';

// as mesmas chaves de apps/web/src/ui/icons.tsx
const ICONS: Record<string, LucideIcon> = {
  house: House, cart: ShoppingCart, food: Utensils, coffee: Coffee, beer: Beer, car: Car, fuel: Fuel, bus: Bus, plane: Plane,
  health: HeartPulse, pill: Pill, gym: Dumbbell, pet: PawPrint, subscription: Repeat, phone: Smartphone, wifi: Wifi, energy: Lightbulb,
  repair: Hammer, shirt: Shirt, gift: Gift, game: Gamepad2, music: Music, ticket: Ticket, book: BookOpen, school: GraduationCap,
  baby: Baby, user: User, users: Users, heart: Heart, card: CreditCard, receipt: Receipt, percent: Percent, shield: Shield,
  piggy: PiggyBank, chart: BarChart3, trend: TrendingUp, work: Briefcase, money: CircleDollarSign, cash: Banknote, refund: HandCoins,
  star: Star, sparkles: Sparkles, tag: Tag, transfer: ArrowLeftRight, other: Ellipsis,
};

export const ICON_KEYS = Object.keys(ICONS);

export function CategoryIcon({ name = '', icon, color = '#6f6e6a', size = 34 }: { name?: string; icon?: string | null; color?: string; size?: number }) {
  const Icon = ICONS[icon ?? ''] ?? ICONS[guessIcon(name)] ?? Tag;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <Icon color="#fff" size={size * 0.55} />
    </View>
  );
}
