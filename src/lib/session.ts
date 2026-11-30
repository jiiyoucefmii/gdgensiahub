import type { DeptId } from '../../shared/constants';
import { canEditArea, type Area } from '../../shared/permissions';
import type { User } from '../../shared/types';
import { useMe } from './queries';

export function useCurrentUser(): User {
  const { data } = useMe();
  return data!.user;
}

/** Mirrors the server rule: admin, or a manager (of `dept` when given). */
export function canLead(u: User | undefined, dept?: DeptId | 'admin' | null) {
  if (!u) return false;
  if (u.role === 'admin') return true;
  if (u.role !== 'manager') return false;
  return !dept || dept === 'admin' || u.department === dept;
}

export const useCanEdit = (area: Area) => canEditArea(useCurrentUser(), area);

/** Managers and the admin get the full tooling; members get the simple view. */
export const isLead = (u: User | undefined) => !!u && u.role !== 'member';
