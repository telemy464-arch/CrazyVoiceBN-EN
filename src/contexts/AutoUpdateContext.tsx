import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { registerSW } from 'virtual:pwa-register';

interface AutoUpdateContextValue {
  updateAvailable: boolean;
  isApplyingUpdate: boolean;
  isStudioBusy: boolean;
  setBusyLock: (key: string, busy: boolean) => void;
  applyUpdateNow: () => Promise<void>;
}

const APPLIED_BUILD_STORAGE_KEY = 'voiceover_applied_build_id';
const CHECK_INTERVAL_MS = 3 * 60 * 1000;
const MIN_CHECK_GAP_MS = 8000;

const AutoUpdateContext = createContext<AutoUpdateContextValue | undefined>(undefined);

interface VersionManifestPayload {
  buildId?: unknown;
}

export const AutoUpdateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isApplyingUpdate, setIsApplyingUpdate] = useState(false);
  const [busyKeys, setBusyKeys] = useState<string[]>([]);

  const swRegistrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const updateSwFnRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const lastCheckAtRef = useRef<number>(0);
  const checkInFlightRef = useRef<boolean>(false);
  const targetBuildIdRef = useRef<string | null>(null);
  const reloadTriggeredRef = useRef<boolean>(false);
  const storageAvailableRef = useRef<boolean>(true);

  const isStudioBusy = busyKeys.length > 0;

  const setBusyLock = useCallback((key: string, busy: boolean) => {
    setBusyKeys((prev) => {
      const exists = prev.includes(key);
      if (busy && !exists) return [...prev, key];
      if (!busy && exists) return prev.filter((item) => item !== key);
      return prev;
    });
  }, []);

  const applyUpdateNow = useCallback(async () => {
    if (reloadTriggeredRef.current) return;
    reloadTriggeredRef.current = true;
    setIsApplyingUpdate(true);

    try {
      if (targetBuildIdRef.current) {
        window.sessionStorage.setItem(APPLIED_BUILD_STORAGE_KEY, targetBuildIdRef.current);
      }
    } catch {
      // Ignore storage failures in restricted contexts
    }

    try {
      const reg = swRegistrationRef.current;
      if (reg) {
        await reg.update().catch(() => {});
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      }

      if (updateSwFnRef.current) {
        await Promise.race([
          updateSwFnRef.current(true).catch(() => {}),
          new Promise((resolve) => window.setTimeout(resolve, 1200)),
        ]);
      }

      if ('caches' in window) {
        const cacheNames = await window.caches.keys().catch(() => []);
        await Promise.all(
          cacheNames
            .filter((name) => !name.includes('fonts-cache'))
            .map((name) => window.caches.delete(name).catch(() => false))
        );
      }
    } finally {
      window.location.reload();
    }
  }, []);

  const checkForUpdates = useCallback(async (force = false) => {
    if (import.meta.env.DEV) return;
    if (reloadTriggeredRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const now = Date.now();
    if (!force && now - lastCheckAtRef.current < MIN_CHECK_GAP_MS) {
      return;
    }
    if (checkInFlightRef.current) {
      return;
    }

    checkInFlightRef.current = true;
    lastCheckAtRef.current = now;

    try {
      if (swRegistrationRef.current) {
        await swRegistrationRef.current.update().catch(() => {});
      }

      const res = await fetch(`/version.json?t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
        },
      });
      if (!res.ok) return;

      const payload = (await res.json()) as VersionManifestPayload;
      const remoteBuildId =
        typeof payload?.buildId === 'string' ? payload.buildId.trim() : '';
      if (!remoteBuildId) return;

      const currentBuildId =
        typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__.trim() : '';

      let alreadyReloadedForBuild = false;
      try {
        alreadyReloadedForBuild =
          window.sessionStorage.getItem(APPLIED_BUILD_STORAGE_KEY) === remoteBuildId;
        storageAvailableRef.current = true;
      } catch {
        storageAvailableRef.current = false;
        alreadyReloadedForBuild = false;
      }

      if (currentBuildId && remoteBuildId !== currentBuildId && !alreadyReloadedForBuild) {
        targetBuildIdRef.current = remoteBuildId;
        setUpdateAvailable(true);
      }
    } catch {
      // Transient offline / network hiccup; next online or visibility event will retry cleanly
    } finally {
      checkInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (import.meta.env.DEV) {
      if ('serviceWorker' in navigator) {
        void navigator.serviceWorker
          .getRegistrations()
          .then((registrations) =>
            Promise.all(
              registrations
                .filter((reg) => {
                  const scriptUrl =
                    reg.active?.scriptURL ||
                    reg.waiting?.scriptURL ||
                    reg.installing?.scriptURL ||
                    '';
                  return scriptUrl.includes('dev-sw.js');
                })
                .map((reg) => reg.unregister())
            )
          )
          .catch(() => {});
      }
      return;
    }

    const hadControllerOnMount =
      'serviceWorker' in navigator && Boolean(navigator.serviceWorker.controller);

    try {
      const updateSW = registerSW({
        immediate: true,
        onNeedReload() {
          setUpdateAvailable(true);
        },
        onNeedRefresh() {
          setUpdateAvailable(true);
        },
        onRegisteredSW(_swUrl, registration) {
          if (registration) {
            swRegistrationRef.current = registration;
            void checkForUpdates(true);
          }
        },
      });
      updateSwFnRef.current = updateSW;
    } catch {
      // Ignore if SW registration is unsupported in current preview context
    }

    const handleControllerChange = () => {
      if (hadControllerOnMount && !reloadTriggeredRef.current) {
        setUpdateAvailable(true);
      }
    };

    const handleOnline = () => {
      void checkForUpdates(true);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdates(false);
      }
    };

    const handleFocus = () => {
      void checkForUpdates(false);
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pageshow', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    const intervalId = window.setInterval(() => {
      void checkForUpdates(false);
    }, CHECK_INTERVAL_MS);

    return () => {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      }
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(intervalId);
    };
  }, [checkForUpdates]);

  // Automatically apply update as soon as device is online and studio is idle (not recording/generating)
  useEffect(() => {
    if (
      import.meta.env.DEV ||
      !updateAvailable ||
      isStudioBusy ||
      reloadTriggeredRef.current ||
      !storageAvailableRef.current
    ) {
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return;
    }

    const timer = window.setTimeout(() => {
      void applyUpdateNow();
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [updateAvailable, isStudioBusy, applyUpdateNow]);

  return (
    <AutoUpdateContext.Provider
      value={{
        updateAvailable,
        isApplyingUpdate,
        isStudioBusy,
        setBusyLock,
        applyUpdateNow,
      }}
    >
      {children}
    </AutoUpdateContext.Provider>
  );
};

export function useAutoUpdate(): AutoUpdateContextValue {
  const ctx = useContext(AutoUpdateContext);
  if (!ctx) {
    throw new Error('useAutoUpdate must be used inside AutoUpdateProvider.');
  }
  return ctx;
}

export function useAutoUpdateBusy(lockKey: string, busy: boolean): void {
  const ctx = useContext(AutoUpdateContext);
  useEffect(() => {
    if (!ctx) return;
    ctx.setBusyLock(lockKey, busy);
    return () => {
      ctx.setBusyLock(lockKey, false);
    };
  }, [ctx, lockKey, busy]);
}
