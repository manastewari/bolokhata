import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Chip, ErrorText, Input } from './ui';
import { useT } from '@/lib/i18n';
import { rupees } from '@/lib/format';

export function PaymentForm({ maxPaise, onSubmit }: { maxPaise: number; onSubmit: (amount: number, method: 'cash' | 'upi') => Promise<void> }) {
  const { t } = useT();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'cash' | 'upi'>('cash');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Card>
      <Input label={`${t('amount')} (max ${rupees(maxPaise)})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Chip label={t('cash')} active={method === 'cash'} onPress={() => setMethod('cash')} />
        <Chip label="UPI" active={method === 'upi'} onPress={() => setMethod('upi')} />
        <Chip label={`Full ${rupees(maxPaise)}`} onPress={() => setAmount(String(maxPaise / 100))} />
      </View>
      <ErrorText text={err} />
      <Button title={t('recordPayment')} icon="check" loading={busy} onPress={async () => {
        const v = Number(amount);
        if (!(v > 0)) { setErr(t('amount') + '?'); return; }
        setBusy(true); setErr(null);
        try { await onSubmit(v, method); setAmount(''); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
      }} />
    </Card>
  );
}
