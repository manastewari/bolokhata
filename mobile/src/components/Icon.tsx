import React from 'react';
import Svg, { Path, Circle, Rect } from 'react-native-svg';

export type IconName = 'home' | 'users' | 'mic' | 'clock' | 'more' | 'list' | 'wallet' | 'bell' | 'cog' | 'keyboard'
  | 'send' | 'check' | 'x' | 'plus' | 'phone' | 'share' | 'chevron' | 'search' | 'receipt' | 'stop' | 'rupee' | 'alert';

export function Icon({ name, size = 24, color = '#1C1917', stroke = 2 }: { name: IconName; size?: number; color?: string; stroke?: number }) {
  const p = { stroke: color, strokeWidth: stroke, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const body = (() => {
    switch (name) {
      case 'home': return <><Path d="M3 10.5 12 3l9 7.5" {...p} /><Path d="M5 9.5V21h14V9.5" {...p} /><Path d="M10 21v-6h4v6" {...p} /></>;
      case 'users': return <><Circle cx="9" cy="8" r="3.5" {...p} /><Path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" {...p} /><Path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.8.7 3 2.4 3.5 5.2" {...p} /></>;
      case 'mic': return <><Rect x="9" y="2.5" width="6" height="12" rx="3" {...p} /><Path d="M5 11a7 7 0 0 0 14 0M12 18v3.5M8.5 21.5h7" {...p} /></>;
      case 'stop': return <Rect x="6" y="6" width="12" height="12" rx="2.5" fill={color} />;
      case 'clock': return <><Circle cx="12" cy="12" r="9" {...p} /><Path d="M12 7v5l3 2" {...p} /></>;
      case 'more': return <><Circle cx="5" cy="12" r="1.6" fill={color} /><Circle cx="12" cy="12" r="1.6" fill={color} /><Circle cx="19" cy="12" r="1.6" fill={color} /></>;
      case 'list': return <><Path d="M8 6h13M8 12h13M8 18h13" {...p} /><Circle cx="3.5" cy="6" r="1" fill={color} /><Circle cx="3.5" cy="12" r="1" fill={color} /><Circle cx="3.5" cy="18" r="1" fill={color} /></>;
      case 'wallet': return <><Rect x="3" y="6" width="18" height="14" rx="2.5" {...p} /><Path d="M3 10h18M16 15h2" {...p} /><Path d="M6 6l9-3 1.5 3" {...p} /></>;
      case 'bell': return <><Path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z" {...p} /><Path d="M10 21a2 2 0 0 0 4 0" {...p} /></>;
      case 'cog': return <><Circle cx="12" cy="12" r="3" {...p} /><Path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" {...p} /></>;
      case 'keyboard': return <><Rect x="2.5" y="6" width="19" height="12" rx="2" {...p} /><Path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7 14.5h10" {...p} /></>;
      case 'send': return <Path d="M4 12 20 4l-6 16-2.5-6.5z" {...p} />;
      case 'check': return <Path d="m4.5 12.5 5 5 10-11" {...p} />;
      case 'x': return <Path d="M6 6l12 12M18 6 6 18" {...p} />;
      case 'plus': return <Path d="M12 5v14M5 12h14" {...p} />;
      case 'phone': return <Path d="M5 3.5h3.5l1.5 4.5-2 1.5a12 12 0 0 0 6.5 6.5l1.5-2 4.5 1.5V19a2 2 0 0 1-2 2A16.5 16.5 0 0 1 3 5.5a2 2 0 0 1 2-2z" {...p} />;
      case 'share': return <><Circle cx="18" cy="5" r="2.5" {...p} /><Circle cx="6" cy="12" r="2.5" {...p} /><Circle cx="18" cy="19" r="2.5" {...p} /><Path d="m8.2 10.8 7.6-4.6M8.2 13.2l7.6 4.6" {...p} /></>;
      case 'chevron': return <Path d="m9 5 7 7-7 7" {...p} />;
      case 'search': return <><Circle cx="11" cy="11" r="7" {...p} /><Path d="m20 20-4-4" {...p} /></>;
      case 'receipt': return <><Path d="M5 3h14v18l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21z" {...p} /><Path d="M9 8h6M9 12h6M9 16h3" {...p} /></>;
      case 'rupee': return <Path d="M7 4h10M7 8.5h10M7 4c4.5 0 6 1.5 6 4.5S11.5 13 7 13l7.5 7" {...p} />;
      case 'alert': return <><Path d="M12 3 2 20h20z" {...p} /><Path d="M12 10v4M12 17h.01" {...p} /></>;
    }
  })();
  return <Svg width={size} height={size} viewBox="0 0 24 24">{body}</Svg>;
}
