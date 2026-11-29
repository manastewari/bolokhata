import React from 'react';
import { Text, View } from 'react-native';
import { C, T } from '@/lib/theme';
import { qty, rupees } from '@/lib/format';
import { Card, Chip } from './ui';
import { useT } from '@/lib/i18n';

export type DraftItem = { name: string; quantity: number | null; unit: string | null; unit_price_paise: number | null; line_total_paise: number | null; price_basis?: string };

export function BillPreview({ items, total, discount, kind, customer, method, onKind, onMethod, questions }: {
  items: DraftItem[]; total: number; discount?: number; kind?: string | null; customer?: { name: string; phone?: string | null; id?: number; ambiguous?: any[] } | null;
  method?: string | null; onKind?: (k: 'walkin' | 'credit') => void; onMethod?: (m: 'cash' | 'upi') => void; questions?: string[];
}) {
  const { t } = useT();
  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={T.h3}>{customer?.name ? customer.name : t('walkin')}</Text>
        {customer?.name && !customer.id ? <Text style={{ color: C.accent, fontWeight: '700', fontSize: 12 }}>NEW</Text> : null}
      </View>
      {customer?.phone ? <Text style={T.small}>{customer.phone}</Text> : null}

      <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 6 }}>
        {items.map((it, i) => {
          const missing = it.line_total_paise === null;
          return (
            <View key={i} style={{ flexDirection: 'row', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.line, gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={[T.body, { fontWeight: '600', textTransform: 'capitalize' }]}>{it.name}</Text>
                <Text style={[T.small, missing && { color: C.danger }]}>
                  {qty(it.quantity)}{it.unit ? ' ' + it.unit : ''} × {it.unit_price_paise !== null ? rupees(it.unit_price_paise) : '?'}
                </Text>
              </View>
              <Text style={[T.body, T.money, { fontWeight: '700', color: missing ? C.danger : C.ink }]}>{missing ? '?' : rupees(it.line_total_paise!)}</Text>
            </View>
          );
        })}
      </View>
      {discount ? <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={T.small}>{t('discount')}</Text><Text style={T.small}>−{rupees(discount)}</Text></View> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={T.h2}>{t('total')}</Text>
        <Text style={[T.h1, T.money]}>{rupees(total)}</Text>
      </View>

      {onKind && (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Chip label={`${t('walkin')} · ${t('cash')}`} active={kind !== 'credit' && method !== 'upi'} onPress={() => { onKind('walkin'); onMethod?.('cash'); }} />
          <Chip label={`${t('walkin')} · UPI`} active={kind !== 'credit' && method === 'upi'} onPress={() => { onKind('walkin'); onMethod?.('upi'); }} />
          <Chip label={t('credit')} active={kind === 'credit'} onPress={() => onKind('credit')} />
        </View>
      )}

      {questions?.length ? (
        <View style={{ backgroundColor: C.warnSoft, borderRadius: 12, padding: 12, gap: 4 }}>
          {questions.map((q, i) => <Text key={i} style={{ color: C.warn, fontWeight: '600' }}>• {q}</Text>)}
        </View>
      ) : null}
    </Card>
  );
}
