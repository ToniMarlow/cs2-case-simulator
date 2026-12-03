import React, { createContext, forwardRef, useContext } from 'react';
import { StyleSheet, Text as NativeText, TextInput as NativeTextInput } from 'react-native';

export const TypographyReady = createContext(false);

function useFontStyle(style: React.ComponentProps<typeof NativeText>['style']) {
  const ready = useContext(TypographyReady);
  const { fontFamily, fontWeight } = StyleSheet.flatten(style) ?? {};
  if (!ready || fontFamily) return undefined;
  const weight = fontWeight === 'bold' ? 700 : Number(fontWeight ?? 400);
  return {
    fontFamily: weight >= 800 ? 'Inter-ExtraBold' : weight >= 700 ? 'Inter-Bold' :
      weight >= 500 ? 'Inter-SemiBold' : 'Inter-Regular',
    fontWeight: 'normal' as const,
  };
}

export const Text = forwardRef<NativeText, React.ComponentProps<typeof NativeText>>(
  ({ style, ...props }, ref) => <NativeText {...props} ref={ref} style={[style, useFontStyle(style)]} />
);

export const TextInput = forwardRef<NativeTextInput, React.ComponentProps<typeof NativeTextInput>>(
  ({ style, ...props }, ref) => <NativeTextInput {...props} ref={ref} style={[style, useFontStyle(style)]} />
);
