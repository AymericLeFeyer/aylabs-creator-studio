import { useTheme as useVibeTheme, type Theme, type ThemePref } from 'vibe-design';

/** Ce que l'utilisateur a choisi. `system` n'est pas une valeur figée : elle suit l'OS. */
export type ThemePreference = ThemePref;
export type ResolvedTheme = Theme;

/**
 * Le thème de Vibe Design (`data-theme` sur `<html>`, posé avant le premier rendu par le
 * plugin Vite). Le choix reste sous la clé historique `acs.theme` (voir `vite.config.ts`).
 */
export const useTheme = () => {
  const { pref, theme, setPref } = useVibeTheme();
  return { preference: pref, resolvedTheme: theme, setPreference: setPref };
};
