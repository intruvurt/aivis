// client/src/stores/settingsStore.ts
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export type ThemeMode = 'light' | 'dark' | 'system';
export type AnalysisDepth = 'quick' | 'standard' | 'comprehensive';
export type NotificationFrequency = 'all' | 'important' | 'none';
export type NotificationCategory = 'scan_results' | 'billing' | 'account' | 'platform';
export type DefaultView = 'grid' | 'list';
export type FontSize = 'small' | 'medium' | 'large';
export type EvidenceWidgetMode = 'context' | 'evidence' | 'routes';

interface UserProfile {
  displayName: string;
  avatarUrl: string | null;
  orgLogoUrl: string | null;
  orgFaviconUrl: string | null;
  bio: string;
  company: string;
  businessType: string;
  website: string;
  primaryColor: string;
  accentColor: string;
  timezone: string;
  language: string;
}

interface UserPreferences {
  // Display Settings
  theme: ThemeMode;
  compactMode: boolean;
  touchMode: 'auto' | 'on' | 'off';
  showAnimations: boolean;
  fontSize: FontSize;
  
  // Analysis Settings
  defaultAnalysisDepth: AnalysisDepth;
  autoSaveResults: boolean;
  showAdvancedMetrics: boolean;
  
  // Notification Settings
  emailNotifications: boolean;
  browserNotifications: boolean;
  notificationFrequency: NotificationFrequency;
  inAppEnabled: boolean;
  soundEnabled: boolean;
  mutedCategories: NotificationCategory[];
  
  // Dashboard Settings
  defaultView: DefaultView;
  itemsPerPage: number;
  showQuickStats: boolean;
  
  // Privacy Settings
  shareAnalytics: boolean;
  saveHistory: boolean;
  historyRetentionDays: number;
  /** 0 = never expire, otherwise days until link expires. Default 30. */
  shareLinkExpirationDays: number;

  // Bix (GuideBot) Settings
  /** Allow Bix to pull real web data (robots.txt, llms.txt, sitemap) when answering */
  bixWebDataEnabled: boolean;
  /** Bix response verbosity: 'concise' keeps answers short, 'detailed' allows longer explanations */
  bixVerbosity: 'concise' | 'detailed';

  // Evidence Widget Settings
  showEvidenceWidget: boolean;
  evidenceWidgetMode: EvidenceWidgetMode;
  evidenceWidgetCanvasEnabled: boolean;
  evidenceWidgetSticky: boolean;
  evidenceWidgetOpacityIdle: number;
  evidenceWidgetPosition: { x: number; y: number };
}

interface SettingsState extends UserPreferences {
  // Profile Details (local cache)
  profile: UserProfile;
  
  // Metadata
  lastSyncedAt: string | null;
  version: number;
  
  // Actions
  setTheme: (theme: ThemeMode) => void;
  setCompactMode: (enabled: boolean) => void;
  setTouchMode: (mode: 'auto' | 'on' | 'off') => void;
  setShowAnimations: (enabled: boolean) => void;
  setFontSize: (size: FontSize) => void;
  setDefaultAnalysisDepth: (depth: AnalysisDepth) => void;
  setAutoSaveResults: (enabled: boolean) => void;
  setShowAdvancedMetrics: (enabled: boolean) => void;
  setEmailNotifications: (enabled: boolean) => void;
  setBrowserNotifications: (enabled: boolean) => void;
  setNotificationFrequency: (frequency: NotificationFrequency) => void;
  setInAppEnabled: (enabled: boolean) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setMutedCategories: (categories: NotificationCategory[]) => void;
  setDefaultView: (view: DefaultView) => void;
  setItemsPerPage: (count: number) => void;
  setShowQuickStats: (enabled: boolean) => void;
  setShareAnalytics: (enabled: boolean) => void;
  setSaveHistory: (enabled: boolean) => void;
  setHistoryRetentionDays: (days: number) => void;
  setShareLinkExpirationDays: (days: number) => void;
  setBixWebDataEnabled: (enabled: boolean) => void;
  setBixVerbosity: (verbosity: 'concise' | 'detailed') => void;
  setShowEvidenceWidget: (enabled: boolean) => void;
  setEvidenceWidgetMode: (mode: EvidenceWidgetMode) => void;
  setEvidenceWidgetCanvasEnabled: (enabled: boolean) => void;
  setEvidenceWidgetSticky: (enabled: boolean) => void;
  setEvidenceWidgetOpacityIdle: (opacity: number) => void;
  setEvidenceWidgetPosition: (pos: { x: number; y: number }) => void;
  updateProfile: (profile: Partial<UserProfile>) => void;
  resetSettings: () => void;
  updateLastSynced: () => void;
  getEffectiveTheme: () => 'light' | 'dark';
}

const defaultPreferences: UserPreferences = {
  // Display
  theme: 'dark',
  compactMode: false,
  touchMode: 'auto' as const,
  showAnimations: true,
  fontSize: 'medium',
  
  // Analysis
  defaultAnalysisDepth: 'standard',
  autoSaveResults: true,
  showAdvancedMetrics: false,
  
  // Notifications
  emailNotifications: true,
  browserNotifications: false,
  notificationFrequency: 'important',
  inAppEnabled: true,
  soundEnabled: true,
  mutedCategories: [],
  
  // Dashboard
  defaultView: 'list',
  itemsPerPage: 10,
  showQuickStats: true,
  
  // Privacy
  shareAnalytics: false,
  saveHistory: true,
  historyRetentionDays: 30,
  shareLinkExpirationDays: 30,

  // Bix
  bixWebDataEnabled: true,
  bixVerbosity: 'concise' as const,

  // Evidence Widget, OFF by default. It renders globally (incl. the homepage),
  // so defaulting it on covered the hero for new visitors. Opt-in via Settings.
  showEvidenceWidget: false,
  evidenceWidgetMode: 'context' as const,
  evidenceWidgetCanvasEnabled: true,
  evidenceWidgetSticky: true,
  evidenceWidgetOpacityIdle: 0.24,
  evidenceWidgetPosition: { x: 24, y: 92 },
};

const defaultProfile: UserProfile = {
  displayName: '',
  avatarUrl: null,
  orgLogoUrl: null,
  orgFaviconUrl: null,
  bio: '',
  company: '',
  businessType: '',
  website: '',
  primaryColor: '#f97316',
  accentColor: '#0ea5e9',
  timezone: typeof Intl !== 'undefined' 
    ? Intl.DateTimeFormat().resolvedOptions().timeZone 
    : 'UTC',
  language: typeof navigator !== 'undefined' 
    ? navigator.language || 'en-US' 
    : 'en-US',
};

// Helper to detect system theme preference (defaults to dark)
const getSystemTheme = (): 'light' | 'dark' => {
  if (typeof window === 'undefined') return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
};

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      ...defaultPreferences,
      profile: defaultProfile,
      lastSyncedAt: null,
      version: 2,
      
      // Display Actions
      setTheme: (theme) => {
        set({ theme });
        // Apply theme to document
        if (typeof document !== 'undefined') {
          const effectiveTheme = theme === 'system' ? getSystemTheme() : theme;
          document.documentElement.classList.remove('light', 'dark');
          document.documentElement.classList.add(effectiveTheme);
          document.documentElement.setAttribute('data-theme', effectiveTheme);
          document.documentElement.style.colorScheme = effectiveTheme;
        }
      },
      
      setCompactMode: (compactMode) => set({ compactMode }),

      setTouchMode: (touchMode) => {
        set({ touchMode });
        if (typeof document !== 'undefined') {
          const shouldEnable = touchMode === 'on' ||
            (touchMode === 'auto' && window.matchMedia('(pointer: coarse)').matches);
          document.documentElement.classList.toggle('touch-mode', shouldEnable);
        }
      },
      
      setShowAnimations: (showAnimations) => {
        set({ showAnimations });
        // Apply to document
        if (typeof document !== 'undefined') {
          if (showAnimations) {
            document.documentElement.classList.remove('no-animations');
          } else {
            document.documentElement.classList.add('no-animations');
          }
        }
      },
      
      setFontSize: (fontSize) => {
        set({ fontSize });
        // Apply font size to document
        if (typeof document !== 'undefined') {
          document.documentElement.classList.remove('text-sm', 'text-base', 'text-lg');
          const sizeClass = 
            fontSize === 'small' ? 'text-sm' : 
            fontSize === 'large' ? 'text-lg' : 
            'text-base';
          document.documentElement.classList.add(sizeClass);
        }
      },
      
      // Analysis Actions
      setDefaultAnalysisDepth: (defaultAnalysisDepth) => set({ defaultAnalysisDepth }),
      setAutoSaveResults: (autoSaveResults) => set({ autoSaveResults }),
      setShowAdvancedMetrics: (showAdvancedMetrics) => set({ showAdvancedMetrics }),
      
      // Notification Actions
      setEmailNotifications: (emailNotifications) => set({ emailNotifications }),
      
      setBrowserNotifications: (browserNotifications) => {
        set({ browserNotifications });
        // Request permission if enabling
        if (browserNotifications && typeof Notification !== 'undefined' && Notification.permission === 'default') {
          Notification.requestPermission().catch(console.error);
        }
      },
      
      setNotificationFrequency: (notificationFrequency) => set({ notificationFrequency }),
      
      setInAppEnabled: (inAppEnabled) => set({ inAppEnabled }),
      setSoundEnabled: (soundEnabled) => set({ soundEnabled }),
      setMutedCategories: (mutedCategories) => set({ mutedCategories }),
      
      // Dashboard Actions
      setDefaultView: (defaultView) => set({ defaultView }),
      
      setItemsPerPage: (itemsPerPage) => {
        // Validate range
        const validCount = Math.max(5, Math.min(50, itemsPerPage));
        set({ itemsPerPage: validCount });
      },
      
      setShowQuickStats: (showQuickStats) => set({ showQuickStats }),
      
      // Privacy Actions
      setShareAnalytics: (shareAnalytics) => set({ shareAnalytics }),
      setSaveHistory: (saveHistory) => set({ saveHistory }),
      
      setHistoryRetentionDays: (historyRetentionDays) => {
        // Validate range (7-365 days)
        const validDays = Math.max(7, Math.min(365, historyRetentionDays));
        set({ historyRetentionDays: validDays });
      },
      
      setShareLinkExpirationDays: (shareLinkExpirationDays) => {
        // Valid values: 0 (never), 7, 14, 30, 90
        set({ shareLinkExpirationDays });
      },

      // Bix Actions
      setBixWebDataEnabled: (bixWebDataEnabled) => set({ bixWebDataEnabled }),
      setBixVerbosity: (bixVerbosity) => set({ bixVerbosity }),

      // Evidence Widget Actions
      setShowEvidenceWidget: (showEvidenceWidget) => set({ showEvidenceWidget }),
      setEvidenceWidgetMode: (evidenceWidgetMode) => set({ evidenceWidgetMode }),
      setEvidenceWidgetCanvasEnabled: (evidenceWidgetCanvasEnabled) => set({ evidenceWidgetCanvasEnabled }),
      setEvidenceWidgetSticky: (evidenceWidgetSticky) => set({ evidenceWidgetSticky }),
      setEvidenceWidgetOpacityIdle: (evidenceWidgetOpacityIdle) => {
        const clamped = Math.max(0.08, Math.min(0.8, Number(evidenceWidgetOpacityIdle) || 0.24));
        set({ evidenceWidgetOpacityIdle: clamped });
      },
      setEvidenceWidgetPosition: (evidenceWidgetPosition) => {
        const x = Math.max(0, Math.round(Number(evidenceWidgetPosition?.x) || 0));
        const y = Math.max(0, Math.round(Number(evidenceWidgetPosition?.y) || 0));
        set({ evidenceWidgetPosition: { x, y } });
      },
      
      // Profile Actions
      updateProfile: (profileUpdate) => {
        set((state) => ({
          profile: { ...state.profile, ...profileUpdate },
          lastSyncedAt: new Date().toISOString(),
        }));
      },
      
      // Utility Actions
      resetSettings: () => {
        set({
          ...defaultPreferences,
          profile: defaultProfile,
          lastSyncedAt: null,
        });
        
        // Reset document classes
        if (typeof document !== 'undefined') {
          document.documentElement.classList.remove(
            'light', 'dark', 'no-animations', 'touch-mode',
            'text-sm', 'text-base', 'text-lg'
          );
          const effectiveTheme: 'light' | 'dark' = 'dark';
          document.documentElement.classList.add(effectiveTheme, 'text-base');
          document.documentElement.setAttribute('data-theme', effectiveTheme);
          document.documentElement.style.colorScheme = effectiveTheme;
        }
      },
      
      updateLastSynced: () => {
        set({ lastSyncedAt: new Date().toISOString() });
      },
      
      getEffectiveTheme: () => {
        const state = get();
        return state.theme === 'system' ? getSystemTheme() : state.theme;
      },
    }),
    {
      name: 'user-settings-v1',
      storage: createJSONStorage(() => localStorage),
      version: 2,
      partialize: (state) => ({
        // Only persist user preferences and profile, not methods
        theme: state.theme,
        compactMode: state.compactMode,
        touchMode: state.touchMode,
        showAnimations: state.showAnimations,
        fontSize: state.fontSize,
        defaultAnalysisDepth: state.defaultAnalysisDepth,
        autoSaveResults: state.autoSaveResults,
        showAdvancedMetrics: state.showAdvancedMetrics,
        emailNotifications: state.emailNotifications,
        browserNotifications: state.browserNotifications,
        notificationFrequency: state.notificationFrequency,
        inAppEnabled: state.inAppEnabled,
        soundEnabled: state.soundEnabled,
        mutedCategories: state.mutedCategories,
        defaultView: state.defaultView,
        itemsPerPage: state.itemsPerPage,
        showQuickStats: state.showQuickStats,
        shareAnalytics: state.shareAnalytics,
        saveHistory: state.saveHistory,
        historyRetentionDays: state.historyRetentionDays,
        shareLinkExpirationDays: state.shareLinkExpirationDays,
        bixWebDataEnabled: state.bixWebDataEnabled,
        bixVerbosity: state.bixVerbosity,
        showEvidenceWidget: state.showEvidenceWidget,
        evidenceWidgetMode: state.evidenceWidgetMode,
        evidenceWidgetCanvasEnabled: state.evidenceWidgetCanvasEnabled,
        evidenceWidgetSticky: state.evidenceWidgetSticky,
        evidenceWidgetOpacityIdle: state.evidenceWidgetOpacityIdle,
        evidenceWidgetPosition: state.evidenceWidgetPosition,
        profile: state.profile,
        lastSyncedAt: state.lastSyncedAt,
        version: state.version,
      }),
      migrate: (persistedState: any, version: number) => {
        // Handle migrations if schema changes
        if (version === 0) {
          // Migration from v0 to v1
          return {
            ...defaultPreferences,
            ...persistedState,
            profile: {
              ...defaultProfile,
              ...persistedState.profile,
            },
            version: 1,
          };
        }
        if (version === 1) {
          return {
            ...defaultPreferences,
            ...persistedState,
            profile: {
              ...defaultProfile,
              ...(persistedState?.profile || {}),
            },
            version: 2,
          };
        }
        return persistedState as SettingsState;
      },
    }
  )
);

// Selectors for common use cases
export const useTheme = () => useSettingsStore((state) => state.theme);
export const useEffectiveTheme = () => useSettingsStore((state) => state.getEffectiveTheme());
export const useProfile = () => useSettingsStore((state) => state.profile);
export const useNotificationSettings = () => useSettingsStore((state) => ({
  email: state.emailNotifications,
  browser: state.browserNotifications,
  frequency: state.notificationFrequency,
  inAppEnabled: state.inAppEnabled,
  soundEnabled: state.soundEnabled,
  mutedCategories: state.mutedCategories,
}));
export const useDashboardSettings = () => useSettingsStore((state) => ({
  view: state.defaultView,
  itemsPerPage: state.itemsPerPage,
  showQuickStats: state.showQuickStats,
}));
export const useBixSettings = () => useSettingsStore((state) => ({
  webDataEnabled: state.bixWebDataEnabled,
  verbosity: state.bixVerbosity,
}));
export const useEvidenceWidgetSettings = () =>
  useSettingsStore((state) => ({
    showEvidenceWidget: state.showEvidenceWidget,
    evidenceWidgetMode: state.evidenceWidgetMode,
    evidenceWidgetCanvasEnabled: state.evidenceWidgetCanvasEnabled,
    evidenceWidgetSticky: state.evidenceWidgetSticky,
    evidenceWidgetOpacityIdle: state.evidenceWidgetOpacityIdle,
    evidenceWidgetPosition: state.evidenceWidgetPosition,
  }));

// Type exports
export type { UserProfile, UserPreferences };