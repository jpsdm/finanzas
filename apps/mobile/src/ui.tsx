import { router } from 'expo-router';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Image, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Rect, SvgUri } from 'react-native-svg';
import type { LogoProps } from '@finanzas/core/domain/branding';
import { addMonths } from '@finanzas/core/domain/dates';
import { shortMonth } from './format';
import { color } from './theme';

export const Card = ({ children, style }: { children: ReactNode; style?: ViewStyle }) => <View style={[styles.card, style]}>{children}</View>;

export function Button({ title, onPress, kind = 'primary', disabled }: { title: string; onPress: () => void; kind?: 'primary' | 'plain' | 'danger' | 'outline'; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, kind !== 'primary' && styles.plain, kind === 'outline' && { borderColor: color.accent }, (pressed || disabled) && { opacity: 0.6 }]}
    >
      <Text style={[styles.buttonText, kind === 'danger' && { color: color.bad }, kind === 'outline' && { color: color.good }]}>{title}</Text>
    </Pressable>
  );
}

export function IconButton({ label, onPress, children, style }: { label: string; onPress: () => void; children: ReactNode; style?: ViewStyle }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={10} onPress={onPress} style={({ pressed }) => [styles.icon, style, pressed && { opacity: 0.6 }]}>
      {children}
    </Pressable>
  );
}

/** As barras e o nome, como no menu da web. */
export const Logo = () => (
  <View accessibilityLabel="finanzas" style={styles.logo}>
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Rect x={2} y={12} width={5} height={10} rx={2} fill={color.accent} opacity={0.55} />
      <Rect x={9.5} y={7} width={5} height={15} rx={2} fill={color.accent} opacity={0.8} />
      <Rect x={17} y={2} width={5} height={20} rx={2} fill={color.accent} />
    </Svg>
    <Text style={styles.logoName}>finanzas</Text>
  </View>
);

/** Topo de cada tela: voltar (quando houver), título e ações. */
export function Header({ title, back, right, children }: { title?: string; back?: boolean; right?: ReactNode; children?: ReactNode }) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: top + 8 }]}>
      {back && (
        <IconButton label="Voltar" onPress={() => router.back()}>
          <ChevronLeft color={color.ink} />
        </IconButton>
      )}
      <View style={{ flex: 1 }}>{children ?? <Text style={styles.headerTitle}>{title}</Text>}</View>
      {right}
    </View>
  );
}

export function MonthStrip({ month, onChange }: { month: string; onChange: (month: string) => void }) {
  const side = (n: -1 | 1) => (
    <Pressable accessibilityLabel={n < 0 ? 'Mês anterior' : 'Próximo mês'} style={[styles.side, n > 0 && { justifyContent: 'flex-end' }]} onPress={() => onChange(addMonths(month, n))}>
      {n < 0 && <ChevronLeft size={20} color={color.muted} />}
      <Text style={styles.sideText}>{shortMonth(addMonths(month, n), month)}</Text>
      {n > 0 && <ChevronRight size={20} color={color.muted} />}
    </Pressable>
  );
  return (
    <View style={styles.strip}>
      {side(-1)}
      <View style={styles.pill}>
        <Text style={styles.pillText}>{shortMonth(month, month)}</Text>
      </View>
      {side(1)}
    </View>
  );
}

export const Fab = () => (
  <Pressable accessibilityLabel="Novo lançamento" style={styles.fab} onPress={() => router.push('/lancamento')}>
    <Plus color="#fff" size={28} />
  </Pressable>
);

export function Sheet({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: ReactNode }) {
  const { bottom } = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Pressable accessibilityLabel="Fechar" style={styles.backdrop} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: bottom + 20 }]}>
          <View style={styles.grip} />
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Opções curtas lado a lado; aceita várias quando `selected` tem mais de uma. */
export function Chips<T extends string | number>({ options, selected, onPick }: { options: readonly (readonly [T, string])[]; selected: T[]; onPick: (value: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
      {options.map(([value, label]) => (
        <Pressable key={value} accessibilityLabel={label} onPress={() => onPick(value)} style={[styles.chip, selected.includes(value) && styles.chipOn]}>
          <Text style={text.body}>{label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** Logo do banco; a sigla na cor dele fica por baixo, para quando não houver imagem. */
export function BankBadge({ logo, color: tone, initials, title, connected, square, size = 40 }: LogoProps & { square?: boolean; size?: number }) {
  const [failed, setFailed] = useState(false);
  const radius = square ? size * 0.24 : size / 2;
  return (
    <View accessibilityLabel={title}>
      <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: tone, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <Text style={{ color: '#fff', fontWeight: '700', fontSize: size * 0.38 }}>{initials ?? title.slice(0, 2)}</Text>
        {logo && !failed && (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }]}>
            {/\.svg(\?|$)/i.test(logo) ? (
              <SvgUri uri={logo} width={size * 0.8} height={size * 0.8} onError={() => setFailed(true)} />
            ) : (
              <Image source={{ uri: logo }} style={{ width: size * 0.8, height: size * 0.8 }} resizeMode="contain" onError={() => setFailed(true)} />
            )}
          </View>
        )}
      </View>
      {connected && <View style={styles.dot} />}
    </View>
  );
}

export const text = StyleSheet.create({
  body: { color: color.ink, fontSize: 15 },
  muted: { color: color.muted, fontSize: 13 },
  title: { color: color.ink, fontSize: 17, fontWeight: '700' },
  value: { color: color.ink, fontSize: 15, fontVariant: ['tabular-nums'] },
  big: { color: color.ink, fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
});

const styles = StyleSheet.create({
  card: { backgroundColor: color.panel, borderRadius: 14, padding: 18, gap: 12 },
  button: { backgroundColor: color.accent, borderRadius: 10, paddingVertical: 13, paddingHorizontal: 16, alignItems: 'center' },
  plain: { backgroundColor: 'transparent', borderColor: color.line, borderWidth: 1 },
  buttonText: { color: color.ink, fontWeight: '600', fontSize: 15 },
  icon: { padding: 6, borderRadius: 12 },
  logo: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  logoName: { color: color.ink, fontSize: 20, fontWeight: '700', letterSpacing: -0.5 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 12, backgroundColor: color.panel },
  headerTitle: { color: color.ink, fontSize: 18, fontWeight: '700' },
  strip: { flexDirection: 'row', alignItems: 'center', backgroundColor: color.panel, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: color.line },
  side: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6 },
  sideText: { color: color.muted, fontSize: 15 },
  pill: { minWidth: 140, alignItems: 'center', paddingVertical: 9, borderRadius: 24, borderWidth: 1, borderColor: color.line, backgroundColor: color.inset },
  pillText: { color: color.ink, fontSize: 15, fontWeight: '600' },
  fab: { position: 'absolute', right: 18, bottom: 18, width: 58, height: 58, borderRadius: 29, backgroundColor: color.bad, alignItems: 'center', justifyContent: 'center', elevation: 6 },
  chip: { borderWidth: 1, borderColor: color.line, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  chipOn: { borderColor: color.accent, backgroundColor: color.accentSoft },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { backgroundColor: color.panel, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 20, paddingTop: 10, gap: 14, maxHeight: '85%' },
  grip: { alignSelf: 'center', width: 90, height: 4, borderRadius: 2, backgroundColor: color.raised },
  dot: { position: 'absolute', right: -3, bottom: -1, width: 13, height: 13, borderRadius: 7, backgroundColor: color.accent, borderWidth: 2, borderColor: color.panel },
});
