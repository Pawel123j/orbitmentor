import { Platform, type PressableProps } from "react-native";

/**
 * Accessibility props for single-choice option lists (onboarding goal/level/
 * daily time, quiz answers).
 *
 * react-native-web (0.19+) ignores `accessibilityState`, so a selected option
 * rendered as `<button>` carried no state at all on web. `aria-selected` is not
 * an allowed attribute on `role="button"` either, so on web the options are
 * exposed as an ARIA radio group: the container gets `role="radiogroup"` and
 * each option `role="radio"` with `aria-checked`.
 *
 * Native keeps exactly the props it had before (`button` + `selected`), so
 * VoiceOver/TalkBack behaviour does not change.
 */
const isWeb = Platform.OS === "web";

type PressableKeyEvent = Parameters<NonNullable<PressableProps["onKeyDown"]>>[0];

// react-native-web turns Enter into `onPress` for any focusable element, but
// Space only for button-like ones. Space is the standard key for choosing a
// radio, so handle it here; preventDefault also stops the page from scrolling.
// On web the handler receives React DOM's KeyboardEvent (`key` at the top
// level); RN's typed shape keeps it under `nativeEvent`.
function selectOnSpace(onSelect: () => void) {
  return (event: PressableKeyEvent) => {
    const { key, repeat } = event as unknown as { key?: string; repeat?: boolean };
    const pressed = key ?? event.nativeEvent?.key;
    if (pressed === " " || pressed === "Spacebar") {
      event.preventDefault();
      if (!repeat) {
        onSelect();
      }
    }
  };
}

export function choiceGroupA11yProps(label: string) {
  return isWeb ? ({ role: "radiogroup", "aria-label": label } as const) : {};
}

/** Spread onto the option's Pressable in place of `onPress`. */
export function choiceA11yProps(selected: boolean, onPress: () => void) {
  if (isWeb) {
    return {
      role: "radio",
      "aria-checked": selected,
      onPress,
      onKeyDown: selectOnSpace(onPress)
    } as const;
  }

  return { accessibilityRole: "button", accessibilityState: { selected }, onPress } as const;
}
