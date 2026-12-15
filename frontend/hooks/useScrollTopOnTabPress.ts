import { useEffect, type RefObject } from 'react';
import { useNavigation } from 'expo-router';

/**
 * Scroll a tab screen's main list back to the top whenever its bottom-tab
 * icon is pressed — both when the tab is already open (tap "Home" while
 * scrolled down) and when switching to it from another tab.
 * Works with ScrollView (scrollTo) and FlatList (scrollToOffset) refs.
 */
export function useScrollTopOnTabPress(ref: RefObject<any>) {
  const navigation = useNavigation();
  useEffect(() => {
    const unsubscribe = (navigation as any).addListener?.('tabPress', () => {
      const node = ref.current;
      if (!node) return;
      if (typeof node.scrollToOffset === 'function') node.scrollToOffset({ offset: 0, animated: true });
      else if (typeof node.scrollTo === 'function') node.scrollTo({ y: 0, animated: true });
    });
    return () => unsubscribe?.();
  }, [navigation, ref]);
}
