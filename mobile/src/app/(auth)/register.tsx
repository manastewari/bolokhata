import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, Text } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, ErrorText, Input, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { C } from '@/lib/theme';
import { Lang, translate } from '@/lib/i18n';
import { Brand, ServerField } from '@/components/AuthBits';

export default function Register() {
  const { register } = useAuth();
  const params = useLocalSearchParams<{ lang?: Lang }>();
  const lang = (params.lang as Lang) || 'en';
  const t = (k: any) => translate(lang, k);
  const [f, setF] = useState({ owner_name: '', shop_name: '', phone: '', password: '', address: '', upi_id: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <Brand lang={lang} />
        <Input label={t('ownerName')} value={f.owner_name} onChangeText={set('owner_name')} textContentType="name" />
        <Input label={t('shopName')} value={f.shop_name} onChangeText={set('shop_name')} />
        <Input label={t('mobile')} value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" maxLength={14} />
        <Input label={t('password')} value={f.password} onChangeText={set('password')} secureTextEntry textContentType="newPassword" />
        <Input label={t('address')} value={f.address} onChangeText={set('address')} />
        <Input label={t('upiId')} value={f.upi_id} onChangeText={set('upi_id')} autoCapitalize="none" placeholder="name@okbank" />
        <ErrorText text={err} />
        <Button big title={t('register')} loading={busy} onPress={async () => {
          setErr(null); setBusy(true);
          try { await register({ ...f, ui_language: lang }); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
        }} />
        <Pressable onPress={() => router.back()} style={{ padding: 12 }}><Text style={{ textAlign: 'center', color: C.brandDark, fontWeight: '700', fontSize: 16 }}>{t('haveAccount')}</Text></Pressable>
        <ServerField />
      </Screen>
    </KeyboardAvoidingView>
  );
}
