import React, { useCallback, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Button, Card, Chip, Empty, ErrorText, Input, Money, Row, Screen } from '@/components/ui';
import { MicButton } from '@/components/MicButton';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { C, T } from '@/lib/theme';
import { fmtDateTime, rupees } from '@/lib/format';
import { speak, useVoiceCapture, voiceTurn } from '@/lib/voice';

const CATS = ['stock_purchase', 'rent', 'electricity', 'salary', 'transport', 'food_tea', 'maintenance', 'utilities', 'taxes_fees', 'other'];
const label = (c: string) => c.replace('_', ' ').replace(/\b\w/g, (x) => x.toUpperCase());

export default function Expenses() {
  const { t, lang } = useT();
  const { shop } = useAuth();
  const [period, setPeriod] = useState<'today' | 'week' | 'month'>('month');
  const [data, setData] = useState<any>(null);
  const [form, setForm] = useState({ description: '', amount: '', category: 'other', method: 'cash' });
  const [show, setShow] = useState(false);
  const [session, setSession] = useState<any>({});
  const [reply, setReply] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => { setData(await api(`/expenses?period=${period}`)); }, [period]);
  useFocusEffect(useCallback(() => { load().catch(() => {}); }, [load]));

  // Voice: "bijli bill 1200 diya" → confirm → saved
  const voice = useVoiceCapture(useCallback(async (text: string) => {
    const r = await voiceTurn(text, session, lang);
    setSession(r.session || {}); setReply(r.reply); speak(r.reply, lang);
    if (r.stage === 'done') load();
  }, [session, lang, load]), { languages: shop?.languages });

  return (
    <Screen edges={[]} onRefresh={load}>
      <Card style={{ alignItems: 'center' }}>
        <MicButton state={voice.state} level={voice.level} onPress={voice.toggle} size={76} label={voice.state === 'idle' ? '“Bijli bill 1200 rupaye diya”' : voice.state === 'recording' ? t('listening') : t('thinking')} />
        {reply && <Text style={[T.body, { textAlign: 'center' }]}>{reply}</Text>}
        {session.action && (
          <View style={{ flexDirection: 'row', gap: 10, alignSelf: 'stretch' }}>
            <Button title={t('cancel')} kind="ghost" style={{ flex: 1 }} onPress={async () => { const r = await voiceTurn('cancel', session, lang); setSession({}); setReply(r.reply); }} />
            <Button title={t('save')} icon="check" style={{ flex: 2 }} onPress={async () => { const r = await voiceTurn('confirm', session, lang); setSession(r.session || {}); setReply(r.reply); load(); }} />
          </View>
        )}
        <ErrorText text={voice.error === 'MIC_DENIED' ? t('micDenied') : voice.error} />
      </Card>

      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        {(['today', 'week', 'month'] as const).map((p) => <Chip key={p} label={t(p)} active={period === p} onPress={() => setPeriod(p)} />)}
        <View style={{ flex: 1 }} />
        <Button title={t('addExpense')} kind="secondary" icon="plus" onPress={() => setShow((s) => !s)} />
      </View>

      {show && (
        <Card>
          <Input label={t('description')} value={form.description} onChangeText={(v) => setForm({ ...form, description: v })} />
          <Input label={t('amount')} value={form.amount} onChangeText={(v) => setForm({ ...form, amount: v })} keyboardType="decimal-pad" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {CATS.map((c) => <Chip key={c} label={label(c)} active={form.category === c} onPress={() => setForm({ ...form, category: c })} />)}
          </ScrollView>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Chip label={t('cash')} active={form.method === 'cash'} onPress={() => setForm({ ...form, method: 'cash' })} />
            <Chip label="UPI" active={form.method === 'upi'} onPress={() => setForm({ ...form, method: 'upi' })} />
          </View>
          <ErrorText text={err} />
          <Button title={t('save')} onPress={async () => {
            try { await api('/expenses', { body: form }); setForm({ description: '', amount: '', category: 'other', method: 'cash' }); setShow(false); setErr(null); load(); }
            catch (e: any) { setErr(e.message); }
          }} />
        </Card>
      )}

      {data && (
        <>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={T.h3}>{t('expense')}</Text><Money paise={data.total_paise} style={{ fontSize: 22 }} color={C.warn} />
            </View>
            {data.by_category.map((c: any) => (
              <View key={c.category} style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={T.body}>{label(c.category)}</Text><Text style={[T.body, T.money]}>{rupees(c.total_paise)}</Text></View>
                <View style={{ height: 6, backgroundColor: C.line, borderRadius: 3 }}><View style={{ height: 6, borderRadius: 3, backgroundColor: C.accent, width: `${Math.max(3, (c.total_paise / Math.max(1, data.total_paise)) * 100)}%` }} /></View>
              </View>
            ))}
          </Card>
          <Card>
            {data.expenses.length === 0 ? <Empty text={t('noData')} /> : data.expenses.map((e: any) => (
              <Row key={e.id} title={e.description} subtitle={`${label(e.category)} · ${e.method.toUpperCase()} · ${fmtDateTime(e.spent_on)}`}
                right={<Text style={[T.body, T.money, { fontWeight: '700' }]}>{rupees(e.amount_paise)}</Text>}
                onPress={() => Alert.alert(e.description, rupees(e.amount_paise), [{ text: t('cancel') }, { text: 'Delete', style: 'destructive', onPress: async () => { await api(`/expenses/${e.id}`, { method: 'DELETE' }); load(); } }])} />
            ))}
          </Card>
        </>
      )}
    </Screen>
  );
}
