import { describe, it, expect } from 'vitest';
import { can, ROLE_PERMISSIONS, type AuthActor } from '../src/auth/policy.js';

function makeActor(role: AuthActor['role']): AuthActor {
  return {
    id: `usr_${role.toLowerCase()}`,
    college_id: `COL_${role}`,
    role,
    scope_type: 'SYSTEM',
  };
}

describe('RBAC: SUPER_ADMIN & HOSTEL_OFFICE Parity', () => {
  const superAdmin = makeActor('SUPER_ADMIN');
  const hostelOffice = makeActor('HOSTEL_OFFICE');
  const student = makeActor('STUDENT');

  it('1. SUPER_ADMIN has all HOSTEL_OFFICE operational permissions', () => {
    for (const perm of ROLE_PERMISSIONS.HOSTEL_OFFICE) {
      expect(can(superAdmin, perm)).toBe(true);
    }
    expect(can(superAdmin, 'student.create')).toBe(true);
    expect(can(superAdmin, 'student.import')).toBe(true);
    expect(can(superAdmin, 'student.edit_priority')).toBe(true);
  });

  it('2. SUPER_ADMIN retains system-level permissions', () => {
    expect(can(superAdmin, 'database.admin')).toBe(true);
    expect(can(superAdmin, 'delegation.manage')).toBe(true);
    expect(can(superAdmin, 'governance.manage')).toBe(true);
    expect(can(superAdmin, 'executive.access')).toBe(true);
    expect(can(superAdmin, 'allocation.override')).toBe(true);
  });

  it('3. HOSTEL_OFFICE cannot access restricted system-level operations', () => {
    expect(can(hostelOffice, 'database.admin')).toBe(false);
    expect(can(hostelOffice, 'delegation.manage')).toBe(false);
    expect(can(hostelOffice, 'governance.manage')).toBe(false);
    expect(can(hostelOffice, 'executive.access')).toBe(false);
    expect(can(hostelOffice, 'allocation.override')).toBe(false);
  });

  it('4. STUDENT cannot access administrative workflows', () => {
    expect(can(student, 'student.create')).toBe(false);
    expect(can(student, 'student.import')).toBe(false);
    expect(can(student, 'student.edit_priority')).toBe(false);
    expect(can(student, 'student.manage')).toBe(false);
    expect(can(student, 'inventory.manage')).toBe(false);
    expect(can(student, 'cycle.manage')).toBe(false);
    expect(can(student, 'database.admin')).toBe(false);
  });
});
