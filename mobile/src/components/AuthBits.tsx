import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Input } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { C, T } from '@/lib/theme';
import { getServer, setServer } from '@/lib/api';
import { Lang, translate } from '@/lib/i18n';

export function ServerField() {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(getServer());
  useEffect(() => setUrl(getServer()), [open]);
  if (!open) return <Pressable onPress={() => setOpen(true)}><Text style={[T.small, { textAlign: 'center' }]}>Server: {getServer()} · change</Text></Pressable>;
  return (
    <View style={{ gap: 8 }}>
      <Input label="Server address" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      <Button title="Use this server" kind="secondary" onPress={async () => { await setServer(url); setOpen(false); }} />
    </View>
  );
}

export function Brand({ lang }: { lang: Lang }) {
  return (
    <View style={{ alignItems: 'center', gap: 10, marginTop: 24, marginBottom: 8 }}>
      <View style={{ width: 84, height: 84, borderRadius: 26, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="mic" size={44} color="#fff" />
      </View>
      <Text style={[T.h1, { fontSize: 32 }]}>BoloKhata</Text>
      <Text style={[T.body, { color: C.sub }]}>{translate(lang, 'tagline')}</Text>
    </View>
  );
}

