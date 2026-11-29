import React, { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Badge, Card, Chip, Empty, Row, Screen } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { C, T } from '@/lib/theme';
import { fmtDateTime, rupees } from '@/lib/format';

const PERIODS = ['today', 'week', 'month', 'all'] as const;
const TYPES = [undefined, 'sale', 'payment', 'expense'] as const;

export default function Transactions() {
  const { t } = useT();
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('month');
  const [type, setType] = useState<(typeof TYPES)[number]>(undefined);
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setRows((await api(`/transactions?period=${period}${type ? `&type=${type}` : ''}`)).transactions); } finally { setLoading(false); }
  }, [period, type]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const typeLabel = (x?: string) => (x === 'sale' ? t('sales') : x === 'payment' ? t('received') : x === 'expense' ? t('expenses') : t('all'));
  const sum = (k: string) => rows.filter((r) => r.type === k).reduce((s, r) => s + r.amount_paise, 0);

  return (
    <Screen edges={[]} refreshing={loading} onRefresh={load}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {PERIODS.map((p) => <Chip key={p} label={t(p)} active={period === p} onPress={() => setPeriod(p)} />)}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {TYPES.map((x) => <Chip key={x || 'all'} label={typeLabel(x)} active={type === x} onPress={() => setType(x)} />)}
      </ScrollView>
      <Card style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <View><Text style={T.small}>{t('sales')}</Text><Text style={[T.h3, T.money]}>{rupees(sum('sale'))}</Text></View>
        <View><Text style={T.small}>{t('received')}*</Text><Text style={[T.h3, T.money, { color: C.ok }]}>{rupees(sum('payment'))}</Text></View>
        <View><Text style={T.small}>{t('expenses')}</Text><Text style={[T.h3, T.money, { color: C.warn }]}>{rupees(sum('expense'))}</Text></View>
      </Card>
      <Text style={[T.small, { fontSize: 12 }]}>* Credit payments collected later. Walk-in cash is already inside Sales, so nothing is counted twice.</Text>
      <Card>
        {rows.length === 0 ? <Empty text={t('noData')} /> : rows.map((r) => (
          <Row key={r.id}
            left={<View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: r.type === 'sale' ? C.brandSoft : r.type === 'payment' ? C.okSoft : C.warnSoft }}>
              <Icon name={r.type === 'sale' ? 'receipt' : r.type === 'payment' ? 'rupee' : 'wallet'} size={18} color={r.type === 'sale' ? C.brandDark : r.type === 'payment' ? C.ok : C.warn} />
            </View>}
            title={r.title} subtitle={`${r.subtitle} · ${fmtDateTime(r.at)}`}
            right={<View style={{ alignItems: 'flex-end', gap: 4 }}>
              <Text style={[T.body, T.money, { fontWeight: '700', color: r.type === 'expense' ? C.warn : r.type === 'payment' ? C.ok : C.ink }]}>{r.type === 'expense' ? '−' : r.type === 'payment' ? '+' : ''}{rupees(r.amount_paise)}</Text>
              {r.status && <Badge status={r.status} label={t(('status_' + r.status) as any)} />}
            </View>}
            onPress={r.bill_id ? () => router.push(`/bill/${r.bill_id}`) : undefined} />
        ))}
      </Card>
    </Screen>
  );
}
