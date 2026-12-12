import { AppUpdateToast } from './components/AppUpdateToast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GoogleLoginGate } from './components/GoogleLoginGate';
import { TtsStudio } from './components/TtsStudio';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AutoUpdateProvider } from './contexts/AutoUpdateContext';

function StudioGate() {
  const { user, authReady } = useAuth();

  if (!authReady) {
    return (
      <div className="min-h-dvh bg-[#0B0D11] text-[#F3F5F8] flex items-center justify-center px-4">
        <div className="flex flex-col items-center gap-3 text-center">
          <div
            aria-hidden="true"
            className="w-8 h-8 rounded-full border-2 border-amber-500/25 border-t-amber-400 animate-spin"
          />
          <p className="text-sm font-medium text-[#94A3B8]">
            Loading Voiceover Studio…
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <GoogleLoginGate />;
  }

  return <TtsStudio />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AutoUpdateProvider>
        <AuthProvider>
          <StudioGate />
          <AppUpdateToast />
        </AuthProvider>
      </AutoUpdateProvider>
    </ErrorBoundary>
  );
}
