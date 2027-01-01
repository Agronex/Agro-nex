import { useState, useCallback, useEffect, Suspense, lazy } from "react";
import { MessageSquare } from "lucide-react";
import Header from "./components/Header";
import Navigation from "./components/Navigation";
import ErrorBoundary from "./components/ErrorBoundary";
import LoadingSpinner from "./components/LoadingSpinner";
import { useAuth } from "./contexts/AuthContext";
import { useUserSettings } from "./contexts/UserSettingsContext";
import { MotionConfig } from "framer-motion";
import { UserSettingsProvider } from "./contexts/UserSettingsProvider";
import { isQuietHours } from "./services/userSettingsService";
import { getAlerts } from "./services/alertService";
import { Alert } from "./types";

// ── Lazy-load all heavy views ─────────────────────────────────────────────────
// Each chunk is only downloaded when the user navigates to that view.
const Dashboard           = lazy(() => import("./components/Dashboard"));
const Welcome             = lazy(() => import("./components/Welcome"));
const WeatherWidget       = lazy(() => import("./components/WeatherWidget"));
const CropDiseaseDetection = lazy(() => import("./components/CropDiseaseDetection"));
const MarketPrices        = lazy(() => import("./components/MarketPrices"));
const YieldPrediction     = lazy(() => import("./components/YieldPrediction"));
const FarmLogbook         = lazy(() => import("./components/FarmLogbook"));
const CommunityConnect    = lazy(() => import("./components/CommunityConnect"));
const SettingsPanel       = lazy(() => import("./components/Settings"));
const AIAssistantPopup    = lazy(() => import("./components/AIAssistant"));

// ── Fallback shown while a lazy chunk loads ───────────────────────────────────
const ViewLoader = () => (
  <div className="flex items-center justify-center h-64">
    <LoadingSpinner size="lg" />
  </div>
);

function AssistantLauncher({ autoOpen }: { autoOpen: boolean }) {
  const [started, setStarted] = useState(autoOpen);
  if (started) return <Suspense fallback={null}><AIAssistantPopup /></Suspense>;
  return <button type="button" aria-label="Open chat" onClick={() => setStarted(true)}
    className="fixed bottom-4 right-4 z-50 grid size-12 place-items-center rounded-full bg-green-800 text-white shadow-md hover:bg-green-900 focus-visible:ring-2 focus-visible:ring-green-600">
    <MessageSquare className="size-5" aria-hidden="true" />
  </button>;
}

function AppShell({ destination }: { destination: string }) {
  // ── All hooks are declared unconditionally ────────────────────────────────
  const { user } = useAuth();
  const { settings, chatSession } = useUserSettings();
  const [activeView, setActiveView] = useState(destination === "assistant" ? "dashboard" : destination || settings.session.defaultView);
  const [openAssistant, setOpenAssistant] = useState(destination === "assistant");
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const { notifications } = settings;

  // Fetch alerts on mount, refresh every 5 minutes
  useEffect(() => {
    if (!user || !notifications.enabled || (!notifications.weatherAlerts && !notifications.diseaseAlerts)) {
      setAlerts([]);
      return;
    }

    let cancelled = false;

    const fetchAlerts = async () => {
      try {
        const data = await getAlerts(user.uid);
        if (!cancelled) setAlerts(data.filter(alert => alert.id === "unavailable" || alert.title === "Enable Location" ||
          (alert.type === "disease" ? notifications.diseaseAlerts : notifications.weatherAlerts)));
      } catch {
        // alertService already returns a fallback — no action needed here
      }
    };

    fetchAlerts();
    const interval = setInterval(fetchAlerts, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [user, notifications]);

  const handleMenuToggle = useCallback(() => setIsMenuOpen((p) => !p), []);
  useEffect(() => {
    if (!isMenuOpen) return;
    const toggle = document.querySelector<HTMLButtonElement>('[aria-controls="work-nav"]');
    const nav = document.getElementById('work-nav')!;
    const buttons = nav.querySelectorAll('button');
    buttons[0].focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMenuOpen(false);
      if (event.key !== 'Tab') return;
      const last = buttons[buttons.length - 1];
      if (document.activeElement === (event.shiftKey ? buttons[0] : last)) {
        event.preventDefault();
        (event.shiftKey ? last : buttons[0]).focus();
      }
    };
    const wide = window.matchMedia('(min-width: 768px)');
    const close = () => setIsMenuOpen(false);
    wide.addEventListener('change', close);
    document.addEventListener('keydown', escape);
    return () => {
      wide.removeEventListener('change', close);
      document.removeEventListener('keydown', escape);
      toggle?.focus({ preventScroll: true });
    };
  }, [isMenuOpen]);

  const handleViewChange = useCallback((view: string) => {
    setActiveView(view);
    setIsMenuOpen(false);
    setOpenAssistant(false);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  // ── Render auth gate AFTER all hooks ────────────────────────────────────────
  if (!user) return null;

  const renderView = () => {
    switch (activeView) {
      case "dashboard":        return <Dashboard onNavigate={handleViewChange} alerts={alerts} />;
      case "weather":          return <WeatherWidget />;
      case "disease-detection": return <CropDiseaseDetection />;
      case "market-prices":    return <MarketPrices />;
      case "yield-prediction": return <YieldPrediction />;
      case "farm-logbook":     return <FarmLogbook />;
      case "community":        return <CommunityConnect />;
      case "settings":         return <SettingsPanel />;
      default:                 return <Dashboard onNavigate={handleViewChange} alerts={alerts} />;
    }
  };

  return (
    <MotionConfig reducedMotion={settings.appearance.reducedMotion ? "always" : "user"}>
      {/* Skip-to-content link for accessibility */}
      <a
        href="#main-content"
        className="absolute -top-full left-0 z-50 bg-blue-600 text-white px-4 py-2 focus:top-0 transition-all"
      >
        Skip to main content
      </a>

      <div className="workspace min-h-screen flex flex-col">
        <Header alerts={isQuietHours(settings) ? alerts.filter(a => a.severity === "critical") : alerts} onMenuToggle={handleMenuToggle} isMenuOpen={isMenuOpen} />

        <div className="work-layout flex flex-1 relative">
          <Navigation
            activeView={activeView}
            onViewChange={handleViewChange}
            isOpen={isMenuOpen}
            onClose={() => setIsMenuOpen(false)}
          />

          {/* Mobile overlay backdrop */}
          {isMenuOpen && (
            <div
              className="fixed inset-0 bg-black bg-opacity-40 z-20 md:hidden"
              onClick={() => setIsMenuOpen(false)}
              aria-hidden="true"
            />
          )}

          {/* Main Content */}
          <main id="main-content" data-view={activeView} tabIndex={-1} className="flex-1 min-w-0">
            <div key={activeView} className="view-content mx-auto">
              <Suspense fallback={<ViewLoader />}>
                {renderView()}
              </Suspense>
            </div>
          </main>
        </div>

        {/* Floating AI Assistant — lazy, only when not in community view */}
        {activeView !== "community" && (
          <AssistantLauncher autoOpen={openAssistant && chatSession === 0} key={`${chatSession}:${settings.privacy.saveChatHistory}`} />
        )}
      </div>
    </MotionConfig>
  );
}

export default function App() {
  const { user, loading } = useAuth();
  const [destination, setDestination] = useState("");
  useEffect(() => {
    if (!user) setDestination("");
    if (!loading) window.scrollTo(0, 0);
  }, [user, loading]);
  if (loading) return <ViewLoader />;
  if (!user) return <MotionConfig reducedMotion="user"><ErrorBoundary><Suspense fallback={<ViewLoader />}><Welcome onDestination={setDestination} /></Suspense></ErrorBoundary></MotionConfig>;
  return (
    <ErrorBoundary>
      <UserSettingsProvider key={user.uid} uid={user.uid}>
        <AppShell destination={destination} />
      </UserSettingsProvider>
    </ErrorBoundary>
  );
}
