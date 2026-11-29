import React from 'react';
import { Text } from 'react-native';
import { router } from 'expo-router';
import { Card, Row, Screen } from '@/components/ui';
import { Icon, IconName } from '@/components/Icon';
import { useT, TKey } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import { C, T } from '@/lib/theme';

const ITEMS: { key: TKey; icon: IconName; href: string }[] = [
  { key: 'transactions', icon: 'list', href: '/transactions' },
  { key: 'expenses', icon: 'wallet', href: '/expenses' },
  { key: 'notifications', icon: 'bell', href: '/notifications' },
  { key: 'settings', icon: 'cog', href: '/settings' },
];

export default function More() {
  const { t } = useT();
  const { logout, shop } = useAuth();
  return (
    <Screen>
      <Text style={T.h1}>{t('more')}</Text>
      <Card>
        {ITEMS.map((i) => (
          <Row key={i.key} left={<Icon name={i.icon} color={C.brand} />} title={t(i.key)} right={<Icon name="chevron" color={C.sub} size={20} />} onPress={() => router.push(i.href as any)} />
        ))}
      </Card>
      <Card>
        <Row title={shop?.shop_name || ''} subtitle={shop?.phone} />
        <Row left={<Icon name="x" color={C.danger} />} title={t('logout')} onPress={logout} />
      </Card>
    </Screen>
  );
}
