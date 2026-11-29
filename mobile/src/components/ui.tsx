import React from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, TextInputProps, View, ViewStyle, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C, R, STATUS_COLORS, T } from '@/lib/theme';
import { Icon, IconName } from './Icon';
import { rupees } from '@/lib/format';

export function Screen({ children, scroll = true, refreshing, onRefresh, padded = true, edges }: {
  children: React.ReactNode; scroll?: boolean; refreshing?: boolean; onRefresh?: () => void; padded?: boolean; edges?: ('top' | 'bottom')[];
}) {
  const inner = <View style={padded ? { padding: 16, paddingBottom: 40, gap: 14 } : { flex: 1 }}>{children}</View>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={edges ?? ['top']}>
      {scroll ? (
        <ScrollView keyboardShouldPersistTaps="handled" refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={C.brand} /> : undefined}>
          {inner}
        </ScrollView>
      ) : inner}
    </SafeAreaView>
  );
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: ViewStyle | ViewStyle[]; onPress?: () => void }) {
  const s = [styles.card, ...(Array.isArray(style) ? style : style ? [style] : [])];
  if (onPress) return <Pressable onPress={onPress} style={({ pressed }) => [...s, pressed && { opacity: 0.85 }]}>{children}</Pressable>;
  return <View style={s}>{children}</View>;
}

export function Button({ title, onPress, kind = 'primary', icon, loading, disabled, big, style }: {
  title: string; onPress?: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; icon?: IconName; loading?: boolean; disabled?: boolean; big?: boolean; style?: ViewStyle;
}) {
  const bg = kind === 'primary' ? C.brand : kind === 'danger' ? C.danger : kind === 'secondary' ? C.brandSoft : 'transparent';
  const fg = kind === 'primary' || kind === 'danger' ? '#fff' : C.brandDark;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [styles.btn, { backgroundColor: bg, paddingVertical: big ? 18 : 13, opacity: disabled ? 0.45 : pressed ? 0.85 : 1 }, kind === 'ghost' && { borderWidth: 1, borderColor: C.line }, style]}
    >
      {loading ? <ActivityIndicator color={fg} /> : (
        <>
          {icon && <Icon name={icon} size={big ? 22 : 18} color={fg} />}
          <Text style={{ color: fg, fontSize: big ? 18 : 16, fontWeight: '700' }}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Input(props: TextInputProps & { label?: string }) {
  const { label, style, ...rest } = props;
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={T.small}>{label}</Text> : null}
      <TextInput placeholderTextColor="#A8A29E" style={[styles.input, style]} {...rest} />
    </View>
  );
}

export function Badge({ status, label }: { status: string; label: string }) {
  const c = STATUS_COLORS[status] || { fg: C.sub, bg: C.line };
  return <View style={[styles.badge, { backgroundColor: c.bg }]}><Text style={{ color: c.fg, fontWeight: '800', fontSize: 11, letterSpacing: 0.5 }}>{label}</Text></View>;
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && { backgroundColor: C.brand, borderColor: C.brand }]}>
      <Text style={{ color: active ? '#fff' : C.ink, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export function Money({ paise, style, color }: { paise: number; style?: any; color?: string }) {
  return <Text style={[T.money, { fontWeight: '800', color: color || C.ink }, style]}>{rupees(paise)}</Text>;
}

export function Stat({ label, paise, sub, tone }: { label: string; paise: number; sub?: string; tone?: 'ok' | 'warn' | 'danger' }) {
  const color = tone === 'ok' ? C.ok : tone === 'warn' ? C.warn : tone === 'danger' ? C.danger : C.ink;
  return (
    <View style={styles.stat}>
      <Text style={T.small}>{label}</Text>
      <Money paise={paise} style={{ fontSize: 22 }} color={color} />
      {sub ? <Text style={[T.small, { fontSize: 12 }]}>{sub}</Text> : null}
    </View>
  );
}

export function Row({ title, subtitle, right, onPress, left }: { title: string; subtitle?: string; right?: React.ReactNode; onPress?: () => void; left?: React.ReactNode }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: '#FAFAF9' }]}>
      {left}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[T.body, { fontWeight: '600' }]} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={T.small} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      {right}
    </Pressable>
  );
}

export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
      <Text style={T.h3}>{children}</Text>
      {action}
    </View>
  );
}

export function Empty({ text }: { text: string }) {
  return <Text style={[T.small, { textAlign: 'center', paddingVertical: 24 }]}>{text}</Text>;
}

export function ErrorText({ text }: { text?: string | null }) {
  if (!text) return null;
  return <View style={styles.err}><Icon name="alert" size={18} color={C.danger} /><Text style={{ color: C.danger, flex: 1 }}>{text}</Text></View>;
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const initials = name.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.brandSoft, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: C.brandDark, fontWeight: '800', fontSize: size * 0.38 }}>{initials}</Text>
    </View>
  );
}

export function Loading() {
  return <View style={{ padding: 40 }}><ActivityIndicator color={C.brand} size="large" /></View>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: R.lg, padding: 16, gap: 10, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  btn: { borderRadius: R.md, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.line, borderRadius: R.md, paddingHorizontal: 14, paddingVertical: 13, fontSize: 17, color: C.ink },
  badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, alignSelf: 'flex-start' },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: '#fff' },
  stat: { flex: 1, backgroundColor: C.card, borderRadius: R.md, padding: 14, gap: 4, minWidth: 140 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  err: { flexDirection: 'row', gap: 8, backgroundColor: C.dangerSoft, padding: 12, borderRadius: R.md, alignItems: 'center' },
});
