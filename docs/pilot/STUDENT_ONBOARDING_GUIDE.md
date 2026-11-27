# STUDENT ONBOARDING & RESIDENCY GUIDE
## Siddaganga Institute of Technology (SIT) — BVB Block, Second Floor Pilot
### Academic Year 2026–27 • DORMEX Room Allocation Platform

---

## 1. Overview of the Pilot Allocation Process

Welcome to the **DORMEX** hostel residence allocation system for Siddaganga Institute of Technology. For this controlled pilot, **50 students** will select their rooms on **BVB Block Floor 2 (Rooms 201–272)** using real-time interactive CAD floor maps and server-authoritative queue turns.

### Key Rules to Know
- **University Seat Number (`USN`) is Primary**: Your identity in DORMEX is strictly anchored to your institutional USN (e.g., `1SI25CS042`).
- **Turn-Based Selection**: You will enter a digital Waiting Room. Once admitted, your live selection countdown begins. You will have exactly **120 seconds (2 minutes)** to select an available bed.
- **Strictly Server-Authoritative**: All selections and seat holds are enforced by central database transactions. Refreshing your page or fast-clicking will not alter turn sequence or claim priority.
- **One Allocation per Student**: You can only claim and confirm one bed. Once confirmed, your seat is permanently reserved.

---

## 2. Prerequisites Checklist

Before you can participate in the room allocation, ensure all four conditions are met:
1. **Institutional Fee Clearance**: Your hostel and mess fee payment must be verified and cleared by the Hostel Office.
2. **Account Activation**: You must have activated your DORMEX student account using your activation link or USN.
3. **Password & Credential**: You must possess your active password. (Optional but strongly recommended: TOTP authenticator app configured).
4. **Stable Internet & Modern Browser**: Use the latest version of Chrome, Firefox, Safari, or Edge on laptop or mobile.

---

## 3. Step-by-Step Student Walkthrough

```mermaid
flowchart TD
    A[Step 1: Account Activation] --> B[Step 2: Sign In at Student Portal]
    B --> C[Step 3: Review Eligibility & Terms]
    C --> D[Step 4: Enter Waiting Room Queue]
    D --> E[Step 5: Turn Dispatched - 120s Timer]
    E --> F[Step 6: Select Bed Unit on CAD Floor Map]
    F --> G[Step 7: Confirm Allocation & Download Slip]
```

### Step 1: Account Activation (First-Time Access)
1. Navigate to the DORMEX portal URL provided by the Hostel Office: `http://<institutional-ip>:3000` (or college intranet domain).
2. On the landing page, click **"Activate Account"** or **"First-Time Student"**.
3. Enter your **USN** (e.g., `1SI25IS018`) and your official **college email address**.
4. Set a strong password (minimum 8 characters, containing uppercase, lowercase, numbers, and symbols).
5. *(Optional)* Enroll in Two-Factor Authentication (TOTP) using Google Authenticator, Microsoft Authenticator, or Aegis. Store your single-use emergency recovery codes safely.

### Step 2: Logging In
1. On the DORMEX landing page, select the **"Student"** portal tab.
2. Enter your **USN** (or registered college email) and your password.
3. Click **"Authenticate with ID & Password"**.
4. If MFA is enabled on your account, enter the 6-digit code from your authenticator app.

### Step 3: Terms of Residency Acknowledgement
1. Upon logging in for an active cycle, the **Terms of Institutional Residency Modal** appears.
2. Review the rules regarding campus curfew, anti-ragging policies, damage liability, and quiet hours.
3. Check the confirmation checkbox and click **"Accept & Continue"**.

### Step 4: Entering the Waiting Room
1. You will be redirected to the **Allocation Live Dashboard**.
2. Verify that the displayed cohort is: **BVB Block • Floor 2 Pilot Allocation**.
3. Review your **Assigned Priority Rank** and **Queue Position**:
   - Students are admitted into active selection turns strictly by priority and waiting room arrival time.
4. When the queue status shows **"QUEUE LIVE"**, click **"Join Selection Waiting Room"**.
5. Keep your browser window open. Do not close or navigate away from the tab.

### Step 5: Active Selection Turn
1. When your turn arrives, your screen will display the **Live Turn Status Ribbon**:
   - A pulsing timer counts down from **02:00 (120 seconds)**.
   - The interactive CAD floor plan of **BVB Block Floor 2** unlocks for selection.
2. If your timer expires before you confirm a seat, your turn is forfeited and placed at the end of the current priority queue.

### Step 6: Room & Bed Unit Selection
1. Inspect the floor map:
   - **Green**: Available bed units.
   - **Gray / Crossed Out**: Already occupied or allocated beds.
   - **Amber / Striped**: Under maintenance or reserved.
2. Click on your desired room (e.g., `Room 204`) to open the **Room Inspector Panel**:
   - Room occupancy type (e.g., Double Sharing / Triple Sharing).
   - Window facing, ventilation, and amenities.
   - Bed identifier (e.g., `Bed A`, `Bed B`).
3. Click on an available bed unit. It will temporarily highlight in blue.

### Step 7: Final Confirmation & Allocation Slip
1. Click **"Confirm Bed Selection"**.
2. A confirmation prompt displays your final selection details:
   - **Building**: BVB Block
   - **Floor**: Floor 2
   - **Room Number**: e.g., 204
   - **Bed ID**: e.g., `seat_bvb_2_204_a`
3. Click **"Confirm & Lock Allocation"**.
4. The system records your binding allocation in the institutional database.
5. Download and save your **Digital Allocation Confirmation Slip**. You will present this slip during key handover at the BVB Hostel Office.

---

## 4. Post-Allocation Services

### 48-Hour Room Change Request Window
- If you have an institutional justification to swap rooms or change beds, DORMEX permits **one (1) room change request** within **48 hours** of cycle results publication.
- Go to **Student Dashboard -> Room Change Tab**.
- Specify your preferred target room/bed and state your reason (e.g., medical grounds, branch alignment).
- All requests are reviewed directly by the **BVB Block Warden**. Decisions are final.

### Digital Complaints & Maintenance Desk
- Report any room or floor infrastructure issues (electrical, plumbing, carpentry, Wi-Fi) through the **Complaints Desk**:
  - **Private Room Issue**: Tag your specific room/bed.
  - **Public Facility Issue**: Tag common floor amenities (e.g., Floor 2 RO water dispenser, corridor lighting).
- You can track ticket assignment and resolution status in real time.

---

## 5. Frequently Asked Questions (FAQ) & Troubleshooting

#### Q1: What happens if my internet disconnects during my 120-second turn?
**A**: Your turn timer is maintained authoritatively on the server. If your connection drops, immediately refresh the page and sign back in. As long as your 120 seconds have not elapsed, you will re-enter directly into your active turn.

#### Q2: What if another student clicks the same bed at the exact same moment?
**A**: DORMEX uses strict database row-level locking (`SELECT ... FOR UPDATE`). The system will process whichever request arrives at the database first. If the bed was claimed by another student milliseconds earlier, you will receive an immediate notice: *"Selected bed was just allocated. Please select another available bed."* Your turn timer will remain active so you can immediately choose an alternative.

#### Q3: I forgot my password or lost access to my authenticator app. What should I do?
**A**: 
1. If you saved your **Emergency Recovery Codes** during MFA setup, click **"Use Recovery Code"** on the login screen.
2. If you do not have recovery codes, visit the **Hostel Office desk (Ground Floor, Admin Block)** in person with your valid College ID card. Office staff will verify your physical identity and issue a secure 15-minute password reset link.

#### Q4: Can I change my room selection after clicking "Confirm & Lock"?
**A**: No. All confirmations during the live cycle are final and cannot be modified self-service. You must wait for the formal 48-hour Room Change Window to submit an institutional transfer request to the Warden.
