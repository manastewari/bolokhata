import React from 'react';
import { View } from 'react-native';
import { Tabs } from 'expo-router/js-tabs';
import { Icon, IconName } from '@/components/Icon';
import { C } from '@/lib/theme';
import { useT } from '@/lib/i18n';

const icon = (name: IconName) => ({ color }: { color: unknown }) => <Icon name={name} size={24} color={String(color ?? '#A8A29E')} />;

export default function TabsLayout() {
  const { t } = useT();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: C.brand,
        tabBarInactiveTintColor: '#A8A29E',
        tabBarStyle: { height: 68, paddingTop: 6, paddingBottom: 10, backgroundColor: '#fff', borderTopColor: C.line },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('home'), tabBarIcon: icon('home') }} />
      <Tabs.Screen name="customers" options={{ title: t('customers'), tabBarIcon: icon('users') }} />
      <Tabs.Screen
        name="bolo"
        options={{
          title: t('bolo'),
          tabBarIcon: ({ focused }) => (
            <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: focused ? C.brandDark : C.brand, alignItems: 'center', justifyContent: 'center', marginTop: -22, borderWidth: 4, borderColor: '#fff' }}>
              <Icon name="mic" size={28} color="#fff" />
            </View>
          ),
          tabBarLabelStyle: { fontSize: 12, fontWeight: '800' },
        }}
      />
      <Tabs.Screen name="pending" options={{ title: t('pending'), tabBarIcon: icon('clock') }} />
      <Tabs.Screen name="more" options={{ title: t('more'), tabBarIcon: icon('more') }} />
    </Tabs>
  );
}
