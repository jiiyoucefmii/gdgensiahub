// Domain constants shared by the server and the web app.
// Change club-specific vocabulary here and both sides follow.

export const CLUB = {
  name: 'GDG on Campus ENSIA',
  fullName: 'Google Developer Groups on Campus',
  school: 'ENSIA',
  schoolFull: "École Nationale Supérieure d'Intelligence Artificielle",
  currency: 'DZD',
} as const;

// ---------------------------------------------------------------- departments
export type DeptId = 'ext' | 'design' | 'media' | 'hr' | 'logistics' | 'it';

export interface Department {
  id: DeptId;
  name: string;
  short: string;
  icon: string; // Material Symbols name
  color: string; // strong brand color
  tint: string; // light container
  ink: string; // readable text on tint
  mission: string;
}

export const DEPARTMENTS: Department[] = [
  {
    id: 'ext',
    name: 'External Relations',
    short: 'ER',
    icon: 'handshake',
    color: '#34A853',
    tint: '#E6F4EA',
    ink: '#0D652D',
    mission: 'Finds sponsors and partners, sends the sponsoring file and secures the funding.',
  },
  {
    id: 'design',
    name: 'Design',
    short: 'DS',
    icon: 'palette',
    color: '#EA4335',
    tint: '#FCE8E6',
    ink: '#A50E0E',
    mission: 'Creates the event identity and every visual asset, and publishes the brand kit.',
  },
  {
    id: 'media',
    name: 'Media',
    short: 'MD',
    icon: 'photo_camera',
    color: '#F9AB00',
    tint: '#FEF7E0',
    ink: '#8A4B00',
    mission: 'Plans posts and production shoots, briefs Design on every visual, publishes content.',
  },
  {
    id: 'hr',
    name: 'Human Resources',
    short: 'HR',
    icon: 'diversity_3',
    color: '#A142F4',
    tint: '#F3E8FD',
    ink: '#681DA8',
    mission: 'Sends forms, emails and invitations with the event assets, and staffs the team.',
  },
  {
    id: 'logistics',
    name: 'Events & Logistics',
    short: 'EL',
    icon: 'event_available',
    color: '#12B5CB',
    tint: '#E4F7FB',
    ink: '#00676F',
    mission: 'Owns the list of needs, the timeline, the agenda and the run of show.',
  },
  {
    id: 'it',
    name: 'IT',
    short: 'IT',
    icon: 'terminal',
    color: '#4285F4',
    tint: '#E8F0FE',
    ink: '#174EA6',
    mission: 'Builds the landing pages, registration and judging platforms, and the tech setup.',
  },
];

export const DEPT_IDS = DEPARTMENTS.map((d) => d.id) as DeptId[];
export const deptById = (id: string | null | undefined): Department | undefined =>
  DEPARTMENTS.find((d) => d.id === id);

// ---------------------------------------------------------------- roles
export type Role = 'admin' | 'manager' | 'member';
export const ROLES: { id: Role; label: string; description: string }[] = [
  { id: 'admin', label: 'Super admin', description: 'Full control: creates accounts and passwords, manages every event and department.' },
  { id: 'manager', label: 'Department manager', description: 'Leads a department and validates its milestones.' },
  { id: 'member', label: 'Member', description: 'Works on tasks, boards and content.' },
];

// ---------------------------------------------------------------- events
export type EventType = 'hackathon' | 'datathon' | 'ideathon' | 'workshop' | 'one_day' | 'other';

export const EVENT_TYPES: { id: EventType; label: string; icon: string; leadScale: number }[] = [
  { id: 'hackathon', label: 'Hackathon', icon: 'code_blocks', leadScale: 1 },
  { id: 'datathon', label: 'Datathon', icon: 'query_stats', leadScale: 1 },
  { id: 'ideathon', label: 'Ideathon', icon: 'lightbulb', leadScale: 0.8 },
  { id: 'one_day', label: 'One-day event', icon: 'today', leadScale: 0.6 },
  { id: 'workshop', label: 'Workshop', icon: 'school', leadScale: 0.4 },
  { id: 'other', label: 'Other', icon: 'stars', leadScale: 0.7 },
];
export const eventTypeById = (id: string) => EVENT_TYPES.find((t) => t.id === id) ?? EVENT_TYPES[5];

// Milestones ("gates") that unlock departments. This encodes the club's real workflow:
//   Concept & theme ─┬─> External Relations (+ sponsoring file) ─> Funding validated ─> Needs list ─> Logistics
//                    ├─> Design ─> Brand kit published ─┬─> Media
//                    │                                  └─> HR
//                    └─> IT
export type GateId = 'concept' | 'sponsoring_file' | 'funding' | 'needs' | 'brand_kit' | 'run_of_show';

export interface Gate {
  id: GateId;
  label: string;
  hint: string;
  owner: DeptId | 'admin';
  icon: string;
  manual: boolean; // false = computed from data
}

export const GATES: Gate[] = [
  {
    id: 'concept',
    label: 'Concept & theme locked',
    hint: 'The idea and theme are chosen after brainstorming. Unlocks External Relations, Design and IT.',
    owner: 'admin',
    icon: 'lightbulb',
    manual: true,
  },
  {
    id: 'sponsoring_file',
    label: 'Sponsoring file ready',
    hint: 'Add the link to the generic sponsoring file. External Relations can start the outreach.',
    owner: 'ext',
    icon: 'description',
    manual: false,
  },
  {
    id: 'funding',
    label: 'Funding validated',
    hint: 'At least one sponsor gave a verbal validation. Unlocks the list of needs.',
    owner: 'ext',
    icon: 'payments',
    manual: false,
  },
  {
    id: 'brand_kit',
    label: 'Brand kit published',
    hint: 'Logos, colors, fonts and Figma links are in the Brand kit. Unlocks Media and HR.',
    owner: 'design',
    icon: 'palette',
    manual: true,
  },
  {
    id: 'needs',
    label: 'Needs list approved',
    hint: 'The list of needs fits the secured budget. Orders can be placed.',
    owner: 'logistics',
    icon: 'checklist',
    manual: true,
  },
  {
    id: 'run_of_show',
    label: 'Run of show final',
    hint: 'Every agenda slot has an owner. The team is ready for the day.',
    owner: 'logistics',
    icon: 'flag',
    manual: true,
  },
];
export const gateById = (id: string) => GATES.find((g) => g.id === id)!;

// What each department waits for before it can really start.
export const DEPT_REQUIRES: Record<DeptId, GateId[]> = {
  ext: ['concept', 'sponsoring_file'],
  design: ['concept'],
  it: ['concept'],
  media: ['concept', 'brand_kit'],
  hr: ['brand_kit'],
  logistics: ['funding'],
};

// ---------------------------------------------------------------- tasks
export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done';
export const TASK_STATUSES: { id: TaskStatus; label: string; icon: string; color: string }[] = [
  { id: 'todo', label: 'To do', icon: 'radio_button_unchecked', color: '#5F6368' },
  { id: 'in_progress', label: 'In progress', icon: 'progress_activity', color: '#1A73E8' },
  { id: 'review', label: 'In review', icon: 'rate_review', color: '#A142F4' },
  { id: 'done', label: 'Done', icon: 'check_circle', color: '#188038' },
];

export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export const PRIORITIES: { id: Priority; label: string; color: string }[] = [
  { id: 'low', label: 'Low', color: '#5F6368' },
  { id: 'medium', label: 'Medium', color: '#1A73E8' },
  { id: 'high', label: 'High', color: '#E37400' },
  { id: 'urgent', label: 'Urgent', color: '#D93025' },
];

// ---------------------------------------------------------------- sponsors
export type SponsorStage = 'prospect' | 'sent' | 'ongoing' | 'verbal' | 'confirmed' | 'declined';
export const SPONSOR_STAGES: { id: SponsorStage; label: string; hint: string; color: string }[] = [
  { id: 'prospect', label: 'To contact', hint: 'Potential sponsor, file not sent yet', color: '#5F6368' },
  { id: 'sent', label: 'File sent', hint: 'Sponsoring file sent, waiting for an answer', color: '#1A73E8' },
  { id: 'ongoing', label: 'Ongoing', hint: 'In discussion or negotiation', color: '#E37400' },
  { id: 'verbal', label: 'Verbal yes', hint: 'Validated verbally — counts toward the budget', color: '#A142F4' },
  { id: 'confirmed', label: 'Confirmed', hint: 'Signed or money received', color: '#188038' },
  { id: 'declined', label: 'Declined', hint: 'Not this time', color: '#D93025' },
];
export const FUNDED_STAGES: SponsorStage[] = ['verbal', 'confirmed'];
export const SPONSOR_TIERS = ['Title', 'Gold', 'Silver', 'Bronze', 'Partner', 'In-kind'] as const;

// ---------------------------------------------------------------- needs & budget
export type NeedCategory = 'printables' | 'merch' | 'food' | 'prizes' | 'venue' | 'equipment' | 'transport' | 'other';
export const NEED_CATEGORIES: { id: NeedCategory; label: string; icon: string; color: string }[] = [
  { id: 'printables', label: 'Printables', icon: 'print', color: '#4285F4' },
  { id: 'merch', label: 'T-shirts & goodies', icon: 'apparel', color: '#EA4335' },
  { id: 'food', label: 'Food & catering', icon: 'restaurant', color: '#F9AB00' },
  { id: 'prizes', label: 'Prizes', icon: 'emoji_events', color: '#34A853' },
  { id: 'venue', label: 'Venue', icon: 'apartment', color: '#12B5CB' },
  { id: 'equipment', label: 'Equipment & tech', icon: 'devices', color: '#A142F4' },
  { id: 'transport', label: 'Transport', icon: 'directions_bus', color: '#E37400' },
  { id: 'other', label: 'Other', icon: 'category', color: '#5F6368' },
];
export type NeedStatus = 'planned' | 'approved' | 'ordered' | 'received';
export const NEED_STATUSES: { id: NeedStatus; label: string }[] = [
  { id: 'planned', label: 'Planned' },
  { id: 'approved', label: 'Approved' },
  { id: 'ordered', label: 'Ordered' },
  { id: 'received', label: 'Received' },
];

// ---------------------------------------------------------------- brand kit
export type AssetKind = 'logo' | 'color' | 'font' | 'figma' | 'template' | 'image' | 'document' | 'link';
export const ASSET_KINDS: { id: AssetKind; label: string; icon: string; plural: string }[] = [
  { id: 'logo', label: 'Logo', icon: 'interests', plural: 'Logos' },
  { id: 'color', label: 'Color', icon: 'format_color_fill', plural: 'Colors' },
  { id: 'font', label: 'Font', icon: 'match_case', plural: 'Typography' },
  { id: 'figma', label: 'Figma file', icon: 'design_services', plural: 'Figma files' },
  { id: 'template', label: 'Template', icon: 'dashboard_customize', plural: 'Templates' },
  { id: 'image', label: 'Image', icon: 'image', plural: 'Images & visuals' },
  { id: 'document', label: 'Document', icon: 'description', plural: 'Documents' },
  { id: 'link', label: 'Link', icon: 'link', plural: 'Links' },
];

// ---------------------------------------------------------------- media
export type ContentType = 'post' | 'story' | 'reel' | 'video' | 'article' | 'shoot';
export const CONTENT_TYPES: { id: ContentType; label: string; icon: string }[] = [
  { id: 'post', label: 'Post', icon: 'grid_on' },
  { id: 'story', label: 'Story', icon: 'amp_stories' },
  { id: 'reel', label: 'Reel', icon: 'movie' },
  { id: 'video', label: 'Video', icon: 'smart_display' },
  { id: 'article', label: 'Article', icon: 'article' },
  { id: 'shoot', label: 'Production shoot', icon: 'videocam' },
];
export type ContentStatus = 'idea' | 'in_production' | 'waiting_design' | 'ready' | 'scheduled' | 'published';
export const CONTENT_STATUSES: { id: ContentStatus; label: string; color: string }[] = [
  { id: 'idea', label: 'Idea', color: '#5F6368' },
  { id: 'in_production', label: 'In production', color: '#1A73E8' },
  { id: 'waiting_design', label: 'Waiting on Design', color: '#D93025' },
  { id: 'ready', label: 'Ready', color: '#A142F4' },
  { id: 'scheduled', label: 'Scheduled', color: '#E37400' },
  { id: 'published', label: 'Published', color: '#188038' },
];
export const PLATFORMS: { id: string; label: string }[] = [
  { id: 'instagram', label: 'Instagram' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'x', label: 'X' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'youtube', label: 'YouTube' },
];

// ---------------------------------------------------------------- HR communications
export type CommKind = 'form' | 'email' | 'invitation' | 'certificate' | 'announcement';
export const COMM_KINDS: { id: CommKind; label: string; icon: string }[] = [
  { id: 'form', label: 'Form', icon: 'assignment' },
  { id: 'email', label: 'Email', icon: 'mail' },
  { id: 'invitation', label: 'Invitation', icon: 'mark_email_unread' },
  { id: 'certificate', label: 'Certificate', icon: 'workspace_premium' },
  { id: 'announcement', label: 'Announcement', icon: 'campaign' },
];
export const AUDIENCES = ['Participants', 'Mentors', 'Judges', 'Speakers', 'Volunteers', 'Club members', 'Sponsors'] as const;
export type CommStatus = 'draft' | 'ready' | 'scheduled' | 'sent';
export const COMM_STATUSES: { id: CommStatus; label: string; color: string }[] = [
  { id: 'draft', label: 'Draft', color: '#5F6368' },
  { id: 'ready', label: 'Ready', color: '#A142F4' },
  { id: 'scheduled', label: 'Scheduled', color: '#E37400' },
  { id: 'sent', label: 'Sent', color: '#188038' },
];

// ---------------------------------------------------------------- agenda
export type AgendaKind = 'session' | 'talk' | 'workshop' | 'break' | 'meal' | 'ceremony' | 'judging' | 'activity' | 'logistics';
export const AGENDA_KINDS: { id: AgendaKind; label: string; color: string; icon: string }[] = [
  { id: 'ceremony', label: 'Ceremony', color: '#EA4335', icon: 'celebration' },
  { id: 'talk', label: 'Talk', color: '#4285F4', icon: 'mic' },
  { id: 'workshop', label: 'Workshop', color: '#A142F4', icon: 'school' },
  { id: 'session', label: 'Working session', color: '#34A853', icon: 'groups' },
  { id: 'judging', label: 'Judging', color: '#E37400', icon: 'gavel' },
  { id: 'meal', label: 'Meal', color: '#F9AB00', icon: 'restaurant' },
  { id: 'break', label: 'Break', color: '#80868B', icon: 'coffee' },
  { id: 'activity', label: 'Activity', color: '#12B5CB', icon: 'sports_esports' },
  { id: 'logistics', label: 'Logistics', color: '#5F6368', icon: 'inventory_2' },
];

// ---------------------------------------------------------------- brainstorm board
export const STICKY_COLORS: { id: string; label: string; bg: string }[] = [
  { id: 'yellow', label: 'Yellow', bg: '#FFE7A5' },
  { id: 'blue', label: 'Blue', bg: '#C3ECF6' },
  { id: 'green', label: 'Green', bg: '#CCF6C5' },
  { id: 'red', label: 'Pink', bg: '#F8D8D8' },
  { id: 'purple', label: 'Violet', bg: '#E5D9FA' },
  { id: 'orange', label: 'Orange', bg: '#FFD8B5' },
  { id: 'gray', label: 'Gray', bg: '#E8EAED' },
  { id: 'white', label: 'White', bg: '#FFFFFF' },
];
export const SECTION_COLORS: { id: string; bg: string; border: string; ink: string }[] = [
  { id: 'gray', bg: 'rgba(154,160,166,.16)', border: '#BDC1C6', ink: '#3C4043' },
  { id: 'blue', bg: 'rgba(66,133,244,.08)', border: '#8AB4F8', ink: '#174EA6' },
  { id: 'green', bg: 'rgba(52,168,83,.08)', border: '#81C995', ink: '#0D652D' },
  { id: 'yellow', bg: 'rgba(249,171,0,.10)', border: '#FDD663', ink: '#8A4B00' },
  { id: 'red', bg: 'rgba(234,67,53,.08)', border: '#F28B82', ink: '#A50E0E' },
];

export const ALLOWED_DOMAIN_DEFAULT = 'ensia.edu.dz';

// ---------------------------------------------------------------- contribution points
export const POINTS = {
  task: { low: 1, medium: 2, high: 3, urgent: 4 } as Record<Priority, number>,
  present: 5,
};
export type AttendanceStatus = 'present' | 'excused' | 'absent';

// ---------------------------------------------------------------- retrospective
export type RetroKind = 'good' | 'improve' | 'action';
export const RETRO_COLUMNS: { id: RetroKind; label: string; hint: string; color: string; icon: string }[] = [
  { id: 'good', label: 'Went well', hint: 'Keep doing it next time', color: '#34A853', icon: 'thumb_up' },
  { id: 'improve', label: 'To improve', hint: 'What slowed us down or went wrong', color: '#EA4335', icon: 'build' },
  { id: 'action', label: 'Actions for next time', hint: 'Concrete changes — can be added to the playbook', color: '#4285F4', icon: 'task_alt' },
];
