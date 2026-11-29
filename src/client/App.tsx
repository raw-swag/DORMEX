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

export const AppContent: React.FC = () => {
  const { session, isAuthenticated, isLoading, showStepUpModal, onStepUpSuccess, dismissStepUp } = useAuth();
  const [isOnboardingComplete, setIsOnboardingComplete] = useState<boolean | null>(null);
  
  // Detect if user directly visited /executive
  const isDirectExecutiveUrl = typeof window !== 'undefined' && 
    (window.location.pathname === '/executive' || window.location.pathname.startsWith('/executive/'));

  const [currentTab, setCurrentTab] = useState<string>(() => {
    if (isDirectExecutiveUrl) return 'executive_command';
    if (session?.role === 'STUDENT') return 'student_allocation';
    if (session?.role === 'CHIEF_WARDEN' || session?.role === 'SUPER_ADMIN') return 'executive_command';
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
    if (isDirectExecutiveUrl) {
      setCurrentTab('executive_command');
      return;
    }
    if (session?.role) {
      if (session.role === 'STUDENT') setCurrentTab('student_allocation');
      else if (session.role === 'CHIEF_WARDEN' || session.role === 'SUPER_ADMIN') setCurrentTab('executive_command');
      else setCurrentTab('admin_overview');
    }
  }, [session?.role, session?.userId, isDirectExecutiveUrl]);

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
  if (session.role === 'STUDENT' && isOnboardingComplete === false) {
    return (
      <>
        <NetworkStatusBanner />
        <MandatoryOnboardingView onOnboardingCompleted={() => setIsOnboardingComplete(true)} />
        <CookieNoticeBanner />
      </>
    );
  }

  return (
    <>
      <NetworkStatusBanner />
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
