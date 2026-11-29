import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/lib/api';
import { C, T } from '@/lib/theme';
import { maskPhone, rupees } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { useVoiceCapture } from '@/lib/voice';
import { Avatar, Button, ErrorText, Input, Row } from './ui';
import { Icon } from './Icon';
import { MiniMic } from './MicButton';

export type PickedCustomer = { id?: number; name: string; phone?: string | null; notify_consent?: boolean };

/** Choose whose khata (account) this bill goes to — search by typing or by speaking the name. */
export function CustomerPicker({ visible, suggested, onClose, onPick }: {
  visible: boolean; suggested?: PickedCustomer | null; onClose: () => void; onPick: (c: PickedCustomer) => void;
}) {
  const { shop } = useAuth();
  const [list, setList] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', notify_consent: true });
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setQ(''); setErr(null);
    setAdding(!!suggested && !suggested.id);
    setForm({ name: suggested && !suggested.id ? suggested.name : '', phone: suggested?.phone || '', notify_consent: true });
    api('/customers').then((r) => setList(r.customers)).catch((e) => setErr(e.message));
  }, [visible, suggested]);

  // Speak a name to search (Wispr Flow transcribes it)
  const voice = useVoiceCapture(async (text) => setQ(text.replace(/\b(ke|ka|ki|khate|khata|account|mein|me|to|add|daal|do|dalo)\b/gi, '').replace(/[.,]/g, '').trim()), { languages: shop?.languages });

  const s = q.toLowerCase();
  const filtered = s ? list.filter((c) => c.name.toLowerCase().includes(s) || (c.phone || '').includes(s)) : list;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 }}>
          <Text style={[T.h2, { flex: 1 }]}>Add to whose account?</Text>
          <Pressable onPress={onClose} hitSlop={10}><Icon name="x" color={C.ink} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 12 }} keyboardShouldPersistTaps="handled">
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <View style={{ flex: 1 }}><Input placeholder="Search or say the name" value={q} onChangeText={setQ} /></View>
            <MiniMic state={voice.state} onPress={voice.toggle} />
          </View>
          <ErrorText text={voice.error === 'MIC_DENIED' ? 'Microphone permission is needed.' : voice.error || err} />

          {suggested?.id && !q && (
            <View style={{ backgroundColor: C.brandSoft, borderRadius: 14, paddingHorizontal: 12 }}>
              <Text style={[T.small, { paddingTop: 10, color: C.brandDark, fontWeight: '700' }]}>You said</Text>
              <Row left={<Avatar name={suggested.name} />} title={suggested.name} subtitle={maskPhone(suggested.phone)} onPress={() => onPick(suggested)} right={<Icon name="chevron" color={C.brandDark} />} />
            </View>
          )}

          <Pressable onPress={() => setAdding((a) => !a)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, backgroundColor: '#fff', borderRadius: 14 }}>
            <Icon name="plus" color={C.brand} />
            <Text style={{ color: C.brandDark, fontWeight: '700', fontSize: 16 }}>New customer</Text>
          </Pressable>
          {adding && (
            <View style={{ backgroundColor: '#fff', borderRadius: 14, padding: 14, gap: 10 }}>
              <Input label="Name" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} />
              <Input label="Mobile number" value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} keyboardType="phone-pad" maxLength={14} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Switch value={form.notify_consent} onValueChange={(v) => setForm({ ...form, notify_consent: v })} trackColor={{ true: C.brand }} />
                <Text style={[T.small, { flex: 1 }]}>Customer agreed to get bills & reminders on SMS/WhatsApp</Text>
              </View>
              <Button title="Use this customer" onPress={() => {
                const digits = form.phone.replace(/\D/g, '');
                if (!form.name.trim()) return setErr('Enter a name');
                if (digits.length < 10) return setErr('Enter a 10-digit mobile number');
                onPick({ name: form.name.trim(), phone: digits.slice(-10), notify_consent: form.notify_consent });
              }} />
            </View>
          )}

          <View style={{ backgroundColor: '#fff', borderRadius: 14, paddingHorizontal: 12 }}>
            {filtered.length === 0 ? <Text style={[T.small, { padding: 16, textAlign: 'center' }]}>No customers found</Text> : filtered.map((c) => (
              <Row key={c.id} left={<Avatar name={c.name} />} title={c.name} subtitle={maskPhone(c.phone)}
                right={c.balance_paise > 0 ? <Text style={[T.small, { color: c.overdue_paise > 0 ? C.danger : C.ink, fontWeight: '700' }]}>owes {rupees(c.balance_paise)}</Text> : undefined}
                onPress={() => onPick({ id: c.id, name: c.name, phone: c.phone })} />
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
