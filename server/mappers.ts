// Row (snake_case, SQLite types) -> API object (camelCase, real types).
import type {
  Activity,
  AgendaItem,
  Asset,
  BoardComment,
  BoardItem,
  Comm,
  ContentItem,
  EventSponsor,
  Need,
  Notification,
  User,
} from '../shared/types';
import { hasAura } from './aura';
import { parseJson } from './db';

export const toUser = (r: any): User => ({
  id: r.id,
  email: r.email,
  name: r.name,
  infiniteAura: hasAura(r.email),
  role: r.role,
  department: r.department ?? null,
  title: r.title ?? '',
  color: r.color,
  active: !!r.active,
  mustChangePassword: !!r.must_change_password,
  createdAt: r.created_at,
  lastSeenAt: r.last_seen_at ?? null,
});

export const toBoardItem = (r: any, votes: number[] = []): BoardItem => ({
  id: r.id,
  eventId: r.event_id,
  type: r.type,
  x: r.x,
  y: r.y,
  w: r.w,
  h: r.h,
  color: r.color,
  text: r.text,
  shape: r.shape,
  fromId: r.from_id ?? null,
  toId: r.to_id ?? null,
  z: r.z,
  taskId: r.task_id ?? null,
  authorId: r.author_id ?? null,
  votes,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const toBoardComment = (r: any): BoardComment => ({
  id: r.id,
  eventId: r.event_id,
  parentId: r.parent_id ?? null,
  x: r.x,
  y: r.y,
  userId: r.user_id,
  body: r.body,
  resolved: !!r.resolved,
  createdAt: r.created_at,
});

export const toEventSponsor = (r: any): EventSponsor => ({
  id: r.id,
  eventId: r.event_id,
  sponsorId: r.sponsor_id,
  sponsor: {
    id: r.sponsor_id,
    name: r.s_name,
    industry: r.s_industry,
    website: r.s_website,
    contactName: r.s_contact_name,
    contactEmail: r.s_contact_email,
    contactPhone: r.s_contact_phone,
  },
  stage: r.stage,
  tier: r.tier,
  amount: r.amount,
  inKind: r.in_kind,
  fileMode: r.file_mode,
  customFileUrl: r.custom_file_url,
  ownerId: r.owner_id ?? null,
  lastContact: r.last_contact ?? null,
  nextFollowup: r.next_followup ?? null,
  notes: r.notes,
  updatedAt: r.updated_at,
});

export const toNeed = (r: any): Need => ({
  id: r.id,
  eventId: r.event_id,
  category: r.category,
  name: r.name,
  quantity: r.quantity,
  unitCost: r.unit_cost,
  status: r.status,
  department: r.department,
  vendor: r.vendor,
  notes: r.notes,
  createdAt: r.created_at,
});

export const toAsset = (r: any): Asset => ({
  id: r.id,
  eventId: r.event_id ?? null,
  kind: r.kind,
  name: r.name,
  value: r.value,
  url: r.url,
  notes: r.notes,
  createdBy: r.created_by ?? null,
  createdAt: r.created_at,
});

export const toContent = (r: any): ContentItem => ({
  id: r.id,
  eventId: r.event_id,
  type: r.type,
  title: r.title,
  caption: r.caption,
  platforms: parseJson<string[]>(r.platforms, []),
  status: r.status,
  scheduledAt: r.scheduled_at ?? null,
  location: r.location,
  crew: r.crew,
  ownerId: r.owner_id ?? null,
  designTaskId: r.design_task_id ?? null,
  assetIds: parseJson<number[]>(r.asset_ids, []),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const toComm = (r: any): Comm => ({
  id: r.id,
  eventId: r.event_id,
  kind: r.kind,
  title: r.title,
  audience: r.audience,
  link: r.link,
  status: r.status,
  sendDate: r.send_date ?? null,
  body: r.body,
  ownerId: r.owner_id ?? null,
  assetIds: parseJson<number[]>(r.asset_ids, []),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const toAgenda = (r: any): AgendaItem => ({
  id: r.id,
  eventId: r.event_id,
  day: r.day,
  startTime: r.start_time,
  endTime: r.end_time,
  title: r.title,
  kind: r.kind,
  location: r.location,
  department: r.department ?? null,
  ownerId: r.owner_id ?? null,
  notes: r.notes,
});

export const toNotification = (r: any): Notification => ({
  id: r.id,
  type: r.type,
  title: r.title,
  body: r.body,
  link: r.link,
  eventId: r.event_id ?? null,
  readAt: r.read_at ?? null,
  createdAt: r.created_at,
});

export const toActivity = (r: any): Activity => ({
  id: r.id,
  eventId: r.event_id ?? null,
  userId: r.user_id ?? null,
  summary: r.summary,
  link: r.link,
  createdAt: r.created_at,
});
