import React, { useCallback, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Avatar, Button, Card, Empty, ErrorText, Input, Money, Row, Screen } from '@/components/ui';
import { MiniMic } from '@/components/MicButton';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { C, T } from '@/lib/theme';
import { daysUntil, maskPhone } from '@/lib/format';
import { speak, useVoiceCapture, voiceTurn } from '@/lib/voice';

export default function Customers() {
  const { t, lang } = useT();
  const { shop } = useAuth();
  const [list, setList] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', notify_consent: true });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setList((await api('/customers')).customers); } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const voice = useVoiceCapture(useCallback(async (text: string) => {
    const r = await voiceTurn(text, {}, lang);
    if (r.customer_id) { speak(r.reply, lang); router.push(`/customer/${r.customer_id}`); return; }
    setQ(text.replace(/\b(ka|ki|khata|dikhao|show|open|profile|customer)\b/gi, '').trim());
  }, [lang]), { languages: shop?.languages });

  const filtered = q ? list.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()) || (c.phone || '').includes(q)) : list;

  return (
    <Screen refreshing={loading} onRefresh={load}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={T.h1}>{t('customers')}</Text>
        <Button title={t('addCustomer')} icon="plus" kind="secondary" onPress={() => setAdding((a) => !a)} />
      </View>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <View style={{ flex: 1 }}><Input placeholder={t('search')} value={q} onChangeText={setQ} /></View>
        <MiniMic state={voice.state} onPress={voice.toggle} />
      </View>
      <ErrorText text={voice.error === 'MIC_DENIED' ? t('micDenied') : voice.error} />

      {adding && (
        <Card>
          <Input label={t('name')} value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} />
          <Input label={t('mobile')} value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} keyboardType="phone-pad" maxLength={14} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Switch value={form.notify_consent} onValueChange={(v) => setForm({ ...form, notify_consent: v })} trackColor={{ true: C.brand }} />
            <Text style={[T.small, { flex: 1 }]}>{t('consent')}</Text>
          </View>
          <ErrorText text={err} />
          <Button title={t('save')} loading={busy} onPress={async () => {
            setBusy(true); setErr(null);
            try {
              const r = await api('/customers', { body: form });
              setAdding(false); setForm({ name: '', phone: '', notify_consent: true });
              router.push(`/customer/${r.customer.id}`);
            } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
          }} />
        </Card>
      )}

      <Card>
        {filtered.length === 0 ? <Empty text={t('noData')} /> : filtered.map((c) => {
          const d = daysUntil(c.next_due);
          return (
            <Row key={c.id} left={<Avatar name={c.name} />} title={c.name}
              subtitle={`${maskPhone(c.phone)}${c.balance_paise > 0 && d !== null ? ' · ' + (d < 0 ? t('overdueBy', { n: -d }) : d === 0 ? t('dueToday') : d === 1 ? t('dueTomorrow') : t('dueIn', { n: d })) : ''}`}
              right={c.balance_paise > 0 ? <Money paise={c.balance_paise} color={c.overdue_paise > 0 ? C.danger : C.ink} /> : <Text style={[T.small, { color: C.ok }]}>✓</Text>}
              onPress={() => router.push(`/customer/${c.id}`)} />
          );
        })}
      </Card>
    </Screen>
  );
}
