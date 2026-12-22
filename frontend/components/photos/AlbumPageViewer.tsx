import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, StyleSheet, FlatList, Platform, useWindowDimensions, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import ZoomablePage from './ZoomablePage';
import AlbumPage, { AlbumPageModel, Theme } from './AlbumPage';
import ToastHost from '../ToastHost';

interface Props {
  pages: AlbumPageModel[] | null;
  startIndex: number;
  visible: boolean;
  theme: Theme;
  token: string;
  title: string;
  onClose: () => void;
}

/** Full-screen album page viewer — swipe left / right between pages. */
export default function AlbumPageViewer({ pages, startIndex, visible, theme, token, title, onClose }: Props) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<AlbumPageModel>>(null);
  const [idx, setIdx] = useState(startIndex);
  const [zoomed, setZoomed] = useState(false);
  const [zoomKey, setZoomKey] = useState(0);
  useEffect(() => { if (visible) { setIdx(startIndex); setZoomed(false); } }, [visible, startIndex]);

  const availH = height - insets.top - insets.bottom - 140;
  const slideH = height - insets.top - insets.bottom - 132;
  const pageW = (aspect: number) => Math.min(width - 24, availH / aspect);
  const go = (i: number) => {
    if (!pages || i < 0 || i >= pages.length) return;
    if (zoomed) { setZoomed(false); setZoomKey((k) => k + 1); }
    listRef.current?.scrollToIndex({ index: i, animated: true });
    setIdx(i);
  };
  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / width);
    setIdx((cur) => (cur === i ? cur : i));
  };

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
<ToastHost />
      <GestureHandlerRootView style={{ flex: 1 }}>
      <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]} testID="album-page-viewer">
        <View style={styles.top}>
          <TouchableOpacity accessibilityRole="button" onPress={onClose} style={styles.iconBtn} testID="viewer-close" accessibilityLabel="Close preview">
            <Ionicons name="close" size={26} color="#FFF" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.title} numberOfLines={1}>{title}</Text>
            <Text style={styles.sub} testID="viewer-counter">Page {idx + 1} of {pages?.length || 0}{idx === 0 ? ' · Cover' : ''}{zoomed ? ' · zoomed — double-tap to reset' : ' · pinch or double-tap to zoom'}</Text>
          </View>
        </View>
        {!!pages && (
          <FlatList
            ref={listRef}
            data={pages}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            keyExtractor={(p) => String(p.index)}
            initialScrollIndex={Math.min(startIndex, pages.length - 1)}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            onMomentumScrollEnd={onEnd}
            onScroll={onEnd}
            scrollEventThrottle={16}
            scrollEnabled={!zoomed}
            style={{ flexGrow: 0, height: slideH }}
            renderItem={({ item }) => (
              <View style={[styles.slide, { width, height: slideH }, Platform.OS === 'web' && ({ userSelect: 'none' } as any)]}>
                <ZoomablePage key={`${item.index}-${zoomKey}`} width={width} height={slideH} zoomed={zoomed} onZoomChange={setZoomed}>
                  <AlbumPage page={item} width={pageW(item.aspect)} theme={theme} token={token} />
                </ZoomablePage>
              </View>
            )}
          />
        )}
        <View style={styles.bottom}>
          <TouchableOpacity accessibilityRole="button" onPress={() => go(idx - 1)} disabled={idx <= 0} style={[styles.navBtn, idx <= 0 && { opacity: 0.3 }]} testID="viewer-prev" accessibilityLabel="Previous page">
            <Ionicons name="chevron-back" size={24} color="#FFF" />
          </TouchableOpacity>
          <View style={styles.dots}>
            {(pages || []).slice(0, 20).map((p, i) => <View key={p.index} style={[styles.dot, i === idx && styles.dotOn]} />)}
          </View>
          <TouchableOpacity accessibilityRole="button" onPress={() => go(idx + 1)} disabled={!pages || idx >= pages.length - 1} style={[styles.navBtn, (!pages || idx >= pages.length - 1) && { opacity: 0.3 }]} testID="viewer-next" accessibilityLabel="Next page">
            <Ionicons name="chevron-forward" size={24} color="#FFF" />
          </TouchableOpacity>
        </View>
      </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, height: 60 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { color: '#FFF', fontSize: 15, fontWeight: '700' },
  sub: { color: '#B0BEC5', fontSize: 12, marginTop: 2 },
  slide: { alignItems: 'center', justifyContent: 'center' },
  bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, height: 72 },
  navBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  dots: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, paddingHorizontal: 8 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.3)' },
  dotOn: { backgroundColor: '#FFF', width: 18 },
});
