// API shapes shared by the server and the web app.
import type {
  AgendaKind,
  AssetKind,
  CommKind,
  CommStatus,
  ContentStatus,
  ContentType,
  DeptId,
  EventType,
  GateId,
  NeedCategory,
  NeedStatus,
  Priority,
  Role,
  SponsorStage,
  TaskStatus,
} from './constants';

export interface User {
  id: number;
  infiniteAura: boolean;
  email: string;
  name: string;
  role: Role;
  department: DeptId | null;
  title: string;
  color: string;
  active: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  lastSeenAt: string | null;
}

export interface GateState {
  id: GateId;
  done: boolean;
  doneAt: string | null;
}

export interface DeptReadiness {
  department: DeptId;
  ready: boolean;
  waitingOn: GateId[];
  total: number;
  done: number;
  overdue: number;
  blocked: number;
}

export interface EventSummary {
  id: number;
  name: string;
  type: EventType;
  description: string;
  idea: string;
  theme: string;
  venue: string;
  startDate: string;
  endDate: string;
  expectedAttendees: number;
  fundingGoal: number;
  sponsoringFileUrl: string;
  color: string;
  archived: boolean;
  createdBy: number | null;
  createdAt: string;
  gates: GateState[];
  stats: {
    tasksTotal: number;
    tasksDone: number;
    tasksOverdue: number;
    tasksBlocked: number;
    fundingSecured: number; // verbal + confirmed
    fundingConfirmed: number;
    plannedSpend: number;
  };
}

export interface EventDetail extends EventSummary {
  readiness: DeptReadiness[];
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface TaskRef {
  id: number;
  title: string;
  department: DeptId;
  status: TaskStatus;
  assigneeId: number | null;
  dueDate: string | null;
}

export interface Task {
  id: number;
  eventId: number | null;
  department: DeptId;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  assigneeId: number | null;
  dueDate: string | null;
  checklist: ChecklistItem[];
  kind: 'task' | 'request';
  requestedByDept: DeptId | null;
  templateKey: string | null;
  sourceItemId: number | null;
  createdBy: number | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  dependsOn: number[];
  blockedBy: number[]; // dependencies not done yet
  blocking: number[]; // tasks that depend on this one
  commentCount: number;
}

export interface TaskComment {
  id: number;
  taskId: number;
  userId: number;
  body: string;
  createdAt: string;
}

export interface TaskDetail extends Task {
  dependencies: TaskRef[];
  dependents: TaskRef[];
  comments: TaskComment[];
  eventName: string | null;
}

export type BoardItemType = 'sticky' | 'text' | 'section' | 'shape' | 'connector';

export interface BoardItem {
  id: number;
  eventId: number;
  type: BoardItemType;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  text: string;
  shape: string;
  fromId: number | null;
  toId: number | null;
  z: number;
  taskId: number | null;
  authorId: number | null;
  votes: number[]; // user ids
  createdAt: string;
  updatedAt: string;
}

export interface BoardComment {
  id: number;
  eventId: number;
  parentId: number | null;
  x: number;
  y: number;
  userId: number;
  body: string;
  resolved: boolean;
  createdAt: string;
}

export interface Board {
  items: BoardItem[];
  comments: BoardComment[];
}

export interface Sponsor {
  id: number;
  name: string;
  industry: string;
  website: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  notes: string;
  createdAt: string;
  history: { eventId: number; eventName: string; stage: SponsorStage; amount: number }[];
}

export interface EventSponsor {
  id: number;
  eventId: number;
  sponsorId: number;
  sponsor: Pick<Sponsor, 'id' | 'name' | 'industry' | 'website' | 'contactName' | 'contactEmail' | 'contactPhone'>;
  stage: SponsorStage;
  tier: string;
  amount: number;
  inKind: string;
  fileMode: 'generic' | 'custom';
  customFileUrl: string;
  ownerId: number | null;
  lastContact: string | null;
  nextFollowup: string | null;
  notes: string;
  updatedAt: string;
}

export interface Need {
  id: number;
  eventId: number;
  category: NeedCategory;
  name: string;
  quantity: number;
  unitCost: number;
  status: NeedStatus;
  department: DeptId;
  vendor: string;
  notes: string;
  createdAt: string;
}

export interface Asset {
  id: number;
  eventId: number | null;
  kind: AssetKind;
  name: string;
  value: string; // hex for colors, family for fonts
  url: string;
  notes: string;
  createdBy: number | null;
  createdAt: string;
}

export interface ContentItem {
  id: number;
  eventId: number;
  type: ContentType;
  title: string;
  caption: string;
  platforms: string[];
  status: ContentStatus;
  scheduledAt: string | null; // local ISO date-time "YYYY-MM-DDTHH:mm"
  location: string;
  crew: string;
  ownerId: number | null;
  designTaskId: number | null;
  assetIds: number[];
  createdAt: string;
  updatedAt: string;
}

export interface Comm {
  id: number;
  eventId: number;
  kind: CommKind;
  title: string;
  audience: string;
  link: string;
  status: CommStatus;
  sendDate: string | null;
  body: string;
  ownerId: number | null;
  assetIds: number[];
  createdAt: string;
  updatedAt: string;
}

export interface AgendaItem {
  id: number;
  eventId: number;
  day: string;
  startTime: string;
  endTime: string;
  title: string;
  kind: AgendaKind;
  location: string;
  department: DeptId | null;
  ownerId: number | null;
  notes: string;
}

export interface Notification {
  id: number;
  type: string;
  title: string;
  body: string;
  link: string;
  eventId: number | null;
  readAt: string | null;
  createdAt: string;
}

export interface Activity {
  id: number;
  eventId: number | null;
  userId: number | null;
  summary: string;
  link: string;
  createdAt: string;
}

export interface SearchResult {
  kind: 'task' | 'event' | 'sponsor' | 'asset' | 'member' | 'content';
  id: number;
  title: string;
  subtitle: string;
  link: string;
}

// Realtime messages (server -> client)
export type ServerMessage =
  | { type: 'changed'; scopes: string[] }
  | { type: 'notify'; notification: Notification }
  | { type: 'board:items'; eventId: number; items: BoardItem[] }
  | { type: 'board:deleted'; eventId: number; ids: number[] }
  | { type: 'board:comments'; eventId: number }
  | { type: 'board:moving'; eventId: number; userId: number; moves: { id: number; x: number; y: number }[] }
  | { type: 'board:cursor'; eventId: number; userId: number; x: number; y: number }
  | { type: 'board:presence'; eventId: number; userIds: number[] };

// Realtime messages (client -> server)
export type ClientMessage =
  | { type: 'board:join'; eventId: number }
  | { type: 'board:leave' }
  | { type: 'board:cursor'; x: number; y: number }
  | { type: 'board:moving'; moves: { id: number; x: number; y: number }[] };

export interface Announcement {
  id: number;
  authorId: number | null;
  department: import('./constants').DeptId | null; // null = everyone
  title: string;
  body: string;
  createdAt: string;
}

export interface RetroItem {
  id: number;
  eventId: number;
  kind: import('./constants').RetroKind;
  text: string;
  userId: number | null;
  votes: number[];
  playbookTaskId: number | null;
  createdAt: string;
}

export interface PlaybookTaskDef {
  id: number;
  playbookId: number;
  dept: DeptId;
  title: string;
  description: string;
  /** Days relative to the event: negative = before the start, 0 = event day, positive = after the end. */
  offsetDays: number;
  priority: Priority;
  checklist: string[];
  dependsOn: number[]; // other tasks of the same playbook
}

export interface Playbook {
  id: number;
  name: string;
  description: string;
  defaultTypes: EventType[];
  tasks: PlaybookTaskDef[];
}

export interface PointsRow {
  userId: number;
  total: number;
  tasksDone: number;
  taskPoints: number;
  attended: number;
  bonus: number;
  infinite: boolean;
}

export interface PointAdjustment {
  id: number;
  userId: number;
  eventId: number | null;
  points: number;
  reason: string;
  createdBy: number | null;
  createdAt: string;
}
