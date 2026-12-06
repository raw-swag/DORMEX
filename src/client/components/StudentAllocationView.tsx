import { RoomChangeTab } from './allocation/RoomChangeTab.js';
import { TurnStatusRibbon } from './allocation/TurnStatusRibbon.js';
import { WaitingRoomLiveCard } from './allocation/WaitingRoomLiveCard.js';
import { useWaitingRoomTelemetry } from '../hooks/useWaitingRoomTelemetry.js';
import { FloorMapFiltersBar } from './allocation/FloorMapFiltersBar.js';
import { AllocationOnboardingModal, isAllocationOnboardingCompleted } from './allocation/AllocationOnboardingModal.js';
import React, { useState, useEffect, useRef } from 'react';
import { apiFetch, useAuth } from '../context/AuthContext.js';
import { formatStudentAllocationError } from '../utils/studentErrorFeedback.js';
import { 
  Clock, 
  MapPin, 
  CheckCircle, 
  CheckCircle2,
  AlertCircle, 
  Heart, 
  Share2, 
  ShieldAlert,
  Loader2,
  Check,
  Building,
  Bed,
  Info,
  Users,
  Send,
  HelpCircle,
  Repeat,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Sparkles,
  ArrowRight,
  Wifi,
  Sun,
  Lock,
  BookmarkPlus,
  Maximize2,
  Minimize2,
  X,
  ChevronUp,
  CheckSquare
} from 'lucide-react';
import { StudentProfileForm } from './StudentProfileForm.js';
import { TermsAcknowledgementModal } from './TermsAcknowledgementModal.js';
import { StudentApplicationAccord } from './StudentApplicationAccord.js';
import { RoomAllocationConfirmModal } from './RoomAllocationConfirmModal.js';
import { RoommateAllocationDialogContext, THEME_COLORS } from '../config/theme.js';
import { STITCH_ROOMS_DATA } from '../config/stitchRoomsData.js';

interface StudentAllocationViewProps {
  initialSubTab?: 'workflow' | 'allocation_map' | 'room_change';
}

export const StudentAllocationView: React.FC<StudentAllocationViewProps> = ({ initialSubTab = 'workflow' }) => {
  const { session } = useAuth();
  const [cycleId, setCycleId] = useState('cyc_bvb_pilot_2026');
  const [availableCycles, setAvailableCycles] = useState<any[]>([]);
  const [buildings, setBuildings] = useState<any[]>([]);
  const [floors, setFloors] = useState<any[]>([]);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string>('bld_bvb');
  const [floorId, setFloorId] = useState('flr_bvb_2');
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [waitingEntry, setWaitingEntry] = useState<any>(null);
  const [activeSession, setActiveSession] = useState<any>(null);
  const [floorMap, setFloorMap] = useState<any>(null);
  const [seatStates, setSeatStates] = useState<Record<string, string>>({});
  const [roommateIntentMap, setRoommateIntentMap] = useState<Record<string, any>>({});
  const [selectedRoomNumber, setSelectedRoomNumber] = useState<string | null>(null);
  const [selectedSeatId, setSelectedSeatId] = useState<string | null>(null);

  // Mobile Bottom Sheet Presentation States (Phase 2C)
  const [isMobileInspectorOpen, setIsMobileInspectorOpen] = useState(false);
  const [isMobileInspectorExpanded, setIsMobileInspectorExpanded] = useState(false);
  const [isConfirmReviewStep, setIsConfirmReviewStep] = useState(false);
  const [isConfirmSubmitting, setIsConfirmSubmitting] = useState(false);
  const confirmMutexRef = useRef(false);
  const queueEntryMutexRef = useRef(false);
  const inspectorHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const shouldFocusInspectorHeadingRef = useRef(false);
  const [myAllocation, setMyAllocation] = useState<any>(null);
  const [allocationRetrievalError, setAllocationRetrievalError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [myProfile, setMyProfile] = useState<any>(null);
  const [termsStatus, setTermsStatus] = useState<any>(null);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const fetchMyDataRequestIdRef = useRef(0);

  // Roommate group input state
  const [roommatePriority1, setRoommatePriority1] = useState<string>('');
  const [roommatePriority2, setRoommatePriority2] = useState<string>('');
  const [roommateMsg, setRoommateMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [myRoommateGroups, setMyRoommateGroups] = useState<any>({ incoming: [], outgoing: null });

  // Orange Seat Override Warning Modal state
  const [showOrangeWarningModal, setShowOrangeWarningModal] = useState(false);
  const [pendingOrangeSeatId, setPendingOrangeSeatId] = useState<string | null>(null);

  // Stitch Inspector State
  const [inspectorWarningDialog, setInspectorWarningDialog] = useState<{
    show: boolean;
    studentName: string;
    studentCollegeId: string;
    seatLabel: string;
    seatId: string;
    priorityIndex: string;
  } | null>(null);
  const [selectedWingFilter, setSelectedWingFilter] = useState<'ALL' | 'NORTH' | 'SOUTH' | 'EAST'>('ALL');

  // 48-Hour Room Change Request state
  const [showRoomChangeModal, setShowRoomChangeModal] = useState(false);

  // Phase 3: Server-Sent Events (SSE) Waiting Room Live Telemetry Hook
  const {
    telemetry,
    connectionStatus: telemetryConnectionStatus,
    reconnect: reconnectTelemetry,
  } = useWaitingRoomTelemetry(cycleId, true);
  const [leavingQueueLoading, setLeavingQueueLoading] = useState(false);
  const [roomChangeTargetRoomId, setRoomChangeTargetRoomId] = useState('');
  const [roomChangeReason, setRoomChangeReason] = useState('');
  const [roomChangeStatus, setRoomChangeStatus] = useState<any>(null);
  const [allRooms, setAllRooms] = useState<any[]>([]);

  // Active view tab: 'workflow' | 'allocation_map' | 'room_change'
  const [activeSubTab, setActiveSubTab] = useState<'workflow' | 'allocation_map' | 'room_change'>(initialSubTab);

  useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  // Programmatic focus shift when mobile inspector is reopened via dock pill
  useEffect(() => {
    if (isMobileInspectorOpen && shouldFocusInspectorHeadingRef.current) {
      shouldFocusInspectorHeadingRef.current = false;
      inspectorHeadingRef.current?.focus();
    }
  }, [isMobileInspectorOpen]);

  // Allocation Confirmed Success Modal
  const [showAllocationSuccessModal, setShowAllocationSuccessModal] = useState(false);
  const [allocationModalDetails, setAllocationModalDetails] = useState<{
    block: string;
    floor: string;
    room: string;
    seat: string;
  } | null>(null);

  // Roommate Acceptance Allocation Confirmation Dialog state
  const [showRoommateConfirmModal, setShowRoommateConfirmModal] = useState(false);
  const [roommateConfirmContext, setRoommateConfirmContext] = useState<RoommateAllocationDialogContext | null>(null);

  // Student First-Time Allocation Onboarding Guide
  const [showOnboardingGuide, setShowOnboardingGuide] = useState(() => !isAllocationOnboardingCompleted());

  // Load student profile & terms status with strict response handling & race-condition prevention
  const fetchMyData = async () => {
    if (!session?.profileId) return;
    const currentRequestId = ++fetchMyDataRequestIdRef.current;

    try {
      const [pRes, tRes, gRes, aRes, allocRes] = await Promise.all([
        apiFetch(`/api/students/${session.profileId}`),
        apiFetch(`/api/students/${session.profileId}/terms-status`),
        apiFetch(`/api/roommate-groups/student/${session.profileId}?cycleId=${cycleId}`),
        apiFetch(`/api/room-change-requests?cycleId=${cycleId}`),
        apiFetch(`/api/students/${session.profileId}/allocation`),
      ]);

      // Guard against overlapping or stale async responses overwriting newer state
      if (currentRequestId !== fetchMyDataRequestIdRef.current) {
        return;
      }

      if (pRes.ok) {
        const prof = await pRes.json();
        setMyProfile(prof);
      }

      // Handle dedicated authoritative allocation endpoint responses strictly
      if (allocRes.status === 200) {
        const alloc = await allocRes.json();
        if (alloc && alloc.seat_id) {
          // Scenario 1: HTTP 200 with valid confirmed allocation
          setAllocationRetrievalError(null);
          setMyAllocation({
            allocationId: alloc.allocation_id || `alloc_${session.profileId}`,
            seatId: alloc.seat_id,
            roomNumber: alloc.room_number,
            seatLabel: alloc.seat_label,
            buildingName: alloc.building_name,
            allocationStatus: alloc.allocation_status,
            confirmedAt: alloc.confirmed_at,
            cycleId: alloc.cycle_id,
            resultsPublishedAt: alloc.results_published_at,
          });
        } else {
          // Scenario 2: HTTP 200 with empty / no valid allocation
          setAllocationRetrievalError(null);
          setMyAllocation(null);
        }
      } else if (allocRes.status === 404) {
        // Scenario 3: HTTP 404 (No current allocation found)
        // Clear allocation state and never resurrect stale allocation data from profile
        setAllocationRetrievalError(null);
        setMyAllocation(null);
      } else if (allocRes.status === 401 || allocRes.status === 403) {
        // Scenario 4: HTTP 401 / 403 (Unauthorized / Forbidden)
        // Clear allocation state, do not fall back to profile data, and record authorization error
        setMyAllocation(null);
        const errData = await allocRes.json().catch(() => ({}));
        setAllocationRetrievalError(errData.error || 'Access to authoritative allocation details is unauthorized or forbidden.');
      } else {
        // Scenario 5: HTTP 500 / other HTTP server errors
        // Do not present profile fallback data as confirmed allocation; display clear retrieval error
        setMyAllocation(null);
        const errData = await allocRes.json().catch(() => ({}));
        setAllocationRetrievalError(errData.error || `Unable to retrieve allocation details (HTTP ${allocRes.status}).`);
      }

      if (tRes.ok) {
        const t = await tRes.json();
        setTermsStatus(t);
        if (!t.accepted) {
          setShowTermsModal(true);
        }
      }

      if (gRes.ok) {
        setMyRoommateGroups(await gRes.json());
      }

      if (aRes.ok) {
        const requests = await aRes.json();
        if (requests.length > 0) setRoomChangeStatus(requests[0]);
      }
    } catch (e: any) {
      if (currentRequestId === fetchMyDataRequestIdRef.current) {
        // Network failure / unexpected error: clear state and display retrieval error
        setMyAllocation(null);
        setAllocationRetrievalError(e.message || 'Network error encountered while retrieving authoritative allocation details.');
      }
    }
  };

  // Sync telemetry into local active session & waiting entry states dynamically
  useEffect(() => {
    if (!telemetry) return;

    if (telemetry.activeTurn?.isMyTurn && telemetry.activeTurn?.hasActiveTurn) {
      setActiveSession((prev: any) => ({
        ...prev,
        sessionId: prev?.sessionId || `sess_${cycleId}_${session?.profileId}`,
        cycleId,
        studentId: session?.profileId,
        status: 'ACTIVE',
        expiresAt: telemetry.activeTurn.expiresAt || new Date(Date.now() + (telemetry.activeTurn.remainingSeconds || 0) * 1000).toISOString(),
        remainingSeconds: telemetry.activeTurn.remainingSeconds,
      }));
    } else if (!telemetry.activeTurn?.isMyTurn && activeSession && !telemetry.isPaused) {
      setActiveSession(null);
    }

    if (telemetry.studentQueue) {
      setWaitingEntry((prev: any) => ({
        ...prev,
        status: telemetry.studentQueue?.status,
        priorityNumber: telemetry.studentQueue?.priorityNumber,
        queuePosition: telemetry.studentQueue?.queuePosition,
      }));
    } else if (waitingEntry && !telemetry.studentQueue) {
      setWaitingEntry(null);
    }
  }, [telemetry]);

  const handleLeaveWaitingRoom = async () => {
    if (!cycleId || !session?.profileId) return;
    setLeavingQueueLoading(true);
    try {
      const res = await apiFetch(`/api/allocation-cycles/${cycleId}/leave`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentProfileId: session.profileId }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to leave waiting room');
      }
      setWaitingEntry(null);
      setActiveSession(null);
      setSuccessMsg('You have exited the waiting room queue.');
    } catch (err: any) {
      setErrorMsg(err.message || 'Error leaving waiting room');
    } finally {
      setLeavingQueueLoading(false);
    }
  };

  // Poll waiting room, session state & roommate intent
  const refreshStatus = async () => {
    try {
      // Re-fetch cycle status to reflect Admin Start / Stop
      const cycRes = await apiFetch('/api/allocation-cycles');
      if (cycRes.ok) {
        const cycList = await cycRes.json();
        setAvailableCycles(cycList);
      }

      if (waitingEntry?.poolId) {
        const advRes = await apiFetch(`/api/allocation-pools/${waitingEntry.poolId}/active-turn`);
        if (advRes.ok) {
          const advData = await advRes.json();
          if (advData.session && advData.session.studentId === session?.profileId) {
            setActiveSession(advData.session);
          } else if (!advData.session && activeSession) {
            // Cycle paused or expired
            const currCyc = availableCycles.find((c: any) => c.id === cycleId);
            if (currCyc?.status !== 'PAUSED') {
              setActiveSession(null);
            }
          }
        }
      }

      // Refresh seat occupancy
      const stRes = await apiFetch(`/api/floors/${floorId}/state`);
      if (stRes.ok) {
        setSeatStates(await stRes.json());
      }

      // Refresh roommate intent map
      const rRes = await apiFetch(`/api/floors/${floorId}/roommate-intent?cycleId=${cycleId}`);
      if (rRes.ok) {
        setRoommateIntentMap(await rRes.json());
      }

      // Sync roommate invitations and allocation state across devices in real time
      if (session?.profileId) {
        const gRes = await apiFetch(`/api/roommate-groups/student/${session.profileId}?cycleId=${cycleId}`);
        if (gRes.ok) {
          setMyRoommateGroups(await gRes.json());
        }
        if (!myAllocation) {
          const allocRes = await apiFetch(`/api/students/${session.profileId}/allocation`);
          if (allocRes.status === 200) {
            const alloc = await allocRes.json();
            if (alloc && alloc.seat_id) {
              setMyAllocation({
                allocationId: alloc.allocation_id || `alloc_${session.profileId}`,
                seatId: alloc.seat_id,
                roomNumber: alloc.room_number,
                seatLabel: alloc.seat_label,
                buildingName: alloc.building_name,
                allocationStatus: alloc.allocation_status,
                confirmedAt: alloc.confirmed_at,
                cycleId: alloc.cycle_id,
                resultsPublishedAt: alloc.results_published_at,
              });
              setActiveSession(null);
            }
          }
        }
      }
    } catch (e) {}
  };

  const [timeLeft, setTimeLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!activeSession || !activeSession.expiresAt) {
      setTimeLeft(null);
      return;
    }
    const currentCycle = availableCycles.find((c: any) => c.id === cycleId);
    if (currentCycle?.status === 'PAUSED') {
      // Freeze countdown display while paused
      const now = Date.now();
      const exp = new Date(activeSession.expiresAt).getTime();
      const diff = Math.max(0, Math.floor((exp - now) / 1000));
      setTimeLeft(diff);
      return;
    }

    const tick = () => {
      const now = Date.now();
      const exp = new Date(activeSession.expiresAt).getTime();
      const diff = Math.max(0, Math.floor((exp - now) / 1000));
      setTimeLeft(diff);
      if (diff === 0) {
        setActiveSession(null);
        setErrorMsg('Your turn selection window has expired.');
        refreshStatus();
      }
    };
    tick();
    const tInterval = setInterval(tick, 1000);
    return () => clearInterval(tInterval);
  }, [activeSession?.expiresAt, availableCycles, cycleId]);

  // Hydrate waitingEntry & activeSession from authoritative telemetry (survives page refresh & instant SSE turn handoff)
  useEffect(() => {
    if (!telemetry || !session?.profileId) return;

    if (telemetry.studentQueue) {
      const q = telemetry.studentQueue;
      if (q.status === 'CANCELLED' || q.status === 'SKIPPED') {
        if (waitingEntry && waitingEntry.status !== q.status) {
          setWaitingEntry(null);
        }
      } else if (!waitingEntry || waitingEntry.status !== q.status || (q.poolId && waitingEntry.poolId !== q.poolId)) {
        setWaitingEntry({
          entryId: waitingEntry?.entryId || `wre_${cycleId}_${session.profileId}`,
          cycleId,
          poolId: q.poolId || waitingEntry?.poolId || '',
          status: q.status,
          priorityNumber: q.priorityNumber,
        });
      }
    }

    if (telemetry.activeTurn?.isMyTurn && telemetry.activeTurn.sessionId && telemetry.activeTurn.expiresAt) {
      if (!activeSession || activeSession.sessionId !== telemetry.activeTurn.sessionId || activeSession.expiresAt !== telemetry.activeTurn.expiresAt) {
        setActiveSession({
          sessionId: telemetry.activeTurn.sessionId,
          cycleId,
          poolId: telemetry.activeTurn.poolId || telemetry.studentQueue?.poolId || '',
          studentId: session.profileId,
          status: 'ACTIVE',
          startedAt: telemetry.activeTurn.startedAt || new Date().toISOString(),
          expiresAt: telemetry.activeTurn.expiresAt,
          remainingSeconds: telemetry.activeTurn.remainingSeconds,
        });
      }
    } else if (telemetry.activeTurn && !telemetry.activeTurn.isMyTurn && activeSession && !telemetry.isPaused) {
      setActiveSession(null);
    }
  }, [telemetry, session?.profileId, cycleId]);

  // Load cycles and buildings on mount with cohort-aware cycle resolution
  useEffect(() => {
    Promise.all([
      apiFetch('/api/allocation-cycles').then((r) => r.ok ? r.json() : []),
      apiFetch('/api/buildings').then((r) => r.ok ? r.json() : []),
    ]).then(([cycs, blds]) => {
      setAvailableCycles(cycs);
      if (cycs.length === 1 && !cycs[0]._ambiguous) {
        // Case A: Exactly one unambiguous cycle matches the student's cohort
        setCycleId(cycs[0].id);
      } else if (cycs.some((c: any) => c._ambiguous)) {
        // Case C: Multiple competing cycles without an authoritative single designation
        setErrorMsg('Multiple competing allocation cycles are configured for your cohort. The Hostel Office has been notified to resolve cycle assignment.');
      } else if (cycs.length > 1) {
        // Resolved by single active/ready operational status
        setCycleId(cycs[0].id);
      }
      setBuildings(blds);
      if (blds.length > 0 && !blds.find((b: any) => b.id === selectedBuildingId)) {
        setSelectedBuildingId(blds[0].id);
      }
    });
  }, [myProfile?.academic_year, myProfile?.quota_category]);

  // Fetch floors whenever selected building changes
  useEffect(() => {
    if (!selectedBuildingId) return;
    apiFetch(`/api/buildings/${selectedBuildingId}/floors`).then(async (r) => {
      if (r.ok) {
        const flrs = await r.json();
        setFloors(flrs);
        if (flrs.length > 0 && !flrs.find((f: any) => f.id === floorId)) {
          setFloorId(flrs[0].id);
        }
      }
    });
  }, [selectedBuildingId]);

  useEffect(() => {
    fetchMyData();
    apiFetch(`/api/floors/${floorId}/map`).then(async (r) => {
      if (r.ok) setFloorMap(await r.json());
    });
    apiFetch(`/api/floors/${floorId}/rooms`).then(async (r) => {
      if (r.ok) setAllRooms(await r.json());
    });

    const interval = setInterval(refreshStatus, 3000);
    return () => {
      // Invalidate in-flight fetchMyData calls on unmount or dependency re-trigger
      fetchMyDataRequestIdRef.current++;
      clearInterval(interval);
    };
  }, [floorId, cycleId, waitingEntry?.poolId, session?.profileId]);

  // Join waiting room
  const handleJoinWaitingRoom = async () => {
    if (waitingEntry) return;
    if (queueEntryMutexRef.current) return;
    if (!termsStatus?.accepted) {
      setShowTermsModal(true);
      return;
    }
    queueEntryMutexRef.current = true;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch(`/api/allocation-cycles/${cycleId}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentProfileId: session?.profileId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to join');
      setWaitingEntry(data);
      setSuccessMsg('Successfully joined the allocation queue.');

      const advRes = await apiFetch(`/api/allocation-pools/${data.poolId}/active-turn`);
      if (advRes.ok) {
        const advData = await advRes.json();
        if (advData.session && advData.session.studentId === session?.profileId) {
          setActiveSession(advData.session);
        }
      }
      setActiveSubTab('allocation_map');
    } catch (err: any) {
      const currentCycle = availableCycles.find((c: any) => c.id === cycleId);
      const feedback = formatStudentAllocationError(err, {
        cycleStatus: currentCycle?.status,
        quota: myProfile?.quota_category,
        academicYear: myProfile?.academic_year,
      });
      setErrorMsg(feedback.friendlyMessage);
    } finally {
      queueEntryMutexRef.current = false;
      setLoading(false);
    }
  };

  // Seat Click handler with Orange Warning check
  const handleSeatClick = (seatId: string, roomId?: string) => {
    const isTaken = seatStates[seatId] === 'taken';
    if (isTaken) return;

    // Check if this seat has roommate-group intent (Orange Seat)
    const isOrangeIntent = !!roommateIntentMap[seatId];
    if (isOrangeIntent) {
      setPendingOrangeSeatId(seatId);
      setShowOrangeWarningModal(true);
      return;
    }

    setSelectedSeatId(seatId);
    if (roomId) {
      setSelectedRoomNumber(roomId.replace('rm_bvb_', ''));
    }
  };

  const handleContinueWithOrangeSeat = () => {
    if (pendingOrangeSeatId) {
      setSelectedSeatId(pendingOrangeSeatId);
      const el = floorMap?.elements?.find((e: any) => e.id === pendingOrangeSeatId);
      if (el?.meta?.roomId) {
        setSelectedRoomNumber(el.meta.roomId.replace('rm_bvb_', ''));
      }
    }
    setShowOrangeWarningModal(false);
    setPendingOrangeSeatId(null);
  };

  // Confirm seat selection
  const handleConfirmSeat = async () => {
    // True synchronous mutex lock via ref
    if (confirmMutexRef.current) return;
    if (!selectedSeatId || !activeSession || loading || isConfirmSubmitting) return;

    confirmMutexRef.current = true;
    setIsConfirmSubmitting(true);
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await apiFetch(`/api/booking-sessions/${activeSession.sessionId}/confirm-seat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seatId: selectedSeatId,
          idempotencyKey: `idemp_${Date.now()}_${session?.profileId}`,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Seat confirmation failed');

      setMyAllocation(data);
      setSuccessMsg(`Seat ${selectedSeatId} successfully allocated to you!`);
      setActiveSession(null);
      setIsConfirmReviewStep(false);
      refreshStatus();
      fetchMyData();

      // Show dedicated Allocation Confirmation Modal
      const seatEl = floorMap?.elements?.find((e: any) => e.id === selectedSeatId);
      const roomNum = selectedRoomNumber || (seatEl?.meta?.roomId ? seatEl.meta.roomId.replace('rm_bvb_', '') : '');
      const parsedSeatLabel = selectedSeatId ? (selectedSeatId.startsWith('st_rm_') ? selectedSeatId.split('_').pop() || '' : '') : '';
      const seatLbl = seatEl?.label || parsedSeatLabel || 'Seat label unavailable';
      const currentBld = buildings.find((b: any) => b.id === selectedBuildingId);
      const currentFlr = floors.find((f: any) => f.id === floorId);
      setAllocationModalDetails({
        block: currentBld?.name || '',
        floor: currentFlr?.name || (currentFlr?.floor_number != null ? `Floor ${currentFlr.floor_number}` : ''),
        room: roomNum,
        seat: seatLbl,
      });
      setShowAllocationSuccessModal(true);
    } catch (err: any) {
      setErrorMsg(err.message);
      // Retain review context so student can see what failed and retry or change seat
      refreshStatus();
    } finally {
      setLoading(false);
      setIsConfirmSubmitting(false);
      confirmMutexRef.current = false;
    }
  };

  // Roommate Group Creation by Priority Numbers
  const handleCreateRoommateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoomNumber || !session?.profileId) return;
    setRoommateMsg(null);

    const myRank = myProfile?.assigned_priority;
    const priorities: number[] = [];

    if (roommatePriority1) {
      const p1 = parseInt(roommatePriority1, 10);
      if (isNaN(p1) || p1 < 1) {
        setRoommateMsg({ type: 'error', text: 'Peer rank must be a positive number.' });
        return;
      }
      if (myRank && p1 === myRank) {
        setRoommateMsg({ type: 'error', text: 'You cannot propose yourself (Rank #' + myRank + ') as a roommate.' });
        return;
      }
      priorities.push(p1);
    }

    if (roommatePriority2) {
      const p2 = parseInt(roommatePriority2, 10);
      if (isNaN(p2) || p2 < 1) {
        setRoommateMsg({ type: 'error', text: 'Peer rank must be a positive number.' });
        return;
      }
      if (myRank && p2 === myRank) {
        setRoommateMsg({ type: 'error', text: 'You cannot propose yourself (Rank #' + myRank + ') as a roommate.' });
        return;
      }
      if (priorities.includes(p2)) {
        setRoommateMsg({ type: 'error', text: 'Duplicate peer rank entered. Please enter distinct priority ranks.' });
        return;
      }
      priorities.push(p2);
    }

    if (priorities.length === 0) {
      setRoommateMsg({ type: 'error', text: 'Please enter at least one valid priority number' });
      return;
    }

    try {
      const res = await apiFetch('/api/roommate-groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cycleId,
          leaderStudentId: session.profileId,
          roomId: `rm_bvb_${selectedRoomNumber}`,
          peerPriorityNumbers: priorities,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create roommate group');

      setRoommateMsg({ type: 'success', text: `Roommate group created for Room ${selectedRoomNumber}! Invitations sent.` });
      setRoommatePriority1('');
      setRoommatePriority2('');
      fetchMyData();
      refreshStatus();
    } catch (err: any) {
      setRoommateMsg({ type: 'error', text: err.message });
    }
  };

  // Respond to roommate invitation
  const handleRespondRoommateInvite = async (groupId: string, accept: boolean) => {
    if (!session?.profileId) return;
    setErrorMsg(null);
    try {
      const res = await apiFetch(`/api/roommate-groups/${groupId}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentProfileId: session.profileId,
          accept,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to respond to roommate invitation');
      }

      if (!accept) {
        setSuccessMsg('Roommate invitation declined');
        setShowRoommateConfirmModal(false);
        setRoommateConfirmContext(null);
        await fetchMyData();
        await refreshStatus();
        return;
      }

      const targetRoomId = data.preferredRoomId;
      const targetFloorId = data.floorId || floorId;
      const targetCycleId = data.cycleId || cycleId;

      if (data.inviteeAllocation?.seatId) {
        setMyAllocation({
          allocationId: data.inviteeAllocation.allocationId,
          seatId: data.inviteeAllocation.seatId,
          roomNumber: data.inviteeAllocation.roomNumber || data.roomNumber,
          seatLabel: data.inviteeAllocation.seatLabel,
          buildingName: data.buildingName,
          allocationStatus: 'CURRENT',
          confirmedAt: data.inviteeAllocation.confirmedAt,
          cycleId: data.cycleId,
        });
        setActiveSession(null);
        setShowRoommateConfirmModal(false);
        setSuccessMsg(
          `Roommate invitation accepted! Room ${data.roomNumber}, Seat ${data.inviteeAllocation.seatLabel} is confirmed.`
        );
        await fetchMyData();
        await refreshStatus();
        setAllocationModalDetails({
          block: data.buildingName || '',
          floor: data.floorNumber != null ? `Floor ${data.floorNumber}` : (floors.find((f: any) => f.id === targetFloorId)?.name || ''),
          room: data.roomNumber || '',
          seat: data.inviteeAllocation.seatLabel || '',
        });
        setShowAllocationSuccessModal(true);
        return;
      }

      setSuccessMsg('Roommate invitation accepted');

      // Immediately synchronize authoritative state: student profile, seat states, roommate intent
      await fetchMyData();
      await refreshStatus();

      // Check if student now holds an authoritative allocation (e.g. if already allocated)
      const pRes = await apiFetch(`/api/students/${session.profileId}`);
      if (pRes.ok) {
        const updatedProf = await pRes.json();
        if (updatedProf.allocated_seat_id) {
          const seatEl = floorMap?.elements?.find((e: any) => e.id === updatedProf.allocated_seat_id);
          const roomNum = updatedProf.allocated_room_number || (seatEl?.meta?.roomId ? seatEl.meta.roomId.replace('rm_bvb_', '') : '');
          const parsedSeatLabel = updatedProf.allocated_seat_id && typeof updatedProf.allocated_seat_id === 'string' && updatedProf.allocated_seat_id.startsWith('st_rm_')
            ? updatedProf.allocated_seat_id.split('_').pop() || ''
            : '';
          const seatLbl = updatedProf.allocated_seat_label || seatEl?.label || parsedSeatLabel || 'Seat label unavailable';
          const resolvedFloor = updatedProf.allocated_floor_name || (updatedProf.allocated_floor_number != null ? `Floor ${updatedProf.allocated_floor_number}` : (floors.find((f: any) => f.id === targetFloorId)?.name || ''));
          setAllocationModalDetails({
            block: updatedProf.allocated_building_name || '',
            floor: resolvedFloor,
            room: roomNum,
            seat: seatLbl,
          });
          setShowAllocationSuccessModal(true);
          return;
        }
      }

      // Ensure floor map for this room is loaded to obtain seat elements
      let activeFloorElements = floorMap?.elements || [];
      if (!floorMap || (data.floorId && data.floorId !== floorId)) {
        const mapRes = await apiFetch(`/api/floors/${targetFloorId}/map`);
        if (mapRes.ok) {
          const loadedMap = await mapRes.json();
          activeFloorElements = loadedMap.elements || [];
        }
      }

      // Determine available seats in this specific room
      const allRoomSeatEls = activeFloorElements.filter(
        (el: any) => el.t === 'seat' && el.meta?.roomId === targetRoomId
      );

      // Latest seat states
      const stateRes = await apiFetch(`/api/floors/${targetFloorId}/state`);
      const latestStates = stateRes.ok ? await stateRes.json() : seatStates;

      // Latest intent map
      const intentRes = await apiFetch(`/api/floors/${targetFloorId}/roommate-intent?cycleId=${targetCycleId}`);
      const latestIntent = intentRes.ok ? await intentRes.json() : roommateIntentMap;

      const formattedSeats = allRoomSeatEls.map((s: any) => ({
        id: s.id,
        label: s.label || s.id.slice(-1),
        isTaken: latestStates[s.id] === 'taken',
        isIntent: !!latestIntent[s.id] && latestStates[s.id] !== 'taken',
      }));

      // Pick the first untaken seat in the room as default target
      const untakenSeat = formattedSeats.find((s: any) => !s.isTaken) || formattedSeats[0];
      const chosenSeatId = untakenSeat?.id || '';
      const chosenSeatLabel = untakenSeat?.label || '';

      // Check whether student has an active booking session or is currently eligible
      const isTurnActive = !!(activeSession && activeSession.studentId === session.profileId);
      let blockerReason: string | null = null;
      if (!isTurnActive) {
        blockerReason = 'Your selection turn is not currently active. Your roommate consent is saved. Join the waiting room to confirm this allocation during your turn.';
      }

      // Automatically focus room inspector and set target room/seat
      if (data.roomNumber) {
        setSelectedRoomNumber(data.roomNumber);
      }
      if (chosenSeatId) {
        setSelectedSeatId(chosenSeatId);
      }

      setRoommateConfirmContext({
        groupId: data.groupId || groupId,
        cycleId: targetCycleId,
        roomId: targetRoomId,
        roomNumber: data.roomNumber || '',
        buildingId: data.buildingId || selectedBuildingId,
        buildingName: data.buildingName || 'BVB Block',
        floorId: targetFloorId,
        floorNumber: data.floorNumber || 2,
        leaderName: data.leaderName || 'Roommate',
        targetSeatId: chosenSeatId,
        targetSeatLabel: chosenSeatLabel,
        allRoomSeats: formattedSeats,
        groupMembers: data.groupMembers || [],
        isEligibleForTurn: isTurnActive,
        blockerMessage: blockerReason,
      });

      setShowRoommateConfirmModal(true);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error processing invitation');
    }
  };

  // Student B clicks "Confirm Room Allocation" from dialog or inspector
  const handleConfirmRoomAllocationFromDialog = async () => {
    if (!roommateConfirmContext || !session?.profileId) return;
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const seatToConfirm = roommateConfirmContext.targetSeatId;
    try {
      // 1. Authoritative check on active session
      let currentSession = activeSession;
      if (!currentSession || currentSession.studentId !== session.profileId) {
        // Query active turn telemetry
        if (waitingEntry?.poolId) {
          const advRes = await apiFetch(`/api/allocation-pools/${waitingEntry.poolId}/active-turn`);
          if (advRes.ok) {
            const advData = await advRes.json();
            if (advData.session && advData.session.studentId === session.profileId) {
              currentSession = advData.session;
              setActiveSession(advData.session);
            }
          }
        }
      }

      if (!currentSession || currentSession.studentId !== session.profileId) {
        throw new Error(
          'NOT_YOUR_TURN: Your active selection turn has not started yet. Consent is registered; please wait for your scheduled priority turn.'
        );
      }

      // 2. Submit authoritative seat confirmation
      const res = await apiFetch(`/api/booking-sessions/${currentSession.sessionId}/confirm-seat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seatId: seatToConfirm,
          idempotencyKey: `idemp_${Date.now()}_${session.profileId}`,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Room allocation failed');
      }

      // 3. Update authoritative state
      setMyAllocation(data);
      setActiveSession(null);
      setShowRoommateConfirmModal(false);

      // Synchronize floor map and profile immediately
      await Promise.all([refreshStatus(), fetchMyData()]);

      // 4. Open success modal
      setAllocationModalDetails({
        block: roommateConfirmContext.buildingName,
        floor: `Floor ${roommateConfirmContext.floorNumber}`,
        room: roommateConfirmContext.roomNumber,
        seat: roommateConfirmContext.targetSeatLabel,
      });
      setShowAllocationSuccessModal(true);
    } catch (err: any) {
      setErrorMsg(err.message);
      await refreshStatus();
    } finally {
      setLoading(false);
    }
  };

  // Submit 48-Hour Room Change Request
  const handleSubmitRoomChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.profileId || !roomChangeTargetRoomId || !roomChangeReason) return;
    setLoading(true);
    setErrorMsg(null);

    try {
      const res = await apiFetch('/api/room-change-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cycleId,
          studentProfileId: session.profileId,
          targetRoomId: roomChangeTargetRoomId,
          reason: roomChangeReason,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit room change request');

      setSuccessMsg('Room change request submitted for administrative review.');
      setShowRoomChangeModal(false);
      fetchMyData();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  const roomSeats = floorMap?.elements?.filter(
    (el: any) => el.t === 'seat' && el.meta?.roomId === `rm_bvb_${selectedRoomNumber}`
  ) || [];

  // Helper to compute room metrics combining authoritative state and stitch design specs
  const getRoomMetrics = (roomNum: string) => {
    const stitchMeta = (STITCH_ROOMS_DATA as any)[roomNum];
    const seatsInRoom = floorMap?.elements?.filter(
      (el: any) => el.t === 'seat' && el.meta?.roomId === `rm_bvb_${roomNum}`
    ) || [];

    if (seatsInRoom.length > 0) {
      const capacity = seatsInRoom.length;
      const occupied = seatsInRoom.filter((s: any) => seatStates[s.id] === 'taken').length;
      const intent = seatsInRoom.filter(
        (s: any) => !!roommateIntentMap[s.id] && seatStates[s.id] !== 'taken'
      ).length;
      const vacant = Math.max(0, capacity - occupied - intent);
      const isFull = vacant === 0 && intent === 0;
      return {
        capacity,
        occupied,
        intent,
        vacant,
        isFull,
        wing: stitchMeta?.wing || (parseInt(roomNum) <= 224 ? 'North Wing' : parseInt(roomNum) <= 248 ? 'South Wing' : 'East Wing'),
        seats: seatsInRoom,
      };
    }

    // Fallback to Stitch design metadata
    const capacity = stitchMeta?.cap || 3;
    const occupied = stitchMeta?.occupied || 0;
    const intent = stitchMeta?.intent || 0;
    const vacant = stitchMeta?.vacant ?? Math.max(0, capacity - occupied - intent);
    const isFull = vacant === 0 && intent === 0;
    return {
      capacity,
      occupied,
      intent,
      vacant,
      isFull,
      wing: stitchMeta?.wing || 'North Wing',
      seats: [],
    };
  };

  // Helper to render room button on architectural wing grid
  const renderRoomButton = (roomNum: string) => {
    const metrics = getRoomMetrics(roomNum);
    const isSelected = selectedRoomNumber === roomNum;
    const isTarget202 = roomNum === '202';

    // Dot colors for capacity indicators
    const dots: string[] = [];
    if (metrics.seats.length > 0) {
      metrics.seats.forEach((st: any) => {
        const isTaken = seatStates[st.id] === 'taken';
        const isOrangeIntent = !!roommateIntentMap[st.id] && !isTaken;
        const isSeatSelected = selectedSeatId === st.id;
        if (isSeatSelected) dots.push('#1D63B8');
        else if (isTaken) dots.push('#C93B3B');
        else if (isOrangeIntent) dots.push('#E06A26');
        else dots.push('#1E7B54');
      });
    } else {
      for (let i = 0; i < metrics.occupied; i++) dots.push('#C93B3B');
      for (let i = 0; i < metrics.intent; i++) dots.push('#E06A26');
      for (let i = 0; i < metrics.vacant; i++) dots.push('#1E7B54');
    }

    const vacantCount = metrics.vacant;
    const isFull = metrics.isFull;
    const ariaLabel = `Room ${roomNum}, ${vacantCount} vacant of ${metrics.capacity} seats${isSelected ? ', currently selected' : ''}${isFull ? ', fully occupied' : ''}`;

    return (
      <button
        key={roomNum}
        type="button"
        data-room={roomNum}
        aria-label={ariaLabel}
        aria-pressed={isSelected}
        onClick={() => {
          setSelectedRoomNumber(roomNum);
          setIsMobileInspectorOpen(true);
          setIsConfirmReviewStep(false);
          if (metrics.seats.length > 0) {
            const firstOpen = metrics.seats.find((s: any) => seatStates[s.id] !== 'taken');
            if (firstOpen) setSelectedSeatId(firstOpen.id);
          } else {
            setSelectedSeatId(`st_rm_bvb_${roomNum}_C`);
          }
        }}
        className={`room-btn group flex flex-col items-center justify-center p-2 rounded-lg transition-all text-left relative min-h-[48px] min-w-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D63B8] focus-visible:ring-offset-1 select-none ${
          isSelected
            ? 'bg-white dark:bg-[#0E243A] ring-2 ring-[#1D63B8] dark:ring-[#84D5CA] shadow-md z-10 border-transparent'
            : isFull
            ? 'bg-[#dfe3e5] dark:bg-[#1E293B]/70 hover:bg-[#d6dbdd] dark:hover:bg-[#1E293B] shadow-xs border border-transparent'
            : 'bg-white dark:bg-[#111F32] hover:bg-[#e5e9eb] dark:hover:bg-[#152E4A] shadow-xs border border-[#d2d7d9] dark:border-[#293B52]'
        }`}
      >
        {isTarget202 && !isSelected && (
          <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5 pointer-events-none">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#016a62] opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#016a62]" />
          </span>
        )}
        <span
          className={`text-xs font-bold font-mono tracking-tight ${
            isSelected ? 'text-[#07203c] dark:text-[#F8FAFC]' : isFull ? 'text-[#44474d] dark:text-[#94A3B8]' : 'text-[#181c1e] dark:text-[#E2E8F0]'
          }`}
        >
          {roomNum}
        </span>
        <div className="flex gap-1 mt-1">
          {dots.map((c, idx) => (
            <span
              key={idx}
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
        <span
          className={`text-[9px] font-semibold mt-0.5 ${
            isFull ? 'text-[#ba1a1a] dark:text-[#F87171]' : 'text-[#1E7B54] dark:text-[#84D5CA]'
          }`}
        >
          {isFull ? 'Full' : `${vacantCount} Vac`}
        </span>
      </button>
    );
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Optional First-Time Student Allocation Onboarding Guide */}
      {showOnboardingGuide && (
        <AllocationOnboardingModal onClose={() => setShowOnboardingGuide(false)} />
      )}

      {/* Terms Acknowledgement Modal (Blocking) */}
      {showTermsModal && (
        <TermsAcknowledgementModal
          onAccepted={() => {
            setShowTermsModal(false);
            fetchMyData();
          }}
        />
      )}

      {/* Orange Seat Override Warning Modal */}
      {showOrangeWarningModal && (
        <div className="fixed inset-0 z-50 bg-navy-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200 shadow-xl animate-fadeIn">
            <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-navy-900">Roommate preference notice</h3>
              <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                This seat is associated with another student's roommate-group request. It has not been finally allocated, and continuing may separate that group.
              </p>
              <p className="text-xs font-semibold text-navy-900 mt-2">
                Do you want to continue with this seat?
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setShowOrangeWarningModal(false);
                  setPendingOrangeSeatId(null);
                }}
                className="px-4 py-2 border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg"
              >
                Choose Another Seat
              </button>
              <button
                type="button"
                onClick={handleContinueWithOrangeSeat}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-lg shadow-sm"
              >
                Continue Anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Roommate Acceptance -> Final Allocation Confirmation Dialog */}
      {showRoommateConfirmModal && roommateConfirmContext && (
        <RoomAllocationConfirmModal
          context={roommateConfirmContext}
          isOpen={showRoommateConfirmModal}
          loading={loading}
          onConfirm={handleConfirmRoomAllocationFromDialog}
          onCancel={() => {
            setShowRoommateConfirmModal(false);
          }}
          onSelectSeat={(seatId, seatLabel) => {
            setRoommateConfirmContext((prev) =>
              prev ? { ...prev, targetSeatId: seatId, targetSeatLabel: seatLabel } : null
            );
            setSelectedSeatId(seatId);
          }}
        />
      )}

      {/* Dedicated Allocation Success Confirmation Modal */}
      {showAllocationSuccessModal && allocationModalDetails && (
        <div className="fixed inset-0 z-50 bg-[#203653]/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-5 border border-[#E2E6E8] shadow-2xl animate-fadeIn">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-[#E7F2ED] text-[#1E7B54] border border-[#A8D5C2] flex items-center justify-center font-bold shrink-0">
                <CheckCircle2 className="w-7 h-7 text-[#1E7B54]" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[#203653] tracking-tight">Your Seat Is Allocated</h3>
                <p className="text-xs font-semibold text-[#2C8279]">
                  {allocationModalDetails.block} · {allocationModalDetails.floor}
                </p>
              </div>
            </div>

            <div className="p-4 bg-[#F7F6F1] rounded-xl border border-[#E2E6E8] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#627084] font-medium">Room:</span>
                <span className="font-mono font-bold text-[#203653] text-sm">{allocationModalDetails.room}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#627084] font-medium">Seat:</span>
                <span className="font-mono font-bold text-[#1E7B54] text-sm">Seat {allocationModalDetails.seat}</span>
              </div>
              <div className="flex items-center justify-between text-xs border-t border-[#E2E6E8] pt-2 mt-1">
                <span className="text-[#627084] font-medium">Academic Block:</span>
                <span className="font-bold text-[#203653]">{allocationModalDetails.block || 'BVB Campus Block'}</span>
              </div>
            </div>

            <p className="text-xs text-[#627084] leading-relaxed">
              Your allocation has been successfully confirmed.
            </p>

            <div className="flex items-center justify-end pt-2 border-t border-[#E2E6E8]">
              <button
                type="button"
                onClick={() => setShowAllocationSuccessModal(false)}
                className="w-full sm:w-auto px-5 py-2.5 bg-[#2C8279] hover:bg-[#20635c] text-white text-xs font-bold rounded shadow-xs transition-colors"
              >
                Acknowledge Allocation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Student Onboarding & Operational Sub-Navigation: Clean Segmented Stepper */}
      <div className="bg-white dark:bg-[#111F32] p-3.5 rounded-xl border border-[#E2E6E8] dark:border-[#293B52] shadow-xs flex flex-wrap items-center justify-between gap-4 transition-colors">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => setActiveSubTab('workflow')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
              activeSubTab === 'workflow'
                ? 'bg-[#203653] dark:bg-[#016A62] text-white shadow-xs'
                : 'text-[#627084] dark:text-[#94A3B8] hover:bg-[#F7F6F1] dark:hover:bg-[#0E243A] hover:text-[#263345] dark:hover:text-[#F8FAFC]'
            }`}
          >
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
              activeSubTab === 'workflow' ? 'bg-white/20 text-white' : 'bg-[#E5E9EB] dark:bg-[#1E293B] text-[#627084] dark:text-[#94A3B8]'
            }`}>1</span>
            <span>Registration & Terms</span>
          </button>

          <button
            onClick={() => setActiveSubTab('allocation_map')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
              activeSubTab === 'allocation_map'
                ? 'bg-[#203653] dark:bg-[#016A62] text-white shadow-xs'
                : 'text-[#627084] dark:text-[#94A3B8] hover:bg-[#F7F6F1] dark:hover:bg-[#0E243A] hover:text-[#263345] dark:hover:text-[#F8FAFC]'
            }`}
          >
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
              activeSubTab === 'allocation_map' ? 'bg-white/20 text-white' : 'bg-[#E5E9EB] dark:bg-[#1E293B] text-[#627084] dark:text-[#94A3B8]'
            }`}>2</span>
            <span>Live Floor Map & Selection</span>
          </button>

          {myAllocation && (
            <button
              onClick={() => setActiveSubTab('room_change')}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                activeSubTab === 'room_change'
                  ? 'bg-[#203653] dark:bg-[#016A62] text-white shadow-xs'
                  : 'text-[#627084] dark:text-[#94A3B8] hover:bg-[#F7F6F1] dark:hover:bg-[#0E243A] hover:text-[#263345] dark:hover:text-[#F8FAFC]'
              }`}
            >
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                activeSubTab === 'room_change' ? 'bg-white/20 text-white' : 'bg-[#E5E9EB] dark:bg-[#1E293B] text-[#627084] dark:text-[#94A3B8]'
              }`}>3</span>
              <span>48-Hour Room Change</span>
            </button>
          )}
        </div>

        {/* Clean right status pills */}
        <div className="flex items-center flex-wrap gap-2 text-xs">
          <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
            myProfile?.assigned_priority != null
              ? 'bg-[#EBF3FC] dark:bg-[#0F2644] text-[#1D63B8] dark:text-[#60A5FA] border-[#B9D5F7] dark:border-[#1E3A5F]'
              : 'bg-[#FAF4E6] dark:bg-[#2C210B] text-[#9C7A2E] dark:text-[#FBBF24] border-[#D4B779] dark:border-[#7A5B14]'
          }`}>
            {myProfile?.assigned_priority != null
              ? `Priority #${myProfile.assigned_priority} · ${
                  myProfile?.priority_status === 'PRIORITY_UPDATED' ? 'Priority Updated' : 'Priority Assigned'
                }`
              : 'Priority Pending'}
          </span>
          <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
            termsStatus?.accepted
              ? 'bg-[#E7F2ED] dark:bg-[#0D2821] text-[#1E7B54] dark:text-[#84D5CA] border-[#A8D5C2] dark:border-[#1A5C47]'
              : 'bg-[#FAF4E6] dark:bg-[#2C210B] text-[#9C7A2E] dark:text-[#FBBF24] border-[#D4B779] dark:border-[#7A5B14]'
          }`}>
            Terms: {termsStatus?.accepted ? 'Accepted Accord' : 'Pending Sign-off'}
          </span>
          <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
            myProfile?.fee_status === 'VERIFIED'
              ? 'bg-[#E7F2ED] dark:bg-[#0D2821] text-[#1E7B54] dark:text-[#84D5CA] border-[#A8D5C2] dark:border-[#1A5C47]'
              : 'bg-[#FAF4E6] dark:bg-[#2C210B] text-[#9C7A2E] dark:text-[#FBBF24] border-[#D4B779] dark:border-[#7A5B14]'
          }`}>
            Fee: {myProfile?.fee_status === 'VERIFIED' ? 'Verified' : 'Pending Audit'}
          </span>
        </div>
      </div>

      {/* Tab 1: Registration, Profile & Terms Status / Stitch Accord */}
      {activeSubTab === 'workflow' && (
        <div className="space-y-6">
          {!termsStatus?.accepted ? (
            <StudentApplicationAccord
              onAccordAccepted={() => {
                fetchMyData();
                setActiveSubTab('allocation_map');
              }}
            />
          ) : (
            <div className="space-y-6">
              <div className="bg-[#E7F2ED]/50 p-4 rounded-xl border border-[#A8D5C2] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-[#E7F2ED] text-[#1E7B54] border border-[#A8D5C2] flex items-center justify-center font-bold">
                    ✓
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[#1E7B54]">Hostel Responsibility Accord Signed & Certified</div>
                    <div className="text-[11px] text-[#627084]">Cryptographically recorded in institutional audit log. Profile edits synchronized.</div>
                  </div>
                </div>
                <button
                  onClick={() => setActiveSubTab('allocation_map')}
                  className="px-4 py-2 bg-[#2C8279] hover:bg-[#20635c] text-white text-xs font-bold rounded-lg shadow-xs transition-colors flex items-center gap-1.5"
                >
                  <span>Open Floor Map & Turn Allocation</span>
                  <span>→</span>
                </button>
              </div>
              <StudentProfileForm onProfileUpdated={fetchMyData} />
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Live Floor Map & Roommate Coordination */}
      {activeSubTab === 'allocation_map' && (() => {
        const activeCycle = availableCycles.find((c: any) => c.id === cycleId);
        const cycleStatus = activeCycle?.status || 'READY';
        const isCycleActive = cycleStatus === 'ACTIVE' || cycleStatus === 'PAUSED';
        const hasEnteredAllocation = Boolean(waitingEntry || activeSession || myAllocation);
        const canViewMap = isCycleActive && hasEnteredAllocation;

        return (
        <div className="space-y-6">
          {/* Extracted Modular TurnStatusRibbon Component */}
          <TurnStatusRibbon
            availableCycles={availableCycles}
            cycleId={cycleId}
            activeSession={activeSession}
            timeLeft={timeLeft}
            myProfile={myProfile}
            session={session}
            waitingEntry={waitingEntry}
            myAllocation={myAllocation}
            loading={loading}
            onJoinWaitingRoom={handleJoinWaitingRoom}
            onOpenGuide={() => setShowOnboardingGuide(true)}
          />

          {/* Phase 3: Server-Sent Events (SSE) Live Waiting Room Telemetry Card */}
          <WaitingRoomLiveCard
            telemetry={telemetry}
            connectionStatus={telemetryConnectionStatus}
            onReconnect={reconnectTelemetry}
            onLeaveWaitingRoom={handleLeaveWaitingRoom}
            leavingLoading={leavingQueueLoading}
          />

          {/* Authoritative Allocation Retrieval Failure Alert */}
          {allocationRetrievalError && (
            <div
              role="alert"
              aria-live="assertive"
              className="p-3.5 bg-[#FFF0E6] dark:bg-amber-950/40 border border-[#FFD1B3] dark:border-amber-900/50 text-[#C94A00] dark:text-amber-300 text-xs font-medium rounded-lg flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-[#E06A26] dark:text-amber-400 shrink-0" aria-hidden="true" />
                <span>Authoritative Allocation Retrieval Notice: {allocationRetrievalError}</span>
              </div>
              <button
                type="button"
                onClick={() => setAllocationRetrievalError(null)}
                aria-label="Dismiss allocation error notice"
                className="text-[#C94A00] dark:text-amber-400 hover:opacity-75 focus:outline-none p-0.5 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              aria-live="assertive"
              className="p-3.5 bg-[#FDE8E8] dark:bg-rose-950/40 border border-[#F8B4B4] dark:border-rose-900/50 text-[#C93B3B] dark:text-rose-300 text-xs font-medium rounded-lg flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-[#C93B3B] dark:text-rose-400 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                aria-label="Dismiss error message"
                className="text-[#C93B3B] dark:text-rose-400 hover:opacity-75 focus:outline-none p-0.5 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              aria-live="polite"
              className="p-3.5 bg-[#E7F2ED] dark:bg-emerald-950/40 border border-[#A8D5C2] dark:border-emerald-900/50 text-[#1E7B54] dark:text-emerald-300 text-xs font-medium rounded-lg flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-[#1E7B54] dark:text-emerald-400 shrink-0" aria-hidden="true" />
                <span>{successMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setSuccessMsg(null)}
                aria-label="Dismiss success message"
                className="text-[#1E7B54] dark:text-emerald-400 hover:opacity-75 focus:outline-none p-0.5 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Incoming & Outgoing Roommate Invitations (always visible regardless of floor map lock) */}
          {myRoommateGroups.incoming?.length > 0 && (
            <div className="p-4 bg-[#E7F2ED] dark:bg-[#0D2821] border border-[#A8D5C2] dark:border-[#1A5C47] rounded-xl space-y-2">
              <div className="text-xs font-bold text-[#1E7B54] dark:text-[#84D5CA] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#2C8279] dark:text-[#84D5CA]" />
                Roommate Group Invitations ({myRoommateGroups.incoming.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {myRoommateGroups.incoming.map((inc: any) => (
                  <div key={inc.group_id} className="p-3 bg-white dark:bg-[#111F32] rounded-lg border border-[#A8D5C2] dark:border-[#293B52] flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-bold text-[#203653] dark:text-[#F8FAFC]">
                        Room {inc.room_number} {inc.building_name ? `· ${inc.building_name}` : ''}
                      </div>
                      <div className="text-[11px] text-[#627084] dark:text-[#94A3B8]">
                        Invited by: {inc.leader_name}{inc.floor_number != null ? ` · Floor ${inc.floor_number}` : ''}
                      </div>
                      {inc.assigned_seat_label && (
                        <div className="text-[11px] font-bold text-[#1E7B54] dark:text-[#84D5CA] mt-0.5">
                          Assigned Bed: Seat {inc.assigned_seat_label}
                        </div>
                      )}
                    </div>
                    {inc.my_status === 'PENDING' ? (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleRespondRoommateInvite(inc.group_id, true)}
                          className="px-2.5 py-1 bg-[#2C8279] text-white rounded text-[11px] font-bold hover:bg-[#20635c]"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRespondRoommateInvite(inc.group_id, false)}
                          className="px-2.5 py-1 bg-[#F7F6F1] text-[#263345] border border-[#E2E6E8] rounded text-[11px] font-semibold hover:bg-slate-200"
                        >
                          Decline
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] font-bold text-[#1E7B54] bg-[#E7F2ED] px-2 py-0.5 rounded shrink-0">
                        {inc.my_status}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {myRoommateGroups.outgoing && (
            <div className="p-4 bg-[#F0F4F6] dark:bg-[#0A1626] border border-[#DFE3E5] dark:border-[#293B52] rounded-xl space-y-2">
              <div className="flex items-center justify-between text-xs">
                <div className="font-bold text-[#203653] dark:text-[#F8FAFC] flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#1D63B8] dark:text-[#60A5FA]" />
                  <span>
                    Outgoing Roommate Proposal · Room {myRoommateGroups.outgoing.room_number}
                    {myRoommateGroups.outgoing.building_name ? ` (${myRoommateGroups.outgoing.building_name})` : ''}
                  </span>
                </div>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-white dark:bg-[#111F32] border border-[#DFE3E5] dark:border-[#293B52] text-[#203653] dark:text-[#84D5CA]">
                  {myRoommateGroups.outgoing.group_status}
                </span>
              </div>
              {Array.isArray(myRoommateGroups.outgoing.members) && myRoommateGroups.outgoing.members.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {myRoommateGroups.outgoing.members.map((m: any) => (
                    <div key={m.student_id} className="p-2.5 bg-white dark:bg-[#111F32] rounded-lg border border-[#E2E6E8] dark:border-[#293B52] flex items-center justify-between text-xs">
                      <div>
                        <span className="font-semibold text-[#203653] dark:text-[#F8FAFC]">{m.full_name}</span>
                        <span className="text-[10px] text-[#627084] dark:text-[#94A3B8] ml-1.5 font-mono">
                          Rank #{m.priority_number}{m.assigned_seat_label ? ` · Seat ${m.assigned_seat_label}` : ''}
                        </span>
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                        m.status === 'ACCEPTED'
                          ? 'bg-[#E7F2ED] text-[#1E7B54]'
                          : m.status === 'PENDING'
                          ? 'bg-[#FAF4E6] text-[#9C7A2E]'
                          : 'bg-[#FDE8E8] text-[#C93B3B]'
                      }`}>
                        {m.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Gating: Only display Floor Map and Room Matrix if allocation has started AND student has entered allocation */}
          {!canViewMap ? (
            <div className="bg-white dark:bg-[#111F32] p-8 sm:p-12 rounded-xl border border-[#E2E6E8] dark:border-[#293B52] shadow-xs text-center space-y-4 transition-colors">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#F0F4F6] dark:bg-[#0A1626] border border-[#DFE3E5] dark:border-[#293B52] flex items-center justify-center text-[#2C8279] dark:text-[#84D5CA]">
                <Clock className="w-7 h-7" />
              </div>
              <div className="max-w-md mx-auto space-y-2">
                <h3 className="text-base font-bold text-[#07203C] dark:text-[#F8FAFC]">
                  {!isCycleActive
                    ? 'Floor Maps Locked Until Allocation Begins'
                    : 'Join Waiting Room Queue to Unlock Floor Map'}
                </h3>
                <p className="text-xs text-[#627084] dark:text-[#94A3B8] leading-relaxed">
                  {!isCycleActive
                    ? 'The institutional room allocation cycle has not yet been opened by the Hostel Office. Floor maps, real-time bed availability, and live selection will automatically unlock once the allocation window commences.'
                    : 'To maintain fair seat distribution and synchronized turn telemetry, floor plans and room availability are reserved for candidates actively participating in the queue. Click "Join Waiting Room Queue" above to enter.'}
                </p>
              </div>
              {isCycleActive && !hasEnteredAllocation && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleJoinWaitingRoom}
                    disabled={loading || (myProfile && myProfile.eligibility_status !== 'ELIGIBLE')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#016A62] hover:bg-[#0d6f66] text-white text-xs font-bold rounded-xl shadow-xs transition-all disabled:opacity-50"
                  >
                    <span>Enter Allocation Waiting Room</span>
                    <span>→</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
          {/* Extracted Modular FloorMapFiltersBar Component */}
          <FloorMapFiltersBar
            buildings={buildings}
            selectedBuildingId={selectedBuildingId}
            onSelectBuildingId={setSelectedBuildingId}
            floors={floors}
            floorId={floorId}
            onSelectFloorId={setFloorId}
            selectedWingFilter={selectedWingFilter}
            onSelectWingFilter={setSelectedWingFilter}
            selectedRoomNumber={selectedRoomNumber}
            onSelectRoomNumber={setSelectedRoomNumber}
            zoomLevel={zoomLevel}
            onZoomChange={setZoomLevel}
            onZoomReset={() => setZoomLevel(1)}
          />

          {/* Dedicated Status Legend Section */}
          <div className="bg-white dark:bg-[#111F32] p-3.5 sm:p-4 rounded-xl border border-[#E2E6E8] dark:border-[#293B52] shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors">
            <div className="flex items-center gap-3 sm:gap-6 flex-wrap">
              <span className="text-[11px] uppercase font-bold text-[#627084] dark:text-[#94A3B8] tracking-wider w-full sm:w-auto">Status Legend:</span>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="w-3.5 h-3.5 rounded bg-[#1E7B54] border border-[#166041] dark:border-[#84D5CA]/50 shrink-0" />
                <span className="text-xs font-semibold text-[#1E7B54] dark:text-[#84D5CA]">Available</span>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="w-3.5 h-3.5 rounded bg-[#E06A26] border border-[#b35118] dark:border-[#FDBA74]/50 shrink-0" />
                <span className="text-xs font-semibold text-[#E06A26] dark:text-[#FB923C]">Roommate Intent</span>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="w-3.5 h-3.5 rounded bg-[#C93B3B] border border-[#a12828] dark:border-[#F87171]/50 shrink-0" />
                <span className="text-xs font-semibold text-[#C93B3B] dark:text-[#F87171]">Occupied</span>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="w-3.5 h-3.5 rounded bg-[#1D63B8] border border-[#134887] dark:border-[#60A5FA]/50 shrink-0" />
                <span className="text-xs font-semibold text-[#1D63B8] dark:text-[#60A5FA]">Active Selection</span>
              </div>
            </div>

            <div className="text-[11px] text-[#627084] dark:text-[#94A3B8] leading-tight">
              Roommate intent is non-binding until confirmed during an active turn.
            </div>
          </div>

          {/* Three Compact Summary Metrics Directly Below Legend */}
          {(() => {
            const allSeats = floorMap?.elements?.filter((e: any) => e.t === 'seat') || [];
            const totalCount = allSeats.length || 216;
            const occupiedCount = allSeats.filter((s: any) => seatStates[s.id] === 'taken').length;
            const intentCount = allSeats.filter((s: any) => roommateIntentMap[s.id] && seatStates[s.id] !== 'taken').length;
            const vacantCount = Math.max(0, totalCount - occupiedCount - intentCount);

            return (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-[#111F32] p-4 rounded-xl border border-[#E2E6E8] dark:border-[#293B52] shadow-xs space-y-1 transition-colors">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#1E7B54] dark:text-[#84D5CA]">Vacant Beds</div>
                  <div className="text-2xl font-bold font-mono text-[#1E7B54] dark:text-[#84D5CA]">{vacantCount}</div>
                  <div className="text-[11px] text-[#627084] dark:text-[#94A3B8]">Open for selection by active candidate</div>
                </div>

                <div className="bg-white dark:bg-[#111F32] p-4 rounded-xl border border-[#E2E6E8] dark:border-[#293B52] shadow-xs space-y-1 transition-colors">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#E06A26] dark:text-[#FB923C]">Intent Reservations</div>
                  <div className="text-2xl font-bold font-mono text-[#E06A26] dark:text-[#FB923C]">{intentCount}</div>
                  <div className="text-[11px] text-[#627084] dark:text-[#94A3B8]">Provisional roommate group requests</div>
                </div>

                <div className="bg-white dark:bg-[#111F32] p-4 rounded-xl border border-[#E2E6E8] dark:border-[#293B52] shadow-xs space-y-1 transition-colors">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#203653] dark:text-[#93C5FD]">Confirmed Occupancy</div>
                  <div className="text-2xl font-bold font-mono text-[#203653] dark:text-[#93C5FD]">{occupiedCount}</div>
                  <div className="text-[11px] text-[#627084] dark:text-[#94A3B8]">Finalized authoritative seat assignments</div>
                </div>
              </div>
            );
          })()}

          {/* Master-Detail Layout: 70% Floor Map, 30% Room Inspector */}
          <div id="room-matrix-container" tabIndex={-1} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start focus:outline-none">
            {/* 70% Map Panel (8 cols on lg) */}
            <div className="lg:col-span-8 bg-white dark:bg-[#111F32] p-3.5 sm:p-5 rounded-xl border border-[#E2E6E8] dark:border-[#293B52] shadow-xs space-y-4 overflow-hidden transition-colors">
              {/* Floor Plan Header Overlay */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-2 mb-1 bg-[#F0F4F6] dark:bg-[#0A1626] px-3 py-2 rounded-lg gap-2 border border-[#E5E9EB] dark:border-[#293B52]">
                <div className="flex items-center gap-2">
                  <Building className="w-4 h-4 text-[#016A62] dark:text-[#84D5CA]" />
                  <span className="text-[11px] uppercase tracking-wider text-[#181C1E] dark:text-[#F8FAFC] font-bold">
                    BVB RESIDENTIAL BLOCK · LEVEL 02 GEOMETRIC LAYOUT
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-[#44474D] dark:text-[#94A3B8]">
                  <span>Grid Pitch: 4.8m × 3.6m Standard Unit</span>
                  <span className="w-1 h-1 rounded-full bg-[#74777E] dark:bg-[#64748B]" />
                  <span className="flex items-center gap-1 font-semibold text-[#07203C] dark:text-[#E2E8F0]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#016A62] dark:bg-[#84D5CA]" /> North Facing
                  </span>
                </div>
              </div>

              {/* Floor Layout Grid System (North Wing, Central Spine, South Wing, East Courtyard) */}
              <div className="flex flex-col gap-4">
                {/* NORTH WING (Rooms 201 - 224) */}
                {(selectedWingFilter === 'ALL' || selectedWingFilter === 'NORTH') && (
                  <div className="p-3.5 bg-[#EAEEF0] dark:bg-[#0A1626] rounded-xl border border-[#DFE3E5] dark:border-[#293B52] transition-all space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs uppercase tracking-wider font-bold text-[#07203C] dark:text-[#F8FAFC]">
                        North Wing Corridor · Rooms 201–224
                      </span>
                      <span className="text-[11px] text-[#44474D] dark:text-[#94A3B8]">
                        Courtyard Exposure · Optimal Natural Airflow
                      </span>
                    </div>

                    {/* North Wing Grid Row 1 (201-212) */}
                    <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-2">
                      {["201","202","203","204","205","206","207","208","209","210","211","212"].map((rNum) => renderRoomButton(rNum))}
                    </div>

                    {/* North Corridor Central Runway Indicator */}
                    <div className="py-1 px-3 bg-[#DFE3E5]/80 dark:bg-[#0E243A] rounded flex items-center justify-between text-[#44474D] dark:text-[#94A3B8] text-[10px] tracking-wider my-1 font-medium gap-1 overflow-hidden">
                      <span className="flex items-center gap-1 shrink-0">🏢 <span className="hidden xs:inline">Staircase </span>NW-2A</span>
                      <span className="uppercase tracking-wider sm:tracking-widest text-[#74777E] dark:text-[#CBD5E1] font-bold truncate text-center text-[9px] sm:text-[10px]">◀ NORTH CORRIDOR (2.4M) ▶</span>
                      <span className="flex items-center gap-1 shrink-0">🚿 <span className="hidden xs:inline">North </span>Sanitization</span>
                    </div>

                    {/* North Wing Grid Row 2 (213-224) */}
                    <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-2">
                      {["213","214","215","216","217","218","219","220","221","222","223","224"].map((rNum) => renderRoomButton(rNum))}
                    </div>
                  </div>
                )}

                {/* CENTRAL QUADRANGLE & TRANSITION ATRIUM */}
                {(selectedWingFilter === 'ALL' || selectedWingFilter === 'EAST') && (
                  <div className="flex flex-col md:flex-row gap-3 items-stretch">
                    {/* Central Courtyard Graphic */}
                    <div className="flex-1 bg-[#F0F4F6] dark:bg-[#0A1626] rounded-xl p-4 flex flex-col items-center justify-center text-center relative overflow-hidden min-h-[120px] border border-[#DFE3E5] dark:border-[#293B52]">
                      <div className="text-[#016A62] dark:text-[#84D5CA] text-2xl mb-1">🌿</div>
                      <span className="text-xs uppercase tracking-widest text-[#44474D] dark:text-[#E2E8F0] font-bold">
                        Open Green Central Courtyard & Lightwell
                      </span>
                      <span className="text-[11px] text-[#74777E] dark:text-[#94A3B8] mt-0.5">
                        Vertical ventilation shaft · Levels G through 4
                      </span>
                    </div>

                    {/* EAST WING CONNECTOR (Rooms 249 - 252 hub view) */}
                    <div className="w-full md:w-72 bg-[#EAEEF0] dark:bg-[#0A1626] rounded-xl p-3 border border-[#DFE3E5] dark:border-[#293B52] flex flex-col justify-between space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs uppercase tracking-wider font-bold text-[#07203C] dark:text-[#F8FAFC]">
                          East Wing Hub (249-272)
                        </span>
                        <span className="text-[10px] text-[#44474D] dark:text-[#CBD5E1] font-semibold bg-white dark:bg-[#0E243A] px-1.5 py-0.5 rounded border border-[#DFE3E5] dark:border-[#1E3A5F]">
                          Elevator Block E1
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {["249","250","251","252"].map((rNum) => renderRoomButton(rNum))}
                      </div>

                      <div className="text-[10px] text-[#44474D] dark:text-[#94A3B8] flex items-center justify-between pt-1 bg-[#F0F4F6] dark:bg-[#0E243A] px-2 py-1 rounded border border-[#DFE3E5] dark:border-[#1E3A5F]">
                        <span>East Wing Extension →</span>
                        <span className="font-semibold text-[#016A62] dark:text-[#84D5CA]">Rooms 253–272 In Corridor</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* SOUTH WING (Rooms 225 - 248) */}
                {(selectedWingFilter === 'ALL' || selectedWingFilter === 'SOUTH') && (
                  <div className="p-3.5 bg-[#EAEEF0] dark:bg-[#0A1626] rounded-xl border border-[#DFE3E5] dark:border-[#293B52] transition-all space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs uppercase tracking-wider font-bold text-[#07203C] dark:text-[#F8FAFC]">
                        South Wing Corridor · Rooms 225–248
                      </span>
                      <span className="text-[11px] text-[#44474D] dark:text-[#94A3B8]">
                        Facing SIT Campus Sports Oval · High Solar Profile
                      </span>
                    </div>

                    {/* South Wing Grid Row 1 (225-236) */}
                    <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-2">
                      {["225","226","227","228","229","230","231","232","233","234","235","236"].map((rNum) => renderRoomButton(rNum))}
                    </div>

                    {/* South Corridor Central Runway Indicator */}
                    <div className="py-1 px-3 bg-[#DFE3E5]/80 dark:bg-[#0E243A] rounded flex items-center justify-between text-[#44474D] dark:text-[#94A3B8] text-[10px] tracking-wider my-1 font-medium gap-1 overflow-hidden">
                      <span className="flex items-center gap-1 shrink-0">🏢 <span className="hidden xs:inline">Staircase </span>SW-2B</span>
                      <span className="uppercase tracking-wider sm:tracking-widest text-[#74777E] dark:text-[#CBD5E1] font-bold truncate text-center text-[9px] sm:text-[10px]">◀ SOUTH CORRIDOR (2.4M) ▶</span>
                      <span className="flex items-center gap-1 shrink-0 text-[#C93B3B] dark:text-[#F87171]">🔥 Fire Exit<span className="hidden xs:inline"> S2</span></span>
                    </div>

                    {/* South Wing Grid Row 2 (237-248) */}
                    <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-2">
                      {["237","238","239","240","241","242","243","244","245","246","247","248"].map((rNum) => renderRoomButton(rNum))}
                    </div>
                  </div>
                )}
              </div>

              {/* BVB Block Heritage Elevation Card */}
              <div className="mt-3 p-3 bg-[#F0F4F6] dark:bg-[#0A1626] rounded-xl border border-[#DFE3E5] dark:border-[#293B52] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <img
                    className="w-14 h-12 object-cover rounded-lg shadow-xs border border-[#DFE3E5] dark:border-[#293B52]"
                    alt="BVB Block Heritage Elevation"
                    src="https://lh3.googleusercontent.com/aida-public/AB6AXuCRb8sQRBzS2mOkrQEvneAs4Xc2ONT0NLaJKlsApWfo483uxY7Ir4oKEzKwdgBdiZC9tZgdxzKwumsikImvdycT2WL4wCKXA6ZVn7SPA1oWP7XV1Z8f7tdFTdiliZpxN1wk7MbHhRDfh_XCG2YIlXatPoWOPw0EyS2IbTxunPMsoLVkWxl8_pmt3_kemFIyn9GGvDtHAhl0NolQyqW8zYmfN4KQxPOn2PprCGUdHRALrY_ZWxKBFsGdaA"
                  />
                  <div>
                    <div className="text-xs font-bold text-[#181C1E] dark:text-[#F8FAFC]">BVB Block Heritage Elevation</div>
                    <div className="text-[11px] text-[#44474D] dark:text-[#94A3B8]">Floor 2 North Quadrangle Facing SIT Temple Hill</div>
                  </div>
                </div>

                <div className="flex items-center gap-4 text-[11px] text-[#44474D] dark:text-[#94A3B8]">
                  <div className="flex items-center gap-1.5 font-medium">
                    <Wifi className="w-3.5 h-3.5 text-[#016A62] dark:text-[#84D5CA]" />
                    <span>SIT-Mesh-202 Active</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-medium">
                    <Sun className="w-3.5 h-3.5 text-[#016A62] dark:text-[#84D5CA]" />
                    <span>Solar Water Supply Verified</span>
                  </div>
                </div>
              </div>

              {/* Floor Plan Architectural Footnote */}
              <div className="pt-2 flex flex-wrap items-center justify-between text-[11px] text-[#74777E] dark:text-[#64748B] border-t border-[#E5E9EB] dark:border-[#293B52]">
                <span>SIT Department of Civil Works & Campus Planning · Structural Scale 1:100</span>
                <span>All room portals equipped with 1Gbps SIT-WLAN access points</span>
              </div>
            </div>

            {/* Reopen Inspector Floating Dock Pill (Visible on < lg when room is selected but sheet is closed) */}
            {selectedRoomNumber && !isMobileInspectorOpen && (
              <div className="lg:hidden fixed z-40 left-3 right-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))] md:bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] animate-fadeIn">
                <button
                  type="button"
                  id="reopen-mobile-inspector-btn"
                  onClick={() => {
                    shouldFocusInspectorHeadingRef.current = true;
                    setIsMobileInspectorOpen(true);
                  }}
                  aria-label={`Reopen Room ${selectedRoomNumber} inspector`}
                  className="w-full py-2.5 px-4 bg-[#07203C] hover:bg-[#112947] text-white rounded-xl shadow-2xl border border-[#203653] flex items-center justify-between transition-colors min-h-[48px]"
                >
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#84D5CA] animate-pulse" />
                    <span className="text-xs font-bold font-mono">
                      Room {selectedRoomNumber}
                    </span>
                    <span className="text-[11px] text-slate-300">
                      · {selectedSeatId ? `Seat ${selectedSeatId.startsWith('st_rm_') ? (selectedSeatId.split('_').pop() || '') : selectedSeatId.slice(-1)} Selected` : 'No Seat Targeted'}
                    </span>
                  </div>
                  <span className="text-xs font-bold text-[#84D5CA] flex items-center gap-1">
                    Open Inspector <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </button>
              </div>
            )}

            {/*
              SINGLE INSPECTOR INSTANCE (Phase 2C Responsive Positioning)
              - On Desktop (>= 1024px / lg): Static 4-col side panel in natural master-detail grid flow.
              - On Mobile & Tablet (< 1024px): Fixed bottom sheet with explicit expand/collapse/close controls.
              - Below 768px (< md): Positioned above MobileBottomNav (calc(3.75rem + safe-area)).
              - 768px-1023px (md to lg): Positioned at viewport bottom above safe-area (no ghost nav space).
            */}
            <div
              role="region"
              aria-label="Room Inspector"
              tabIndex={-1}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && isMobileInspectorOpen && !showOrangeWarningModal && !showRoommateConfirmModal && !showAllocationSuccessModal) {
                  // If focused inside an active input, let the input handle Esc (blur) rather than dismissing the sheet
                  const targetTag = (e.target as HTMLElement)?.tagName?.toLowerCase();
                  if (targetTag === 'input' || targetTag === 'textarea' || targetTag === 'select') {
                    (e.target as HTMLElement).blur();
                    return;
                  }
                  setIsMobileInspectorOpen(false);
                  if (selectedRoomNumber) {
                    const btn = document.querySelector(`button[data-room="${selectedRoomNumber}"]`) as HTMLButtonElement | null;
                    if (btn) {
                      btn.focus();
                    } else {
                      const container = document.getElementById('room-matrix-container');
                      if (container) container.focus();
                    }
                  } else {
                    const container = document.getElementById('room-matrix-container');
                    if (container) container.focus();
                  }
                }
              }}
              className={`
                /* Desktop Baseline (>= 1024px) */
                lg:static lg:col-span-4 lg:z-auto lg:h-auto lg:max-h-none lg:bg-white dark:lg:bg-[#0A1929] lg:rounded-xl lg:shadow-xs lg:border lg:border-[#E2E6E8] dark:lg:border-[#1E293B] lg:block lg:translate-y-0 lg:p-5 lg:space-y-4 lg:visible transition-colors

                /* Mobile & Tablet Bottom Sheet (< 1024px) */
                max-lg:fixed max-lg:inset-x-0 max-lg:z-40 max-lg:bg-white dark:max-lg:bg-[#0A1929] max-lg:rounded-t-2xl max-lg:shadow-2xl max-lg:border-t max-lg:border-[#DFE3E5] dark:max-lg:border-[#1E293B] max-lg:flex max-lg:flex-col max-lg:transition-transform max-lg:duration-200 max-lg:ease-out

                /* Breakpoint Clearance (< 768px vs 768px-1023px) */
                max-lg:bottom-[calc(3.75rem+env(safe-area-inset-bottom,0px))] md:max-lg:bottom-[env(safe-area-inset-bottom,0px)]

                /* Mobile Height Modes (55dvh default vs 85dvh expanded) */
                ${isMobileInspectorExpanded ? 'max-lg:h-[85dvh] max-lg:max-h-[88dvh]' : 'max-lg:h-[55dvh] max-lg:max-h-[58dvh]'}
                ${(!selectedRoomNumber || !isMobileInspectorOpen) ? 'max-lg:invisible max-lg:translate-y-[150%] max-lg:pointer-events-none' : 'max-lg:visible max-lg:translate-y-0'}
              `}
            >
              {/* Sheet Header */}
              <div className="flex items-start justify-between border-b border-[#E2E6E8] dark:border-[#293B52] pb-3 max-lg:p-4 max-lg:pb-3 max-lg:shrink-0">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#016A62] dark:bg-[#84D5CA]" />
                    <span className="text-[11px] uppercase tracking-wider text-[#44474D] dark:text-[#94A3B8] font-bold">
                      Active Room Inspector
                    </span>
                  </div>
                  <h2
                    ref={inspectorHeadingRef}
                    id="active-room-inspector-heading"
                    tabIndex={-1}
                    className="text-lg font-bold text-[#07203C] dark:text-[#F8FAFC] mt-0.5 tracking-tight focus:outline-none"
                  >
                    {selectedRoomNumber
                      ? `Room ${selectedRoomNumber} (${
                          parseInt(selectedRoomNumber) <= 224
                            ? 'North Wing'
                            : parseInt(selectedRoomNumber) <= 248
                            ? 'South Wing'
                            : 'East Wing'
                        })`
                      : 'Select Room to Inspect'}
                  </h2>
                </div>

                <div className="flex items-center gap-2">
                  {selectedRoomNumber && (
                    <span
                      className={`px-2.5 py-0.5 rounded text-[11px] font-bold ${
                        getRoomMetrics(selectedRoomNumber).vacant > 0
                          ? 'bg-[#E7F2ED] dark:bg-[#0D2821] text-[#1E7B54] dark:text-[#84D5CA]'
                          : 'bg-[#FDE8E8] dark:bg-[#2A1215] text-[#C93B3B] dark:text-[#F87171]'
                      }`}
                    >
                      {getRoomMetrics(selectedRoomNumber).vacant > 0
                        ? `${getRoomMetrics(selectedRoomNumber).vacant} Available`
                        : 'Fully Occupied'}
                    </span>
                  )}

                  {/* Explicit Mobile Controls: Expand/Collapse & Close */}
                  <div className="flex items-center gap-1 lg:hidden">
                    <button
                      type="button"
                      onClick={() => setIsMobileInspectorExpanded(!isMobileInspectorExpanded)}
                      aria-label={isMobileInspectorExpanded ? "Collapse room inspector" : "Expand room inspector"}
                      className="p-1.5 min-h-[44px] min-w-[44px] rounded-lg text-[#627084] dark:text-[#94A3B8] hover:text-[#07203C] dark:hover:text-[#F8FAFC] hover:bg-[#F0F4F6] dark:hover:bg-[#0E243A] flex items-center justify-center transition-colors"
                    >
                      {isMobileInspectorExpanded ? (
                        <Minimize2 className="w-4 h-4" />
                      ) : (
                        <Maximize2 className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileInspectorOpen(false);
                        if (selectedRoomNumber) {
                          const btn = document.querySelector(`button[data-room="${selectedRoomNumber}"]`) as HTMLButtonElement | null;
                          if (btn) {
                            btn.focus();
                          } else {
                            const container = document.getElementById('room-matrix-container');
                            if (container) container.focus();
                          }
                        } else {
                          const container = document.getElementById('room-matrix-container');
                          if (container) container.focus();
                        }
                      }}
                      aria-label="Close room inspector"
                      className="p-1.5 min-h-[44px] min-w-[44px] rounded-lg text-[#627084] dark:text-[#94A3B8] hover:text-[#07203C] dark:hover:text-[#F8FAFC] hover:bg-[#F0F4F6] dark:hover:bg-[#0E243A] flex items-center justify-center transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {selectedRoomNumber ? (
                <div className="flex flex-col flex-1 min-h-0 lg:block lg:space-y-4">
                  {/* Scrollable Body Container (min-h-0 guarantees scroll integrity above virtual keyboards) */}
                  <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain max-lg:p-4 max-lg:pt-2 space-y-4">
                    {/* Room Specs Card */}
                    <div className="p-3 bg-[#F0F4F6] dark:bg-[#0A1626] rounded-xl border border-[#DFE3E5] dark:border-[#293B52] flex flex-col gap-1.5 text-xs text-[#181C1E] dark:text-[#E2E8F0]">
                      <div className="flex items-center justify-between">
                        <span className="text-[#44474D] dark:text-[#94A3B8]">Classification:</span>
                        <span className="font-semibold text-[#07203C] dark:text-[#F8FAFC]">
                          Provisional {getRoomMetrics(selectedRoomNumber).capacity}-Seater
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#44474D] dark:text-[#94A3B8]">Exposure:</span>
                        <span className="text-[#44474D] dark:text-[#CBD5E1]">
                          {parseInt(selectedRoomNumber) <= 224
                            ? 'Well-ventilated exterior courtyard'
                            : parseInt(selectedRoomNumber) <= 248
                            ? 'Facing SIT Campus Sports Oval'
                            : 'Courtyard lightwell & atrium exposure'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#44474D] dark:text-[#94A3B8]">Furnishing:</span>
                        <span className="text-[#44474D] dark:text-[#CBD5E1]">
                          {getRoomMetrics(selectedRoomNumber).capacity}× Steel Bedstead, {getRoomMetrics(selectedRoomNumber).capacity}× Study Desk
                        </span>
                      </div>
                    </div>

                    {/* Seat Allocation Inventory Matrix for Selected Room */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs uppercase tracking-wider font-bold text-[#44474D] dark:text-[#CBD5E1]">
                          Room {selectedRoomNumber} Bed Matrix ({getRoomMetrics(selectedRoomNumber).capacity})
                        </span>
                        <span className="text-[11px] text-[#74777E] dark:text-[#94A3B8]">Click bed unit to target</span>
                      </div>

                      {/* Bed Units List */}
                      <div className="flex flex-col gap-2">
                        {(() => {
                          const seatsInRoom = roomSeats.length > 0
                            ? roomSeats
                            : ['A', 'B', 'C'].slice(0, getRoomMetrics(selectedRoomNumber).capacity).map((lbl) => ({
                                id: `st_rm_bvb_${selectedRoomNumber}_${lbl}`,
                                label: lbl,
                                meta: { roomId: `rm_bvb_${selectedRoomNumber}` }
                              }));

                          return seatsInRoom.map((st: any) => {
                            const isTaken = seatStates[st.id] === 'taken';
                            const isOrangeIntent = !!roommateIntentMap[st.id] && !isTaken;
                            const isSelected = selectedSeatId === st.id;
                            const isMine = myAllocation?.seatId === st.id;

                            // Check live authoritative occupant or intent
                            const isOccupied = isTaken;
                            const isIntent = isOrangeIntent;

                            if (isOccupied) {
                              return (
                                <div
                                  key={st.id}
                                  className="p-3 rounded-xl bg-[#EAEEF0]/70 dark:bg-[#0A1626] flex items-start justify-between border border-[#DFE3E5] dark:border-[#293B52]"
                                >
                                  <div className="flex items-start gap-2.5">
                                    <span className="p-1.5 rounded-lg bg-[#FDE8E8] dark:bg-[#2A1215] text-[#C93B3B] dark:text-[#F87171] mt-0.5">
                                      <ShieldAlert className="w-4 h-4" />
                                    </span>
                                    <div className="flex flex-col">
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-xs font-bold text-[#181C1E] dark:text-[#F8FAFC]">
                                          Seat {selectedRoomNumber}-{st.label}
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded bg-[#FDE8E8] dark:bg-[#2A1215] text-[#C93B3B] dark:text-[#F87171] text-[10px] font-bold">
                                          Occupied
                                        </span>
                                      </div>
                                      <span className="text-xs text-[#181C1E] dark:text-[#CBD5E1] font-medium">Seat Claimed</span>
                                      <span className="text-[11px] text-[#44474D] dark:text-[#94A3B8]">Confirmed in current allocation cycle</span>
                                      <span className="text-[10px] text-[#74777E] dark:text-[#64748B]">Server-authoritative lock active</span>
                                    </div>
                                  </div>
                                  <Lock className="w-4 h-4 text-[#74777E] dark:text-[#64748B]" />
                                </div>
                              );
                            }

                            if (isIntent) {
                              const intentPeer = roommateIntentMap[st.id];
                              return (
                                <div
                                  key={st.id}
                                  onClick={() => {
                                    setInspectorWarningDialog({
                                      show: true,
                                      studentName: intentPeer?.leaderName || 'Peer Candidate',
                                      studentCollegeId: intentPeer?.collegeId || 'Assigned Group',
                                      seatLabel: `Seat ${selectedRoomNumber}-${st.label}`,
                                      seatId: st.id,
                                      priorityIndex: intentPeer?.priority ? `#${intentPeer.priority}` : 'Active',
                                    });
                                  }}
                                  className="p-3 rounded-xl bg-[#FFF0E6]/80 dark:bg-[#20150E] hover:bg-[#FFF0E6] dark:hover:bg-[#2C1C12] cursor-pointer transition-colors flex items-start justify-between group border border-[#FFD1B3] dark:border-[#7A3614] shadow-xs"
                                >
                                  <div className="flex items-start gap-2.5">
                                    <span className="p-1.5 rounded-lg bg-[#FFF0E6] dark:bg-[#3D1E0E] text-[#E06A26] dark:text-[#FB923C] mt-0.5">
                                      <Users className="w-4 h-4" />
                                    </span>
                                    <div className="flex flex-col">
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-xs font-bold text-[#181C1E] dark:text-[#F8FAFC]">
                                          Seat {selectedRoomNumber}-{st.label}
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded bg-[#FFF0E6] dark:bg-[#3D1E0E] text-[#E06A26] dark:text-[#FB923C] text-[10px] font-bold">
                                          Roommate Intent
                                        </span>
                                      </div>
                                      <span className="text-xs text-[#181C1E] dark:text-[#CBD5E1] font-medium">{intentPeer?.leaderName || 'Roommate Group Coordinator'}</span>
                                      <span className="text-[11px] text-[#44474D] dark:text-[#94A3B8]">Pending group pairing</span>
                                      <span className="text-[10px] text-[#E06A26] dark:text-[#FB923C] font-medium flex items-center gap-1 mt-0.5">
                                        <AlertCircle className="w-3 h-3" /> Disruption warning applies
                                      </span>
                                    </div>
                                  </div>
                                  <Info className="w-4 h-4 text-[#E06A26] dark:text-[#FB923C] group-hover:translate-x-0.5 transition-transform" />
                                </div>
                              );
                            }

                            // Available or Active Target Seat
                            return (
                              <button
                                key={st.id}
                                type="button"
                                aria-label={`Select Seat ${selectedRoomNumber}-${st.label}, Available`}
                                aria-pressed={isSelected || isMine}
                                onClick={() => {
                                  setSelectedSeatId(st.id);
                                  setIsConfirmReviewStep(false);
                                }}
                                className={`w-full p-3 rounded-xl cursor-pointer transition-all flex items-start justify-between border text-left min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D63B8] ${
                                  isSelected || isMine
                                    ? 'bg-[#EBF3FC] dark:bg-[#0E243A] ring-2 ring-[#1D63B8] dark:ring-[#84D5CA] border-[#1D63B8] dark:border-[#84D5CA] shadow-sm'
                                    : 'bg-white dark:bg-[#0A1626] hover:bg-[#F0F4F6] dark:hover:bg-[#0E243A] border-[#DFE3E5] dark:border-[#293B52]'
                                }`}
                              >
                                <div className="flex items-start gap-2.5">
                                  <span className="p-1.5 rounded-lg bg-[#E7F2ED] dark:bg-[#0D2821] text-[#1E7B54] dark:text-[#84D5CA] mt-0.5">
                                    <CheckCircle2 className="w-4 h-4 text-[#1E7B54] dark:text-[#84D5CA]" />
                                  </span>
                                  <div className="flex flex-col">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-xs font-bold text-[#07203C] dark:text-[#F8FAFC]">
                                        Seat {selectedRoomNumber}-{st.label}
                                      </span>
                                      <span className="px-1.5 py-0.5 rounded bg-[#E7F2ED] dark:bg-[#0D2821] text-[#1E7B54] dark:text-[#84D5CA] text-[10px] font-bold">
                                        {isMine ? 'Allocated to You' : 'Available Now'}
                                      </span>
                                    </div>
                                    <span className="text-xs text-[#016A62] dark:text-[#84D5CA] font-semibold">Ready for Direct Allocation</span>
                                    <span className="text-[11px] text-[#44474D] dark:text-[#94A3B8]">Window Bed · Direct Southern breeze</span>
                                    {(isSelected || isMine) && (
                                      <span className="text-[10px] text-[#1D63B8] dark:text-[#60A5FA] font-bold mt-0.5 flex items-center gap-1">
                                        <Check className="w-3 h-3 text-[#1D63B8] dark:text-[#60A5FA]" /> Active Target for {session?.fullName || 'Student'}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <span
                                  className={`px-2 py-1 rounded text-[11px] font-bold shrink-0 ${
                                    isSelected || isMine
                                      ? 'bg-[#1D63B8] text-white'
                                      : 'bg-[#F0F4F6] dark:bg-[#0E243A] text-[#44474D] dark:text-[#CBD5E1] border border-[#DFE3E5] dark:border-[#293B52]'
                                  }`}
                                >
                                  {isSelected || isMine ? 'Selected' : 'Pick'}
                                </span>
                              </button>
                            );
                          });
                        })()}
                      </div>
                    </div>

                    {/* Roommate Group Intent Warning Modal Overlay (Conditional Alert) */}
                    {inspectorWarningDialog?.show && (
                      <div className="p-4 rounded-xl bg-[#FFF0E6] dark:bg-[#20150E] text-[#181C1E] dark:text-[#E2E8F0] shadow-md border border-[#FFD1B3] dark:border-[#7A3614] space-y-2.5">
                        <div className="flex items-start gap-2.5">
                          <AlertCircle className="w-5 h-5 text-[#E06A26] dark:text-[#FB923C] shrink-0 mt-0.5" />
                          <div className="flex flex-col gap-1">
                            <span className="text-xs font-bold text-[#E06A26] dark:text-[#FB923C]">
                              Roommate Coordination Intent Warning
                            </span>
                            <p className="text-xs text-[#181C1E] dark:text-[#CBD5E1] leading-relaxed">
                              Selecting <strong className="text-[#07203C] dark:text-[#F8FAFC]">{inspectorWarningDialog.seatLabel}</strong> will invalidate{' '}
                              <strong className="text-[#07203C] dark:text-[#F8FAFC]">{inspectorWarningDialog.studentName}</strong>'s pending roommate coordination preference for BVB Floor 2.
                            </p>
                            <div className="flex items-center gap-2 mt-2">
                              <button
                                type="button"
                                onClick={() => setInspectorWarningDialog(null)}
                                className="px-3 py-1.5 bg-[#203653] dark:bg-[#016A62] text-white text-xs font-bold rounded-lg hover:bg-[#17283B] transition-colors min-h-[44px]"
                              >
                                Choose Another Seat
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedSeatId(inspectorWarningDialog.seatId);
                                  setIsConfirmReviewStep(false);
                                  setInspectorWarningDialog(null);
                                  setSuccessMsg('Intent acknowledged. Overriding preference queue.');
                                }}
                                className="px-3 py-1.5 bg-white dark:bg-[#0A1626] text-[#44474D] dark:text-[#CBD5E1] hover:text-[#ba1a1a] dark:hover:text-[#F87171] text-xs font-semibold rounded-lg border border-[#DFE3E5] dark:border-[#293B52] transition-colors min-h-[44px]"
                              >
                                Continue Anyway
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Roommate Priority Coordination Form */}
                    <div className="p-4 bg-white dark:bg-[#0A1626] rounded-xl border border-[#E2E6E8] dark:border-[#293B52] space-y-3">
                      <div className="text-xs font-bold text-[#203653] dark:text-[#F8FAFC] flex items-center gap-1.5">
                        <Users className="w-4 h-4 text-[#2C8279] dark:text-[#84D5CA]" />
                        <span>Coordinate Roommates (Priority Ranks)</span>
                      </div>
                      <p className="text-[11px] text-[#627084] dark:text-[#94A3B8]">
                        Enter peer priority ranks to propose sharing Room {selectedRoomNumber}. Intent generates an orange badge.
                      </p>

                      {roommateMsg && (
                        <div className={`p-2.5 rounded text-xs font-medium ${
                          roommateMsg.type === 'success' ? 'bg-[#E7F2ED] dark:bg-[#0D2821] text-[#1E7B54] dark:text-[#84D5CA] border border-[#A8D5C2] dark:border-[#1A5C47]' : 'bg-[#FDE8E8] dark:bg-[#2A1215] text-[#C93B3B] dark:text-[#F87171] border border-[#F8B4B4] dark:border-[#7F1D1D]'
                        }`}>
                          {roommateMsg.text}
                        </div>
                      )}

                      <form onSubmit={handleCreateRoommateGroup} className="space-y-2.5">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] font-semibold text-[#627084] dark:text-[#94A3B8] block mb-1">Roommate 1 Rank #</label>
                            <input
                              type="number"
                              min="1"
                              max="30"
                              value={roommatePriority1}
                              onChange={(e) => setRoommatePriority1(e.target.value)}
                              placeholder="e.g. 2"
                              className="w-full text-xs bg-[#F7F6F1] dark:bg-[#111F32] border border-[#E2E6E8] dark:border-[#293B52] rounded px-2.5 py-1.5 text-[#263345] dark:text-[#E2E8F0] font-mono focus:outline-none focus:ring-1 focus:ring-[#2C8279] min-h-[40px]"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-semibold text-[#627084] dark:text-[#94A3B8] block mb-1">Roommate 2 Rank #</label>
                            <input
                              type="number"
                              min="1"
                              max="30"
                              value={roommatePriority2}
                              onChange={(e) => setRoommatePriority2(e.target.value)}
                              placeholder="e.g. 3"
                              className="w-full text-xs bg-[#F7F6F1] dark:bg-[#111F32] border border-[#E2E6E8] dark:border-[#293B52] rounded px-2.5 py-1.5 text-[#263345] dark:text-[#E2E8F0] font-mono focus:outline-none focus:ring-1 focus:ring-[#2C8279] min-h-[40px]"
                            />
                          </div>
                        </div>

                        <button
                          type="submit"
                          className="w-full py-2.5 px-3 bg-[#203653] dark:bg-[#016A62] hover:bg-[#17283B] dark:hover:bg-[#0d6f66] text-white text-xs font-bold rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 min-h-[44px]"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Send Roommate Proposal
                        </button>
                      </form>
                    </div>
                  </div>

                  {/*
                    Action Panel & Two-Step Confirmation Execution Block
                    - Non-shrinking footer (shrink-0)
                    - Sticky at bottom of sheet on mobile, static on desktop
                  */}
                  <div className="shrink-0 p-4 bg-[#F0F4F6] dark:bg-[#0A1626] border-t border-[#DFE3E5] dark:border-[#293B52] space-y-3 lg:rounded-b-xl max-lg:shadow-lg">
                    {/* STEP 1: Standard Review Trigger */}
                    {!isConfirmReviewStep ? (
                      <div className="space-y-3">
                        <div className="flex flex-col">
                          <span className="text-[10px] uppercase tracking-wider text-[#74777E] dark:text-[#94A3B8] font-semibold">
                            Target Bed Candidate:
                          </span>
                          <div className="flex items-center justify-between text-[#181C1E] dark:text-[#E2E8F0] mt-0.5">
                            <span className="text-xs font-bold text-[#07203C] dark:text-[#F8FAFC]">
                              {buildings.find((b: any) => b.id === selectedBuildingId)?.name ? `${buildings.find((b: any) => b.id === selectedBuildingId)?.name} > ` : ''}
                              {floors.find((f: any) => f.id === floorId)?.name || (floors.find((f: any) => f.id === floorId)?.floor_number != null ? `Floor ${floors.find((f: any) => f.id === floorId)?.floor_number} > ` : '')}
                              Room {selectedRoomNumber} &gt;{' '}
                              {selectedSeatId
                                ? `Seat ${
                                    floorMap?.elements?.find((e: any) => e.id === selectedSeatId)?.label ||
                                    (selectedSeatId.startsWith('st_rm_') ? (selectedSeatId.split('_').pop() || '') : selectedSeatId) ||
                                    'Seat label unavailable'
                                  }`
                                : 'No Seat Targeted'}
                            </span>
                            {myProfile?.fee_status ? (
                              <span className="text-xs text-[#016A62] dark:text-[#84D5CA] font-bold">Payment status: {myProfile.fee_status}</span>
                            ) : null}
                          </div>
                        </div>

                        <button
                          type="button"
                          id="proceed-review-allocation-btn"
                          disabled={loading || !selectedSeatId}
                          onClick={() => {
                            if (activeSession) {
                              setIsConfirmReviewStep(true);
                            } else {
                              setErrorMsg('NOT_YOUR_TURN: Selection turn is pending. Enter queue to confirm during your active turn.');
                            }
                          }}
                          className="w-full h-11 px-4 bg-[#2C8279] hover:bg-[#20635C] text-white text-xs font-bold rounded-lg shadow-sm flex items-center justify-center gap-2 transition-all disabled:opacity-50 min-h-[48px]"
                        >
                          <span>Review & Proceed to Confirm</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setSuccessMsg(`Room ${selectedRoomNumber} saved to roommate preference draft.`);
                          }}
                          className="w-full h-9 px-4 bg-white dark:bg-[#111F32] text-[#181C1E] dark:text-[#E2E8F0] text-xs font-semibold rounded-lg shadow-xs hover:bg-[#DFE3E5] dark:hover:bg-[#0E243A] border border-[#DFE3E5] dark:border-[#293B52] transition-colors flex items-center justify-center gap-1.5 min-h-[40px]"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5 text-[#016A62] dark:text-[#84D5CA]" />
                          <span>Save to Roommate Preference Draft</span>
                        </button>
                      </div>
                    ) : (
                      /* STEP 2: Explicit Confirmation Review Panel (Accidental Confirmation Barrier) */
                      <div className="p-3 bg-white dark:bg-[#111F32] rounded-xl border border-[#A8D5C2] dark:border-[#1A5C47] shadow-sm space-y-3 animate-fadeIn">
                        <div className="flex items-start gap-2.5">
                          <span className="p-1 rounded-lg bg-[#E7F2ED] dark:bg-[#0D2821] text-[#1E7B54] dark:text-[#84D5CA] shrink-0 mt-0.5">
                            <CheckSquare className="w-4 h-4" />
                          </span>
                          <div className="flex flex-col text-xs leading-snug">
                            <span className="font-bold text-[#07203C] dark:text-[#F8FAFC] uppercase tracking-wider text-[11px]">
                              Confirm Allocation Details
                            </span>
                            <span className="text-[#44474D] dark:text-[#CBD5E1] mt-0.5">
                              {buildings.find((b: any) => b.id === selectedBuildingId)?.name && (
                                <strong>{buildings.find((b: any) => b.id === selectedBuildingId)?.name} </strong>
                              )}
                              {floors.find((f: any) => f.id === floorId)?.name && (
                                <strong>{floors.find((f: any) => f.id === floorId)?.name} · </strong>
                              )}
                              Room <strong>{selectedRoomNumber}</strong>
                              {selectedSeatId ? (
                                <>
                                  {' '}· Seat{' '}
                                  <strong>
                                    {floorMap?.elements?.find((e: any) => e.id === selectedSeatId)?.label ||
                                      (selectedSeatId.startsWith('st_rm_') ? (selectedSeatId.split('_').pop() || '') : selectedSeatId) ||
                                      'Seat label unavailable'}
                                  </strong>
                                </>
                              ) : null}
                            </span>
                            {(session?.fullName || session?.collegeId) && (
                              <span className="text-[11px] text-[#74777E] dark:text-[#94A3B8]">
                                Candidate: {session?.fullName || ''}{' '}
                                {session?.collegeId ? `(${session.collegeId})` : ''}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setIsConfirmReviewStep(false)}
                            className="flex-1 h-10 px-3 bg-white dark:bg-[#0A1626] hover:bg-[#F0F4F6] dark:hover:bg-[#0E243A] text-[#44474D] dark:text-[#CBD5E1] text-xs font-semibold rounded-lg border border-[#DFE3E5] dark:border-[#293B52] transition-colors min-h-[44px]"
                          >
                            Back / Change
                          </button>
                          <button
                            type="button"
                            id="confirm-allocation-btn"
                            disabled={loading || isConfirmSubmitting || !selectedSeatId}
                            onClick={() => {
                              if (isConfirmSubmitting || loading) return;
                              handleConfirmSeat();
                            }}
                            className="flex-1 h-10 px-3 bg-[#1E7B54] hover:bg-[#165d40] text-white text-xs font-bold rounded-lg shadow-sm flex items-center justify-center gap-1.5 transition-all disabled:opacity-50 min-h-[44px]"
                          >
                            {loading || isConfirmSubmitting ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>Locking...</span>
                              </>
                            ) : (
                              <>
                                <Check className="w-4 h-4" />
                                <span>Confirm Seat Now</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    <p className="text-[10px] text-[#74777E] dark:text-[#64748B] text-center leading-tight">
                      Allocations are provisional until digitally counter-verified by SIT Chief Warden & Hostel Office.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="p-8 bg-[#F7F6F1] dark:bg-[#0A1626] rounded-xl border border-[#E2E6E8] dark:border-[#293B52] text-center space-y-2 max-lg:m-4 transition-colors">
                  <Info className="w-6 h-6 mx-auto text-[#627084] dark:text-[#84D5CA]" />
                  <div className="text-xs font-semibold text-[#203653] dark:text-[#F8FAFC]">No Room Selected</div>
                  <p className="text-[11px] text-[#627084] dark:text-[#94A3B8] leading-relaxed">
                    Select a room on the floor map to view its beds, live availability, and roommate coordination controls.
                  </p>
                </div>
              )}
            </div>
          </div>
            </>
          )}
        </div>
        );
      })()}


      {/* Tab 3: 48-Hour Room Change Workflow */}
      {activeSubTab === 'room_change' && (
        <RoomChangeTab
          myAllocation={myAllocation}
          roomChangeStatus={roomChangeStatus}
          roomChangeTargetRoomId={roomChangeTargetRoomId}
          setRoomChangeTargetRoomId={setRoomChangeTargetRoomId}
          roomChangeReason={roomChangeReason}
          setRoomChangeReason={setRoomChangeReason}
          allRooms={allRooms}
          loading={loading}
          onSubmit={handleSubmitRoomChange}
        />
      )}
    </div>
  );
};
