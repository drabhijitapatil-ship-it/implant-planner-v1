/**
 * First-login tour (UI/UX plan item 7). A short spotlight tour of the header
 * controls, shown once per user on this device. Every step has "Skip tour".
 * Steps without something on screen to point at (the back button only exists
 * on inner screens) show a small drawing of the control instead.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Modal, View, Text, StyleSheet, useWindowDimensions, AccessibilityInfo } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '../constants/theme';
import { hasSeenTour, markTourSeen, measureTourTarget, onTourReplay, Rect } from '../utils/tour';

type Step = { target?: string; icon?: string; title: string; body: string };

export const TOUR_STEPS: Step[] = [
  { target: 'hamburger-btn', title: 'Your menu', body: 'Tap here for every part of Implanr. A red dot on it means new Forum posts or What’s New.' },
  { target: 'header-search-btn', title: 'Find any case', body: 'Search by patient name, registration number, tooth number or case ID.' },
  { target: 'header-notification-btn', title: 'Notifications', body: 'Approvals, returned phases and messages arrive here.' },
  { icon: 'arrow-back', title: 'Going back', body: 'On inner screens, the round button at the top left takes you back one step.' },
  { icon: 'arrow-forward-circle', title: 'What’s next', body: 'Each case opens with a card that says what has to happen next and who it is waiting on.' },
];

export default function CoachMarkTour({ userId, enabled = true }: { userId?: string | null; enabled?: boolean }) {
  const [step, setStep] = useState<number | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const { width: W, height: H } = useWindowDimensions();

  // Show once, a moment after the home screen settles.
  useEffect(() => {
    if (!enabled || !userId) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      if (!cancelled && !(await hasSeenTour(userId))) setStep(0);
    }, 1500);
    return () => { cancelled = true; clearTimeout(t); };
  }, [userId, enabled]);

  useEffect(() => onTourReplay(() => setStep(0)), []);

  useEffect(() => {
    if (step == null) return;
    const s = TOUR_STEPS[step];
    setRect(null);
    if (s.target) measureTourTarget(s.target).then(setRect);
    AccessibilityInfo.announceForAccessibility?.(`Tour, step ${step + 1} of ${TOUR_STEPS.length}. ${s.title}. ${s.body}`);
  }, [step, W, H]);

  const finish = useCallback(() => { setStep(null); markTourSeen(userId); }, [userId]);
  if (step == null) return null;
  const s = TOUR_STEPS[step];
  const last = step === TOUR_STEPS.length - 1;

  // Spotlight: a ring around the target, the rest dimmed.
  const pad = 6;
  const hole = rect ? { x: rect.x - pad, y: rect.y - pad, w: rect.width + pad * 2, h: rect.height + pad * 2 } : null;
  const cardTop = hole ? Math.min(H - 260, hole.y + hole.h + 14) : H / 2 - 120;
  const dim = 'rgba(15, 23, 42, 0.72)';

  return (
    <Modal transparent visible animationType="fade" onRequestClose={finish} statusBarTranslucent>
      <View style={StyleSheet.absoluteFill} testID="coach-tour" accessibilityViewIsModal
        // @ts-ignore RNW passes through
        data-testid="coach-tour">
        {hole ? (
          <>
            <View style={[s_.dim, { backgroundColor: dim, top: 0, left: 0, right: 0, height: Math.max(0, hole.y) }]} />
            <View style={[s_.dim, { backgroundColor: dim, top: hole.y + hole.h, left: 0, right: 0, bottom: 0 }]} />
            <View style={[s_.dim, { backgroundColor: dim, top: hole.y, left: 0, width: Math.max(0, hole.x), height: hole.h }]} />
            <View style={[s_.dim, { backgroundColor: dim, top: hole.y, left: hole.x + hole.w, right: 0, height: hole.h }]} />
            <View pointerEvents="none" style={[s_.ring, { top: hole.y, left: hole.x, width: hole.w, height: hole.h, borderRadius: hole.h / 2 }]} />
          </>
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: dim }]} />
        )}
        <View style={[s_.card, { top: cardTop, left: 16, right: 16 }]}>
          {!s.target && s.icon && (
            <View style={s_.illustration}>
              <View style={s_.chip}><Ionicons name={s.icon as any} size={24} color={THEME.colors.primary} /></View>
            </View>
          )}
          <Text style={s_.counter}>Step {step + 1} of {TOUR_STEPS.length}</Text>
          <Text style={s_.title} accessibilityRole="header">{s.title}</Text>
          <Text style={s_.body}>{s.body}</Text>
          <View style={s_.actions}>
            <TouchableOpacity accessibilityRole="button" onPress={finish} style={s_.skip} testID="coach-skip">
              <Text style={s_.skipText}>{last ? 'Close' : 'Skip tour'}</Text>
            </TouchableOpacity>
            <View style={{ flex: 1 }} />
            {step > 0 && (
              <TouchableOpacity accessibilityRole="button" onPress={() => setStep(step - 1)} style={s_.back} testID="coach-back">
                <Text style={s_.backText}>Back</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity accessibilityRole="button" onPress={() => (last ? finish() : setStep(step + 1))} style={s_.next} testID="coach-next">
              <Text style={s_.nextText}>{last ? 'Done' : 'Next'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s_ = StyleSheet.create({
  dim: { position: 'absolute' },
  ring: { position: 'absolute', borderWidth: 3, borderColor: THEME.colors.goldBorder },
  card: { position: 'absolute', maxWidth: 440, alignSelf: 'center', backgroundColor: THEME.colors.surface, borderRadius: THEME.radii.lg, padding: 18, ...THEME.shadows.lg },
  illustration: { alignItems: 'flex-start', marginBottom: 10 },
  chip: { width: 44, height: 44, borderRadius: 22, backgroundColor: THEME.colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: THEME.colors.border, ...THEME.shadows.sm },
  counter: { fontSize: 12, fontWeight: '700', color: THEME.colors.textSecondary, letterSpacing: 0.3 },
  title: { fontSize: 18, fontWeight: '800', color: THEME.colors.text, marginTop: 4 },
  body: { fontSize: 15, color: THEME.colors.textSecondary, marginTop: 6, lineHeight: 21 },
  actions: { flexDirection: 'row', alignItems: 'center', marginTop: 16, gap: 8 },
  skip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  skipText: { fontSize: 15, color: THEME.colors.textSecondary, fontWeight: '600' },
  back: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14 },
  backText: { fontSize: 15, color: THEME.colors.primary, fontWeight: '700' },
  next: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 22, borderRadius: THEME.radii.full, backgroundColor: THEME.colors.primary },
  nextText: { fontSize: 15, color: THEME.colors.textInverse, fontWeight: '700' },
});
