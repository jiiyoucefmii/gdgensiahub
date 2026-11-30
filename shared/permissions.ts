// Who may change what. Used by the server (enforced) and the web app (to hide controls).
import type { DeptId, Role } from './constants';

interface Actor {
  id: number;
  role: Role;
  department: DeptId | null;
}

/** Each department workspace is edited by its owning department; everyone can read it. */
export const AREA_OWNERS = {
  sponsors: ['ext'],
  needs: ['logistics'],
  agenda: ['logistics'],
  assets: ['design', 'ext'], // External Relations uploads sponsor logos
  content: ['media'],
  comms: ['hr'],
} satisfies Record<string, DeptId[]>;
export type Area = keyof typeof AREA_OWNERS;

export const canEditArea = (u: Actor, area: Area) =>
  u.role === 'admin' || (!!u.department && (AREA_OWNERS[area] as DeptId[]).includes(u.department));

/** Full control of a task: super admin, its department's manager, or whoever created it. */
export const canManageTask = (u: Actor, t: { department: string; createdBy: number | null }) =>
  u.role === 'admin' || (u.role === 'manager' && u.department === t.department) || t.createdBy === u.id;

/** Who may give a task of this department to somebody else. */
export const canAssignIn = (u: Actor, department: string) => u.role === 'admin' || (u.role === 'manager' && u.department === department);
