import React, { useCallback, useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Avatar, Badge, Card, Chip, ErrorText, Loading, Money, Row, Screen, SectionTitle, Stat } from '@/components/ui';
import { MiniMic } from '@/components/MicButton';
import { MiniChart } from '@/components/MiniChart';
import { Icon } from '@/components/Icon';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { C, T } from '@/lib/theme';
import { fmtDate, rupees } from '@/lib/format';
import { speak, useVoiceCapture, voiceTurn } from '@/lib/voice';

export default function Dashboard() {
  const { shop } = useAuth();
  const { t, lang } = useT();
  const { width } = useWindowDimensions();
  const [d, setD] = useState<any>(null);
  const [period, setPeriod] = useState<'today' | 'week' | 'month'>('today');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ q: string; a: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setD(await api('/dashboard')); setErr(null); } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onText = useCallback(async (text: string) => {
    const r = await voiceTurn(text, {}, lang);
    if (['create_bill', 'update_bill', 'record_payment', 'add_expense', 'add_customer'].includes(r.intent)) {
      router.push({ pathname: '/bolo', params: { q: text, k: String(Date.now()) } });
      return;
    }
    setAnswer({ q: text, a: r.reply });
    speak(r.reply, lang);
    if (r.intent === 'find_customer' && r.customer_id) router.push(`/customer/${r.customer_id}`);
  }, [lang]);
  const voice = useVoiceCapture(onText, { languages: shop?.languages });

  const s = d?.[period];
  return (
    <Screen refreshing={loading} onRefresh={load}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={T.small}>Namaste, {shop?.owner_name?.split(' ')[0]}</Text>
          <Text style={T.h1} numberOfLines={1}>{shop?.shop_name}</Text>
        </View>
        <Pressable onPress={() => router.push('/notifications')} style={{ padding: 6 }}>
          <Icon name="bell" color={C.ink} />
          {d?.unread_notifications > 0 && <View style={{ position: 'absolute', top: 4, right: 4, width: 10, height: 10, borderRadius: 5, backgroundColor: C.danger }} />}
        </Pressable>
      </View>

      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.brandSoft }}>
        <MiniMic state={voice.state} onPress={voice.toggle} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.brandDark, fontWeight: '700' }}>{voice.state === 'recording' ? t('listening') : voice.state === 'processing' ? t('thinking') : t('askAnything')}</Text>
          {answer && <Text style={[T.body, { marginTop: 4 }]}>{answer.a}</Text>}
        </View>
      </Card>
      <ErrorText text={voice.error === 'MIC_DENIED' ? t('micDenied') : voice.error || err} />

      {!d ? <Loading /> : (
        <>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(['today', 'week', 'month'] as const).map((p) => <Chip key={p} label={t(p)} active={period === p} onPress={() => setPeriod(p)} />)}
          </View>
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
            <Stat label={t('sales')} paise={s.sales_paise} sub={`${s.bill_count} ${t('bills')} · ${t('saleCredit')} ${rupees(s.credit_sales_paise)}`} />
            <Stat label={t('received')} paise={s.collections_paise} tone="ok" sub={s.credit_recovered_paise ? `${t('recovered')} ${rupees(s.credit_recovered_paise)}` : `${t('cash')} ${rupees(s.collections_cash_paise)} · UPI ${rupees(s.collections_digital_paise)}`} />
          </View>
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
            <Stat label={t('expense')} paise={s.expenses_paise} tone="warn" />
            <Stat label={t('net')} paise={s.net_paise} tone={s.net_paise >= 0 ? 'ok' : 'danger'} />
          </View>

          <Card onPress={() => router.push('/pending')}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ gap: 2 }}>
                <Text style={T.small}>{t('outstanding')}</Text>
                <Money paise={d.outstanding.outstanding_paise} style={{ fontSize: 26 }} />
              </View>
              <Icon name="chevron" color={C.sub} />
            </View>
            <View style={{ flexDirection: 'row', gap: 16 }}>
              <Text style={{ color: C.danger, fontWeight: '700' }}>{t('overdue')}: {rupees(d.outstanding.overdue_paise)} ({d.outstanding.overdue_bills})</Text>
              <Text style={{ color: C.warn, fontWeight: '600' }}>{t('dueSoon')}: {d.outstanding.due_soon_bills}</Text>
            </View>
          </Card>

          <Card>
            <Text style={T.h3}>{t('last14')}</Text>
            <MiniChart data={d.series} width={width - 64} labels={{ sales: t('sales'), received: t('received') }} />
          </Card>

          {d.top_debtors.length > 0 && (
            <Card>
              <SectionTitle>{t('topDebtors')}</SectionTitle>
              {d.top_debtors.map((c: any) => (
                <Row key={c.id} left={<Avatar name={c.name} size={36} />} title={c.name}
                  subtitle={c.next_due ? `${t('due')} ${fmtDate(c.next_due)}` : undefined}
                  right={<Money paise={c.balance_paise} color={c.overdue_paise > 0 ? C.danger : C.ink} />}
                  onPress={() => router.push(`/customer/${c.id}`)} />
              ))}
            </Card>
          )}

          <Card>
            <SectionTitle action={<Pressable onPress={() => router.push('/transactions')}><Text style={{ color: C.brandDark, fontWeight: '700' }}>{t('transactions')} ›</Text></Pressable>}>{t('recent')}</SectionTitle>
            {d.recent_bills.length === 0 ? <Text style={T.small}>{t('noData')}</Text> : d.recent_bills.map((b: any) => (
              <Row key={b.id} title={b.customer_name || b.walkin_name || t('walkin')} subtitle={`${b.bill_no} · ${fmtDate(b.created_at)} · ${b.item_count} ${t('items')}`}
                right={<View style={{ alignItems: 'flex-end', gap: 4 }}><Money paise={b.total_paise} /><Badge status={b.status} label={t(('status_' + b.status) as any)} /></View>}
                onPress={() => router.push(`/bill/${b.id}`)} />
            ))}
          </Card>
        </>
      )}
    </Screen>
  );
}

