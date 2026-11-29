import React, { useCallback, useState } from 'react';
import { Alert, Share, Text, View } from 'react-native';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Badge, Button, Card, Loading, Money, Row, Screen } from '@/components/ui';
import { PaymentForm } from '@/components/PaymentForm';
import { api, getServer } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { C, T } from '@/lib/theme';
import { daysUntil, fmtDate, fmtDateTime, qty, rupees } from '@/lib/format';

export default function BillDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useT();
  const [b, setB] = useState<any>(null);
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => { setB((await api(`/bills/${id}`)).bill); }, [id]);
  useFocusEffect(useCallback(() => { load().catch(() => {}); }, [load]));
  if (!b) return <Screen><Loading /></Screen>;

  const receiptUrl = `${getServer()}/r/${b.public_token}`;
  const d = daysUntil(b.due_date);
  const act = async (key: string, fn: () => Promise<any>, ok: (r: any) => string) => {
    setBusy(key);
    try { const r = await fn(); Alert.alert('✓', ok(r)); load(); } catch (e: any) { Alert.alert(t('error'), e.message); } finally { setBusy(null); }
  };

  return (
    <Screen edges={[]} onRefresh={load}>
      <Stack.Screen options={{ title: `${t('billNo')} ${b.bill_no}` }} />
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={T.h3} onPress={b.customer_id ? () => router.push(`/customer/${b.customer_id}`) : undefined}>
              {b.customer_name || b.walkin_name || t('walkin')} {b.customer_id ? '›' : ''}
            </Text>
            <Text style={T.small}>{fmtDateTime(b.created_at)} · {b.kind === 'credit' ? t('credit') : t('walkin')}</Text>
          </View>
          <Badge status={b.overdue ? 'OVERDUE' : b.status} label={b.overdue ? t('overdue') : t(('status_' + b.status) as any)} />
        </View>
        {b.items.map((i: any) => (
          <View key={i.id} style={{ flexDirection: 'row', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.line }}>
            <View style={{ flex: 1 }}>
              <Text style={[T.body, { textTransform: 'capitalize', fontWeight: '600' }]}>{i.name}</Text>
              <Text style={T.small}>{qty(i.quantity)}{i.unit ? ' ' + i.unit : ''} × {rupees(i.unit_price_paise)}</Text>
            </View>
            <Text style={[T.body, T.money, { fontWeight: '700' }]}>{rupees(i.line_total_paise)}</Text>
          </View>
        ))}
        {b.discount_paise > 0 && <Row title={t('discount')} right={<Text>−{rupees(b.discount_paise)}</Text>} />}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={T.h3}>{t('total')}</Text><Money paise={b.total_paise} style={{ fontSize: 22 }} /></View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={T.body}>{t('paid')}</Text><Money paise={b.paid_paise} color={C.ok} /></View>
        {b.balance_paise > 0 && (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <View>
              <Text style={[T.body, { fontWeight: '700' }]}>{t('balance')}</Text>
              {b.due_date && <Text style={[T.small, b.overdue && { color: C.danger }]}>{t('due')} {fmtDate(b.due_date)} · {d! < 0 ? t('overdueBy', { n: -d! }) : d === 0 ? t('dueToday') : d === 1 ? t('dueTomorrow') : t('dueIn', { n: d! })}</Text>}
            </View>
            <Money paise={b.balance_paise} style={{ fontSize: 22 }} color={C.danger} />
          </View>
        )}
        {b.transcript ? <Text style={[T.small, { fontStyle: 'italic' }]}>🎙 “{b.transcript}”</Text> : null}
      </Card>

      <View style={{ gap: 10 }}>
        {b.balance_paise > 0 && <Button title={t('recordPayment')} icon="rupee" onPress={() => setPaying((p) => !p)} />}
        {paying && <PaymentForm maxPaise={b.balance_paise} onSubmit={async (amount, method) => { await api(`/bills/${id}/payments`, { body: { amount, method } }); setPaying(false); await load(); }} />}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title={t('resendReceipt')} kind="secondary" icon="receipt" loading={busy === 'r'} style={{ flex: 1 }}
            onPress={() => act('r', () => api(`/bills/${id}/resend`, { body: {} }), (r) => r ? `${String(r.channel).toUpperCase()} · ${r.status}` : 'No mobile number on this bill')} />
          <Button title={t('share')} kind="ghost" icon="share" style={{ flex: 1 }} onPress={() => Share.share({ message: `${t('billNo')} ${b.bill_no} – ${rupees(b.total_paise)} (${t(('status_' + b.status) as any)})\n${receiptUrl}` })} />
        </View>
        {b.kind === 'credit' && b.balance_paise > 0 && (
          <Button title={t('sendReminder')} kind="ghost" icon="bell" loading={busy === 'm'}
            onPress={() => act('m', () => api(`/bills/${id}/remind`, { body: {} }), (r) => r.customer.status === 'skipped_no_consent' ? 'Customer has not given messaging consent – only you were notified.' : `${String(r.customer.channel).toUpperCase()} · ${r.customer.status}`)} />
        )}
      </View>

      {b.payments.length > 0 && (
        <Card>
          <Text style={T.h3}>{t('payments')}</Text>
          {b.payments.map((p: any) => <Row key={p.id} title={`${rupees(p.amount_paise)} · ${p.method.toUpperCase()}`} subtitle={`${fmtDateTime(p.created_at)}${p.reference ? ' · ' + p.reference : ''}`} />)}
        </Card>
      )}
    </Screen>
  );
}
