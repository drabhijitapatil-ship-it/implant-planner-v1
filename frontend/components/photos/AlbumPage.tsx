import React from 'react';
import { View, Text, StyleSheet, Image } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { BACKEND_URL } from '../../utils/config';

/** Declarative page model produced by the backend (same JSON drives PNG/PDF export). */
export interface AlbumCell {
  x: number; y: number; w: number; h: number; type: 'photo' | 'placeholder' | 'empty'; slot_key: string;
  photo_id?: string; url_path?: string; label?: string; number?: number | null; date?: string; fit?: 'cover' | 'contain';
  heading?: string; source?: string; phase?: number; tab?: string; protocol_key?: string; not_available?: boolean; reason?: string | null;
}
export interface AlbumPageModel {
  index: number; aspect: number; backdrop: string; unit: number;
  header: { kicker: string; title: string; sub: string; right: string };
  blocks: { heading: string; x: number; y: number; w: number; h: number; cells: AlbumCell[] }[];
  texts: { x: number; y: number; w: number; h: number; text: string; size?: number; weight?: string; align?: string; color?: string }[];
  paragraphs?: { x: number; y: number; w: number; h: number; text: string; size?: number; color?: string }[];
  panels?: { x: number; y: number; w: number; h: number; title: string; rows: [string, string][] }[];
  footer: string;
}
export type Theme = { bg: string; fg: string; muted: string; panel: string; accent: string };

interface Props {
  page: AlbumPageModel;
  width: number;
  theme: Theme;
  token: string;
  onCellPress?: (cell: AlbumCell) => void;
}

/** Renders one album page from the shared layout JSON. Preview == export geometry. */
export default function AlbumPage({ page, width, theme, token, onCellPress }: Props) {
  const W = width;
  const H = width * page.aspect;
  const u = page.unit * W;
  const px = (v: number) => v * W;
  const m = px(0.035);

  return (
    <View style={[styles.page, { width: W, height: H, backgroundColor: theme.bg }]} testID={`album-page-${page.index}`}>
      <Text style={{ position: 'absolute', left: m, top: px(0.03), fontSize: u * 0.9, fontWeight: '700', color: theme.accent }}>{page.header.kicker}</Text>
      <Text style={{ position: 'absolute', left: m, top: px(0.03) + u * 1.3, fontSize: u * 1.8, fontWeight: '700', color: theme.fg }} numberOfLines={1}>{page.header.title}</Text>
      {!!page.header.sub && <Text style={{ position: 'absolute', left: m, top: px(0.03) + u * 3.5, fontSize: u * 0.95, color: theme.muted }} numberOfLines={1}>{page.header.sub}</Text>}
      {!!page.header.right && <Text style={{ position: 'absolute', right: m, top: px(0.03) + u * 0.2, fontSize: u * 0.95, color: theme.muted, maxWidth: W * 0.45, textAlign: 'right' }} numberOfLines={1}>{page.header.right}</Text>}

      {page.blocks.map((bl, bi) => (
        <React.Fragment key={bi}>
          {!!bl.heading && <Text style={{ position: 'absolute', left: px(bl.x), top: px(bl.y), fontSize: u * 1.05, fontWeight: '700', color: theme.fg }} numberOfLines={1}>{bl.heading}</Text>}
          {bl.cells.map((c, ci) => {
            const x = px(c.x), y = px(c.y), w = px(c.w), h = px(c.h);
            const capH = (c.label || c.date) ? u * 2.1 : 0;
            const headH = c.heading ? u * 1.3 : 0;
            const ih = h - capH - headH;
            const Wrapper: any = onCellPress ? TouchableOpacity : View;
            return (
              <Wrapper key={ci} style={{ position: 'absolute', left: x, top: y, width: w, height: h }} onPress={onCellPress ? () => onCellPress(c) : undefined} activeOpacity={0.8} testID={`album-cell-${c.slot_key}`}>
                {!!c.heading && <Text style={{ fontSize: u * 0.9, fontWeight: '700', color: theme.muted, height: headH }} numberOfLines={1}>{c.heading}</Text>}
                {c.type === 'photo' ? (
                  <View style={{ width: w, height: ih, backgroundColor: theme.panel, overflow: 'hidden' }}>
                    <Image source={{ uri: `${BACKEND_URL}/api${c.url_path}&token=${token}` }} style={{ width: w, height: ih }} resizeMode={c.fit === 'contain' ? 'contain' : 'cover'} />
                  </View>
                ) : c.type === 'placeholder' ? (
                  <View style={{ width: w, height: ih, borderWidth: Math.max(1, u * 0.12), borderColor: theme.muted, borderStyle: 'dashed', padding: u }}>
                    <Text style={{ fontSize: u * 0.9, fontWeight: '700', color: theme.muted }} numberOfLines={2}>{c.number ? `${c.number}. ` : ''}{c.label}</Text>
                    <Text style={{ fontSize: u * 0.8, color: theme.muted, marginTop: u * 0.3 }}>{c.not_available ? `Not available · ${c.reason || ''}` : 'Missing photo · tap to add'}</Text>
                  </View>
                ) : (
                  <View style={{ width: w, height: ih, backgroundColor: theme.panel }} />
                )}
                {c.type === 'photo' && !!(c.label || c.date) && (
                  <View style={{ height: capH, paddingTop: u * 0.3 }}>
                    {!!c.label && <Text style={{ fontSize: u * 0.9, fontWeight: '700', color: theme.fg }} numberOfLines={1}>{c.number ? `${c.number}. ` : ''}{c.label}</Text>}
                    {!!c.date && <Text style={{ fontSize: u * 0.75, color: theme.muted }} numberOfLines={1}>{c.date}</Text>}
                  </View>
                )}
              </Wrapper>
            );
          })}
        </React.Fragment>
      ))}

      {(page.paragraphs || []).map((p, i) => (
        <View key={`p${i}`} style={{ position: 'absolute', left: px(p.x), top: px(p.y), width: px(p.w), height: px(p.h), overflow: 'hidden' }}>
          <Text style={{ fontSize: u * (p.size || 1), lineHeight: u * (p.size || 1) * 1.35, color: (theme as any)[p.color || 'fg'] }}>{p.text}</Text>
        </View>
      ))}
      {page.texts.map((t, i) => (
        <Text key={i} style={{ position: 'absolute', left: px(t.x), top: px(t.y), width: px(t.w), fontSize: u * (t.size || 1), fontWeight: t.weight === 'bold' ? '700' : '400', color: (theme as any)[t.color || 'fg'], textAlign: (t.align as any) || 'left' }} numberOfLines={2}>{t.text}</Text>
      ))}
      {(page.panels || []).map((p, i) => {
        const step = Math.max(u * 1.5, (px(p.h) - u * 3) / Math.max(1, p.rows.length));
        return (
          <View key={i} style={{ position: 'absolute', left: px(p.x), top: px(p.y), width: px(p.w), height: px(p.h), backgroundColor: theme.panel, borderRadius: u, padding: u, overflow: 'hidden' }}>
            <Text style={{ fontSize: u * 1.05, fontWeight: '700', color: theme.accent, marginBottom: u * 0.6 }}>{p.title}</Text>
            {p.rows.map(([k, v], ri) => (
              <View key={ri} style={{ flexDirection: 'row', height: step }}>
                <Text style={{ width: '38%', fontSize: u * 0.8, color: theme.muted }} numberOfLines={1}>{k}</Text>
                <Text style={{ flex: 1, fontSize: u * 0.85, fontWeight: '700', color: theme.fg }} numberOfLines={1}>{v}</Text>
              </View>
            ))}
          </View>
        );
      })}
      {!!page.footer && <Text style={{ position: 'absolute', left: m, bottom: px(0.03), fontSize: u * 0.8, color: theme.muted }}>{page.footer}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({ page: { borderRadius: 6, overflow: 'hidden' } });
