import React, { useCallback, useState } from 'react';
import { Alert, Linking, Share, Switch, Text, View } from 'react-native';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Avatar, Badge, Button, Card, Chip, Empty, Loading, Money, Row, Screen } from '@/components/ui';
import { PaymentForm } from '@/components/PaymentForm';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { C, T } from '@/lib/theme';
import { fmtDate, fmtDateTime, maskPhone, rupees } from '@/lib/format';

export default function CustomerDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useT();
  const [d, setD] = useState<any>(null);
  const [tab, setTab] = useState<'bills' | 'payments'>('bills');
  const [paying, setPaying] = useState(false);
  const [linkBusy, setLinkBusy] = useState(false);

  const load = useCallback(async () => { setD(await api(`/customers/${id}`)); }, [id]);
  useFocusEffect(useCallback(() => { load().catch(() => {}); }, [load]));

  if (!d) return <Screen><Loading /></Screen>;
  const c = d.customer;

  const sendLink = async () => {
    setLinkBusy(true);
    try {
      const { link } = await api(`/customers/${id}/payment-link`, { body: {} });
      await Share.share({ message: `Namaste ${c.name}, your pending amount is ${rupees(link.amount_paise)}. Pay here: ${link.short_url}` });
    } catch (e: any) { Alert.alert(t('error'), e.message); } finally { setLinkBusy(false); }
  };

  return (
    <Screen edges={[]} refreshing={false} onRefresh={load}>
      <Stack.Screen options={{ title: c.name }} />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Avatar name={c.name} size={56} />
          <View style={{ flex: 1 }}>
            <Text style={T.h2}>{c.name}</Text>
            <Text style={T.small}>{maskPhone(c.phone)} · {d.bills.length} {t('bills')}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <View>
            <Text style={T.small}>{t('balance')}</Text>
            <Money paise={d.balance_paise} style={{ fontSize: 30 }} color={d.overdue_paise > 0 ? C.danger : d.balance_paise > 0 ? C.ink : C.ok} />
            {d.overdue_paise > 0 && <Text style={{ color: C.danger, fontWeight: '700' }}>{t('overdue')}: {rupees(d.overdue_paise)}</Text>}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={T.small}>{t('purchases')}</Text>
            <Text style={[T.body, T.money, { fontWeight: '700' }]}>{rupees(d.total_purchases_paise)}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button title={t('call')} icon="phone" kind="ghost" onPress={() => Linking.openURL(`tel:${c.phone}`)} style={{ flex: 1 }} />
          <Button title={t('whatsapp')} kind="ghost" onPress={() => Linking.openURL(`https://wa.me/91${c.phone}`)} style={{ flex: 1 }} />
        </View>
        {d.balance_paise > 0 && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title={t('sendLink')} icon="share" kind="secondary" loading={linkBusy} onPress={sendLink} style={{ flex: 1 }} />
            <Button title={t('recordPayment')} icon="rupee" onPress={() => setPaying((p) => !p)} style={{ flex: 1 }} />
          </View>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Switch value={!!c.notify_consent} trackColor={{ true: C.brand }} onValueChange={async (v) => { await api(`/customers/${id}`, { method: 'PATCH', body: { notify_consent: v } }); load(); }} />
          <Text style={[T.small, { flex: 1 }]}>{t('consent')}</Text>
        </View>
      </Card>

      {paying && (
        <PaymentForm maxPaise={d.balance_paise} onSubmit={async (amount, method) => {
          await api(`/customers/${id}/payments`, { body: { amount, method } });
          setPaying(false); await load();
        }} />
      )}

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label={`${t('purchases')} (${d.bills.length})`} active={tab === 'bills'} onPress={() => setTab('bills')} />
        <Chip label={`${t('payments')} (${d.payments.length})`} active={tab === 'payments'} onPress={() => setTab('payments')} />
      </View>
      <Card>
        {tab === 'bills'
          ? (d.bills.length === 0 ? <Empty text={t('noData')} /> : d.bills.map((b: any) => (
            <Row key={b.id} title={`${b.bill_no} · ${rupees(b.total_paise)}`}
              subtitle={`${fmtDate(b.created_at)}${b.kind === 'credit' && b.status !== 'PAID' ? ` · ${t('due')} ${fmtDate(b.due_date)} · ${t('balance')} ${rupees(b.total_paise - b.paid_paise)}` : ''}`}
              right={<Badge status={b.status} label={t(('status_' + b.status) as any)} />}
              onPress={() => router.push(`/bill/${b.id}`)} />
          )))
          : (d.payments.length === 0 ? <Empty text={t('noData')} /> : d.payments.map((p: any) => (
            <Row key={p.id} title={`${rupees(p.amount_paise)} · ${p.method.toUpperCase()}`} subtitle={`${fmtDateTime(p.created_at)} · ${p.bill_no}`} />
          )))}
      </Card>
    </Screen>
  );
}
