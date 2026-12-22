import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, StyleSheet, Image, ActivityIndicator, PanResponder, useWindowDimensions } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CasePhoto, photoApi, photoFileUrl, editSignature } from '../../utils/casePhotos';
import CropOverlay, { CropRect, toOriginalCrop } from './CropOverlay';
import { notify } from '../../utils/toast';
import ToastHost from '../ToastHost';

interface Props {
  visible: boolean;
  procedureId: string;
  photo: CasePhoto | null;
  token: string;
  canEdit: boolean;
  onClose: () => void;
  onSaved: (p: CasePhoto) => void;
}

type Rect = { x: number; y: number; w: number; h: number };

/** S5b — full-screen viewer with rotate, mirror and (Tab 3) manual eye-band masking. */
export default function PhotoViewerModal({ visible, procedureId, photo, token, canEdit, onClose, onSaved }: Props) {
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();
  const [rects, setRects] = useState<Rect[]>([]);
  const [sel, setSel] = useState<number>(-1);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [sig, setSig] = useState('');
  const [crop, setCrop] = useState<CropRect | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const dragStart = useRef<Rect | null>(null);
  const rectsRef = useRef<Rect[]>([]);
  const selRef = useRef(-1);
  const frameRef = useRef({ w: 1, h: 1 });

  useEffect(() => {
    if (!photo) return;
    const r = (photo.face_mask?.rects || []).map((x) => ({ ...x }));
    setRects(r); rectsRef.current = r; setSel(-1); selRef.current = -1;
    setSig(editSignature(photo));
    setNatural(null);
    setCrop(null);
  }, [photo?.id, visible]);
  useEffect(() => { setLoadErr(false); }, [sig, photo?.id]);

  useEffect(() => { rectsRef.current = rects; }, [rects]);
  useEffect(() => { selRef.current = sel; }, [sel]);

  const url = photo ? photoFileUrl(photo, procedureId, 'display', token, sig) : '';
  useEffect(() => {
    if (!url || photo?.mirror) return;
    Image.getSize(url, (w, h) => setNatural({ w, h }), () => setNatural({ w: 4, h: 3 }));
  }, [url]);

  // Fit image inside available frame
  const availW = winW - 24;
  const availH = winH - insets.top - insets.bottom - 230;
  let imgW = availW, imgH = availH;
  if (natural) {
    const scale = Math.min(availW / natural.w, availH / natural.h);
    imgW = natural.w * scale; imgH = natural.h * scale;
  }
  frameRef.current = { w: imgW, h: imgH };

  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => selRef.current >= 0,
    onMoveShouldSetPanResponder: () => selRef.current >= 0,
    onPanResponderGrant: () => { dragStart.current = rectsRef.current[selRef.current] ? { ...rectsRef.current[selRef.current] } : null; },
    onPanResponderMove: (_, g) => {
      const s = dragStart.current; const i = selRef.current;
      if (!s || i < 0) return;
      const { w, h } = frameRef.current;
      const nx = Math.min(1 - s.w, Math.max(0, s.x + g.dx / w));
      const ny = Math.min(1 - s.h, Math.max(0, s.y + g.dy / h));
      const next = rectsRef.current.map((r, k) => (k === i ? { ...r, x: nx, y: ny } : r));
      rectsRef.current = next; setRects(next);
    },
  })).current;

  if (!photo) return null;
  const isFace = photo.tab === 'eo';
  const es = photo.edit_state || {};

  const saveEdit = async (patch: Record<string, any>) => {
    setSaving(true);
    try {
      const updated = await photoApi.patch(procedureId, photo.id, patch);
      onSaved(updated);
      setSig(editSignature(updated));
    } catch (e: any) {
      notify('Could not save', e?.response?.data?.detail || 'Try again');
    } finally { setSaving(false); }
  };

  const rotate = () => saveEdit({ edit_state: { ...es, rotation: ((es.rotation || 0) + 90) % 360 } });
  const mirror = () => saveEdit({ edit_state: { ...es, mirror: !es.mirror } });
  const applyCrop = async () => {
    if (!crop) return;
    await saveEdit({ edit_state: { ...es, crop: toOriginalCrop(crop, es) } });
    setCrop(null);
  };
  const resetCrop = async () => {
    const rest = { ...es };
    delete rest.crop;
    await saveEdit({ edit_state: rest });
    setCrop(null);
  };
  const addBand = () => { const next = [...rects, { x: 0.2, y: 0.3, w: 0.6, h: 0.12 }]; setRects(next); setSel(next.length - 1); };
  const resize = (dw: number, dh: number) => {
    if (sel < 0) return;
    setRects(rects.map((r, i) => (i === sel ? { ...r, w: Math.min(1 - r.x, Math.max(0.08, r.w + dw)), h: Math.min(1 - r.y, Math.max(0.04, r.h + dh)) } : r)));
  };
  const removeBand = () => { if (sel < 0) return; setRects(rects.filter((_, i) => i !== sel)); setSel(-1); };
  const saveMask = () => saveEdit({ face_mask: { rects } });
  const maskDirty = JSON.stringify(rects) !== JSON.stringify(photo.face_mask?.rects || []);

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose}>
<ToastHost />
      <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]} testID="photo-viewer">
        <View style={styles.topBar}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.iconBtn} testID="viewer-close"><Ionicons name="close" size={26} color="#FFF" /></TouchableOpacity>
          <Text style={styles.topTitle} numberOfLines={1}>{photo.label_text || 'Add a label'}</Text>
          {saving ? <ActivityIndicator color="#FFF" /> : <View style={{ width: 44 }} />}
        </View>
        <View style={styles.frameWrap}>
          <View style={{ width: imgW, height: imgH }} {...pan.panHandlers}>
            <Image source={{ uri: url }} style={{ width: imgW, height: imgH }} resizeMode="contain"
              onError={() => setLoadErr(true)} onLoad={() => setLoadErr(false)} />
            {loadErr && (
              <View style={styles.errBox} testID="viewer-load-error">
                <Ionicons name="alert-circle-outline" size={28} color="#FFB74D" />
                <Text style={styles.errText}>This photo could not be loaded. Please remove it and upload it again.</Text>
              </View>
            )}
            {crop && <CropOverlay w={imgW} h={imgH} rect={crop} onChange={setCrop} />}
            {isFace && rects.map((r, i) => (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Masked area ${i + 1}`} accessibilityState={{ selected: sel === i }}
                key={i}
                activeOpacity={0.9}
                onPress={() => setSel(i)}
                style={[styles.band, { left: r.x * imgW, top: r.y * imgH, width: r.w * imgW, height: r.h * imgH, borderColor: sel === i ? '#FFC107' : 'transparent' }]}
                testID={`mask-band-${i}`}
              />
            ))}
          </View>
          {isFace && sel >= 0 && <Text style={styles.dragHint}>Drag the band to move it</Text>}
        </View>
        {photo.mirror ? (
          <Text style={styles.readonly}>This radiograph is mirrored from the phase record and cannot be edited here.</Text>
        ) : canEdit && crop ? (
          <View style={styles.tools}>
            <Text style={styles.cropHint}>Drag the box to move it · drag the yellow corners to resize</Text>
            <View style={styles.toolRow}>
              <Tool icon="close-outline" label="Cancel" onPress={() => setCrop(null)} disabled={saving} testID="viewer-crop-cancel" />
              {!!es.crop && <Tool icon="expand-outline" label="Undo crop" onPress={resetCrop} disabled={saving} testID="viewer-crop-reset" />}
              <Tool icon="checkmark-outline" label="Apply crop" onPress={applyCrop} disabled={saving} testID="viewer-crop-apply" />
            </View>
          </View>
        ) : canEdit ? (
          <View style={styles.tools}>
            <View style={styles.toolRow}>
              <Tool icon="refresh-outline" label="Rotate 90°" onPress={rotate} disabled={saving || loadErr} testID="viewer-rotate" />
              <Tool icon="swap-horizontal-outline" label={es.mirror ? 'Un-mirror' : 'Mirror'} onPress={mirror} disabled={saving || loadErr} testID="viewer-mirror" />
              <Tool icon="crop-outline" label="Crop" onPress={() => setCrop({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 })} disabled={saving || loadErr} testID="viewer-crop" />
              {!!es.crop && <Tool icon="expand-outline" label="Undo crop" onPress={resetCrop} disabled={saving} testID="viewer-crop-reset-main" />}
              {isFace && <Tool icon="eye-off-outline" label="Add eye band" onPress={addBand} disabled={saving} testID="viewer-add-band" />}
            </View>
            {isFace && (
              <View style={styles.toolRow}>
                <Tool icon="remove-outline" label="Narrower" onPress={() => resize(-0.05, 0)} disabled={sel < 0} />
                <Tool icon="add-outline" label="Wider" onPress={() => resize(0.05, 0)} disabled={sel < 0} />
                <Tool icon="chevron-collapse-outline" label="Shorter" onPress={() => resize(0, -0.02)} disabled={sel < 0} />
                <Tool icon="chevron-expand-outline" label="Taller" onPress={() => resize(0, 0.02)} disabled={sel < 0} />
                <Tool icon="trash-outline" label="Delete" onPress={removeBand} disabled={sel < 0} />
              </View>
            )}
            {isFace && (
              <TouchableOpacity accessibilityRole="button" style={[styles.saveBtn, (!maskDirty || saving) && { opacity: 0.5 }]} onPress={saveMask} disabled={!maskDirty || saving} testID="viewer-save-mask">
                <Text style={styles.saveText}>{rects.length ? 'Save mask' : 'Save (no mask)'}</Text>
              </TouchableOpacity>
            )}
            {isFace && rects.length === 0 && <Text style={styles.maskWarn}>No eye band placed — this photo will be excluded from masked albums until one is added.</Text>}
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

function Tool({ icon, label, onPress, disabled, testID }: { icon: any; label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <TouchableOpacity accessibilityRole="button" style={[styles.tool, disabled && { opacity: 0.4 }]} onPress={onPress} disabled={disabled} testID={testID}>
      <Ionicons name={icon} size={20} color="#FFF" />
      <Text style={styles.toolText}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B0B0D' },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 52 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  topTitle: { flex: 1, color: '#FFF', fontSize: 15, fontWeight: '600', textAlign: 'center' },
  frameWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  band: { position: 'absolute', backgroundColor: '#0A0A0A', borderWidth: 2 },
  dragHint: { color: '#FFC107', fontSize: 12, marginTop: 8 },
  tools: { paddingHorizontal: 12, paddingBottom: 8, gap: 8 },
  toolRow: { flexDirection: 'row', justifyContent: 'center', gap: 6, flexWrap: 'wrap' },
  tool: { alignItems: 'center', justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 10, minWidth: 64, minHeight: 48, borderRadius: 10, backgroundColor: '#1F2024' },
  toolText: { color: '#CFD8DC', fontSize: 12, marginTop: 3 },
  saveBtn: { backgroundColor: '#1565C0', borderRadius: 10, paddingVertical: 12, alignItems: 'center', minHeight: 44 },
  saveText: { color: '#FFF', fontWeight: '700' },
  maskWarn: { color: '#FFB74D', fontSize: 12, textAlign: 'center' },
  cropHint: { color: '#FFC107', fontSize: 12, textAlign: 'center' },
  errBox: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  errText: { color: '#ECEFF1', fontSize: 13, textAlign: 'center' },
  readonly: { color: '#9AA0A6', fontSize: 12, textAlign: 'center', padding: 16 },
});
