import React, { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { type Href, usePathname, useRouter, useSegments } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useGuardedNavigation } from '@/roles/shared/forms/UnsavedChangesRegistryProvider';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { isSharedMoreScreen, moreOriginPersona, type MorePersona } from './sharedMoreRoutes';
import { type ShellTab, tabPath } from './ShellContext';
import { ShellTabBar } from './ShellTabBar';

type Origin = {
  identity: string;
  generation: number;
  persona: MorePersona;
  tabs: ShellTab[];
};

const RegisterMoreOrigin = createContext<((destination: string, tabs: ShellTab[]) => void) | null>(null);

/** Capture only a navigation from the actual More tab, not a cold deep link. */
export function useRegisterMoreOrigin() {
  return useContext(RegisterMoreOrigin);
}

/** Shared tool routes sit above, not inside, the persona navigator. Give them the same tabs
 * while leaving the underlying screen and its existing root-stack Back/deep-link behavior alone. */
export function SharedMoreFooterProvider({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const segments: readonly string[] = useSegments();
  const guardedNavigation = useGuardedNavigation();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const identity = user?.id == null ? null : JSON.stringify([user.id, user.role]);
  const [origin, setOrigin] = useState<Origin | null>(null);
  const enteredTool = useRef<Origin | null>(null);
  const current = useRef({ identity, pathname, generation, isLoading });
  current.current = { identity, pathname, generation, isLoading };

  const register = useCallback((destination: string, tabs: ShellTab[]) => {
    const scope = current.current;
    const persona = moreOriginPersona(scope.pathname);
    if (!scope.identity || scope.isLoading || !persona || !isSharedMoreScreen(destination)) return;
    setOrigin({ identity: scope.identity, generation: scope.generation, persona, tabs });
  }, []);

  useEffect(() => {
    if (!origin) return;
    if (identity !== origin.identity || generation !== origin.generation) {
      setOrigin(null);
      return;
    }
    if (isSharedMoreScreen(pathname)) enteredTool.current = origin;
    if (enteredTool.current === origin && /^\/(admin|owner|organization|pharmacist|otherstaff|explorer)(?:\/|$)/.test(pathname)) {
      // Back or a tab press restored a persona shell. A later unrelated shared route
      // must not inherit these tabs unless More explicitly opens it again.
      enteredTool.current = null;
      setOrigin(null);
    }
  }, [origin, identity, generation, pathname]);

  const shown = origin && segments[0] !== '+not-found' && !isLoading && identity === origin.identity
    && generation === origin.generation && isSharedMoreScreen(pathname) ? origin : null;
  const navigateFromTool = (tab: ShellTab) => {
    if (!shown) return;
    const startingPath = pathname;
    guardedNavigation(() => {
      const latest = current.current;
      if (latest.isLoading || latest.identity !== shown.identity || latest.generation !== shown.generation
          || latest.pathname !== startingPath) return;
      const href = tab.sharedToolHref ?? `/${[shown.persona, tabPath(tab)].filter(Boolean).join('/')}`;
      router.dismissTo(href as Href);
    });
  };

  return (
    <RegisterMoreOrigin.Provider value={register}>
      {children}
      {shown ? <ShellTabBar tabs={shown.tabs.map(tab => ({ ...tab, onPress: undefined }))}
        currentName="shared-more-tool"
        onNavigate={tab => {
          const original = shown.tabs.find(candidate => candidate.name === tab.name);
          if (original) navigateFromTool(original);
        }} /> : null}
    </RegisterMoreOrigin.Provider>
  );
}
