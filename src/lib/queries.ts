// React Query hooks. The first element of every key is a "scope" the server
// names in its realtime "changed" messages, so caches refresh live.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type {
  Activity,
  AgendaItem,
  Asset,
  Board,
  Comm,
  ContentItem,
  EventDetail,
  EventSponsor,
  EventSummary,
  Need,
  Notification,
  Sponsor,
  Task,
  TaskDetail,
  TaskRef,
  User,
} from '../../shared/types';
import { api, errMsg } from './api';
import { toast } from './toast';

export const useMe = () =>
  useQuery({
    queryKey: ['users', 'me'],
    queryFn: () => api.get<{ user: User; domain: string }>('/auth/me'),
    retry: false,
    staleTime: 60_000,
  });

export const useUsers = () =>
  useQuery({ queryKey: ['users', 'all'], queryFn: () => api.get<User[]>('/users'), staleTime: 60_000 });

export function useUserMap() {
  const { data } = useUsers();
  return useMemo(() => new Map((data ?? []).map((u) => [u.id, u])), [data]);
}

export const useEvents = (archived = false) =>
  useQuery({ queryKey: ['events', 'list', archived], queryFn: () => api.get<EventSummary[]>(`/events${archived ? '?archived=1' : ''}`) });

export const useEvent = (id: number) =>
  useQuery({ queryKey: ['events', 'detail', id], queryFn: () => api.get<EventDetail>(`/events/${id}`), enabled: id > 0 });

export const useActivity = (eventId?: number) =>
  useQuery({
    queryKey: ['events', 'activity', eventId ?? 'all'],
    queryFn: () => api.get<Activity[]>(eventId ? `/events/${eventId}/activity` : '/activity'),
  });

export interface TaskQuery {
  eventId?: number;
  department?: string;
  assigneeId?: number;
  open?: boolean;
  activeEvents?: boolean;
}
export const useTasks = (q: TaskQuery, enabled = true) => {
  const qs = new URLSearchParams();
  if (q.eventId) qs.set('eventId', String(q.eventId));
  if (q.department) qs.set('department', q.department);
  if (q.assigneeId) qs.set('assigneeId', String(q.assigneeId));
  if (q.open) qs.set('open', '1');
  if (q.activeEvents) qs.set('activeEvents', '1');
  return useQuery({ queryKey: ['tasks', 'list', q], queryFn: () => api.get<Task[]>(`/tasks?${qs}`), enabled });
};

export const useTask = (id: number | null) =>
  useQuery({ queryKey: ['tasks', 'detail', id], queryFn: () => api.get<TaskDetail>(`/tasks/${id}`), enabled: !!id });

export const useMyWork = () =>
  useQuery({ queryKey: ['tasks', 'me'], queryFn: () => api.get<{ assigned: Task[]; queue: Task[]; waitingOn: TaskRef[] }>('/me/work') });

export const useBoard = (eventId: number) =>
  useQuery({ queryKey: ['board', eventId], queryFn: () => api.get<Board>(`/events/${eventId}/board`), staleTime: 30_000 });

export const useEventSponsors = (eventId: number) =>
  useQuery({ queryKey: ['sponsors', 'event', eventId], queryFn: () => api.get<EventSponsor[]>(`/events/${eventId}/sponsors`) });

export const useSponsorDirectory = () => useQuery({ queryKey: ['sponsors', 'dir'], queryFn: () => api.get<Sponsor[]>('/sponsors') });

type ResourceMap = { needs: Need; assets: Asset; content: ContentItem; comms: Comm; agenda: AgendaItem };
/** eventId: number for one event, 'club' for club-wide assets, undefined for all active events. */
export function useResource<K extends keyof ResourceMap>(path: K, eventId?: number | 'club') {
  return useQuery({
    queryKey: [path, eventId ?? 'all'],
    queryFn: () => api.get<ResourceMap[K][]>(`/${path}${eventId ? `?eventId=${eventId}` : ''}`),
  });
}

export const useNotifications = () =>
  useQuery({ queryKey: ['notifications'], queryFn: () => api.get<{ items: Notification[]; unread: number }>('/notifications') });

/** Mutation with error toasts and cache invalidation by scope. */
export function useMut<TVars, TRes = unknown>(
  fn: (v: TVars) => Promise<TRes>,
  opts: { invalidate?: string[]; success?: string | ((r: TRes) => string); onSuccess?: (r: TRes, v: TVars) => void } = {},
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r, v) => {
      for (const s of opts.invalidate ?? []) qc.invalidateQueries({ queryKey: [s] });
      if (opts.success) toast(typeof opts.success === 'function' ? opts.success(r) : opts.success);
      opts.onSuccess?.(r, v);
    },
    onError: (e) => toast(errMsg(e), undefined, 'error'),
  });
}

// ---------------------------------------------------------------- club features
import type { Announcement, PlaybookExtra, PointAdjustment, PointsRow, RetroItem } from '../../shared/types';

export const useAnnouncements = () => useQuery({ queryKey: ['announcements'], queryFn: () => api.get<Announcement[]>('/announcements') });
export const useRetro = (eventId: number) => useQuery({ queryKey: ['retro', eventId], queryFn: () => api.get<RetroItem[]>(`/events/${eventId}/retro`) });
export const usePlaybookExtras = () => useQuery({ queryKey: ['playbook', 'extras'], queryFn: () => api.get<PlaybookExtra[]>('/playbook/extras') });
export const usePoints = () => useQuery({ queryKey: ['points'], queryFn: () => api.get<PointsRow[]>('/points') });
export const usePointAdjustments = (enabled = true) =>
  useQuery({ queryKey: ['points', 'adjustments'], queryFn: () => api.get<PointAdjustment[]>('/points/adjustments'), enabled });
export const useAttendance = (eventId: number | null) =>
  useQuery({
    queryKey: ['points', 'attendance', eventId],
    queryFn: () => api.get<{ userId: number; status: 'present' | 'excused' | 'absent' }[]>(`/events/${eventId}/attendance`),
    enabled: !!eventId,
  });
export const useCalendarLink = () => useQuery({ queryKey: ['calendar'], queryFn: () => api.get<{ url: string | null }>('/me/calendar') });
