import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Rect, Line } from 'react-native-svg';
import { C, T } from '@/lib/theme';

type Pt = { date: string; sales_paise: number; collections_paise: number; expenses_paise: number };

export function MiniChart({ data, width = 320, height = 120, labels }: { data: Pt[]; width?: number; height?: number; labels: { sales: string; received: string } }) {
  const max = Math.max(1, ...data.map((d) => Math.max(d.sales_paise, d.collections_paise)));
  const slot = width / data.length;
  const bw = Math.max(3, slot / 2 - 2);
  return (
    <View style={{ gap: 6 }}>
      <Svg width={width} height={height}>
        <Line x1={0} y1={height - 1} x2={width} y2={height - 1} stroke={C.line} strokeWidth={1} />
        {data.map((d, i) => {
          const hs = (d.sales_paise / max) * (height - 8);
          const hc = (d.collections_paise / max) * (height - 8);
          const x = i * slot + 2;
          return (
            <React.Fragment key={d.date}>
              <Rect x={x} y={height - 1 - hs} width={bw} height={hs} rx={2} fill={C.brand} />
              <Rect x={x + bw + 1} y={height - 1 - hc} width={bw} height={hc} rx={2} fill={C.accent} />
            </React.Fragment>
          );
        })}
      </Svg>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={[T.small, { fontSize: 11 }]}>{data[0]?.date.slice(5)}</Text>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: C.brand }} /><Text style={[T.small, { fontSize: 11 }]}>{labels.sales}</Text></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: C.accent }} /><Text style={[T.small, { fontSize: 11 }]}>{labels.received}</Text></View>
        </View>
        <Text style={[T.small, { fontSize: 11 }]}>{data[data.length - 1]?.date.slice(5)}</Text>
      </View>
    </View>
  );
}
