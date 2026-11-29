import React, { useCallback, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Badge, Button, Card, Empty, Money, Screen, Stat } from '@/components/ui';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { C, T } from '@/lib/theme';
import { daysUntil, fmtDate, maskPhone } from '@/lib/format';

export default function Pending() {
  const { t } = useT();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api('/pending')); } finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const remind = async (id: number) => {
    setSending(id);
    try {
      const r = await api(`/bills/${id}/remind`, { body: {} });
      Alert.alert(t('sendReminder'), r.customer.status === 'skipped_no_consent' ? 'Customer has not given messaging consent – only you were notified.' : `✓ ${String(r.customer.channel).toUpperCase()} · ${r.customer.status}`);
      load();
    } catch (e: any) { Alert.alert(t('error'), e.message); } finally { setSending(null); }
  };

  const s = data?.summary;
  return (
    <Screen refreshing={loading} onRefresh={load}>
      <Text style={T.h1}>{t('pending')}</Text>
      {s && (
        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
          <Stat label={t('outstanding')} paise={s.outstanding_paise} sub={`${s.customers} ${t('customers').toLowerCase()} · ${s.open_bills} ${t('bills')}`} />
          <Stat label={t('overdue')} paise={s.overdue_paise} tone="danger" sub={`${s.overdue_bills} ${t('bills')}`} />
        </View>
      )}
      {data && data.bills.length === 0 && <Card><Empty text={t('noData')} /></Card>}
      {data?.bills.map((b: any) => {
        const d = daysUntil(b.due_date);
        const overdue = d !== null && d < 0;
        return (
          <Card key={b.id} onPress={() => router.push(`/bill/${b.id}`)} style={overdue ? { borderLeftWidth: 5, borderLeftColor: C.danger } : undefined}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={T.h3}>{b.customer_name}</Text>
                <Text style={T.small}>{b.bill_no} · {maskPhone(b.customer_phone)}</Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Money paise={b.balance_paise} style={{ fontSize: 20 }} color={overdue ? C.danger : C.ink} />
                <Badge status={overdue ? 'OVERDUE' : b.status} label={overdue ? t('overdueBy', { n: -d! }) : t(('status_' + b.status) as any)} />
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={[T.small, overdue && { color: C.danger, fontWeight: '700' }]}>
                {t('due')} {fmtDate(b.due_date)} · {d === null ? '' : d < 0 ? t('overdueBy', { n: -d }) : d === 0 ? t('dueToday') : d === 1 ? t('dueTomorrow') : t('dueIn', { n: d })}
                {b.reminder_count ? ` · 🔔 ${b.reminder_count}` : ''}
              </Text>
              <Button title={t('sendReminder')} kind="secondary" icon="bell" loading={sending === b.id} onPress={() => remind(b.id)} />
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}
