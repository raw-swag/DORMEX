import React, { useState, useEffect, Suspense, lazy } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.js';
import { ThemeProvider } from './context/ThemeContext.js';
import { PWAInstallProvider } from './context/PWAInstallContext.js';
import { PWAInstallPrompt } from './components/PWAInstallPrompt.js';
import { NetworkStatusBanner } from './components/NetworkStatusBanner.js';
import { AppLayout } from './components/AppLayout.js';
import { PortalSelectionView } from './components/PortalSelectionView.js';
import { ChunkLoadErrorBoundary } from './components/ChunkLoadErrorBoundary.js';
import { MfaStepUpModal } from './components/MfaStepUpModal.js';
import { CookieNoticeBanner } from './components/CookieNoticeBanner.js';
import { MandatoryOnboardingView } from './components/MandatoryOnboardingView.js';
import { apiFetch } from './api/client.js';

// Route-level dynamic code splitting for internal post-login views (excluding PortalSelectionView)
const FloorPlanEditor = lazy(() => import('./components/FloorPlanEditor.js').then((m) => ({ default: m.FloorPlanEditor })));
const StudentAllocationView = lazy(() => import('./components/StudentAllocationView.js').then((m) => ({ default: m.StudentAllocationView })));
const AdminDashboard = lazy(() => import('./components/AdminDashboard.js').then((m) => ({ default: m.AdminDashboard })));
const StudentRegistryView = lazy(() => import('./components/StudentRegistryView.js').then((m) => ({ default: m.StudentRegistryView })));
const ComplaintsView = lazy(() => import('./components/ComplaintsView.js').then((m) => ({ default: m.ComplaintsView })));
const StudentAdmissionManagementView = lazy(() => import('./components/StudentAdmissionManagementView.js').then((m) => ({ default: m.StudentAdmissionManagementView })));
const MessMenuView = lazy(() => import('./components/MessMenuView.js').then((m) => ({ default: m.MessMenuView })));
const ExecutiveCommandCentre = lazy(() => import('./components/executive/ExecutiveCommandCentre.js').then((m) => ({ default: m.ExecutiveCommandCentre })));
const ExecutiveLoginView = lazy(() => import('./components/executive/ExecutiveLoginView.js').then((m) => ({ default: m.ExecutiveLoginView })));

const ExecutivePortalShell: React.FC = () => {
  const [checking, setChecking] = useState(true);
  const [executive, setExecutive] = useState<{ username: string; role: string } | null>(null);

  useEffect(() => {
    let active = true;
    const checkSession = async () => {
      try {
        const storedToken = localStorage.getItem('dormex_exec_token');
        const res = await apiFetch('/api/executive/auth/me', {
          headers: storedToken ? { Authorization: `Bearer ${storedToken}` } : {},
        });
        if (res.ok) {
          const data = await res.json();
          if (active && data.success && data.executive) {
            setExecutive(data.executive);
            return;
          }
        }
        try {
          localStorage.removeItem('dormex_exec_token');
        } catch {}
      } catch {
      } finally {
        if (active) setChecking(false);
      }
    };
    checkSession();
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/executive/auth/logout', { method: 'POST' });
    } catch {}
    try {
      localStorage.removeItem('dormex_exec_token');
    } catch {}
    setExecutive(null);
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-[#07111E] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-3 border-[#2C8279] border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-semibold text-slate-300">Verifying Platform Executive session...</span>
        </div>
      </div>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#07111E] flex items-center justify-center text-xs text-slate-300">
          Loading Executive Console...
        </div>
      }
    >
      {executive ? (
        <div className="min-h-screen bg-[#F7F6F1] dark:bg-[#080F1C]">
          <div className="bg-[#0D1B2E] text-white border-b border-slate-800 px-6 py-3 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-[#2C8279] rounded">
                PLATFORM EXECUTIVE
              </span>
              <span className="text-xs font-semibold text-slate-200">{executive.username}</span>
            </div>
            <div className="flex items-center gap-3">
              <a
                href="/"
                className="text-xs text-slate-300 hover:text-white px-2.5 py-1 rounded border border-slate-700"
              >
                Institutional Portal &rarr;
              </a>
              <button
                type="button"
                onClick={handleLogout}
                className="text-xs font-semibold px-3 py-1 rounded bg-rose-600/90 hover:bg-rose-600 text-white cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          </div>
          <div className="max-w-7xl mx-auto p-4 sm:p-6">
            <ExecutiveCommandCentre />
          </div>
        </div>
      ) : (
        <ExecutiveLoginView onLoginSuccess={(exec) => setExecutive(exec)} />
      )}
    </Suspense>
  );
};

export const AppContent: React.FC = () => {
  const { session, isAuthenticated, isLoading, showStepUpModal, onStepUpSuccess, dismissStepUp } = useAuth();
  const [isOnboardingComplete, setIsOnboardingComplete] = useState<boolean | null>(null);
  const [isDemoBypassed, setIsDemoBypassed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('dormex_demo_onboarding_skipped') === 'true';
    } catch {
      return false;
    }
  });
  
  // Detect if user directly visited /executive
  const isDirectExecutiveUrl = typeof window !== 'undefined' && 
    (window.location.pathname === '/executive' || window.location.pathname.startsWith('/executive/'));

  const [currentTab, setCurrentTab] = useState<string>(() => {
    if (session?.role === 'STUDENT') return 'student_allocation';
    return 'admin_overview';
  });

  // Check mandatory student onboarding status
  useEffect(() => {
    if (isAuthenticated && session?.role === 'STUDENT' && session?.profileId) {
      apiFetch(`/api/students/${session.profileId}/onboarding-status`)
        .then((res: any) => res.json())
        .then((data: any) => {
          setIsOnboardingComplete(data.isComplete === true);
        })
        .catch(() => {
          // If status endpoint error or offline, fail secure: do not assume complete
          setIsOnboardingComplete(false);
        });
    } else {
      setIsOnboardingComplete(true);
    }
  }, [isAuthenticated, session?.role, session?.profileId]);

  // Synchronize tab default when authenticated role changes, without conditional Hook execution
  useEffect(() => {
    if (session?.role) {
      if (session.role === 'STUDENT') setCurrentTab('student_allocation');
      else setCurrentTab('admin_overview');
    }
  }, [session?.role, session?.userId]);

  // Handle demo bypass for explicitly recognized demo accounts only
  const handleDemoSkip = () => {
    try {
      sessionStorage.setItem('dormex_demo_onboarding_skipped', 'true');
    } catch {}
    setIsDemoBypassed(true);
  };

  const isDemoAccount = Boolean(
    session?.collegeId?.startsWith('DEMO-') || 
    session?.userId?.startsWith('usr_demo_') ||
    session?.collegeId === 'DEMO-001'
  );

  // /executive is an isolated Platform Executive portal (separate login + single account)
  if (isDirectExecutiveUrl) {
    return (
      <>
        <NetworkStatusBanner />
        <ExecutivePortalShell />
      </>
    );
  }

  // Show a neutral clean spinner during session restoration so protected views don't prematurely render
  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#F7F6F1] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-3 border-[#2C8279] border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-semibold text-[#203653]">Restoring institutional session...</span>
        </div>
      </div>
    );
  }

  // If not authenticated, show the Institutional Login Welcome Screen
  if (!isAuthenticated || !session) {
    return (
      <>
        <NetworkStatusBanner />
        <PortalSelectionView />
        <CookieNoticeBanner />
        <PWAInstallPrompt />
      </>
    );
  }

  // If student has incomplete mandatory profile, intercept with MandatoryOnboardingView
  // Demo accounts are allowed a non-destructive bypass to access the allocation demonstration
  const shouldBlockOnboarding = session.role === 'STUDENT' && 
    isOnboardingComplete === false && 
    !(isDemoAccount && isDemoBypassed);

  if (shouldBlockOnboarding) {
    return (
      <>
        <NetworkStatusBanner />
        <MandatoryOnboardingView 
          onOnboardingCompleted={() => setIsOnboardingComplete(true)} 
          onSkipDemo={isDemoAccount ? handleDemoSkip : undefined}
        />
        <CookieNoticeBanner />
      </>
    );
  }

  return (
    <>
      <NetworkStatusBanner />
      {isDemoAccount && isDemoBypassed && (
        <div 
          role="status" 
          aria-live="polite"
          className="bg-amber-500 text-stone-950 px-4 py-1.5 text-xs font-semibold flex items-center justify-between shadow-xs sticky top-0 z-50 border-b border-amber-600"
        >
          <div className="flex items-center gap-2 max-w-5xl mx-auto w-full">
            <span className="px-1.5 py-0.5 rounded bg-black/15 text-[10px] font-mono uppercase tracking-wider font-bold">Demo Mode</span>
            <span>Mandatory onboarding bypassed for evaluation demonstration. Real eligibility rules and database state remain untampered.</span>
          </div>
          <button
            type="button"
            onClick={() => {
              try { sessionStorage.removeItem('dormex_demo_onboarding_skipped'); } catch {}
              setIsDemoBypassed(false);
            }}
            className="text-[11px] underline hover:text-white shrink-0 ml-2"
          >
            Return to Onboarding
          </button>
        </div>
      )}
      <AppLayout currentTab={currentTab} setCurrentTab={setCurrentTab}>
        <ChunkLoadErrorBoundary>
          <Suspense
            fallback={
              <div className="min-h-[50vh] flex flex-col items-center justify-center p-6 text-center space-y-3">
                <div className="w-8 h-8 border-3 border-[#2C8279] border-t-transparent rounded-full animate-spin" />
                <p className="text-xs text-stone-500 font-medium">Loading view...</p>
              </div>
            }
          >
            {currentTab === 'executive_command' && <ExecutiveCommandCentre />}
            {currentTab === 'student_allocation' && <StudentAllocationView initialSubTab="allocation_map" />}
            {currentTab === 'student_profile' && <StudentAllocationView initialSubTab="workflow" />}
            {currentTab === 'student_complaints' && <ComplaintsView />}
            {currentTab === 'student_mess_menu' && <MessMenuView />}
            {currentTab === 'admin_overview' && <AdminDashboard />}
            {currentTab === 'admin_students' && <StudentRegistryView />}
            {currentTab === 'admin_floor_editor' && <FloorPlanEditor />}
            {currentTab === 'admin_complaints' && <ComplaintsView />}
            {currentTab === 'office_admissions' && <StudentAdmissionManagementView />}
            {currentTab === 'office_mess_menu' && <MessMenuView />}
          </Suspense>
        </ChunkLoadErrorBoundary>
      </AppLayout>
      {showStepUpModal && (
        <MfaStepUpModal
          onSuccess={onStepUpSuccess}
          onCancel={dismissStepUp}
        />
      )}
      <CookieNoticeBanner />
      <PWAInstallPrompt />
    </>
  );
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <AuthProvider>
        <PWAInstallProvider>
          <AppContent />
        </PWAInstallProvider>
      </AuthProvider>
    </ThemeProvider>
  );
};
