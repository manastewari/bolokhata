import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { C, R, T } from '@/lib/theme';
import { qty, rupees } from '@/lib/format';
import { Card } from './ui';
import { Icon } from './Icon';

export type CheckItem = {
  name: string; quantity: number | null; unit: string | null; unit_price_paise: number | null; line_total_paise: number | null; excluded?: boolean;
};

/** Spoken items as a tickable checklist. Untick = not billed. Tap a row to fix quantity/price. */
export function BillChecklist({ items, total, questions, customerName, onToggle, onEdit, onRemove }: {
  items: CheckItem[]; total: number; questions?: string[]; customerName?: string | null;
  onToggle: (i: number) => void; onEdit: (i: number, v: { quantity: number; unit_price: number }) => void; onRemove: (i: number) => void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [p, setP] = useState('');
  const count = items.filter((i) => !i.excluded).length;

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={T.h3}>Bill checklist</Text>
        <Text style={T.small}>{count} of {items.length} ticked{customerName ? ` · ${customerName}` : ''}</Text>
      </View>

      {items.map((it, i) => {
        const missing = it.line_total_paise === null && !it.excluded;
        const on = !it.excluded;
        return (
          <View key={i} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 10, gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => onToggle(i)} hitSlop={10}
                style={{ width: 30, height: 30, borderRadius: 8, borderWidth: 2, borderColor: on ? C.brand : '#D6D3D1', backgroundColor: on ? C.brand : '#fff', alignItems: 'center', justifyContent: 'center' }}>
                {on && <Icon name="check" size={18} color="#fff" stroke={3} />}
              </Pressable>
              <Pressable style={{ flex: 1 }} onPress={() => { setEditing(editing === i ? null : i); setQ(it.quantity != null ? String(it.quantity) : ''); setP(it.unit_price_paise != null ? String(it.unit_price_paise / 100) : ''); }}>
                <Text style={[T.body, { fontWeight: '600', textTransform: 'capitalize', textDecorationLine: on ? 'none' : 'line-through', color: on ? C.ink : C.sub }]}>{it.name}</Text>
                <Text style={[T.small, missing && { color: C.danger, fontWeight: '600' }]}>
                  {qty(it.quantity)}{it.unit ? ' ' + it.unit : ''} × {it.unit_price_paise != null ? rupees(it.unit_price_paise) : '₹?'}  ·  tap to edit
                </Text>
              </Pressable>
              <Text style={[T.body, T.money, { fontWeight: '700', color: missing ? C.danger : on ? C.ink : C.sub }]}>
                {it.line_total_paise == null ? '?' : rupees(it.line_total_paise)}
              </Text>
            </View>
            {editing === i && (
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingLeft: 42 }}>
                <TextInput value={q} onChangeText={setQ} keyboardType="decimal-pad" placeholder="Qty" placeholderTextColor="#A8A29E" style={inp} />
                <TextInput value={p} onChangeText={setP} keyboardType="decimal-pad" placeholder={`₹ per ${it.unit || 'unit'}`} placeholderTextColor="#A8A29E" style={[inp, { flex: 1.4 }]} />
                <Pressable onPress={() => { if (Number(q) > 0 && Number(p) >= 0 && p !== '') { onEdit(i, { quantity: Number(q), unit_price: Number(p) }); setEditing(null); } }} style={btn(C.brand)}>
                  <Icon name="check" size={18} color="#fff" />
                </Pressable>
                <Pressable onPress={() => { onRemove(i); setEditing(null); }} style={btn(C.dangerSoft)}>
                  <Icon name="x" size={18} color={C.danger} />
                </Pressable>
              </View>
            )}
          </View>
        );
      })}

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}>
        <Text style={T.h2}>Total</Text>
        <Text style={[T.h1, T.money]}>{rupees(total)}</Text>
      </View>

      {questions?.length ? (
        <View style={{ backgroundColor: C.warnSoft, borderRadius: 12, padding: 12, gap: 4 }}>
          {questions.map((x, k) => <Text key={k} style={{ color: C.warn, fontWeight: '600' }}>• {x}</Text>)}
        </View>
      ) : null}
    </Card>
  );
}

const inp = { flex: 1, borderWidth: 1, borderColor: C.line, borderRadius: R.sm, paddingHorizontal: 10, paddingVertical: 9, fontSize: 16, color: C.ink, backgroundColor: '#fff', minWidth: 0 } as const;
const btn = (bg: string) => ({ width: 42, height: 42, borderRadius: R.sm, backgroundColor: bg, alignItems: 'center' as const, justifyContent: 'center' as const });
