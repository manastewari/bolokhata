import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { Button, ErrorText, Input, Screen, Chip } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { Brand, ServerField } from '@/components/AuthBits';
import { C, T } from '@/lib/theme';
import { LANGS, Lang, translate } from '@/lib/i18n';
import { IS_DEMO } from '@/lib/api';

export default function Login() {
  const { login } = useAuth();
  const [lang, setLang] = useState<Lang>('en');
  const [phone, setPhone] = useState(IS_DEMO ? '9999999999' : '');
  const [password, setPassword] = useState(IS_DEMO ? 'demo123' : '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const t = (k: any) => translate(lang, k);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
          {LANGS.map((l) => <Chip key={l.code} label={l.label} active={lang === l.code} onPress={() => setLang(l.code)} />)}
        </View>
        <Brand lang={lang} />
        <Input label={t('mobile')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={14} placeholder="98xxxxxxxx" textContentType="telephoneNumber" />
        <Input label={t('password')} value={password} onChangeText={setPassword} secureTextEntry textContentType="password" />
        <ErrorText text={err} />
        <Button big title={t('login')} loading={busy} onPress={async () => {
          setErr(null); setBusy(true);
          try { await login(phone, password); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
        }} />
        <Link href={{ pathname: '/register', params: { lang } }} asChild>
          <Pressable style={{ padding: 12 }}><Text style={{ textAlign: 'center', color: C.brandDark, fontWeight: '700', fontSize: 16 }}>{t('noAccount')}</Text></Pressable>
        </Link>
        {IS_DEMO ? <Text style={[T.small, { textAlign: 'center' }]}>Web demo · sample shop pre-filled · data stays in this browser</Text> : <ServerField />}
      </Screen>
    </KeyboardAvoidingView>
  );
}
