import React, { useCallback, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Button, Card, Chip, Empty, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { C, T } from '@/lib/theme';
import { fmtDateTime, maskPhone } from '@/lib/format';

const STATUS_STYLE: Record<string, { fg: string; bg: string }> = {
  sent: { fg: C.ok, bg: C.okSoft }, simulated: { fg: C.warn, bg: C.warnSoft },
  failed: { fg: C.danger, bg: C.dangerSoft }, skipped_no_consent: { fg: C.sub, bg: C.line },
};

export default function Notifications() {
  const { t } = useT();
  const [data, setData] = useState<any>(null);
  const [aud, setAud] = useState<'all' | 'shopkeeper' | 'customer'>('all');
  const [running, setRunning] = useState(false);

  const load = useCallback(async () => {
    setData(await api('/notifications'));
    api('/notifications/read', { body: {} }).catch(() => {});
  }, []);
  useFocusEffect(useCallback(() => { load().catch(() => {}); }, [load]));

  const rows = (data?.notifications || []).filter((n: any) => aud === 'all' || n.audience === aud);
  const simulated = data?.providers?.messaging === 'simulated' || data?.providers?.payments === 'simulated';

  return (
    <Screen edges={[]} onRefresh={load}>
      {simulated && (
        <View style={{ backgroundColor: C.warnSoft, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: C.accent, borderStyle: 'dashed' }}>
          <Text style={{ color: C.warn, fontWeight: '800' }}>{t('simulated')}</Text>
          <Text style={{ color: C.warn }}>{t('simulatedNote')}</Text>
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label={t('all')} active={aud === 'all'} onPress={() => setAud('all')} />
        <Chip label="Me" active={aud === 'shopkeeper'} onPress={() => setAud('shopkeeper')} />
        <Chip label={t('customers')} active={aud === 'customer'} onPress={() => setAud('customer')} />
      </View>
      <Button title={t('runReminders')} kind="secondary" icon="bell" loading={running} onPress={async () => {
        setRunning(true);
        try { const r = await api('/reminders/run', { body: {} }); Alert.alert('Reminders', r.skipped ? 'Outside sending hours (10 AM – 8 PM). Reminders will go out later.' : `${r.sent} reminder(s) sent`); load(); }
        finally { setRunning(false); }
      }} />
      {rows.length === 0 ? <Card><Empty text={t('noData')} /></Card> : rows.map((n: any) => {
        const st = STATUS_STYLE[n.status] || STATUS_STYLE.sent;
        return (
          <Card key={n.id} style={!n.is_read && n.audience === 'shopkeeper' ? { borderLeftWidth: 4, borderLeftColor: C.brand } : undefined}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={[T.small, { fontWeight: '700', color: C.ink }]}>
                {n.audience === 'shopkeeper' ? '🏪 You' : `👤 ${maskPhone(n.to_phone)}`} · {n.type.replace('_', ' ')} · {n.channel}
              </Text>
              <View style={{ backgroundColor: st.bg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 }}>
                <Text style={{ color: st.fg, fontSize: 11, fontWeight: '800' }}>{n.status === 'skipped_no_consent' ? 'NO CONSENT' : n.status.toUpperCase()}</Text>
              </View>
            </View>
            <Text style={T.body}>{n.body}</Text>
            {n.error ? <Text style={{ color: C.danger }}>{n.error}</Text> : null}
            <Text style={T.small}>{fmtDateTime(n.created_at)}</Text>
          </Card>
        );
      })}
    </Screen>
  );
}
