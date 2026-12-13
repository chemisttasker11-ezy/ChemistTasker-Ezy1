import React, { type ReactNode, useEffect, useMemo, useRef } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { Stack, Tabs, useRouter, useSegments } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Menu } from 'lucide-react-native';
import { colors } from '@/constants/tokens';
import { useUnsavedChangesRegistry } from '@/roles/shared/forms/UnsavedChangesRegistryProvider';
import { confirmExitApp } from './confirmExitApp';
import { isRootRoute, isTabRoute, type MoreGroup, type MoreItem, ShellContext, type ShellTab, tabPath, useShell } from './ShellContext';
import { ShellHeader } from './ShellHeader';
import { ShellTabBar } from './ShellTabBar';
import { useShellChrome } from './useShellChrome';
import { AdminWorkspaceSwitchProvider, RoleWorkspaceProvider, type RoleWorkspaceProps } from './WorkspaceSwitch';

const MORE_TAB: ShellTab = { name: 'more', label: 'More', icon: Menu, accessibilityLabel: 'More tab' };

export type PersonaShellProps = {
  /** Up to four tabs; More is always added last. */
  tabs: ShellTab[];
  /** Inner-screen titles by route name. */
  titles: Record<string, string>;
  fallbackTitle: string;
  more: MoreGroup[];
  /** Account group rows above Sign out (profile, subscription, ...). */
  account: MoreItem[];
  /** The layout's own navigation (guarded push where the old menu used one). */
  navigate: (route: string) => void;
  /** The layout's back handler for inner screens. */
  onBack: () => void;
  profileRoute: string;
  notificationsRoute: string;
  workspace: ({ kind: 'role' } & RoleWorkspaceProps) | { kind: 'admin'; personaRole: string };
  /**
   * Keep a Stack under the shared chrome (admin): every push is a fresh screen instance, so a form
   * opened for pharmacy B never keeps pharmacy A's state, and Back walks the real history.
   */
  stack?: boolean;
  /** Screens declared before the tabs, e.g. an `index` that must stay the initial route. */
  children?: ReactNode;
};

/** Hardware Back from the shell, registered once so open sheets, menus and screen handlers (added later) run first. */
function useShellBack(handler: () => boolean) {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => ref.current());
    return () => sub.remove();
  }, []);
}

/**
 * Tabs mode: the tab bar, guarded tab switches and hardware Back. Back returns to the screen the user came
 * from (tab history, then whatever is under the shell); a screen opened cold goes to its parent through the
 * layout's onBack; other root tabs go Home; Home asks for a second press before closing the app.
 */
function TabsBar({ state, descriptors, navigateToTab, tabs }: BottomTabBarProps & { tabs: ShellTab[] }) {
  const { onBack } = useShell();
  // Since expo-router 58 the tab bar gets no navigation prop; the focused screen's navigation goes back through the tab history.
  const navigation = descriptors[state.routes[state.index]?.key ?? '']?.navigation;
  const registry = useUnsavedChangesRegistry();
  const currentName = state.routes[state.index]?.name ?? '';
  const inner = !isRootRoute(tabs, currentName);

  useShellBack(() => {
    // Tab switches and exits only blur the screen, so removal guards never fire: ask a dirty or saving form first.
    const guarded = (go: () => void) => (registry ? void registry.requestNavigation(go) : go());
    if (inner) {
      if (navigation?.canGoBack()) guarded(() => navigation.goBack());
      else onBack();
      return true;
    }
    const home = tabs[0];
    const homeRoute = home && state.routes.find((route) => route.name === home.name);
    if (homeRoute && !isTabRoute(home, currentName)) {
      guarded(() => navigateToTab(homeRoute.key));
      return true;
    }
    // Home: back to the screen under this shell, else leave the app.
    const shell = navigation?.getParent();
    if (shell?.canGoBack()) guarded(() => shell.goBack());
    else if (registry?.isBlocking()) void registry.requestNavigation(() => BackHandler.exitApp());
    else confirmExitApp();
    return true;
  });

  const onNavigate = (tab: ShellTab) => {
    const route = state.routes.find((candidate) => candidate.name === tab.name);
    if (!route) return;
    // A tab switch only blurs the screen, so removal guards never fire: ask the dirty form first.
    const go = () => navigateToTab(route.key);
    if (registry) void registry.requestNavigation(go);
    else go();
  };

  return <ShellTabBar tabs={tabs} currentName={currentName} onNavigate={onNavigate} />;
}

/** Stack mode: the focused route comes from the URL segments; tab presses use the layout's navigate. */
function StackBar({ tabs }: { tabs: ShellTab[] }) {
  const { navigate, onBack } = useShell();
  const registry = useUnsavedChangesRegistry();
  const router = useRouter();
  const [persona, ...rest] = useSegments() as string[];
  const path = rest.join('/');
  const currentName = tabs.find((tab) => tabPath(tab) === path)?.name ?? (path || 'index');
  const inner = !isRootRoute(tabs, currentName);

  useShellBack(() => {
    const guarded = (go: () => void) => (registry ? void registry.requestNavigation(go) : go());
    // Walk the real stack; the layout's onBack (the parent route) only covers a cold open.
    if (inner) {
      if (router.canGoBack()) guarded(() => router.back());
      else onBack();
      return true;
    }
    // A root route pops through removal guards.
    if (router.canGoBack()) return false;
    const home = tabs[0];
    if (home && !isTabRoute(home, currentName)) navigate(`/${[persona, tabPath(home)].filter(Boolean).join('/')}`);
    else if (registry?.isBlocking()) void registry.requestNavigation(() => BackHandler.exitApp());
    else confirmExitApp();
    return true;
  });

  return (
    <ShellTabBar
      tabs={tabs}
      currentName={currentName}
      onNavigate={(tab) => navigate(`/${[persona, tabPath(tab)].filter(Boolean).join('/')}`)}
    />
  );
}

/**
 * One navigation shell for every persona: the shared header and tab bar over Tabs (or a Stack for
 * admin), and the More tab fed from this config.
 */
export function PersonaShell({
  tabs,
  titles,
  fallbackTitle,
  more,
  account,
  navigate,
  onBack,
  profileRoute,
  notificationsRoute,
  workspace,
  stack = false,
  children,
}: PersonaShellProps) {
  const { unreadCount, photoUrl, openNotifications } = useShellChrome(notificationsRoute, navigate);
  const allTabs = useMemo(() => [...tabs, MORE_TAB], [tabs]);
  // SDK 58 redirects hidden/href:null routes. Our custom bar alone limits visible buttons.
  const secondaryScreens = Object.keys(titles).filter(name => !allTabs.some(tab => tab.name === name) && !React.Children.toArray(children).some(child => React.isValidElement<{ name?: string }>(child) && child.props.name === name));
  const value = {
    tabs: allTabs,
    titles,
    fallbackTitle,
    more,
    account,
    navigate,
    onBack,
    profileRoute,
    unreadCount,
    photoUrl,
    openNotifications,
  };

  const navigator = stack ? (
    <View style={styles.stack}>
      <Stack
        screenOptions={{
          header: ({ route, options }) => <ShellHeader route={route} options={options} />,
          contentStyle: { backgroundColor: colors.pageBg },
        }}
      >
        {children}
      </Stack>
      <StackBar tabs={allTabs} />
    </View>
  ) : (
    <Tabs
      // Back returns to the screen the user came from; the default ('firstRoute') always jumped to Home.
      backBehavior="history"
      tabBar={(props) => <TabsBar {...props} tabs={allTabs} />}
      screenOptions={{
        header: ({ route, options }) => <ShellHeader route={route} options={options} />,
        sceneStyle: { backgroundColor: colors.pageBg },
      }}
    >
      {React.Children.toArray(children)}
      {allTabs.map((tab) => (
        <Tabs.Screen key={tab.name} name={tab.name} />
      ))}
      {secondaryScreens.map(name => <Tabs.Screen key={name} name={name} />)}
    </Tabs>
  );

  return (
    <ShellContext.Provider value={value}>
      {workspace.kind === 'admin' ? (
        <AdminWorkspaceSwitchProvider personaRole={workspace.personaRole}>{navigator}</AdminWorkspaceSwitchProvider>
      ) : (
        <RoleWorkspaceProvider {...workspace}>{navigator}</RoleWorkspaceProvider>
      )}
    </ShellContext.Provider>
  );
}

const styles = StyleSheet.create({
  stack: { flex: 1, backgroundColor: colors.pageBg },
});
