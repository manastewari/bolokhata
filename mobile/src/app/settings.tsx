import React, { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { Button, Card, Chip, ErrorText, Input, Screen } from '@/components/ui';
import { api, getServer, setServer } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { LANGS, SPEECH_LANGS, useT } from '@/lib/i18n';
import { C, T } from '@/lib/theme';

export default function Settings() {
  const { shop, updateShop, logout } = useAuth();
  const { t } = useT();
  const [f, setF] = useState({ shop_name: shop?.shop_name || '', owner_name: shop?.owner_name || '', address: shop?.address || '', upi_id: shop?.upi_id || '', email: shop?.email || '' });
  const [health, setHealth] = useState<any>(null);
  const [server, setSrv] = useState(getServer());
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { api('/health').then(setHealth).catch(() => setHealth(null)); }, []);
  if (!shop) return null;

  const save = async (patch: any) => {
    setErr(null);
    try { await updateShop(patch); setMsg('✓'); setTimeout(() => setMsg(null), 1500); } catch (e: any) { setErr(e.message); }
  };
  const toggleSpeech = (code: string) => {
    const cur = shop.languages || [];
    const next = cur.includes(code) ? cur.filter((x) => x !== code) : [...cur, code].slice(0, 5);
    save({ languages: next });
  };
  const integ = health?.integrations;

  return (
    <Screen edges={[]}>
      <Card>
        <Text style={T.h3}>{t('language')}</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {LANGS.map((l) => <Chip key={l.code} label={l.label} active={shop.ui_language === l.code} onPress={() => save({ ui_language: l.code })} />)}
        </View>
        <Text style={[T.h3, { marginTop: 6 }]}>{t('speechLanguages')}</Text>
        <Text style={T.small}>Voice transcription uses these languages. Pick 2 for mixed speech like Hinglish.</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {SPEECH_LANGS.map((l) => <Chip key={l.code} label={l.label} active={shop.languages?.includes(l.code)} onPress={() => toggleSpeech(l.code)} />)}
        </View>
      </Card>

      <Card>
        <Text style={T.h3}>{t('receiptChannel')}</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip label="WhatsApp" active={shop.receipt_channel === 'whatsapp'} onPress={() => save({ receipt_channel: 'whatsapp' })} />
          <Chip label="SMS" active={shop.receipt_channel === 'sms'} onPress={() => save({ receipt_channel: 'sms' })} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Switch value={shop.notify_shopkeeper} onValueChange={(v) => save({ notify_shopkeeper: v })} trackColor={{ true: C.brand }} />
          <Text style={[T.body, { flex: 1 }]}>{t('notifyMe')}</Text>
        </View>
      </Card>

      <Card>
        <Text style={T.h3}>{t('profile')}</Text>
        <Input label={t('shopName')} value={f.shop_name} onChangeText={(v) => setF({ ...f, shop_name: v })} />
        <Input label={t('ownerName')} value={f.owner_name} onChangeText={(v) => setF({ ...f, owner_name: v })} />
        <Input label={t('address')} value={f.address} onChangeText={(v) => setF({ ...f, address: v })} />
        <Input label={t('upiId')} value={f.upi_id} onChangeText={(v) => setF({ ...f, upi_id: v })} autoCapitalize="none" />
        <Input label="Email" value={f.email} onChangeText={(v) => setF({ ...f, email: v })} autoCapitalize="none" keyboardType="email-address" />
        <ErrorText text={err} />
        <Button title={msg || t('save')} onPress={() => save(f)} />
      </Card>

      <Card>
        <Text style={T.h3}>{t('integrations')}</Text>
        {integ ? (
          <>
            <Text style={T.body}>🎙 Voice: {integ.voice === 'openai' ? 'OpenAI ✓' : integ.voice === 'wispr_flow' ? 'Wispr Flow ✓' : integ.voice === 'browser_demo' ? 'Browser demo' : 'Voice not configured on server – use “Type instead”'}</Text>
            <Text style={T.body}>🧠 Understanding: {integ.ai === 'openai' ? 'OpenAI ✓' : integ.ai === 'claude' ? 'Claude AI ✓' : 'Built-in rules (limited language support)'}</Text>
            <Text style={T.body}>💳 Payments: {integ.payments === 'razorpay' ? 'Razorpay ✓' : 'SIMULATED gateway'}</Text>
            <Text style={T.body}>💬 SMS/WhatsApp: {integ.messaging === 'twilio' ? 'Twilio ✓' : 'SIMULATED (outbox only)'}</Text>
          </>
        ) : <Text style={T.small}>Server not reachable</Text>}
        <Input label={t('server')} value={server} onChangeText={setSrv} autoCapitalize="none" keyboardType="url" />
        <Button title={t('save')} kind="secondary" onPress={async () => { await setServer(server); api('/health').then(setHealth).catch(() => setHealth(null)); }} />
      </Card>

      <Button title={t('logout')} kind="danger" onPress={logout} />
      <Text style={[T.small, { textAlign: 'center' }]}>Customer messages are only sent to customers who agreed (consent switch on their profile). Data stays on your BoloKhata server.</Text>
    </Screen>
  );
}
